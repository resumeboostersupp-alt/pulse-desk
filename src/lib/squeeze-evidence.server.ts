// Squeeze-v2 live evidence (2026-12-07): the collector step "squeeze evidence". Two kept copies, read by the squeeze
// watch step (squeeze.server.ts) and shown as CONTEXT on the squeeze panels; neither is in the v2 score (the history
// test could not see them; 2026-12-07-squeeze-v2-history lists them as untested).
//
//   kv "feed:squeeze-threshold"  Reg SHO threshold lists by day, the last 10 lists:
//     - Nasdaq-listed: NOT read here. The Under $10 sweep's reader (free-sweep.server.ts, kv "feed:sweep-regsho",
//       www.nasdaqtrader.com, the same host as the halts reader) is the one reader of that host; this step only copies
//       its stored newest list into the day history (and, in production, asks that same reader to refresh by its own
//       6-hour rule).
//     - NYSE, NYSE American, NYSE Arca: www.nyse.com/api/regulatory/threshold-securities/download (keyless plain text,
//       robots.txt allows /api; one live read of each market on 2026-12-07, fixtures in data/fixtures/regsho-threshold).
//       At most one day (three requests, a second apart) a run and at most hourly; a 403, a 429, a redirect to a page
//       or an HTML answer writes kv "squeeze-nyse-refusal" and nothing is asked for a day. No other host or client.
//   kv "feed:squeeze-shortvol"   FINRA daily short-sale volume (cdn.finra.org CNMSshvol files, the same files and
//     parser as outside/finra-short.ts and the Under $10 context), the last 20 sessions cut to the squeeze rows'
//     symbols. One file a run, at most every 20 minutes. FINRA answers 403/404 for a day with no file (recorded, not a
//     refusal). A refusal (429, or a web page) is written into the Under $10 context's refusal record
//     ("cheap-context-refusals", host cdn.finra.org), which both readers honour for a day.
//
// Borrow: Interactive Brokers' public short-stock file (ftp3.interactivebrokers.com) was tried once more on
// 2026-12-07 from the build machine (curl, user "shortstock"): connect failed (exit 7), as on 2026-12-06. Not read.
import type { Sql } from "./db.ts";
import { parseShortFile, fileUrl } from "./outside/finra-short.ts";
import { newYorkNow, previousSession } from "./nyse-calendar.ts";
import { NYSE_MARKETS, SV_DAYS, parseThresholdFile, thresholdUrlNyse, type ShortVolStore, type ThresholdStore } from "./squeeze-v2.ts";

export const THRESHOLD_KEY = "feed:squeeze-threshold";
export const SHORTVOL_KEY = "feed:squeeze-shortvol";
export const NYSE_REFUSAL_KEY = "squeeze-nyse-refusal";
const STATE_KEY = "squeeze-evidence-state";
const SWEEP_REGSHO_KEY = "feed:sweep-regsho";
const CHEAP_REFUSALS_KEY = "cheap-context-refusals";
const FINRA_HOST = "cdn.finra.org";
const VIEW_KEY = "squeeze-watch";
export const THRESHOLD_KEEP = 10;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
// NYSE answers 406 to "Accept: text/plain" (checked 2026-12-07) though it serves text/plain; ask for anything.
const UA = { "User-Agent": "PulseDesk/1.0", Accept: "*/*" };

type State = { nyseTriedAt?: number; finraTriedAt?: number };
type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; redirect?: RequestRedirect }) => Promise<Response>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The sessions whose lists and files should be out: the `n` sessions before today's New York date, newest first. */
export function wantedSessions(nowMs: number, n: number): string[] {
  const today = newYorkNow(nowMs).day;
  const out: string[] = [];
  // Today's list and file come out after today's close, so they are asked for from tomorrow.
  let d = previousSession(today);
  while (out.length < n) {
    out.push(d);
    d = previousSession(d);
  }
  return out;
}

/** Merges one day's list into the store (newest first, the last THRESHOLD_KEEP days). */
export function mergeThreshold(st: ThresholdStore, day: string, part: { nasdaq?: string[] | null; nyse?: string[] | null; nyseMarkets?: number }, at: string): ThresholdStore {
  const days = st.days.filter((d) => d.day !== day);
  const have = st.days.find((d) => d.day === day) ?? { day, nasdaq: null, nyse: null, nyseMarkets: 0 };
  const next = { ...have, ...Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined)) };
  return { at, days: [...days, next].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, THRESHOLD_KEEP) };
}

const refusal = (status: number, type: string, redirected: boolean) => status === 403 || status === 429 || status === 451 || redirected || (status >= 300 && status < 400) || /text\/html/i.test(type);

export async function collectSqueezeEvidence(sql: Sql, opts: { now?: Date; budgetMs?: number; fetch?: Fetcher; warmNasdaq?: boolean; pauseMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 15_000);
  const left = () => until - Date.now();
  const doFetch: Fetcher = opts.fetch ?? ((url, init) => fetch(url, init));
  const notes: string[] = [];
  const state: State = (await kvGet<State>(sql, STATE_KEY)) ?? {};

  // ---- threshold lists
  let th: ThresholdStore = (await kvGet<ThresholdStore>(sql, THRESHOLD_KEY)) ?? { at: now.toISOString(), days: [] };
  if (opts.warmNasdaq !== false) {
    // The Under $10 sweep's own reader and refresh rule (no second reader of www.nasdaqtrader.com).
    try {
      await (await import("./free-sweep.server.ts")).loadCheapSweep();
    } catch {
      notes.push("Nasdaq list: the sweep reader did not answer");
    }
  }
  const sweep = await kvGet<{ data?: { day?: string; rows?: Array<{ symbol?: string }> } | null }>(sql, SWEEP_REGSHO_KEY).catch(() => null);
  if (sweep?.data?.day && Array.isArray(sweep.data.rows)) {
    th = mergeThreshold(th, sweep.data.day, { nasdaq: sweep.data.rows.map((r) => String(r.symbol ?? "").toUpperCase()).filter(Boolean) }, now.toISOString());
    notes.push(`Nasdaq list ${sweep.data.day}: ${sweep.data.rows.length}`);
  } else notes.push("Nasdaq list: not stored yet");
  const nyseRef = await kvGet<{ status: number; at: string }>(sql, NYSE_REFUSAL_KEY);
  const nysePaused = nyseRef && nowMs - Date.parse(nyseRef.at) < DAY;
  const wantTh = wantedSessions(nowMs, 5);
  const nyseDay = wantTh.find((d) => !th.days.some((x) => x.day === d && x.nyse != null));
  if (nysePaused) notes.push(`NYSE lists paused (refused ${nyseRef!.status})`);
  else if (nyseDay && nowMs - (state.nyseTriedAt ?? 0) < HOUR) notes.push(`NYSE lists ${nyseDay}: next try within the hour`);
  else if (nyseDay && left() <= 5_000) notes.push(`NYSE lists ${nyseDay}: not enough time left this run`);
  else if (nyseDay) {
    state.nyseTriedAt = nowMs;
    const got: string[] = [];
    let markets = 0;
    let stop = false;
    for (const m of NYSE_MARKETS) {
      if (left() < 3_000) break;
      try {
        const res = await doFetch(thresholdUrlNyse(nyseDay, m), { headers: UA, signal: AbortSignal.timeout(Math.min(10_000, Math.max(2_000, left() - 1_000))), redirect: "manual" });
        const type = res.headers.get("content-type") ?? "";
        if (refusal(res.status, type, res.redirected)) {
          await res.body?.cancel().catch(() => undefined);
          await kvSet(sql, NYSE_REFUSAL_KEY, { host: "www.nyse.com", status: res.status, at: now.toISOString() });
          notes.push(`NYSE refused (${res.status}); paused a day`);
          stop = true;
          break;
        }
        if (res.status !== 200) {
          await res.body?.cancel().catch(() => undefined);
          notes.push(`NYSE ${m} answered ${res.status}`);
          continue;
        }
        const parsed = parseThresholdFile(await res.text());
        if (!parsed) {
          notes.push(`NYSE ${m}: not a threshold file`);
          continue;
        }
        got.push(...parsed.symbols);
        markets++;
      } catch {
        notes.push(`NYSE ${m} did not answer`);
      }
      await new Promise((r) => setTimeout(r, opts.pauseMs ?? 1000));
    }
    if (!stop && markets === NYSE_MARKETS.length) {
      th = mergeThreshold(th, nyseDay, { nyse: [...new Set(got)].sort(), nyseMarkets: markets }, now.toISOString());
      notes.push(`NYSE lists ${nyseDay}: ${got.length}`);
    }
  }
  th.at = now.toISOString();
  await kvSet(sql, THRESHOLD_KEY, th);

  // ---- FINRA daily short-sale volume, 20 sessions
  let sv: ShortVolStore = (await kvGet<ShortVolStore>(sql, SHORTVOL_KEY)) ?? { at: now.toISOString(), days: [] };
  const wantSv = wantedSessions(nowMs, SV_DAYS);
  sv.days = sv.days.filter((d) => wantSv.includes(d.day));
  const refusals = (await kvGet<Record<string, { status: number; at: number }>>(sql, CHEAP_REFUSALS_KEY)) ?? {};
  const fr = refusals[FINRA_HOST];
  const finraPaused = !!fr && nowMs - fr.at < DAY && nowMs >= fr.at - HOUR;
  const svDay = wantSv.find((d) => !sv.days.some((x) => x.day === d));
  const view = await kvGet<{ rows?: Array<{ s: string }> }>(sql, VIEW_KEY);
  const syms = new Set((view?.rows ?? []).map((r) => r.s.toUpperCase()));
  if (finraPaused) notes.push("FINRA paused (refused)");
  else if (!syms.size) notes.push("FINRA: no squeeze rows yet");
  else if (svDay && nowMs - (state.finraTriedAt ?? 0) >= 20 * 60_000 && left() > 5_000) {
    state.finraTriedAt = nowMs;
    try {
      const res = await doFetch(fileUrl(svDay.replace(/-/g, "")), { headers: UA, signal: AbortSignal.timeout(Math.min(12_000, Math.max(2_000, left() - 1_000))) });
      const type = res.headers.get("content-type") ?? "";
      if (res.status === 403 || res.status === 404) {
        await res.body?.cancel().catch(() => undefined);
        sv.days.push({ day: svDay, v: null });
        notes.push(`FINRA has no file for ${svDay}`);
      } else if (res.status === 200 && !/text\/html/i.test(type)) {
        const rows = parseShortFile(await res.text(), syms);
        const v: Record<string, [number, number]> = {};
        for (const [s, d] of rows) v[s] = [Math.round(d.short), Math.round(d.total)];
        sv.days.push({ day: svDay, v });
        notes.push(`FINRA ${svDay}: ${rows.size} of ${syms.size}`);
      } else if (res.status === 429 || /text\/html/i.test(type)) {
        await res.body?.cancel().catch(() => undefined);
        await kvSet(sql, CHEAP_REFUSALS_KEY, { ...refusals, [FINRA_HOST]: { status: res.status, at: nowMs } });
        notes.push(`FINRA refused (${res.status}); paused a day`);
      } else {
        await res.body?.cancel().catch(() => undefined);
        notes.push(`FINRA answered ${res.status}`);
      }
    } catch {
      notes.push("FINRA did not answer");
    }
  }
  sv = { at: now.toISOString(), days: sv.days.sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, SV_DAYS) };
  await kvSet(sql, SHORTVOL_KEY, sv);
  await kvSet(sql, STATE_KEY, state);
  return `squeeze evidence: ${notes.join("; ")}; ${th.days.length} list days, ${sv.days.filter((d) => d.v).length} of ${SV_DAYS} short-volume files`;
}

// Scanning coverage, server side (screener4; rules in screener-scan.ts). No outside host is asked from here: the
// breakdown and Marketstack's fill read stores other steps already wrote. The two-year Yahoo read is a lane of the
// whole-universe read (universe-wide.server.ts readYahooWide), in its host, request shape, pacing and daily ceiling.
import { gunzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { nextSession } from "./nyse-calendar.ts";
import { readPacks, writePacks } from "./screener-every.server.ts";
import { DEEP_DONE_CAP, DEEP_DONE_KEY, MIN_CLOSES, OUTSIDE_RECORD_NOTE, YEAR_SPAN_DAYS, marketstackFill, msAdjusted, whyNoSummary, type CoverageRow, type WhyNoSummary } from "./screener-scan.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`.catch(() => []);
  return r ? asJson<T>(r.value) : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ S1: why no reading

/** Every Screener row with what the breakdown needs (no pack body is read). */
export async function coverageRows(sql: Sql): Promise<CoverageRow[]> {
  const rows = await sql<{ kind: string; day: string | null; verdict: number | null; in_scan: boolean; bars: number; first: string | null; last: string | null; n: number | null; vols: number | null; lr: boolean | null; reseed: boolean | null; yahoo: boolean | null }>`
    select r.kind, r.day::text as day, r.verdict, r.in_scan, r.bars, b.first_day::text as first, b.last_day::text as last, b.n, b.vols,
      (b.long_read is not null) as lr, b.reseed, (u.yahoo is not null and u.yahoo_tries < 3) as yahoo
    from screener_rows r left join universe_bars b on b.symbol = r.symbol left join universe_names u on u.symbol = r.symbol`;
  return rows.map((r) => ({
    kind: String(r.kind ?? "other"), day: r.day ? String(r.day).slice(0, 10) : null, verdict: r.verdict == null ? null : Number(r.verdict), inScan: Boolean(r.in_scan), bars: Number(r.bars ?? 0),
    pack: r.first && r.last ? { first: String(r.first).slice(0, 10), last: String(r.last).slice(0, 10), n: Number(r.n ?? 0), vols: Number(r.vols ?? 0), longRead: Boolean(r.lr), reseed: Boolean(r.reseed) } : null,
    yahoo: Boolean(r.yahoo),
  }));
}

/** The "why no reading" breakdown of the whole Screener (once a lap, beside the header's counts). */
export async function whyNoBreakdown(sql: Sql, last: string, weekFrom: string, now: number): Promise<WhyNoSummary> {
  const rows = await coverageRows(sql);
  const ahead: string[] = [last];
  const sessionsAhead = (k: number) => {
    while (ahead.length <= k) ahead.push(nextSession(ahead[ahead.length - 1]));
    return ahead[k];
  };
  const [o] = await sql<{ n: number }>`select count(*)::int as n from screener_rows where reason like ${`%${OUTSIDE_RECORD_NOTE}%`}`.catch(() => [{ n: 0 }]);
  return whyNoSummary(rows, { last, weekFrom, at: new Date(now).toISOString(), sessionsAhead, outsideRecord: Number(o?.n ?? 0) });
}

// ------------------------------------------------------------------ S2: the two-year read's list

export async function readDeepDone(sql: Sql): Promise<Set<string>> {
  const v = await kvGet<{ symbols?: string[] }>(sql, DEEP_DONE_KEY);
  return new Set(Array.isArray(v?.symbols) ? v.symbols : []);
}
export async function saveDeepDone(sql: Sql, done: Set<string>, now: number): Promise<void> {
  await kvPut(sql, DEEP_DONE_KEY, { at: new Date(now).toISOString(), symbols: [...done].slice(-DEEP_DONE_CAP) });
}

/**
 * The deep lane's next listings: US stocks, ADRs and funds outside the $1B+ scan whose stored year (a long read on
 * record) holds fewer than 210 closes over a full year: they trade on fewer sessions, so two years may hold 210.
 * Stocks and ADRs first, US exchanges before OTC, the best-traded first.
 */
export async function deepList(sql: Sql, target: string, skip: readonly string[], limit: number): Promise<Array<{ symbol: string; yahoo: string; tries: number; venue: "listed" | "otc" }>> {
  return sql<{ symbol: string; yahoo: string; tries: number; venue: "listed" | "otc" }>`
    select u.symbol, u.yahoo, u.yahoo_tries as tries, u.venue from universe_names u
      join universe_bars b on b.symbol = u.symbol join screener_rows r on r.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < 3 and u.price is not null
      and b.long_read is not null and not b.reseed and b.n < ${MIN_CLOSES} and b.first_day <= ${target}::date - ${YEAR_SPAN_DAYS}::int
      and r.kind in ('stock', 'adr', 'fund') and not r.in_scan and u.symbol <> all(${[...skip]}::text[])
    order by case r.kind when 'fund' then 1 else 0 end, case u.venue when 'listed' then 0 else 1 end, r.dollar_vol desc nulls last, u.symbol limit ${limit}`;
}

/** How many listings the deep lane still has to ask (for the ETA). */
export async function deepBacklog(sql: Sql, target: string, skip: readonly string[]): Promise<number> {
  const [r] = await sql<{ n: number }>`
    select count(*)::int as n from universe_names u join universe_bars b on b.symbol = u.symbol join screener_rows r on r.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < 3 and u.price is not null
      and b.long_read is not null and not b.reseed and b.n < ${MIN_CLOSES} and b.first_day <= ${target}::date - ${YEAR_SPAN_DAYS}::int
      and r.kind in ('stock', 'adr', 'fund') and not r.in_scan and u.symbol <> all(${[...skip]}::text[])`.catch(() => [{ n: 0 }]);
  return Number(r?.n ?? 0);
}

// ------------------------------------------------------------------ S2: Marketstack's stored history (no request)

export const MS_FILL_KEY = "universe-ms-fill";
/** Listings a call fills (each reads one stored 15-year pack, about 150 kB compressed). */
export const MS_FILL_BATCH = 40;
/** A finished lap is begun again after this many days (volumes stored since are filled then). */
export const MS_FILL_RELAP_DAYS = 30;
export type MsFillState = { after: string; lapStartedAt: string | null; lapDoneAt: string | null; seen: number; volumes: number; closes: number; packs: number; skipped: Record<string, number>; note: string | null };
const newFill = (): MsFillState => ({ after: "", lapStartedAt: null, lapDoneAt: null, seen: 0, volumes: 0, closes: 0, packs: 0, skipped: {}, note: null });

/**
 * One bounded slice: the next listings (in symbol order) that hold both a universe_bars pack and a Marketstack history
 * pack; each pack takes Marketstack's volumes on its own days and, when it holds under 210 closes, Marketstack's older
 * closes (screener-scan.ts marketstackFill). Only while Marketstack's closes pass their accuracy check (`shown`).
 */
export async function fillFromMarketstack(sql: Sql, opts: { until: number; shown: boolean; now?: () => number }): Promise<string> {
  const now = opts.now ?? Date.now;
  if (!opts.shown) return "";
  const s: MsFillState = { ...newFill(), ...((await kvGet<Partial<MsFillState>>(sql, MS_FILL_KEY)) ?? {}) };
  if (s.lapDoneAt && !s.after && now() - Date.parse(s.lapDoneAt) < MS_FILL_RELAP_DAYS * 86_400_000) return "";
  if (!s.after) Object.assign(s, { ...newFill(), lapStartedAt: new Date(now()).toISOString() });
  let filled = 0;
  let vols = 0;
  let closes = 0;
  while (opts.until - now() > 3_000) {
    const list = await sql<{ symbol: string; ms: string; body: Uint8Array }>`
      select b.symbol, m.symbol as ms, m.body from universe_bars b join marketstack_bars m on m.symbol = replace(b.symbol, '-', '.')
      where b.symbol > ${s.after} and m.last_day >= b.first_day order by b.symbol limit ${MS_FILL_BATCH}`;
    if (!list.length) {
      s.after = "";
      s.lapDoneAt = new Date(now()).toISOString();
      break;
    }
    const packs = await readPacks(sql, list.map((r) => String(r.symbol)));
    // The daily rows read after each session (marketstack_eod) carry on past the history pack's last day.
    const eod = new Map<string, Array<{ day: string; close: number; volume: number | null; splitFactor: number }>>();
    for (const e of await sql<{ symbol: string; day: string; close: number; volume: number | null; sf: number }>`
      select symbol, day::text as day, close, volume, split_factor as sf from marketstack_eod where symbol = any(${list.map((r) => String(r.ms))}::text[]) and day > current_date - 800`.catch(() => [])) {
      const k = String(e.symbol);
      if (!eod.has(k)) eod.set(k, []);
      eod.get(k)!.push({ day: String(e.day).slice(0, 10), close: Number(e.close), volume: e.volume == null ? null : Number(e.volume), splitFactor: Number(e.sf) || 1 });
    }
    const out: Array<{ symbol: string; pack: import("./screener-every.ts").Pack; longRead: string | null; reseed: boolean }> = [];
    for (const r of list) {
      s.seen++;
      const have = packs.get(String(r.symbol));
      if (!have) continue;
      let rows: ReturnType<typeof msAdjusted>;
      try {
        const p = JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] };
        const byDay = new Map(p.d.map((d, i) => [d, { day: d, close: p.c[i], volume: p.vol?.[i] ?? null, splitFactor: p.sf?.[i] ?? 1 }]));
        for (const e of eod.get(String(r.ms)) ?? []) byDay.set(e.day, e);
        rows = msAdjusted([...byDay.values()]);
      } catch {
        s.skipped.unreadable = (s.skipped.unreadable ?? 0) + 1;
        continue;
      }
      const m = marketstackFill(have.pack, rows);
      if (m.why) {
        const k = m.why.startsWith("only") ? "few shared days" : m.why;
        s.skipped[k] = (s.skipped[k] ?? 0) + 1;
        continue;
      }
      if (!m.volumes && !m.closes) continue;
      out.push({ symbol: String(r.symbol), pack: m.pack, longRead: have.longRead, reseed: have.reseed });
      vols += m.volumes;
      closes += m.closes;
    }
    filled += await writePacks(sql, out);
    s.after = String(list[list.length - 1].symbol);
  }
  s.packs += filled;
  s.volumes += vols;
  s.closes += closes;
  s.note = null;
  await kvPut(sql, MS_FILL_KEY, s);
  return filled || s.lapDoneAt === new Date(now()).toISOString() ? `; Marketstack's stored history: ${filled.toLocaleString("en-US")} packs took ${vols.toLocaleString("en-US")} volumes and ${closes.toLocaleString("en-US")} older closes${s.after ? "" : " (lap done)"}` : "";
}

export async function readMsFill(sql: Sql): Promise<MsFillState | null> {
  return kvGet<MsFillState>(sql, MS_FILL_KEY);
}

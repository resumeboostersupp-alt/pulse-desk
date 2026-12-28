// buys10: the one dry read of register 2026-12-28-buys8-fails-file-prices-dry. OFF until switched on
// (/api/jobs?mode=buys10-fails-trial-on); then /api/jobs?mode=buys10-fails-trial reads ONE file through the site's one SEC
// helper, holding the filings reader's lease so no two SEC reads run together, inside the database window, under the shared
// pause. Counts only are kept (kv below); the file is dropped. Once counted it never asks again. A refusal (403, 429)
// pauses every SEC reader for a day, as everywhere, and stops this trial for good.
import type { Sql } from "../db.ts";
import { FTD_URL, parseFtd } from "../history/digest.ts";
import * as T from "./fails-trial.ts";

export const TRIAL_KEY = "buys10-fails-trial";
/** A file that is not there yet is asked for again after three days, and not a third time. */
const AGAIN_MS = 3 * 86_400_000, TRIES = 2, MAX_ZIP = 40 * 1024 * 1024, PACK_SAMPLE = 5, CHUNK = 200;
type State = { stopped?: string; tries?: number; askedAt?: number; counts?: T.TrialCounts; at?: string };
type Deps = { now?: number; force?: boolean; download?: (url: string) => Promise<{ status: number; bytes: Uint8Array | null }>; pace?: () => Promise<void> };
export type TrialAnswer = { ok: true; asked: boolean; why: string; counts?: T.TrialCounts };

const asJson = <X,>(v: unknown): X => (typeof v === "string" ? (JSON.parse(v) as X) : (v as X));
const day10 = (v: unknown) => String(v).slice(0, 10);

async function defaultDownload(url: string): Promise<{ status: number; bytes: Uint8Array | null }> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const seen: { status?: number } = {};
  const res = await secRequest(url, fetch, 30_000, "application/zip, */*;q=0.5", seen);
  if (!res) return { status: seen.status ?? 0, bytes: null };
  if (Number(res.headers.get("content-length") ?? 0) > MAX_ZIP) {
    await res.body?.cancel().catch(() => undefined);
    return { status: 413, bytes: null };
  }
  return { status: 200, bytes: new Uint8Array(await res.arrayBuffer()) };
}

/** Listed stocks and ADRs with their stored closes around the half month: every scan stock, and one in PACK_SAMPLE of the others. */
async function listedCloses(sql: Sql, from: string, to: string): Promise<T.Listed[]> {
  const out = new Map<string, { closes: Map<string, number>; dv: number[] }>();
  const put = (s: string, d: string, c: number, v: number | null) => {
    const x = out.get(s) ?? out.set(s, { closes: new Map(), dv: [] }).get(s)!;
    x.closes.set(d, c);
    if (v != null) x.dv.push(c * v);
  };
  const names = (await sql<{ symbol: string }>`select distinct i.value as symbol from security_ids i join securities s on s.security_id = i.security_id where i.scheme = 'yahoo' and i.valid_to is null and s.active and s.kind in ('s', 'a') order by 1`).map((r) => String(r.symbol));
  for (const r of await sql<{ symbol: string; day: string; c: number; v: number | null }>`select symbol, day::text as day, close as c, volume as v from closes_daily where symbol = any(${names}::text[]) and day between ${from}::date and ${to}::date`) if (Number(r.c) > 0) put(String(r.symbol), day10(r.day), Number(r.c), r.v == null ? null : Number(r.v));
  const rest = names.filter((s) => !out.has(s)).filter((_, i) => i % PACK_SAMPLE === 0);
  const { readPacks } = await import("../screener-every.server.ts");
  for (let i = 0; i < rest.length; i += CHUNK)
    for (const [s, { pack }] of await readPacks(sql, rest.slice(i, i + CHUNK))) pack.d.forEach((d, j) => { if (d >= from && d <= to && pack.c[j] > 0) put(s, d, pack.c[j], pack.v[j] ?? null); });
  return [...out].map(([symbol, x]) => { const v = x.dv.sort((a, b) => a - b); return { symbol, closes: x.closes, dollarVol: v.length ? v[v.length >> 1] : null }; });
}

/** The file's names by row, in parseFtd's order of kept rows (it drops the DESCRIPTION column). */
function namesOf(text: string): Map<string, string> {
  const lines = text.split(/\r?\n/), head = (lines[0] ?? "").toUpperCase().split("|").map((s) => s.trim());
  const c = head.indexOf("CUSIP"), n = head.indexOf("DESCRIPTION"), out = new Map<string, string>();
  if (c >= 0 && n >= 0) for (const l of lines.slice(1)) { const f = l.split("|"); if (f[c]) out.set(f[c].trim(), (f[n] ?? "").trim()); }
  return out;
}

export async function runFailsTrial(sql: Sql, deps: Deps = {}): Promise<TrialAnswer> {
  const now = deps.now ?? Date.now(), no = (why: string): TrialAnswer => ({ ok: true, asked: false, why });
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${TRIAL_KEY}`;
  const state: State = kept ? asJson<State>(kept.value) : {};
  if (state.counts) return { ...no("already read once; nothing is asked again"), counts: state.counts };
  if (state.stopped) return no(`stopped for good: ${state.stopped}`);
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "fails-trial"))) return no(`${OFF_WORDS} (/api/jobs?mode=buys10-fails-trial-on)`);
  const R = await import("../filings/reader.server.ts");
  const shut = await R.gate(sql, now, { force: deps.force });
  if (shut) return no(shut);
  if ((state.tries ?? 0) >= TRIES) return no(`the file was not there on ${TRIES} tries; not asked again`);
  if (state.askedAt && now - state.askedAt < AGAIN_MS) return no("the file was not there; asked again three days after the last try");
  const half = T.newestHalf(new Date(now).toISOString().slice(0, 10));
  // The read answers nothing about companies that left unless some left in it, so it is not spent before then.
  const gone = (await sql<{ symbol: string; name: string; left_on: string; last_day: string | null; last_close: number | null }>`
    select symbol, name, left_on::text as left_on, last_day::text as last_day, last_close from stopped_listings where kind in ('s', 'a') and back_on is null and left_on <= ${half.to}::date`)
    .map((r) => ({ symbol: String(r.symbol), name: String(r.name), leftOn: day10(r.left_on), lastDay: r.last_day == null ? null : day10(r.last_day), lastClose: r.last_close == null ? null : Number(r.last_close) }));
  if (!gone.some((g) => g.leftOn >= half.from && g.lastDay)) return no(`waits: no company kept in stopped_listings left in ${half.from} to ${half.to} yet`);
  if (!(await R.takeLease(sql, now))) return no("another filings read is running");
  const save = (s: State) => sql`insert into kv (key, value, at) values (${TRIAL_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  try {
    await (deps.pace ?? (() => new Promise<void>((r) => setTimeout(r, R.PACE_MS))))();
    let got: { status: number; bytes: Uint8Array | null };
    const tried: State = { tries: (state.tries ?? 0) + 1, askedAt: now };
    try {
      got = await (deps.download ?? defaultDownload)(FTD_URL(half.name));
    } catch (e) {
      const { SecRefused } = await import("../outside/sec-facts.ts");
      if (e instanceof SecRefused) {
        const { noteSecRefusal } = await import("../company-fundamentals.server.ts");
        await noteSecRefusal(sql, now, e.status);
        await save({ ...tried, stopped: `the SEC refused (${e.status}) on ${new Date(now).toISOString().slice(0, 10)}` });
        return { ok: true, asked: true, why: `the SEC refused (${e.status}): this trial is stopped for good and every SEC reader pauses for a day` };
      }
      await save(tried);
      return { ok: true, asked: true, why: `${half.name} did not answer` };
    }
    if (!got.bytes) { await save(tried); return { ok: true, asked: true, why: `${half.name} not read (${got.status || "no answer"})` }; }
    const { unzipFirst } = await import("../outside/zip-first.ts");
    const text = got.bytes.length <= MAX_ZIP ? unzipFirst(got.bytes, "latin1") : null;
    const parsed = text ? parseFtd(text) : null;
    if (!text || !parsed?.rows.length) { await save({ ...tried, stopped: `${half.name} is not in the described layout` }); return { ok: true, asked: true, why: `${half.name} is not in the described layout; stopped for a look` }; }
    const names = namesOf(text);
    let from = half.from;
    const { previousSession } = await import("../nyse-calendar.ts");
    from = previousSession(from);
    const counts = T.trialCounts(half, parsed.rows.map((r) => ({ ...r, name: names.get(r.cusip) })), await listedCloses(sql, from, half.to), gone);
    await save({ ...tried, counts, at: new Date(now).toISOString() });
    return { ok: true, asked: true, why: `${half.name} read once and counted (${parsed.skipped} lines unreadable); the file is not kept`, counts };
  } finally {
    await R.dropLease(sql);
  }
}

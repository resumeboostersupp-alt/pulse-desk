// src21-d (2026-12-28): the side-by-side count of compare.ts, from the site's own store. No outside host is asked and no
// Marketstack unit is spent. OFF until mode=src21-compare-on.
//
//   /api/jobs?mode=src21-compare&dry=1     works it out and prints it; stores nothing
//   /api/jobs?mode=src21-compare           the last kept result and one line a night
//   /api/jobs?mode=src21-compare-on|-off   lets the nightly reconciliation keep a result (kv "src21-compare:v1"), or stops it
import type { Sql } from "../db.ts";
import { lastClosedSession, previousSession } from "../nyse-calendar.ts";
import { WINDOW_SESSIONS, compareCloses, type Compare, type MsRow, type YahooRow } from "./compare.ts";

export const COMPARE_KEY = "src21-compare:v1";
export const COMPARE_MODE_KEY = "src21-compare-mode";
/** Nights kept as one line each: about a year of sessions. */
export const NIGHTS = 260;

/** Counts of coins, currencies and futures the nightly reconciliation already compares with a second source. */
type Other = { kind: string; compared: number; apart: number };
const OTHER_KINDS = ["coin-close-second-source", "fx-second-source", "futures-second-source", "dividend-amount"];
type Night = { day: string; at: string; yahoo: number; both: number; closesOver1: number; closePairs: number; returnsOver1: number; returnPairs: number; opposite: number };
type Kept = { at: string; report: Compare; other: Other[]; nights: Night[] };

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const v = row?.value;
  return v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T);
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export const compareIsOn = async (sql: Sql): Promise<boolean> => (await kv<{ on?: unknown }>(sql, COMPARE_MODE_KEY))?.on === true;
export async function setCompare(sql: Sql, on: boolean, now: number = Date.now()) {
  await put(sql, COMPARE_MODE_KEY, { on, at: new Date(now).toISOString() });
  return { ok: true, on, key: COMPARE_MODE_KEY };
}

/** The finished sessions compared, oldest first. Six hours after the close: both stores have had their nightly read. */
export function compareDays(now: number, n: number = WINDOW_SESSIONS): string[] {
  const out = [lastClosedSession(now, 360)];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
}

export async function compareRead(sql: Sql, now: number = Date.now()): Promise<{ report: Compare; other: Other[] }> {
  const days = compareDays(now);
  const [from, to] = [days[0], days[days.length - 1]];
  const yahoo = await sql<YahooRow>`select symbol, day::text as day, (close * adj_factor)::float8 as close from closes_daily where day between ${from}::date and ${to}::date`;
  // Only the Yahoo store's own stocks: Marketstack also keeps thousands of listings no page grades.
  const ms = await sql<MsRow>`
    select e.symbol, e.day::text as day, e.close::float8 as close, e.split_factor::float8 as "splitFactor" from marketstack_eod e
    where e.day between ${from}::date and ${to}::date
      and replace(replace(e.symbol, '.', '-'), '/', '-') in (select distinct symbol from closes_daily where day between ${from}::date and ${to}::date)`;
  const kinds = (await kv<{ kinds?: Other[] }>(sql, "reconcile:v1"))?.kinds ?? [];
  const other = kinds.filter((k) => OTHER_KINDS.includes(k.kind)).map((k) => ({ kind: k.kind, compared: k.compared, apart: k.apart }));
  return { report: compareCloses(yahoo, ms, days), other };
}

export async function compareDry(sql: Sql, now: number = Date.now()) {
  const got = await compareRead(sql, now);
  return { ok: got.report.closes.pairs > 0, stored: "nothing (dry read)", at: new Date(now).toISOString(), ...got };
}
export async function compareKept(sql: Sql) {
  return { ok: true, on: await compareIsOn(sql), kept: await kv<Kept>(sql, COMPARE_KEY) };
}

const over1 = (buckets: readonly number[]) => buckets[3] + buckets[4];
/** Called by the nightly reconciliation. Does nothing while off. */
export async function keepCompare(sql: Sql, now: number = Date.now()): Promise<boolean> {
  if (!(await compareIsOn(sql))) return false;
  const { report, other } = await compareRead(sql, now);
  const last = report.sessions[report.sessions.length - 1];
  const at = new Date(now).toISOString();
  const night: Night = { day: last.day, at, yahoo: last.yahoo, both: last.both, closesOver1: over1(report.closes.buckets), closePairs: report.closes.pairs, returnsOver1: over1(report.returns.buckets), returnPairs: report.returns.pairs, opposite: report.returns.opposite };
  const before = (await kv<Kept>(sql, COMPARE_KEY))?.nights ?? [];
  await put(sql, COMPARE_KEY, { at, report, other, nights: [...before.filter((n) => n.day !== night.day), night].slice(-NIGHTS) } satisfies Kept);
  return true;
}

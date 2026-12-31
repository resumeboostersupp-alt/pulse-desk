// kpm175 (register 2026-12-31-kpm175-our-own-checks-ask-less): the switch, OFF until switched on, and the counts by who asked Kalshi.
// Counts only: hours, callers' names and numbers. No visitor, no market, no price.
import type { Sql } from "../db.ts";
import { REFUSAL_LOG_KEY, type LoggedRefusal } from "../exchange-queue.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { askerOf, type Asker } from "./check.ts";

export const OWN_CHECK_SWITCH = "kpm175-own-checks-switch";
const HOST = "api.elections.kalshi.com";
export const ownChecksOn = async (sql: Sql): Promise<boolean> => (await readSwitch(sql, OWN_CHECK_SWITCH)).on;
export const setOwnChecks = async (sql: Sql, on: boolean) => ({ ok: true, ...(await setSwitch(sql, OWN_CHECK_SWITCH, on)) });

type Count = { requests: number; refusals: number };
type Day = { day: string; whole: boolean } & Record<Asker, Count>;
const none = (): Count => ({ requests: 0, refusals: 0 });
const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };

/**
 * Requests to Kalshi and refusals by who asked, for the last nine UTC days, and every caller of the last 24 hours. Requests come from the
 * hourly tally, a floor (a server that ends early loses its counts); refusals from the log, which writes each one at once.
 * `callersDay` has the health answer's shape, so scripts/fn-names.mjs --health <file> --all names the page functions.
 */
export async function whoAsks(sql: Sql, now = Date.now()) {
  const from = new Date(Math.floor(now / 86_400_000) * 86_400_000 - 8 * 86_400_000).toISOString(), today = new Date(now).toISOString().slice(0, 10);
  const rows = (await sql.query(`select to_char(hour at time zone 'utc', 'YYYY-MM-DD') as day, caller, sum(requests)::int as n from api_tally_callers where host = $1 and hour >= $2::timestamptz group by 1, 2`, [HOST, from])) as Array<{ day: string; caller: string; n: number }>;
  const last = (await sql.query(`select caller, sum(requests)::int as requests, sum(refusals)::int as refusals from api_tally_callers where host = $1 and hour >= $2::timestamptz group by caller order by 2 desc, 1`, [HOST, new Date(now - 86_400_000).toISOString()])) as Array<{ caller: string } & Count>;
  const [first] = (await sql.query(`select min(hour) as at from api_tally_callers where host = $1 and caller like 'page% check'`, [HOST])) as Array<{ at: unknown }>;
  const [log] = (await sql.query(`select value from kv where key = $1`, [REFUSAL_LOG_KEY])) as Array<{ value: unknown }>, kept = parsed(log?.value);
  const days = new Map<string, Day>();
  const dayOf = (day: string): Day => days.get(day) ?? (days.set(day, { day, whole: day !== today, check: none(), visitor: none(), job: none(), "not known": none() }), days.get(day)!);
  for (const r of rows) dayOf(r.day)[askerOf(r.caller)].requests += Number(r.n);
  const refusals = (Array.isArray(kept) ? (kept as LoggedRefusal[]) : []).filter((x) => x?.host === HOST && String(x.at) >= from);
  for (const x of refusals) dayOf(x.at.slice(0, 10))[askerOf(String(x.route ?? ""))].refusals += 1;
  return {
    ok: true,
    at: new Date(now).toISOString(),
    switch: await readSwitch(sql, OWN_CHECK_SWITCH),
    checksToldApartSince: first?.at == null ? null : new Date(first.at as string).toISOString(),
    days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
    network: { hosts: [{ host: HOST, callersDay: last.map((r) => ({ caller: r.caller, requests: Number(r.requests), refusals: Number(r.refusals) })) }] },
    note: "Before checksToldApartSince our own live check is counted among the visitors. How many live checks ran is on GitHub (live-check.yml), not here.",
  };
}

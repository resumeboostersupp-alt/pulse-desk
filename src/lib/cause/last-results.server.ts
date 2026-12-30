// cause9: how far a stock moved on its last results days, by the study's own rule (stateAt in state.ts): the session each
// results filing first reached, close to close against SPY, the last two to four within 260 sessions. Store reads only.
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { reactionSession } from "../history/digest.ts";
import { sessionNumber, windowDoubt } from "../rise/bars.ts";
import type { Closes } from "../rise/in-falls.ts";
import type { LastResults } from "./state-words.ts";
import { STATE } from "./state.ts";

/** Sessions of the results papers (8-K, item 2.02) of the last two years or so, oldest first. */
export async function resultsSessions(sql: Sql, symbol: string, last: string): Promise<string[]> {
  const rows = await sql.query<{ items: string | null; filed: string; ms: number | null }>(`select f.items, f.filed::text as filed, (extract(epoch from ${trueAcceptedSql("f")}) * 1000)::float8 as ms from sec_filings f where f.form = '8-K' and f.filed between $2::date - 400 and $2::date and f.cik in (select s.cik from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and upper(i.value) = any($1::text[]))`, [[symbol, symbol.replace(/\./g, "-")], last]);
  return [...new Set(rows.filter((r) => (r.items ?? "").split(/[,\s]+/).includes("2.02")).map((r) => (r.ms == null ? r.filed.slice(0, 10) : reactionSession(Number(r.ms)))))].sort();
}
/** Null when fewer than two can be read. */
export function movedOn(days: readonly string[], x: Closes, spy: Closes): LastResults | null {
  const end = x.d[x.d.length - 1], at = new Map(x.d.map((d, t) => [d, t])), spyAt = new Map(spy.d.map((d, t) => [d, t])), m: number[] = [];
  for (const day of [...days].reverse()) {
    if (m.length === STATE.results) break;
    if (day > end) continue;
    if (sessionNumber(end) - sessionNumber(day) > STATE.resultsAge) break;
    const t = at.get(day) ?? 0, before = x.d[t - 1], j = spyAt.get(day), k = before === undefined ? undefined : spyAt.get(before);
    if (!t || j === undefined || k === undefined || sessionNumber(day) - sessionNumber(before) !== 1 || windowDoubt(x, before, day)) continue;
    const g = x.c[t] / x.c[t - 1] / (spy.c[j] / spy.c[k]) - 1;
    if (Number.isFinite(g)) m.push(Math.abs(g));
  }
  return m.length >= STATE.resultsLeast ? { days: m.length, average: m.reduce((p, q) => p + q, 0) / m.length } : null;
}
export const lastResults = async (sql: Sql, symbol: string, x: Closes, spy: Closes): Promise<LastResults | null> => movedOn(await resultsSessions(sql, symbol, x.d[x.d.length - 1]), x, spy);

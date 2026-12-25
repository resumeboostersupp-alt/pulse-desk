// audit23 (G2, register 2026-12-25-audit23-settlement-cross-check): the grader's side of settle-check.ts. The grader
// (bets.server.ts gradeBets) asks recheckPicks for stored results to put in its last requests' free places and calls
// keepSettleCheck once a run. The read-only route is settle-read.server.ts. Nothing here writes a result.
import type { Sql } from "../db.ts";
import { SETTLE_CHECK_KEY, isTally, mergeTally, type RunFindings, type SettleTally, type Stored } from "./settle-check.ts";

/**
 * Stored results to ask again in `n` free places of one exchange's last request: results written a day earlier (the
 * same half hour of the day before, so each run asks a different slice and every slice is a day old), those a written
 * BUY verdict names first, then at random. Ceiling voids are left out: the grader asks those again itself.
 */
export async function recheckPicks(sql: Sql, venue: "kalshi" | "polymarket", n: number): Promise<Stored[]> {
  if (!(n > 0)) return [];
  const rows = (await sql.query(
    `select r.venue, r.id, r.yes, r.reason from bet_results r
      where r.venue = $1 and r.checked_at > now() - interval '1 day 30 minutes' and r.checked_at <= now() - interval '1 day'
        and not (r.yes is null and r.reason = 'ceiling')
      order by exists (select 1 from bet_verdicts v where v.venue = r.venue and v.id = r.id) desc, random()
      limit $2`,
    [venue, Math.min(60, Math.floor(n))],
  ).catch(() => [])) as Array<{ venue: string; id: string; yes: boolean | null; reason: string | null }>;
  return rows.map((r) => ({ venue: String(r.venue), id: String(r.id), yes: r.yes == null ? null : r.yes === true, reason: r.reason == null ? null : String(r.reason) }));
}

export const readSettleTally = async (sql: Sql): Promise<SettleTally | null> => {
  const [row] = (await sql.query(`select value from kv where key = $1`, [SETTLE_CHECK_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  let v = row?.value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  return isTally(v) ? v : null;
};

/** Adds one grading run's findings to the kept tally (one kv row a run). Never throws: the check must not fail a grade. */
export async function keepSettleCheck(sql: Sql, f: RunFindings): Promise<void> {
  try {
    const next = mergeTally(await readSettleTally(sql), f);
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [SETTLE_CHECK_KEY, JSON.stringify(next)]);
  } catch {
    // The tally is a check; a failed write loses one run's counts and nothing else.
  }
}


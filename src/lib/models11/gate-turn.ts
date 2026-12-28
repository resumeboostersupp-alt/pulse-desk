// models11 (prediction models round 11 of 50, 2026-12-28): the props gate freezer's idle turns. The step takes one turn
// every six hours (kv props-gate-turn, claimed in ledger.server.ts before Kalshi is asked). In the turns to 2026-12-27
// 17:39Z since the freeze, 3 of 6 met Kalshi's cool-off at their first request, read nothing, and still cost six hours.
// Such a turn is now given back: the marker is set so the step is due again GATE_RETRY later, twice the usual 15-minute
// cool-off. A turn that read any candle stays spent. What a unit is, its quote and its rules are untouched. Pure SQL; no
// outside request.
//
// IMPORTS: a type-only Sql, so the node test runs this file.
import type { Sql } from "../db.ts";

export const GATE_RETRY = "30 minutes";

/** Sets the marker so the next claim succeeds GATE_RETRY from now. False when there is no marker or the store failed. */
export async function giveTurnBack(sql: Sql): Promise<boolean> {
  try {
    return (await sql.query(`update kv set at = now() - interval '6 hours' + interval '${GATE_RETRY}' where key = 'props-gate-turn' returning key`)).length > 0;
  } catch {
    return false;
  }
}

/** The freezer's note when Kalshi asked it to wait (`partial` is kalshi-grade-pace.ts partialNote("props-gate", 0, reason)). */
export function gateWaitNote(partial: string, units: number, candles: number, back: boolean): string {
  const said = partial.replace(/^props-gate graded 0; /, "");
  if (candles > 0) return `props-gate ${units} units frozen, ${candles} candles read; ${said}`;
  return `props-gate ${said}${back ? ` (nothing read; its turn comes again in ${GATE_RETRY})` : ""}`;
}

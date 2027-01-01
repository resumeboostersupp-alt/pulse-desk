/**
 * Swing round 2, the second forward record (register 2026-12-12-sw2-ensemble-forward-v2; model audit 2026-12-12).
 *
 * The weakness it answers: the first record's universe rule is "a positive ATR", so a stock pinned near a takeover
 * price qualifies, and the model counts "a quiet stock" in its favour. On 2026-12-11 the seven highest-ranked stocks
 * and 9 of the top 20 had an ATR under 1% of their price; for those the 3-ATR target is so close that, after the
 * registered 0.5% round trip, reaching it pays less than reaching the stop loses.
 *
 * This record changes nothing that was registered. It re-reads the SAME written sessions (every read stock's chance,
 * close and ATR are already in each session's record, in the model's rank order) and asks the first record's own
 * question of a narrower list: the 20 highest-ranked stocks whose ATR is at least 1% of the close. The first record,
 * its list and its verdict stay as they are; the list on screen changes only if this record passes.
 */
import { R2 } from "./swing2.ts";
import { NARROW_ATR_PCT } from "./swing2-lines.ts";
import { tally2, type Day2, type Graded2, type Outcome2, type Rec2Row, type Tally2 } from "./swing2-live.ts";

export const ENSEMBLE_FORWARD_V2_ID = "2026-12-12-sw2-ensemble-forward-v2";
/** Forward only: the first session written after the entry was registered (2026-12-12 was a Saturday). */
export const FIRST_RECORD_DAY_V2 = "2026-12-14";

/** Whether a written row clears the floor: ATR at least 1% of the close it was written with. */
export const wideEnough = (row: Rec2Row): boolean => row[3] > 0 && row[4] / row[3] >= NARROW_ATR_PCT;

/**
 * A written session as the second record reads it: rows under the floor are dropped, and the first R2.top of the
 * rest, in the written order (the ensemble's own rank), are the list.
 */
export function reselect(rec: Day2): Day2 {
  const kept = rec.rows.filter(wideEnough);
  return { ...rec, rows: kept.map((r, k): Rec2Row => [r[0], k < R2.top ? 1 : 0, r[2], r[3], r[4], r[5], r[6], r[7]]) };
}

/** The session's graded trades with the list flag of `reselect`; trades of dropped rows are left out. */
export function regrade(rec: Day2, out: Outcome2 | null): Outcome2 | null {
  if (!out) return null;
  const flag = new Map(reselect(rec).rows.map((r) => [r[0], r[1]]));
  const trades = out.trades.filter((t) => flag.has(t[0])).map((t): Graded2 => [t[0], flag.get(t[0])!, t[2], t[3], t[4], t[5], t[6]]);
  return { ...out, trades };
}

/** The second record's tally: the first record's own arithmetic and pass rule (tally2) on the reselected sessions. */
export function tally2v2(records: ReadonlyArray<{ rec: Day2; out: Outcome2 | null }>, today: string): Tally2 {
  const mine = records.filter((r) => r.rec.day >= FIRST_RECORD_DAY_V2);
  return tally2(mine.map(({ rec, out }) => ({ rec: reselect(rec), out: regrade(rec, out) })), today);
}

/** How many of a written session's first-record top 20 fall under the floor. */
export const droppedFromTop = (rec: Day2): number => rec.rows.filter((r) => r[1] === 1 && !wideEnough(r)).length;

const sp = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`);

/** The second record's line under the first record's, in the Swing tab's record fold. Never a call: a running count until judged. */
export function v2Line(t: Tally2 | null | undefined): string {
  const what = "Second record, the same written lists without narrow-range stocks (ATR under 1% of the price; the next-ranked stocks move up)";
  if (!t || !t.sessions) return `${what}: counts sessions from ${FIRST_RECORD_DAY_V2}; none written yet. Same pass rule as the first record; the table changes only if it passes.`;
  const graded = t.picks ? `: ${sp(t.meanNet)} a trade after costs, ${sp(t.vsSpy.mean)} against SPY${t.vsSpy.t == null ? "" : ` (t ${t.vsSpy.t.toFixed(1).replace("-", "−")})`}` : "";
  const verdict = t.verdict === "passed" ? "Passed its forward test." : t.verdict === "no edge" ? "No edge: did not pass." : t.verdict === "too few to tell" ? "Too few sessions to tell." : "Running; judged at 60 graded sessions.";
  return `${what}: ${t.sessions} session${t.sessions === 1 ? "" : "s"} since ${t.firstDay}, ${t.gradedSessions} graded${graded}. ${verdict}`;
}

/** audit38: the line under a second record that passed: whether the list also beat stocks of its own swing size (register 2026-12-14-m9-sw2-ensemble-vol-companion). Nothing to say before. */
export const COMPANION_ID = "2026-12-14-m9-sw2-ensemble-vol-companion";
export function companionLine(t: Tally2 | null | undefined, verdict: string | null | undefined): string | null {
  if (t?.verdict !== "passed") return null;
  if (verdict === "passes") return "The list also beat other stocks with the same swing size (ATR as a share of the price).";
  if (verdict === "does not pass") return "The list beat SPY and the other stocks, but not stocks of the same swing size: mostly a bigger-swings result.";
  return "Whether the list also beat stocks of the same swing size is still to be read.";
}

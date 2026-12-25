// sig11 (G2, brief item 5: "prepare the first Best buys grade read (12-31 13:03Z): what the card will show with 1 session
// graded, the base rate, 'too few to tell'"). Pure; read-only. Printed by /api/jobs?mode=sig4-best-first-grade under
// `firstRead` (sig4/best-first-grade.server.ts), so no route file changes.
//
// For a recorded Best buys session whose 5-session close is stored:
//   top       the grade as the grader writes it (screener-best.ts gradeBest: own closes, minus SPY, minus the round trip)
//   placebo   the registered placebo (as many names as the top, drawn by hash from the session's tradable pool)
//   baseRate  descriptive, never judged: of every labelled name in the session's tradable pool (the BUYs the top 10 was
//             picked from), the share that beat SPY after the same costs, and their mean. It says what "6 of 10 beat
//             SPY" is worth on that session: the share a name picked at random from the same BUYs had.
//   card      what the Record tab's card and the Best buys line say with the graded sessions as they stand: under
//             RECORD_SHOW_MIN (10) graded sessions a cell's figures read "too few graded yet"; the 20-session cell is the
//             only one judged, once, on BEST_JUDGE_ON (2027-06-30) or at 60 graded 20-session sessions, and under
//             BEST_MIN_SESSIONS (40) its verdict is "too few to tell". Nothing here judges or writes.
import { BEST_JUDGE_AT, BEST_JUDGE_ON, BEST_MIN_SESSIONS, RECORD_SHOW_MIN, gradeBest, type BestDetail, type BestHorizon, type BestOutcome } from "../screener-best.ts";
import { oppCost } from "../screener-opps.ts";

type Closes = ReadonlyMap<string, [number | null, number | null]>;
const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

/** Every labelled pool name's excess over SPY after costs: the session's base rate. */
export function poolBaseRate(d: BestDetail, closes: Closes, spy: [number | null, number | null]) {
  if (!(Number(spy[0]) > 0) || !(Number(spy[1]) > 0)) return null;
  const s = spy[1]! / spy[0]! - 1;
  const xs: number[] = [];
  for (const [sym, c0] of d.pool) {
    const c = closes.get(sym);
    if (!c || !(Number(c[0]) > 0) || !(Number(c[1]) > 0)) continue;
    xs.push(c[1]! / c[0]! - 1 - s - oppCost(c0));
  }
  return { pool: d.pool.length, labelled: xs.length, beat: xs.length ? r6(xs.filter((x) => x > 0).length / xs.length) : null, mean: xs.length ? r6(xs.reduce((a, x) => a + x, 0) / xs.length) : null };
}

/** The card's words for one horizon with `sessions` graded, as the Record tab's table shows them. */
export const cellWords = (h: BestHorizon, sessions: number): string =>
  sessions < RECORD_SHOW_MIN
    ? `${h} sessions: ${sessions} graded, too few graded yet (figures from ${RECORD_SHOW_MIN} graded sessions)`
    : `${h} sessions: ${sessions} graded, figures shown`;

/** The judged cell's state on `today` with `graded20` sessions graded at 20 (screener-best.ts bestIsDue, judgeBest). */
export function judgedWords(today: string, graded20: number): string {
  const due = today >= BEST_JUDGE_ON || graded20 >= BEST_JUDGE_AT;
  if (!due) return `not judged yet: the 20-session cell is judged once, on ${BEST_JUDGE_ON} or at ${BEST_JUDGE_AT} graded sessions (${graded20} now); under ${BEST_MIN_SESSIONS} graded sessions it reads "too few to tell"`;
  return graded20 < BEST_MIN_SESSIONS ? `due: "too few to tell" (${graded20} of ${BEST_MIN_SESSIONS} graded sessions)` : "due: judged on its figures";
}

export type FirstRead = {
  day: string; horizonDay: string; state: "graded" | "would grade" | "no SPY close";
  top: { n: number; hits: number; mean: number | null; meanBeforeCosts: number | null; unlabelled: number } | null;
  placebo: { n: number; mean: number | null } | null;
  baseRate: ReturnType<typeof poolBaseRate>;
};

/** One session at 5 sessions: the stored grade when written, else the grade the grader would write now. */
export function firstReadOf(d: BestDetail, horizonDay: string, closes: Closes, spy: [number | null, number | null], graded: BestOutcome | null): FirstRead {
  const out = graded ?? gradeBest(d, 5, horizonDay, closes, spy);
  return {
    day: d.day, horizonDay, state: graded ? "graded" : out ? "would grade" : "no SPY close",
    top: out ? { n: out.top.n, hits: out.top.hits, mean: r6(out.top.mean), meanBeforeCosts: r6(out.top.meanBeforeCosts), unlabelled: out.unlabelled } : null,
    placebo: out ? { n: out.placebo.n, mean: r6(out.placebo.mean) } : null,
    baseRate: poolBaseRate(d, closes, spy),
  };
}

/** The card as it will read: each horizon's words and the judged cell's state. */
export function cardRead(sessions: Partial<Record<BestHorizon, number>>, today: string) {
  return {
    rows: ([5, 20, 60] as BestHorizon[]).map((h) => cellWords(h, sessions[h] ?? 0)),
    bestBuysLine: (sessions[20] ?? 0) < RECORD_SHOW_MIN ? `${sessions[20] ?? 0} graded at 20 sessions, too few graded yet.` : `${sessions[20]} graded at 20 sessions, figures shown.`,
    judged: judgedWords(today, sessions[20] ?? 0),
  };
}

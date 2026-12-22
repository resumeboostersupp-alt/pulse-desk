// bets12: how the props graders ask Kalshi for settlements (props-agree.server.ts, props-book-line.server.ts).
//
// Cause found 2026-12-22: the props-agree grader asked Kalshi about every open unit on every collector run (about 3 s,
// graded 0 each time), after the crowd grader's 24 s of Kalshi asks. At 14:39Z Kalshi answered 429, the grader caught it
// as "props agree grading failed: Kalshi 429", and /api/health called it a step that failed for a new reason (four
// times in seven days; props-book's grader once, "cooling off after a refusal"). Two changes, one rule for both:
//  1. a unit asked within the last hour is not asked again (the crowd grader's rule, ledger.server.ts M5), so each run
//     asks only what is due;
//  2. Kalshi's own wait signals (429, the cooling-off pause after one, a full queue) end the run's asking and say
//     "partial ... the rest wait for the next run": a step cut short (degraded), not a new failure. Anything else still
//     reads "failed". A long Kalshi refusal still shows on /api/health through its own check (Kalshi's list age, 120 min).
// Settlements, the 14-day close and every scored figure are unchanged: only when the exchange is asked changes.

/** A unit asked about this recently is not asked again this run. */
export const GRADE_ASK_GAP_MS = 3600_000;

/** Kalshi asking us to wait (odds.functions.ts kalshi: a 429/other refusal status, the guard's pause, a full queue). */
export function kalshiWaitReason(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (/^Kalshi 429\b/.test(text)) return "Kalshi asked us to wait (429)";
  if (/^Kalshi is cooling off/i.test(text)) return "Kalshi is cooling off";
  if (/^Kalshi queue is full/i.test(text)) return "Kalshi's queue was full";
  return null;
}

/** The ISO time before which a unit's last check is old enough to ask again. */
export function askedBefore(now: number): string {
  return new Date(now - GRADE_ASK_GAP_MS).toISOString();
}

/** The grader's note when Kalshi asked it to wait part-way. Reads as a step cut short, never as failed. */
export function partialNote(step: string, graded: number, reason: string): string {
  return `${step} graded ${graded}; partial: ${reason}, the rest wait for the next run`;
}

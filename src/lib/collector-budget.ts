// The collector's time budget and how it reads its own step notes. Pure: ledger.server.ts's runCollector uses these
// (audit 2026-12, C1 and H3), the daily health check (health-daily.ts) reads the same failure words, and
// collector-budget.test.ts pins them down.
//
// C1. A whole nudge (/api/tick) must finish inside TICK_MS (function-limits.ts). The collector's share ends at
// collectorDeadline(): the start of the nudge plus TICK_MS, less what the exchanges' run after it is kept. Before each
// step, planStep() says whether there is still time to start it; a step that would start with less than its floor
// left is skipped and written down as "<step> skipped: out of time". The heavy steps (full-universe downloads,
// exchange grading) get a ceiling of their own, so one slow host cannot spend the whole run.
//
// Order. The grading steps used to run last, so a run cut short never graded. stepOrder() alternates: on one run the
// collecting steps go first, on the next the grading steps do, so each group is first at least every other run.
//
// H3. Most steps catch their own errors and return a note, so a run "finished every step" even when Yahoo was down.
// noteState() reads a step's note: "failed" for a note that says the step did not do its work, "degraded" for one
// that says it stopped early or skipped for want of time or a source, else "ok".
import { TICK_MS } from "./function-limits.ts";

/** Kept back from the nudge for the exchanges' run that follows the collector (refresh, grading and the gap check). */
export const COLLECTOR_BETS_RESERVE_MS = 75_000;
/** No step starts with less than this left; most steps finish well inside it. */
export const STEP_FLOOR_MS = 6_000;

/**
 * The heavy steps: each may use at most `ceilingMs` of the run and does not start with less than `floorMs` left.
 * Ceilings are passed to the step as a deadline where it takes one (collectScreen's batches, the plays download,
 * gradeCrowd's loop); a step that takes none is only kept from starting late.
 */
export const HEAVY_STEPS: Record<string, { floorMs: number; ceilingMs: number }> = {
  scan: { floorMs: 45_000, ceilingMs: 90_000 },
  plays: { floorMs: 40_000, ceilingMs: 70_000 },
  "grade plays": { floorMs: 30_000, ceilingMs: 60_000 },
  spikes: { floorMs: 20_000, ceilingMs: 45_000 },
  "grade crowd": { floorMs: 15_000, ceilingMs: 40_000 },
  options: { floorMs: 15_000, ceilingMs: 40_000 },
  // The wider scan (symbol-master.server.ts): a slice of the listed stocks outside the $1B+ list each run; it starts no
  // round of reads that could pass this ceiling, and the rest waits for the next run.
  "scan wide": { floorMs: 20_000, ceilingMs: 30_000 },
};

/** When the collector's part of a nudge must end. `started` is when the nudge (or the direct call) began. */
export function collectorDeadline(started: number, reserveMs = COLLECTOR_BETS_RESERVE_MS, tickMs = TICK_MS): number {
  return started + Math.max(0, tickMs - Math.max(0, reserveMs));
}

export type StepPlan = { run: true; until: number } | { run: false; note: string };

/** Whether a step may start now, and the deadline it should keep to if it does. */
export function planStep(name: string, now: number, deadline: number): StepPlan {
  const left = deadline - now;
  const heavy = HEAVY_STEPS[name];
  const floor = heavy?.floorMs ?? STEP_FLOOR_MS;
  if (!(left >= floor)) return { run: false, note: `${name} skipped: out of time (${seconds(Math.max(0, left))} left)` };
  return { run: true, until: heavy ? Math.min(deadline, now + heavy.ceilingMs) : deadline };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/** A step's note with the time it took, for the Record tab's run list: "scan stored 2410 of 2488 (41 s)". */
export function timedNote(note: string, ms: number): string {
  return Number.isFinite(ms) && ms >= 0 ? `${note} (${seconds(ms)})` : note;
}

/** Whether a step name is a grading step (it reads outcomes of rows written earlier). */
export const isGradingStep = (name: string) => /^(grade|settle) /.test(name);

/**
 * The steps in the order this run should take them. `runNumber` is any counter that moves by one each run (the
 * quarter-hour of the start works): on even runs the collecting steps go first, on odd runs the grading steps do.
 * Within each group the given order is kept, so a step that depends on an earlier one (spikes after scan) still
 * follows it.
 */
export function stepOrder<T extends string>(steps: readonly T[], runNumber: number): T[] {
  const grading = steps.filter(isGradingStep);
  const collecting = steps.filter((s) => !isGradingStep(s));
  return Math.abs(Math.trunc(runNumber)) % 2 === 1 ? [...grading, ...collecting] : [...collecting, ...grading];
}

/** The quarter-hour number of a time: moves by one every 15 minutes, so consecutive nudges alternate. */
export const quarterHour = (at: number) => Math.floor(at / 900_000);

/** Words in a step note that mean the step did not do its work. */
export const FAILED_NOTE = /\b(failed|refused|stopped|could not|did not load|not loaded|unreadable)\b|\bstored 0 of\b|\bthe volume lookups failed\b/i;
/** Words that mean the step stopped short, or skipped for want of time or a source. */
export const DEGRADED_NOTE = /\b(paused|skipped|out of time|cooling off|gave up|partial|timed out)\b/i;
/** Notes that only say there was nothing to do; never a fault even when they hold a word above. */
const ROUTINE_NOTE = /\b(waits?|wait for|up to date|done (today|for this session)|graded recently|waits its turn|nothing (due|to do))\b/i;

export type NoteState = "ok" | "degraded" | "failed";

export function noteState(note: string): NoteState {
  if (typeof note !== "string" || !note) return "ok";
  // "entries 0" after the close: every market's history failed to load (weekend runs still write the coins).
  if (FAILED_NOTE.test(note) || /^entries 0$/.test(note.trim())) return "failed";
  if (ROUTINE_NOTE.test(note) && !/out of time/i.test(note)) return "ok";
  if (DEGRADED_NOTE.test(note)) return "degraded";
  return "ok";
}

/** A run's state from its step notes and whether any step threw. "failed" beats "degraded" beats "ok". */
export function runState(notes: string[], threw: boolean): NoteState {
  if (threw) return "failed";
  const states = notes.map(noteState);
  return states.includes("failed") ? "failed" : states.includes("degraded") ? "degraded" : "ok";
}

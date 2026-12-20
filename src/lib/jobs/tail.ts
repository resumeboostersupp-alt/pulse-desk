// The collector's tail (jobs1, owner 2026-12-20: "Do however many jobs you need then to get that real time data").
// Pure parts; the run is in tail.server.ts.
//
// Why. In the week to 2026-12-19, 194 of 337 collector runs (57.6%) skipped a step for want of time: the run keeps to
// TICK_MS less the exchanges' reserve (about 180 s), and the steps at the end of its order (NASS quick stats, the
// market-wide feeds, the feature store, the warm feeds, Tiingo and revenue-growth history, Marketstack, the range,
// chance and confluence records, macro vintages ...) were skipped on about a third of the runs each.
//
// What. Right after the half hour's nudge (the collector and then the exchanges' run) has returned, a second server
// call runs exactly the steps that run skipped for want of time, with a whole function's time of its own (TICK_MS),
// under the same collector lease: so it never runs beside a collector run, one reader per host holds, every step keeps
// its code, rules and floors, and a step it cannot fit is skipped and named as before. It starts only in the first
// TAIL_WINDOW_MIN minutes of the half hour (the lanes' window, lanes.ts laneWindowOpen), so the database is never woken
// on its own, and runs once a half hour (a job_runs claim). Its collector_runs row starts "via tail of <slot>: ran
// a, b, c", so collectorStats counts a skipped step the tail ran in the same half hour as caught up, not starved.
export const TAIL_JOB = "collector-tail";
export const TAIL_WINDOW_MIN = 13;
export const TAIL_SOURCE = "tail";

/** Whether a tail may start at this moment (the first TAIL_WINDOW_MIN minutes of each half hour, UTC). */
export const tailWindowOpen = (at: Date): boolean => at.getUTCMinutes() % 30 < TAIL_WINDOW_MIN;

/** The half hour a moment belongs to (its start, ISO), the key tail and collector rows are matched by. */
export const halfHourOf = (ms: number): string => new Date(Math.floor(ms / 1_800_000) * 1_800_000).toISOString();

/**
 * The steps a collector run's note says it skipped for want of time, in the run's own order, limited to real step
 * names (a part inside a step's own note, such as the exchanges' "picks skipped: out of time", is not a step).
 */
export function skippedForTime(note: string | null | undefined, stepNames: Iterable<string>): string[] {
  const known = new Set(stepNames);
  const out: string[] = [];
  for (const part of String(note ?? "").split(" · ")) {
    const m = /^(.*?) skipped: out of time/.exec(part);
    if (m && known.has(m[1]) && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** The first part of a tail run's collector_runs note: which half hour it served and the steps it was asked to run. */
export const tailLead = (slot: string, steps: readonly string[]): string => `via ${TAIL_SOURCE} of ${slot}: ran ${steps.join(", ")}`;

/** A tail note's half hour and the steps it ran (those it did not skip itself), or null for any other note. */
export function readTail(note: string | null | undefined): { slot: string; ran: string[] } | null {
  const parts = String(note ?? "").split(" · ");
  const m = /^via tail of (\S+): ran (.*)$/.exec(parts[0] ?? "");
  if (!m) return null;
  const asked = m[2].split(", ").filter(Boolean);
  const skippedAgain = new Set(skippedForTime(note, asked));
  return { slot: m[1], ran: asked.filter((s) => !skippedAgain.has(s)) };
}

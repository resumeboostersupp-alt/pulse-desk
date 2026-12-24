// audit17: the lane runner's guard against the host's time limit (run-lane.server.ts). Pure; lane-guard.test.ts pins it.

/**
 * audit17: the most a lane waits on a step past its deadline before it leaves it running and finishes. The deadline is
 * TICK_MS (270 s) from the lane's start, 30 s under the host's 300 s limit; the grace and the lane's own closing writes
 * (finishJob, collector_runs, the request tally, releasing its leases) fit in what is left.
 */
export const LANE_STEP_GRACE_MS = 5_000;
export const hardEnd = (deadline: number, grace = LANE_STEP_GRACE_MS) => deadline + grace;

/** Waits for `work` at most `ms`; true when it was still running then (it is left running, its result ignored). */
export async function runUntil(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<true>((r) => (timer = setTimeout(() => r(true), Math.max(0, ms))));
  try {
    return await Promise.race([work.then(() => false, () => false), late]);
  } finally {
    clearTimeout(timer);
  }
}

// tabs16: one whole replay of a chart's band (newest day first), shared by the worker and the tests. Pure.
import { verdictPointAt, type VerdictPoint } from "./verdict-history.ts";
import type { DayBar, MarketKind } from "./asset-signal.ts";

export type BandJob = { id: number; days: DayBar[]; benchDays: DayBar[]; kind: MarketKind; start: number };

/**
 * tabs26: the benchmark closes handed to one day's reading: the last BENCH_TAIL at or before that day. The rule compares
 * three months' returns, so older and later ones change nothing, and cleaning all five years of them again for each of
 * 1,260 days was over half the replay's time.
 */
export const BENCH_TAIL = 200;

/** Every day from `start` to the newest, as the sliced replay works them out (index 0 = days[start]). */
export function replayBand(job: Omit<BandJob, "id">): VerdictPoint[] {
  const n = Math.max(0, job.days.length - job.start);
  const points: VerdictPoint[] = new Array(n);
  let end = job.benchDays.length;
  for (let i = job.days.length - 1; i >= job.start; i--) {
    while (end > 0 && job.benchDays[end - 1].day > job.days[i].day) end--;
    points[i - job.start] = verdictPointAt(job.days, job.benchDays.slice(Math.max(0, end - BENCH_TAIL), end), job.kind, i);
  }
  return points;
}

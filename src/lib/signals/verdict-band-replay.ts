// tabs16: one whole replay of a chart's band (newest day first), shared by the worker and the tests. Pure.
import { verdictPointAt, type VerdictPoint } from "./verdict-history.ts";
import type { DayBar, MarketKind } from "./asset-signal.ts";

export type BandJob = { id: number; days: DayBar[]; benchDays: DayBar[]; kind: MarketKind; start: number };

/** Every day from `start` to the newest, as the sliced replay works them out (index 0 = days[start]). */
export function replayBand(job: Omit<BandJob, "id">): VerdictPoint[] {
  const n = Math.max(0, job.days.length - job.start);
  const points: VerdictPoint[] = new Array(n);
  for (let i = job.days.length - 1; i >= job.start; i--) points[i - job.start] = verdictPointAt(job.days, job.benchDays, job.kind, i);
  return points;
}

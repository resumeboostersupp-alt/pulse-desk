// algo8: which forecast run a Weather row rests on, and how old it was at the write. algo7 had to work this out from the
// outside and found it to be most of the difference between our stored chance and the one a study rebuilds. Pure; no
// chance reads it.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { runAge as R } from "./run-params.ts";

/** One model's runs, newest first: [run time, when it became available], both ISO. */
export type RunRow = { model: string; runs: Array<[init: string, available: string]> };
export type RunsKept = { rows: RunRow[]; readAt: string | null; off: string | null };

type Meta = { last_run_initialisation_time?: unknown; last_run_availability_time?: unknown };
/** The newest run a model's meta file names, or null when it is not two sane times (seconds since 1970). */
export function runOf(meta: Meta | null, now: number): [string, string] | null {
  const [a, b] = [Number(meta?.last_run_initialisation_time), Number(meta?.last_run_availability_time)].map((s) => s * 1000);
  if (!(a > 0) || !(b >= a) || b > now + 5 * 60_000 || now - a > 5 * 86_400_000) return null;
  return [new Date(a).toISOString(), new Date(b).toISOString()];
}

/** The kept list with this read's runs added; a run's first seen availability stays. */
export function mergeRuns(old: readonly RunRow[], read: ReadonlyArray<{ model: string; run: [string, string] }>): RunRow[] {
  return R.models.flatMap(([model]) => {
    const runs = new Map(old.find((r) => r.model === model)?.runs ?? []);
    const now = read.find((r) => r.model === model)?.run;
    if (now && !runs.has(now[0])) runs.set(now[0], now[1]);
    return runs.size ? [{ model, runs: [...runs].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, R.keep) as RunRow["runs"] }] : [];
  });
}

/** What each model's forecast rested on when the board read it: [run, its age in hours at the write]. */
export type RunFields = { runs: Record<string, [string, number] | null> | null; runsWhy?: string; /** the run times were read after the forecast, so no newer run can be missing */ runsSure?: boolean; runsV: string };
export function runFields(kept: RunsKept, forecastAt: string | null | undefined, writeAt: number): RunFields {
  const none = (runsWhy: string): RunFields => ({ runs: null, runsWhy, runsV: R.version });
  const at = Date.parse(forecastAt ?? "");
  if (kept.off) return none(kept.off);
  if (!Number.isFinite(at)) return none("no time stored for the forecast");
  const readAt = Date.parse(kept.readAt ?? "");
  if (!Number.isFinite(readAt)) return none("run times not read yet");
  if (at - readAt > 2 * R.everyHours * 3600_000) return none("run times last read over four hours before the forecast");
  const runs: Record<string, [string, number] | null> = {};
  for (const [model] of R.models) {
    const r = kept.rows.find((x) => x.model === model)?.runs.find(([, avail]) => Date.parse(avail) + R.settleMin * 60_000 <= at);
    runs[model] = r ? [r[0], Math.round((writeAt - Date.parse(r[0])) / 360_000) / 10] : null;
  }
  return { runs, runsSure: readAt >= at, runsV: R.version };
}

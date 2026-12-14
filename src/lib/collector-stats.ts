// The collector's runs over a window, measured (platform health round 2026-12-08): how many runs were starved (a step
// skipped for want of time), how many never finished (the host killed them: a "started" marker with no finished row
// after it), run length percentiles, and each step's time from the "(12 s)" each note carries (timedNote in
// collector-budget.ts). Pure; db-audit.server.ts reads the rows and hands them here.
//
// Collector round 2026-12-08: the audit could say 14 runs failed but not why. `failedBy` names, for each failed run,
// the step notes that made it fail (noteState, the very rule runCollector judges a run by, or a step that threw), so
// the next audit reads the causes instead of guessing; `gradingSkipped` counts grading steps skipped for want of time,
// which the round's goal holds at zero.
import { isGradingStep, noteState } from "./collector-budget.ts";

export type RunRow = { ms: number | string | null; ok: boolean | null; note: string | null };
export type StepStat = { step: string; runs: number; medianS: number; p90S: number; maxS: number; totalS: number };
export type CollectorStats = {
  runs: number;
  /** Rows written as "started" in the window: one per run begun. */
  started: number;
  /** Runs begun but with no finished row: killed by the host before the end. */
  unfinished: number;
  /** Finished runs in which at least one step was skipped for want of time. */
  starved: number;
  starvedPct: number | null;
  failed: number;
  runMs: { median: number | null; p90: number | null; max: number | null };
  /** Steps skipped for want of time, most often first. */
  skipped: Array<{ step: string; times: number }>;
  /** The slowest steps by total time. */
  steps: StepStat[];
  /** Grading steps skipped for want of time, all runs together. */
  gradingSkipped: number;
  /** What made the failed runs fail: each failing step's name, how many runs, and the latest such note (cut short). */
  failedBy: Array<{ step: string; times: number; last: string }>;
};

/** Nearest rank (dataaudit9 L1): floor(p x n) sat one rank high whenever p x n was whole, so a p90 of 10 runs was the max. */
const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : null);
/** The middle value, or the mean of the two middle values (an even count no longer took the upper one). */
const mid = (sorted: number[]) => (sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null);
/** A note's step name: the words before its first figure, colon or bracket ("growth any read 11, 1791 due" -> "growth any read"). */
export const stepName = (part: string) => part.replace(/\s*\([\d.]+ s\)\s*$/, "").split(/[:(\d]/)[0].replace(/\s+(skipped|partial|failed|done|up to date)\b.*$/i, "").trim().slice(0, 40);

export function collectorStats(rows: RunRow[]): CollectorStats {
  const started = rows.filter((r) => r.note === "started").length;
  const done = rows.filter((r) => r.note !== "started" && r.note != null);
  const ms = done.map((r) => Number(r.ms)).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const skipped = new Map<string, number>();
  const times = new Map<string, number[]>();
  const failedBy = new Map<string, { times: number; last: string }>();
  let starved = 0;
  let gradingSkipped = 0;
  for (const r of done) {
    let any = false;
    const failing = new Set<string>();
    for (const [i, part] of String(r.note).split(" · ").entries()) {
      const skip = /^(.*?) skipped: out of time/.exec(part);
      if (skip) {
        any = true;
        skipped.set(skip[1], (skipped.get(skip[1]) ?? 0) + 1);
        if (isGradingStep(skip[1])) gradingSkipped++;
        continue;
      }
      // The first part says what set the run off ("via schedule"); every other part is one step's note.
      if (r.ok === false && i > 0) {
        const bare = part.replace(/\s*\([\d.]+ s\)\s*$/, "");
        if (noteState(bare) === "failed") {
          const name = stepName(part) || bare.slice(0, 40);
          if (!failing.has(name)) {
            failing.add(name);
            const was = failedBy.get(name);
            failedBy.set(name, { times: (was?.times ?? 0) + 1, last: bare.slice(0, 160) });
          }
        }
      }
      const t = /\(([\d.]+) s\)\s*$/.exec(part);
      if (t) {
        const name = stepName(part);
        if (!name) continue;
        const list = times.get(name) ?? [];
        list.push(Number(t[1]));
        times.set(name, list);
      }
    }
    if (any) starved++;
  }
  const steps: StepStat[] = [...times.entries()]
    .map(([step, list]) => {
      const s = [...list].sort((a, b) => a - b);
      return { step, runs: s.length, medianS: mid(s)!, p90S: pct(s, 0.9)!, maxS: s[s.length - 1], totalS: Math.round(s.reduce((a, b) => a + b, 0)) };
    })
    .sort((a, b) => b.totalS - a.totalS)
    .slice(0, 15);
  return {
    runs: done.length,
    started,
    unfinished: Math.max(0, started - done.length),
    starved,
    starvedPct: done.length ? Math.round((1000 * starved) / done.length) / 10 : null,
    failed: done.filter((r) => r.ok === false).length,
    runMs: { median: mid(ms), p90: pct(ms, 0.9), max: ms.length ? ms[ms.length - 1] : null },
    skipped: [...skipped.entries()].map(([step, n]) => ({ step, times: n })).sort((a, b) => b.times - a.times).slice(0, 15),
    steps,
    gradingSkipped,
    failedBy: [...failedBy.entries()].map(([step, v]) => ({ step, ...v })).sort((a, b) => b.times - a.times).slice(0, 15),
  };
}

/** The rows behind collectorStats: the last seven days of runs, "started" markers included. */
export const COLLECTOR_ROWS_SQL = "select ms, ok, note from collector_runs where at > now() - interval '7 days' order by id";

// The collector's runs over a window, measured (platform health round 2026-12-08): how many runs were starved (a step
// skipped for want of time), how many never finished (the host killed them: a "started" marker with no finished row
// after it), run length percentiles, and each step's time from the "(12 s)" each note carries (timedNote in
// collector-budget.ts). Pure; db-audit.server.ts reads the rows and hands them here.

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
};

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);
/** A note's step name: the words before its first figure, colon or bracket ("growth any read 11, 1791 due" -> "growth any read"). */
export const stepName = (part: string) => part.replace(/\s*\([\d.]+ s\)\s*$/, "").split(/[:(\d]/)[0].replace(/\s+(skipped|partial|failed|done|up to date)\b.*$/i, "").trim().slice(0, 40);

export function collectorStats(rows: RunRow[]): CollectorStats {
  const started = rows.filter((r) => r.note === "started").length;
  const done = rows.filter((r) => r.note !== "started" && r.note != null);
  const ms = done.map((r) => Number(r.ms)).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const skipped = new Map<string, number>();
  const times = new Map<string, number[]>();
  let starved = 0;
  for (const r of done) {
    let any = false;
    for (const part of String(r.note).split(" · ")) {
      const skip = /^(.*?) skipped: out of time/.exec(part);
      if (skip) {
        any = true;
        skipped.set(skip[1], (skipped.get(skip[1]) ?? 0) + 1);
        continue;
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
      return { step, runs: s.length, medianS: pct(s, 0.5)!, p90S: pct(s, 0.9)!, maxS: s[s.length - 1], totalS: Math.round(s.reduce((a, b) => a + b, 0)) };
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
    runMs: { median: pct(ms, 0.5), p90: pct(ms, 0.9), max: ms.length ? ms[ms.length - 1] : null },
    skipped: [...skipped.entries()].map(([step, n]) => ({ step, times: n })).sort((a, b) => b.times - a.times).slice(0, 15),
    steps,
  };
}

/** The rows behind collectorStats: the last seven days of runs, "started" markers included. */
export const COLLECTOR_ROWS_SQL = "select ms, ok, note from collector_runs where at > now() - interval '7 days' order by id";

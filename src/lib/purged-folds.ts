// Purged, embargoed walk-forward folds (models6 integrator addition 2). Pure; no data.
//
// WHY. A label that looks h sessions ahead (a 5-, 20- or 60-session return) overlaps the labels of its neighbours, so a
// training row dated just before a test window already "knows" part of the test window's prices. Walk-forward alone
// leaks that; purging drops every training row whose label window reaches into the test window, and an embargo drops
// a further gap of sessions after the purge (prices just before a test window still carry its information through
// slow-moving inputs such as 20-day volatility).
//
// RULES (fixed here; an entry that uses this helper names it and its numbers in its registered text):
//   - sessions are 0..n-1 in time order; the row at session i carries a label from sessions i+1..i+h;
//   - test windows are consecutive blocks of `testLen` sessions, starting at `firstTest`, the last one possibly short;
//   - a training row i is kept for a test window starting at s only if i + h + embargo < s (expanding window: every
//     earlier row that passes is kept, and `trainMin` kept rows are needed or the fold is skipped);
//   - a test row j is kept only if j + h <= n - 1 (its label is complete inside the data).

export type Fold = { test: [number, number]; trainEnd: number; trainCount: number };

export function purgedFolds(n: number, opts: { horizon: number; embargo: number; firstTest: number; testLen: number; trainMin?: number }): Fold[] {
  const { horizon: h, embargo, firstTest, testLen } = opts;
  const trainMin = opts.trainMin ?? 1;
  if (!(n > 0) || !(h >= 1) || !(embargo >= 0) || !(testLen >= 1) || !(firstTest >= 0)) throw new Error("purgedFolds: bad arguments");
  const lastLabelled = n - 1 - h;
  const out: Fold[] = [];
  for (let s = firstTest; s <= lastLabelled; s += testLen) {
    const e = Math.min(s + testLen - 1, lastLabelled);
    // Rows 0..trainEnd satisfy i + h + embargo < s.
    const trainEnd = s - h - embargo - 1;
    const trainCount = trainEnd + 1;
    if (trainCount < trainMin) continue;
    out.push({ test: [s, e], trainEnd, trainCount });
  }
  return out;
}

/** True when no kept training row's label window [i+1, i+h] reaches the test window or its embargo. */
export function foldIsClean(f: Fold, horizon: number, embargo: number): boolean {
  return f.trainEnd + horizon + embargo < f.test[0];
}

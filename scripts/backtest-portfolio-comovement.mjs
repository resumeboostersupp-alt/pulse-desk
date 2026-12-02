// Register id: 2026-12-02-portfolio-comovement (research/register.json), group "portfolio".
//
//   node scripts/backtest-portfolio-comovement.mjs
//
// Does "how closely the nine funds have moved together lately" help forecast a
// portfolio's swing, beyond "how closely they usually move together"?
//
// Two fixed portfolios of the site's nine funds, rebalanced every day:
//   EW9    one ninth in each of SPY, IWM, VNQ, EFA, EEM, TLT, IEF, GLD, DBC
//   60/40  SPY 0.6, IEF 0.4
// Four forecasts of the portfolio's swing per session, all issued at the last
// close of a week (or month) for the whole next week (or month):
//   C1  a fading average of past daily moves of every fund and every pair
//       (RiskMetrics EWMA covariance, lambda 0.94): correlations may change.
//   C2  the same fading swing of each fund, but correlations held at their
//       long-run level (all common days to date).
//   C3  correlations set to zero.
//   C4  the site's current figure: the 60-day sample swing of the blend.
// Score: QLIKE (zero for a perfect guess; guessing too small costs more).
// PASS ('co-movement forecast helps') per portfolio and horizon: C1 beats C2 by
// at least 2.24 standard errors in both halves of 2010-2022. EW9 decides;
// 60/40 must point the same way. Ranges from C1 are then checked for
// calibration under the rules of 2026-12-02-range-calibration (E2).
//
// No network. Reads the nine pinned fund files in data/cache/ (sha256 checked
// against data/cache/xasset-ranges-manifest.json; stops on any mismatch).
// Writes src/lib/portfolio-comovement-results.ts only.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-02-portfolio-comovement";
const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const register = JSON.parse(readFileSync(root("research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered test is missing from research/register.json.");

// ---------- inputs and hashes ----------
const FUNDS = ["SPY", "IWM", "VNQ", "EFA", "EEM", "TLT", "IEF", "GLD", "DBC"];
const K = FUNDS.length;
const manifest = JSON.parse(readFileSync(root("data/cache/xasset-ranges-manifest.json"), "utf8"));
const inputs = [];
const raw = {};
for (const sym of FUNDS) {
  const file = `xasset-yahoo-${sym}.json`;
  const buf = readFileSync(root(`data/cache/${file}`));
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const pinned = manifest.files[file]?.sha256;
  if (!pinned) throw new Error(`No pinned hash for ${file} in the manifest.`);
  if (pinned !== sha256) throw new Error(`HASH MISMATCH for ${file}: pinned ${pinned}, found ${sha256}. Stopping.`);
  inputs.push({ file, sha256, bytes: buf.length });
  raw[sym] = JSON.parse(buf.toString("utf8")).chart.result[0];
}
console.log(`Hashes: all ${inputs.length} fund files match xasset-ranges-manifest.json.`);

// ---------- dating and dropping ----------
const CUTOFF = "2026-12-02";
const formatters = {};
function localDate(ts, tz) {
  formatters[tz] ??= new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  return formatters[tz].format(new Date(ts * 1000));
}
const dropped = {};
const kept = {};
for (const sym of FUNDS) {
  const r = raw[sym];
  const tz = r.meta.exchangeTimezoneName;
  if (tz !== "America/New_York") throw new Error(`${sym}: unexpected time zone ${tz}`);
  const adj = r.indicators.adjclose[0].adjclose;
  const close = r.indicators.quote[0].close;
  const map = new Map();
  const d = { nullClose: 0, nullAdjclose: 0, onOrAfterCutoff: 0, duplicateDate: 0, nonPositive: 0 };
  r.timestamp.forEach((ts, i) => {
    const date = localDate(ts, tz);
    if (close[i] == null) { d.nullClose++; return; }
    if (adj[i] == null) { d.nullAdjclose++; return; }
    if (!(adj[i] > 0)) { d.nonPositive++; return; }
    if (date >= CUTOFF) { d.onOrAfterCutoff++; return; }
    if (map.has(date)) { d.duplicateDate++; return; }
    map.set(date, adj[i]);
  });
  dropped[sym] = d;
  kept[sym] = map;
}
// common dates: every fund has a kept row
let dates = [...kept.SPY.keys()].filter((dt) => FUNDS.every((s) => kept[s].has(dt))).sort();
const notCommon = Object.fromEntries(FUNDS.map((s) => [s, kept[s].size - dates.length]));
const T = dates.length; // rows 0..T-1; returns at 1..T-1
const A = FUNDS.map((s) => dates.map((dt) => kept[s].get(dt)));
const logR = FUNDS.map((_, k) => { const a = new Float64Array(T); for (let i = 1; i < T; i++) a[i] = Math.log(A[k][i] / A[k][i - 1]); return a; });
const simpleR = FUNDS.map((_, k) => { const a = new Float64Array(T); for (let i = 1; i < T; i++) a[i] = A[k][i] / A[k][i - 1] - 1; return a; });

// data check: spikes
const spikes = [];
for (let k = 0; k < K; k++) for (let i = 1; i < T; i++) if (Math.abs(logR[k][i]) > 0.25) spikes.push({ fund: FUNDS[k], date: dates[i], logReturn: +logR[k][i].toFixed(5) });
// largest gap between common rows
let maxGap = 0, maxGapAt = "";
for (let i = 1; i < T; i++) { const g = (Date.parse(dates[i]) - Date.parse(dates[i - 1])) / 864e5; if (g > maxGap) { maxGap = g; maxGapAt = dates[i]; } }

// ---------- small helpers ----------
const PORTFOLIOS = [
  { id: "EW9", weights: FUNDS.map(() => 1 / 9) },
  { id: "60/40", weights: FUNDS.map((s) => (s === "SPY" ? 0.6 : s === "IEF" ? 0.4 : 0)) },
];
const HORIZONS = [
  { id: "weekly", H: 5, minRows: 2, nwLag: 6, block: 26, minZ: 1000, delta80: 0.04, delta: { 50: 0.05, 95: 0.025 }, deltaTail: { 50: 0.04, 80: 0.03, 95: 0.02 }, tercileTol: 0.06, gate: 0.04 },
  { id: "monthly", H: 21, minRows: 10, nwLag: 4, block: 12, minZ: 2500, delta80: 0.06, delta: { 50: 0.08, 95: 0.035 }, deltaTail: { 50: 0.06, 80: 0.045, 95: 0.025 }, tercileTol: 0.10, gate: 0.06 },
];
const LEVELS = [50, 80, 95];
const LAMBDA = 0.94, M = 22, DRAWS = 2000, BAR = 2.24, TAIL_BAR = 2.87;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
/** Newey-West (Bartlett) standard error of the mean of x at lag L. */
function nwSE(x, L) {
  const n = x.length;
  if (n < 2) return null;
  const m = mean(x);
  const c = x.map((v) => v - m);
  let lrv = 0;
  for (let lag = 0; lag <= Math.min(L, n - 1); lag++) {
    let g = 0;
    for (let t = lag; t < n; t++) g += c[t] * c[t - lag];
    g /= n;
    lrv += lag === 0 ? g : 2 * (1 - lag / (L + 1)) * g;
  }
  return lrv > 0 ? Math.sqrt(lrv / n) : 0;
}
/** Circular block bootstrap standard error of the mean of x: blocks of `block`, DRAWS draws, fixed seed. */
function bootSE(x, block, seed, draws = DRAWS) {
  const n = x.length;
  if (n < 2) return null;
  const random = mulberry32(seed);
  const means = new Float64Array(draws);
  for (let b = 0; b < draws; b++) {
    let s = 0, got = 0;
    while (got < n) {
      const start = Math.floor(random() * n);
      for (let k = 0; k < block && got < n; k++, got++) s += x[(start + k) % n];
    }
    means[b] = s / n;
  }
  let mm = 0; for (const v of means) mm += v; mm /= draws;
  let ss = 0; for (const v of means) ss += (v - mm) ** 2;
  return Math.sqrt(ss / (draws - 1));
}
const r6 = (v) => (v == null || !Number.isFinite(v) ? null : +v.toPrecision(6));
/** Mean, both SEs, deciding SE (the larger), t of the mean against `centre`, and the smallest detectable effect at `bar`. */
function stat(x, lag, block, seed, { centre = 0, bar = BAR, withT = true } = {}) {
  if (x.length === 0) return { mean: null, seNeweyWest: null, seBootstrap: null, se: null, t: null, count: 0, smallestDetectable: null };
  const m = mean(x);
  const a = nwSE(x, lag), b = bootSE(x, block, seed);
  const se = a == null || b == null ? null : Math.max(a, b);
  const t = !withT || se == null ? null : se > 0 ? (m - centre) / se : m - centre === 0 ? 0 : Math.sign(m - centre) * 1e9;
  return { mean: r6(m), seNeweyWest: r6(a), seBootstrap: r6(b), se: r6(se), t: t == null ? null : Math.abs(t) >= 1e9 ? null : r6(t), count: x.length, smallestDetectable: se == null ? null : r6(bar * se) };
}
/** Hyndman-Fan type 7 quantile of a sorted array. */
function quantile7(sorted, p) {
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[Math.min(lo + 1, sorted.length - 1)]) - sorted[lo]);
}
const qlike = (rv, f) => rv / f - Math.log(rv / f) - 1;

// ---------- forecasts ----------
/**
 * Every forecast for every index from one history of fund log returns.
 * Returns per portfolio: rp (log portfolio return), c1..c4 (per-session variance
 * issued at the close of each index), and optionally the average pairwise C1
 * correlation at each index.
 */
function forecasts(lr, sr, wantCorr = false) {
  const out = PORTFOLIOS.map(() => ({ rp: new Float64Array(T), c1: new Float64Array(T).fill(NaN), c2: new Float64Array(T).fill(NaN), c3: new Float64Array(T).fill(NaN), c4: new Float64Array(T).fill(NaN) }));
  const avgCorr = wantCorr ? new Float64Array(T).fill(NaN) : null;
  const spyIefCorr = wantCorr ? new Float64Array(T).fill(NaN) : null;
  // portfolio returns
  for (let p = 0; p < PORTFOLIOS.length; p++) {
    const w = PORTFOLIOS[p].weights;
    for (let i = 1; i < T; i++) {
      let g = 0;
      for (let k = 0; k < K; k++) g += w[k] * Math.exp(lr[k][i]);
      out[p].rp[i] = Math.log(g);
    }
  }
  const S = Array.from({ length: K }, () => new Float64Array(K));
  const sum = new Float64Array(K);
  const sumX = Array.from({ length: K }, () => new Float64Array(K));
  const blend = PORTFOLIOS.map(() => new Float64Array(T));
  for (let p = 0; p < PORTFOLIOS.length; p++) for (let i = 1; i < T; i++) { let b = 0; for (let k = 0; k < K; k++) b += PORTFOLIOS[p].weights[k] * sr[k][i]; blend[p][i] = b; }
  const IEF = FUNDS.indexOf("IEF");
  for (let i = 1; i < T; i++) {
    // expanding sums for the long-run correlation (returns 1..i)
    for (let a = 0; a < K; a++) { sum[a] += lr[a][i]; for (let b = 0; b < K; b++) sumX[a][b] += lr[a][i] * lr[b][i]; }
    // EWMA covariance
    if (i === M) {
      const m = new Float64Array(K);
      for (let a = 0; a < K; a++) { let s = 0; for (let j = 1; j <= M; j++) s += lr[a][j]; m[a] = s / M; }
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) { let s = 0; for (let j = 1; j <= M; j++) s += (lr[a][j] - m[a]) * (lr[b][j] - m[b]); S[a][b] = s / (M - 1); }
    } else if (i > M) {
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) S[a][b] = LAMBDA * S[a][b] + (1 - LAMBDA) * lr[a][i] * lr[b][i];
    }
    if (i < M) continue;
    const n = i;
    const rho = Array.from({ length: K }, () => new Float64Array(K));
    for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
      const ca = sumX[a][b] / n - (sum[a] / n) * (sum[b] / n);
      const va = sumX[a][a] / n - (sum[a] / n) ** 2, vb = sumX[b][b] / n - (sum[b] / n) ** 2;
      rho[a][b] = a === b ? 1 : ca / Math.sqrt(va * vb);
    }
    for (let p = 0; p < PORTFOLIOS.length; p++) {
      const w = PORTFOLIOS[p].weights;
      let v1 = 0, v2 = 0, v3 = 0;
      for (let a = 0; a < K; a++) {
        if (w[a] === 0) continue;
        v3 += w[a] * w[a] * S[a][a];
        for (let b = 0; b < K; b++) {
          if (w[b] === 0) continue;
          v1 += w[a] * w[b] * S[a][b];
          v2 += w[a] * w[b] * rho[a][b] * Math.sqrt(S[a][a] * S[b][b]);
        }
      }
      out[p].c1[i] = v1; out[p].c2[i] = v2; out[p].c3[i] = v3;
      if (i >= 60) {
        let s = 0, ss = 0;
        for (let j = i - 59; j <= i; j++) { s += blend[p][j]; ss += blend[p][j] ** 2; }
        out[p].c4[i] = (ss - s * s / 60) / 59;
      }
    }
    if (wantCorr) {
      let s = 0, c = 0;
      for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) { s += S[a][b] / Math.sqrt(S[a][a] * S[b][b]); c++; }
      avgCorr[i] = s / c;
      spyIefCorr[i] = S[0][IEF] / Math.sqrt(S[0][0] * S[IEF][IEF]);
    }
  }
  return { out, avgCorr, spyIefCorr };
}

// ---------- periods ----------
function isoWeek(date) {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday 0
  const thu = new Date(d.getTime() + (3 - dow) * 864e5);
  const y = thu.getUTCFullYear();
  const week = 1 + Math.floor((thu.getTime() - Date.UTC(y, 0, 1)) / (7 * 864e5));
  const end = new Date(d.getTime() + (6 - dow) * 864e5).toISOString().slice(0, 10);
  return { key: `${y}-W${String(week).padStart(2, "0")}`, end };
}
function monthOf(date) {
  const y = +date.slice(0, 4), m = +date.slice(5, 7);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { key: date.slice(0, 7), end };
}
function periodsFor(hz) {
  const list = [];
  for (let i = 0; i < T; i++) {
    const { key, end } = hz.id === "weekly" ? isoWeek(dates[i]) : monthOf(dates[i]);
    const last = list[list.length - 1];
    if (last && last.key === key) last.lastIdx = i;
    else list.push({ key, end, firstIdx: i, lastIdx: i });
  }
  // targets: period j with origin at the last row of period j-1
  const targets = [];
  for (let j = 1; j < list.length; j++) {
    const p = list[j];
    targets.push({ key: p.key, calendarEnd: p.end, origin: list[j - 1].lastIdx, first: p.firstIdx, last: p.lastIdx, n: p.lastIdx - p.firstIdx + 1 });
  }
  return targets;
}
const EXAM_FROM = "2010-01-01", EXAM_TO = "2022-12-31", RECENT_FROM = "2023-01-01", RECENT_BEFORE = "2026-11-30";
const periodSets = HORIZONS.map((hz) => {
  const all = periodsFor(hz);
  const skipped = { tooFewRows: 0 };
  const exam = [], recent = [];
  for (const t of all) {
    const inExam = dates[t.first] >= EXAM_FROM && dates[t.last] <= EXAM_TO;
    const inRecent = dates[t.first] >= RECENT_FROM && t.calendarEnd < RECENT_BEFORE;
    if (!inExam && !inRecent) continue;
    if (t.n < hz.minRows) { skipped.tooFewRows++; continue; }
    (inExam ? exam : recent).push(t);
  }
  return { all, exam, recent, skipped };
});

// ---------- scoring one history ----------
/** Per-period QLIKE rows for one portfolio's forecasts over a list of target periods. RV = 0 periods are dropped and counted. */
function lossRows(fc, targets) {
  const rows = [];
  let rvZero = 0, noForecast = 0;
  for (const t of targets) {
    let rv = 0, R = 0;
    for (let i = t.first; i <= t.last; i++) { rv += fc.rp[i] ** 2; R += fc.rp[i]; }
    if (rv === 0) { rvZero++; continue; }
    const vs = [fc.c1[t.origin], fc.c2[t.origin], fc.c3[t.origin], fc.c4[t.origin]];
    if (vs.some((v) => !(v > 0))) { noForecast++; continue; }
    rows.push({ t, rv, R, L: vs.map((v) => qlike(rv, t.n * v)) });
  }
  return { rows, rvZero, noForecast };
}
const halvesOf = (rows) => { const h = Math.floor(rows.length / 2); return [rows.slice(0, h), rows.slice(h)]; };
const qSeed = (p, h) => 20261202 + 80000 + p * 10 + h;

// ---------- real data ----------
const real = forecasts(logR, simpleR, true);

console.log("\n=== SHAPE (no score read yet) ===");
console.log(`Common rows (all nine funds kept): ${T}, ${dates[0]} .. ${dates[T - 1]}; returns ${T - 1}. Largest gap between common rows: ${maxGap} days (${maxGapAt}).`);
for (const s of FUNDS) console.log(`  ${s}: kept ${kept[s].size}, not on a common date ${notCommon[s]}, dropped ${JSON.stringify(dropped[s])}`);
console.log(`Data check, |daily log return| > 0.25: ${spikes.length ? spikes.map((x) => `${x.fund} ${x.date} ${x.logReturn}`).join("; ") : "none"}`);
const shape = {};
HORIZONS.forEach((hz, h) => {
  const ps = periodSets[h];
  const lr = PORTFOLIOS.map((_, p) => lossRows(real.out[p], ps.exam));
  const half = halvesOf(lr[0].rows);
  shape[hz.id] = {
    examPeriods: lr[0].rows.length, firstHalf: half[0].length, secondHalf: half[1].length,
    split: half[1][0]?.t.key ?? null, skippedTooFewRows: ps.skipped.tooFewRows, rvZero: lr.map((x) => x.rvZero), noForecast: lr.map((x) => x.noForecast),
    recentPeriods: ps.recent.length, meanTargetRows: +mean(ps.exam.map((t) => t.n)).toFixed(3),
  };
  console.log(`${hz.id}: exam target periods ${shape[hz.id].examPeriods} (${ps.exam[0]?.key} .. ${ps.exam[ps.exam.length - 1]?.key}); halves ${half[0].length} + ${half[1].length}, second half starts ${shape[hz.id].split}; skipped (too few rows) ${ps.skipped.tooFewRows}; RV = 0 dropped EW9 ${lr[0].rvZero}, 60/40 ${lr[1].rvZero}; recent block ${ps.recent.length} periods; mean target rows ${shape[hz.id].meanTargetRows}.`);
});

// smallest detectable effects first
console.log("\n=== SMALLEST DETECTABLE GAIN of C1 over C2 (2.24 x deciding SE), before any gain is read ===");
const cells = [];
PORTFOLIOS.forEach((pf, p) => HORIZONS.forEach((hz, h) => {
  const { rows } = lossRows(real.out[p], periodSets[h].exam);
  const hs = halvesOf(rows);
  const sde = hs.map((rs) => {
    const d = rs.map((r) => r.L[1] - r.L[0]);
    return BAR * Math.max(nwSE(d, hz.nwLag), bootSE(d, hz.block, qSeed(p, h)));
  });
  console.log(`  ${pf.id} ${hz.id}: first half ${sde[0].toFixed(5)}, second half ${sde[1].toFixed(5)} (QLIKE units)`);
  cells.push({ p, h, rows, hs });
}));

// ---------- placebo: whole-day bootstrap ----------
console.log("\n=== PLACEBO: whole-day bootstrap, 100 replicates (correlation kept, any change in it over time destroyed) ===");
const REPS = 100;
const placeboCount = PORTFOLIOS.map(() => HORIZONS.map(() => 0));
const placeboTs = PORTFOLIOS.map(() => HORIZONS.map(() => []));
for (let rep = 0; rep < REPS; rep++) {
  const random = mulberry32(20261202 + 9000 + rep);
  const lr = FUNDS.map(() => new Float64Array(T));
  const sr = FUNDS.map(() => new Float64Array(T));
  for (let i = 1; i < T; i++) {
    const j = 1 + Math.floor(random() * (T - 1));
    for (let k = 0; k < K; k++) { lr[k][i] = logR[k][j]; sr[k][i] = simpleR[k][j]; }
  }
  const fc = forecasts(lr, sr, false);
  PORTFOLIOS.forEach((pf, p) => HORIZONS.forEach((hz, h) => {
    const { rows } = lossRows(fc.out[p], periodSets[h].exam);
    const ts = halvesOf(rows).map((rs) => {
      const d = rs.map((r) => r.L[1] - r.L[0]);
      const se = Math.max(nwSE(d, hz.nwLag), bootSE(d, hz.block, qSeed(p, h)));
      return mean(d) / se;
    });
    placeboTs[p][h].push(ts);
    if (ts[0] >= BAR && ts[1] >= BAR) placeboCount[p][h]++;
  }));
}
const placebo = [];
PORTFOLIOS.forEach((pf, p) => HORIZONS.forEach((hz, h) => {
  const c = placeboCount[p][h];
  const pos = placeboTs[p][h].filter((ts) => ts[0] > 0 && ts[1] > 0).length;
  placebo.push({ portfolio: pf.id, horizon: hz.id, replicates: REPS, beatsAtPassBar: c, positiveBothHalves: pos, void: c >= 10 });
  console.log(`  ${pf.id} ${hz.id}: C1 beat C2 at 2.24 in both halves in ${c} of ${REPS} replicates (t > 0 in both: ${pos}); ${c >= 10 ? "VOID" : "not void"}`);
}));
const isVoid = placebo.some((x) => x.void);

// ---------- scores ----------
console.log("\n=== SCORES: QLIKE per half (lower is better); gains are the yardstick's loss minus C1's ===");
const MODELS = ["C1", "C2", "C3", "C4"];
const comovement = [];
for (const { p, h, rows, hs } of cells) {
  const pf = PORTFOLIOS[p], hz = HORIZONS[h];
  const seed = qSeed(p, h);
  const halves = hs.map((rs, hi) => {
    const qlikeStats = Object.fromEntries(MODELS.map((m, mi) => [m, stat(rs.map((r) => r.L[mi]), hz.nwLag, hz.block, seed, { withT: false })]));
    const gain = (j) => stat(rs.map((r) => r.L[j] - r.L[0]), hz.nwLag, hz.block, seed);
    return {
      id: hi === 0 ? "first" : "second", from: rs[0].t.key, to: rs[rs.length - 1].t.key, periods: rs.length,
      targetRows: rs.reduce((a, r) => a + r.t.n, 0),
      qlike: qlikeStats, gains: { c1VsC2: gain(1), c1VsC3: gain(2), c1VsC4: gain(3) },
    };
  });
  const tC2 = halves.map((x) => x.gains.c1VsC2.t ?? 0);
  const tC3 = halves.map((x) => x.gains.c1VsC3.t ?? 0);
  const passBar = tC2.every((t) => t >= BAR);
  const correlationMatters = tC3.every((t) => t >= BAR);
  // without spike periods
  const spikeDates = new Set(spikes.map((s) => s.date));
  const clean = rows.filter((r) => { for (let i = r.t.first; i <= r.t.last; i++) if (spikeDates.has(dates[i])) return false; return true; });
  const cleanT = halvesOf(clean).map((rs) => stat(rs.map((r) => r.L[1] - r.L[0]), hz.nwLag, hz.block, seed).t);
  // recent block
  const rec = lossRows(real.out[p], periodSets[h].recent);
  const recent = {
    label: "recent (2023 to the last complete period before 2026-11-30); reported only, decides nothing",
    from: rec.rows[0]?.t.key ?? null, to: rec.rows[rec.rows.length - 1]?.t.key ?? null, periods: rec.rows.length,
    qlikeMean: Object.fromEntries(MODELS.map((m, mi) => [m, rec.rows.length ? r6(mean(rec.rows.map((r) => r.L[mi]))) : null])),
    c1VsC2: stat(rec.rows.map((r) => r.L[1] - r.L[0]), hz.nwLag, hz.block, seed),
  };
  comovement.push({ portfolio: pf.id, horizon: hz.id, seed, halves, tC1VsC2: tC2.map(r6), passBar, correlationMatters, correlationMattersVerdict: correlationMatters ? "correlation matters" : "correlation not shown to matter", withoutSpikePeriods: { periodsDropped: rows.length - clean.length, tC1VsC2: cleanT }, recent, verdict: "" });
  for (const x of halves) {
    console.log(`  ${pf.id} ${hz.id} ${x.id} half (${x.from} .. ${x.to}, ${x.periods} periods): QLIKE C1 ${x.qlike.C1.mean} C2 ${x.qlike.C2.mean} C3 ${x.qlike.C3.mean} C4 ${x.qlike.C4.mean}`);
    for (const g of ["c1VsC2", "c1VsC3", "c1VsC4"]) { const s = x.gains[g]; console.log(`      ${g}: gain ${s.mean}, SE NW ${s.seNeweyWest} / bootstrap ${s.seBootstrap}, t ${s.t}`); }
  }
}
// verdicts
const helpsByHorizon = {};
for (const hz of HORIZONS) {
  const ew = comovement.find((c) => c.portfolio === "EW9" && c.horizon === hz.id);
  const sf = comovement.find((c) => c.portfolio === "60/40" && c.horizon === hz.id);
  const sameWay = sf.tC1VsC2.every((t) => t > 0);
  const helps = !isVoid && ew.passBar && sameWay;
  helpsByHorizon[hz.id] = helps;
  for (const c of [ew, sf]) {
    c.verdict = isVoid ? "void (placebo)" : c.passBar ? "co-movement forecast helps" : "no gain from forecasting co-movement";
  }
  console.log(`VERDICT ${hz.id}: EW9 ${ew.verdict}; 60/40 ${sf.verdict} (60/40 t > 0 in both halves: ${sameWay}) => ${helps ? "CO-MOVEMENT FORECAST HELPS" : "no gain from forecasting co-movement"}`);
}

// ---------- ranges ----------
console.log("\n=== RANGES (E2 rules on the portfolio's own z values) ===");
const regime = PORTFOLIOS.map((_, p) => {
  // trailing 22-day mean r_p^2 at each index; tercile by rank among all earlier daily values (at least 250)
  const rp = real.out[p].rp;
  const trail = new Float64Array(T).fill(NaN);
  for (let i = M; i < T; i++) { let s = 0; for (let j = i - M + 1; j <= i; j++) s += rp[j] ** 2; trail[i] = s / M; }
  return trail;
});
function tercileAt(p, i) {
  const trail = regime[p];
  const earlier = [];
  for (let j = M; j < i; j++) earlier.push(trail[j]);
  if (earlier.length < 250) return null;
  const below = earlier.filter((v) => v < trail[i]).length / earlier.length;
  return below < 1 / 3 ? 0 : below < 2 / 3 ? 1 : 2;
}
const TERCILES = ["calm", "middling", "wild"];
const rangeSeed = (p, h, li) => 20261202 + 60000 + 100 * p + 10 * h + li;

function zRefits(fc, key, H) {
  // z_i = (sum r_p over i+1..i+H) / sqrt(H v_i), v_i issued at i
  const zs = [];
  for (let i = M; i + H <= T - 1; i++) {
    const v = fc[key][i];
    if (!(v > 0)) continue;
    let s = 0; for (let j = i + 1; j <= i + H; j++) s += fc.rp[j];
    zs.push({ end: dates[i + H], z: s / Math.sqrt(H * v) });
  }
  const years = {};
  const firstYear = +dates[0].slice(0, 4), lastYear = +dates[T - 1].slice(0, 4);
  for (let Y = firstYear; Y <= lastYear; Y++) {
    const pool = zs.filter((x) => x.end <= `${Y - 1}-12-31`).map((x) => x.z).sort((a, b) => a - b);
    years[Y] = { count: pool.length, sorted: pool };
  }
  return years;
}
const PROBS = [0.025, 0.10, 0.25, 0.75, 0.90, 0.975];
function rangeCell(p, h, model, block) {
  const hz = HORIZONS[h];
  const fc = real.out[p];
  const key = model === "C1" ? "c1" : "c2";
  const years = zRefits(fc, key, hz.H);
  const refits = Object.entries(years).map(([Y, x]) => ({ year: +Y, zCount: x.count, quantiles: x.count >= hz.minZ ? PROBS.map((q) => r6(quantile7(x.sorted, q))) : null }));
  const qOf = Object.fromEntries(refits.map((r) => [r.year, r.quantiles]));
  const evalSet = (targets) => {
    const out = [];
    let tooFewZ = 0, rvZero = 0;
    for (const t of targets) {
      let rv = 0, R = 0;
      for (let i = t.first; i <= t.last; i++) { rv += fc.rp[i] ** 2; R += fc.rp[i]; }
      if (rv === 0) { rvZero++; continue; }
      const q = qOf[+dates[t.origin].slice(0, 4)];
      if (!q) { tooFewZ++; continue; }
      const sF = Math.sqrt(t.n * fc[key][t.origin]);
      const lv = {};
      // q index: 0.025,0.10,0.25,0.75,0.90,0.975
      const bounds = { 50: [q[2], q[3]], 80: [q[1], q[4]], 95: [q[0], q[5]] };
      for (const L of LEVELS) {
        const lo = bounds[L][0] * sF, hi = bounds[L][1] * sF;
        lv[L] = { lower: R < lo ? 1 : 0, upper: R > hi ? 1 : 0, inside: R >= lo && R <= hi ? 1 : 0, width: hi - lo };
      }
      out.push({ t, lv, tercile: tercileAt(p, t.origin) });
    }
    return { out, tooFewZ, rvZero };
  };
  const ex = evalSet(periodSets[h].exam);
  // halves: split the exam's QLIKE halves (median exam period), applied to the periods that have a range
  const splitKey = shape[hz.id].split;
  const hs = [ex.out.filter((x) => x.t.key < splitKey), ex.out.filter((x) => x.t.key >= splitKey)];
  const N = ex.out.length;
  const countTwoSE = N ? 2 * Math.sqrt(0.8 * 0.2 / N) : null;
  return { hz, model, block, years, refits, ex, hs, N, countTwoSE, evalSet };
}
const rangeCells = [];
PORTFOLIOS.forEach((pf, p) => HORIZONS.forEach((hz, h) => ["C1", "C2"].forEach((model) => rangeCells.push({ p, h, ...rangeCell(p, h, model) }))));
console.log("Shape of ranges and count-based power gate (2 x binomial SE of 80% coverage at perfect calibration), before any hit is read:");
for (const c of rangeCells) {
  const first = c.refits.find((r) => r.quantiles)?.year ?? null;
  console.log(`  ${PORTFOLIOS[c.p].id} ${c.hz.id} ${c.model}: first year with a range ${first}; exam periods with a range ${c.N} (first half ${c.hs[0].length}, second ${c.hs[1].length}); without a range: too few z ${c.ex.tooFewZ}, RV = 0 ${c.ex.rvZero}; count-based 2 SE ${c.countTwoSE == null ? "n/a" : (100 * c.countTwoSE).toFixed(2)} points (limit ${100 * c.hz.gate})`);
}

const rangeResults = [];
for (const c of rangeCells) {
  const { p, h, hz, model } = c;
  const levels = LEVELS.map((L, li) => {
    const a = (1 - L / 100) / 2;
    const seed = rangeSeed(p, h, li);
    const tail = (rs, side) => {
      const s = stat(rs.map((x) => x.lv[L][side] - a), hz.nwLag, hz.block, seed, { bar: TAIL_BAR });
      return { ...s, observedMisses: rs.reduce((acc, x) => acc + x.lv[L][side], 0), expectedMisses: r6(a * rs.length) };
    };
    const halves = c.hs.map((rs, hi) => ({ id: hi === 0 ? "first" : "second", periods: rs.length, coverage: rs.length ? r6(mean(rs.map((x) => x.lv[L].inside))) : null, lower: tail(rs, "lower"), upper: tail(rs, "upper") }));
    const all = c.ex.out;
    const coverage = stat(all.map((x) => x.lv[L].inside), hz.nwLag, hz.block, seed, { centre: L / 100, bar: TAIL_BAR });
    const lowerMiss = all.length ? mean(all.map((x) => x.lv[L].lower)) : null;
    const upperMiss = all.length ? mean(all.map((x) => x.lv[L].upper)) : null;
    return { level: L, halves, pooled: { periods: all.length, coverage, lowerMiss: r6(lowerMiss), upperMiss: r6(upperMiss), lowerMissCount: all.reduce((s, x) => s + x.lv[L].lower, 0), upperMissCount: all.reduce((s, x) => s + x.lv[L].upper, 0), expectedMissCountPerTail: r6(a * all.length), meanWidth: all.length ? r6(mean(all.map((x) => x.lv[L].width))) : null } };
  });
  const L80 = levels[1].pooled.coverage;
  const decidingTwoSE = L80.se == null ? null : 2 * L80.se;
  const gateHolds = decidingTwoSE != null && decidingTwoSE <= hz.gate && (c.countTwoSE ?? Infinity) <= hz.gate;
  // (ii) tails: no |t| > 2.87 in either half; a half with no range periods cannot show this
  const tailsOk = levels.every((lv) => lv.halves.every((hh) => hh.periods > 0 && hh.lower.t != null && hh.upper.t != null && Math.abs(hh.lower.t) <= TAIL_BAR && Math.abs(hh.upper.t) <= TAIL_BAR));
  // (iii)
  const ci80 = L80.mean == null || L80.se == null ? null : [L80.mean - 1.645 * L80.se, L80.mean + 1.645 * L80.se];
  const cov80Ok = ci80 != null && ci80[0] >= 0.8 - hz.delta80 && ci80[1] <= 0.8 + hz.delta80;
  const cov50Ok = levels[0].pooled.coverage.mean != null && Math.abs(levels[0].pooled.coverage.mean - 0.5) <= hz.delta[50];
  const cov95Ok = levels[2].pooled.coverage.mean != null && Math.abs(levels[2].pooled.coverage.mean - 0.95) <= hz.delta[95];
  const tailRatesOk = levels.every((lv) => { const a = (1 - lv.level / 100) / 2; return lv.pooled.lowerMiss != null && Math.abs(lv.pooled.lowerMiss - a) <= hz.deltaTail[lv.level] && Math.abs(lv.pooled.upperMiss - a) <= hz.deltaTail[lv.level]; });
  const coverageOk = cov80Ok && cov50Ok && cov95Ok && tailRatesOk;
  // (iv) terciles
  const terciles = TERCILES.map((label, ti) => {
    const rs = c.ex.out.filter((x) => x.tercile === ti);
    const s = stat(rs.map((x) => x.lv[80].inside), hz.nwLag, hz.block, rangeSeed(p, h, 1), { centre: 0.8, bar: TAIL_BAR });
    const within = s.mean != null && Math.abs(s.mean - 0.8) <= hz.tercileTol && s.t != null && Math.abs(s.t) <= TAIL_BAR;
    return { label, periods: rs.length, coverage80: s, within };
  });
  const unlabelled = c.ex.out.filter((x) => x.tercile == null).length;
  const tercilesOk = terciles.every((x) => x.within);
  const calibrated = gateHolds && tailsOk && coverageOk && tercilesOk;
  const verdict = !gateHolds ? "too few to tell" : calibrated ? "calibrated" : "not calibrated";
  // recent block
  const rec = c.evalSet(periodSets[h].recent);
  const recent = {
    label: "recent (2023 to the last complete period before 2026-11-30); reported only",
    periods: rec.out.length, withoutRange: rec.tooFewZ + rec.rvZero,
    coverage: Object.fromEntries(LEVELS.map((L) => [`p${L}`, rec.out.length ? r6(mean(rec.out.map((x) => x.lv[L].inside))) : null])),
  };
  rangeResults.push({
    portfolio: PORTFOLIOS[p].id, horizon: hz.id, model, deciding: model === "C1",
    seeds: LEVELS.map((_, li) => rangeSeed(p, h, li)),
    zRefits: c.refits, minimumZ: hz.minZ,
    originsWithoutRange: { tooFewZ: c.ex.tooFewZ, rvZero: c.ex.rvZero, examPeriods: periodSets[h].exam.length },
    rangePeriods: c.N, halfPeriods: c.hs.map((x) => x.length),
    powerGate: { countBasedTwoSE: r6(c.countTwoSE), decidingTwoSE: r6(decidingTwoSE), limit: hz.gate, holds: gateHolds },
    levels, ci80: ci80 ? ci80.map(r6) : null, terciles, unlabelled,
    checks: { powerGate: gateHolds, tails: tailsOk, coverage80Interval: cov80Ok, coverage50: cov50Ok, coverage95: cov95Ok, tailRates: tailRatesOk, terciles: tercilesOk },
    verdict, calibrated, recent,
  });
  console.log(`  ${PORTFOLIOS[p].id} ${hz.id} ${model}: power gate deciding 2 SE ${decidingTwoSE == null ? "n/a" : (100 * decidingTwoSE).toFixed(2)} pts -> ${gateHolds ? "holds" : "fails"}`);
  for (const lv of levels) console.log(`      ${lv.level}%: coverage ${lv.pooled.coverage.mean} (SE ${lv.pooled.coverage.se}), lower misses ${lv.pooled.lowerMissCount}, upper ${lv.pooled.upperMissCount}, expected ${lv.pooled.expectedMissCountPerTail} each; half tail t: ${lv.halves.map((hh) => `${hh.id} lower ${hh.lower.t} upper ${hh.upper.t}`).join("; ")}`);
  console.log(`      terciles 80%: ${terciles.map((x) => `${x.label} ${x.coverage80.mean} (n ${x.periods}, t ${x.coverage80.t})`).join("; ")}; unlabelled ${unlabelled}`);
  console.log(`      checks ${JSON.stringify(rangeResults[rangeResults.length - 1].checks)} => ${verdict}`);
}
const rangePassByHorizon = {};
for (const hz of HORIZONS) {
  const cs = rangeResults.filter((r) => r.horizon === hz.id && r.model === "C1");
  rangePassByHorizon[hz.id] = !isVoid && cs.every((r) => r.calibrated);
  console.log(`RANGE PASS ${hz.id} (C1 calibrated for EW9 and 60/40): ${rangePassByHorizon[hz.id]}`);
}

// ---------- descriptive, after the verdict ----------
const weekly = cells.find((c) => c.p === 0 && c.h === 0).rows;
const byRv = [...weekly].sort((a, b) => b.rv - a.rv);
const worstN = Math.ceil(0.05 * byRv.length);
const worst = byRv.slice(0, worstN);
const avgOf = (rs, arr, at) => r6(mean(rs.map((r) => arr[at(r)])));
const stress = {
  note: "Descriptive, computed only after the verdict. Average of the 36 pairwise C1 (EWMA) correlations among the nine funds, and the SPY-IEF EWMA correlation, at each week's origin (what the forecast knew) and at the week's last row.",
  weeks: weekly.length, worstWeeks: worstN,
  avgCorrAtOrigin: { worst5pct: avgOf(worst, real.avgCorr, (r) => r.t.origin), allWeeks: avgOf(weekly, real.avgCorr, (r) => r.t.origin) },
  avgCorrAtWeekEnd: { worst5pct: avgOf(worst, real.avgCorr, (r) => r.t.last), allWeeks: avgOf(weekly, real.avgCorr, (r) => r.t.last) },
  spyIefCorrAtWeekEnd: { worst5pct: avgOf(worst, real.spyIefCorr, (r) => r.t.last), allWeeks: avgOf(weekly, real.spyIefCorr, (r) => r.t.last) },
};
console.log(`\nDescriptive (after verdict): average EWMA correlation at week end, worst 5% of EW9 weeks (${worstN}) ${stress.avgCorrAtWeekEnd.worst5pct} vs all ${weekly.length} weeks ${stress.avgCorrAtWeekEnd.allWeeks}; at origin ${stress.avgCorrAtOrigin.worst5pct} vs ${stress.avgCorrAtOrigin.allWeeks}.`);

// ---------- site use per kill ----------
const siteUse = HORIZONS.map((hz) => {
  const c1 = rangeResults.filter((r) => r.horizon === hz.id && r.model === "C1");
  const c2 = rangeResults.filter((r) => r.horizon === hz.id && r.model === "C2");
  const c2Calibrated = !isVoid && c2.every((r) => r.calibrated);
  let trackerRange = "none";
  let wording = "No tracker range. The model-portfolio swing keeps the label 'past 60 days, a description'.";
  if (helpsByHorizon[hz.id] && rangePassByHorizon[hz.id]) { trackerRange = "C1"; wording = "Tracker range from C1, labelled as an extension of the tested result to the user's own weights."; }
  else if (!helpsByHorizon[hz.id] && c2Calibrated) { trackerRange = "C2"; wording = "Tracker range from C2 (long-run correlation), labelled as an extension to the user's own weights; say 'how closely funds move together was not forecastable beyond its usual level'."; }
  else if (!helpsByHorizon[hz.id]) {
    const why = c2.some((r) => r.verdict === "not calibrated") ? `C2's ranges are not calibrated (${c2.map((r) => `${r.portfolio} ${r.verdict}`).join(", ")})` : `too little clean history to test C2's ranges (${c2.map((r) => `${r.portfolio} ${r.verdict}`).join(", ")})`;
    wording = `How closely funds move together was not forecastable beyond its usual level. No tracker range: ${why}. The model-portfolio swing keeps the label 'past 60 days, a description'.`;
  }
  return { horizon: hz.id, comovementHelps: helpsByHorizon[hz.id], c1RangesCalibrated: rangePassByHorizon[hz.id], c2RangesCalibrated: c2Calibrated, trackerRange, wording };
});

const pass = !isVoid && helpsByHorizon.weekly && helpsByHorizon.monthly;
const result = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  inputs,
  touchedBy: "The nine funds: next-month daily swing read by 2026-12-01-below-line-swing; a normal s60-based crossing chance scored by 2026-12-01-check-flip-chance; SPY, IWM, GLD and TLT 5-day low/high levels read for 2023-2026 by the unregistered entry-level work. The unregistered scripts/backtest-portfolio.mjs compared a 60-day swing of the equal-risk nine-fund mix with the next month's swing, 2007-2026, so the portfolio-swing question on these funds is not unseen.",
  data: { commonRows: T, from: dates[0], to: dates[T - 1], maxGapDays: maxGap, maxGapAt, dropped, notOnCommonDate: notCommon, spikes },
  shape,
  method: "Daily log returns between consecutive common rows. Portfolio return r_p = ln(sum w_k A_k,t / A_k,t-1), rebalanced daily. RV = sum r_p^2 over the target rows; F = n x v. QLIKE = RV/F - ln(RV/F) - 1. C1: EWMA covariance (0.94), started with the sample covariance (n-1) of the first 22 returns. C2: C1's variances with the expanding sample correlation of all returns through the origin. C3: zero correlation. C4: sample variance (n-1) of the last 60 simple daily returns of the blend, as portfolio.ts portfolioSwing. Deciding SE = larger of Newey-West (lag 6 weeks / 4 months) and a circular block bootstrap (26 weeks / 12 months, 2,000 draws).",
  passRule: register.passRule,
  smallestDetectable: comovement.map((c) => ({ portfolio: c.portfolio, horizon: c.horizon, c1VsC2: c.halves.map((x) => x.gains.c1VsC2.smallestDetectable) })),
  placebo: { method: register.placebo, cells: placebo, void: isVoid },
  comovement,
  helpsByHorizon,
  ranges: rangeResults,
  rangePassByHorizon,
  siteUse,
  mustAlsoReport: {
    qlikePerHalf: "In comovement[].halves[].qlike (C1-C4, both SEs) and .gains (C1 against C2, C3 and C4).",
    stressCorrelation: stress,
    coveragePerTercile: "In ranges[].terciles.",
    originsWithoutRange: rangeResults.map((r) => ({ portfolio: r.portfolio, horizon: r.horizon, model: r.model, tooFewZ: r.originsWithoutRange.tooFewZ, rvZero: r.originsWithoutRange.rvZero, examPeriods: r.originsWithoutRange.examPeriods })),
    userWeights: "The user's own weights differ from EW9 and 60/40. Any range on the holdings tracker is an extension of this result to other weights and must say so.",
  },
  pass,
  verdict: isVoid ? "void: the whole-day placebo beat the pass bar too often" : pass ? "co-movement forecast helps (weekly and monthly)" : `co-movement forecast helps: weekly ${helpsByHorizon.weekly ? "yes" : "no"}, monthly ${helpsByHorizon.monthly ? "yes" : "no"}`,
  killText: pass ? null : register.kill,
};
console.log(`\nTOP-LEVEL PASS (EW9 C1 beats C2 weekly and monthly, 60/40 same way, not void): ${pass}`);

// ---------- write the TS results ----------
const TYPE = `export type ComovementStat = { mean: number | null; seNeweyWest: number | null; seBootstrap: number | null; se: number | null; t: number | null; count: number; smallestDetectable: number | null };
export type ComovementHalf = {
  id: string; from: string; to: string; periods: number; targetRows: number;
  qlike: { C1: ComovementStat; C2: ComovementStat; C3: ComovementStat; C4: ComovementStat };
  gains: { c1VsC2: ComovementStat; c1VsC3: ComovementStat; c1VsC4: ComovementStat };
};
export type ComovementCell = {
  portfolio: string; horizon: string; seed: number; halves: ComovementHalf[]; tC1VsC2: (number | null)[];
  passBar: boolean; correlationMatters: boolean; correlationMattersVerdict: string;
  withoutSpikePeriods: { periodsDropped: number; tC1VsC2: (number | null)[] };
  recent: { label: string; from: string | null; to: string | null; periods: number; qlikeMean: { C1: number | null; C2: number | null; C3: number | null; C4: number | null }; c1VsC2: ComovementStat };
  verdict: string;
};
export type ComovementTail = ComovementStat & { observedMisses: number; expectedMisses: number | null };
export type ComovementLevel = {
  level: number;
  halves: { id: string; periods: number; coverage: number | null; lower: ComovementTail; upper: ComovementTail }[];
  pooled: { periods: number; coverage: ComovementStat; lowerMiss: number | null; upperMiss: number | null; lowerMissCount: number; upperMissCount: number; expectedMissCountPerTail: number | null; meanWidth: number | null };
};
export type ComovementRange = {
  portfolio: string; horizon: string; model: string; deciding: boolean; seeds: number[];
  zRefits: { year: number; zCount: number; quantiles: (number | null)[] | null }[]; minimumZ: number;
  originsWithoutRange: { tooFewZ: number; rvZero: number; examPeriods: number };
  rangePeriods: number; halfPeriods: number[];
  powerGate: { countBasedTwoSE: number | null; decidingTwoSE: number | null; limit: number; holds: boolean };
  levels: ComovementLevel[]; ci80: (number | null)[] | null;
  terciles: { label: string; periods: number; coverage80: ComovementStat; within: boolean }[]; unlabelled: number;
  checks: { powerGate: boolean; tails: boolean; coverage80Interval: boolean; coverage50: boolean; coverage95: boolean; tailRates: boolean; terciles: boolean };
  verdict: string; calibrated: boolean;
  recent: { label: string; periods: number; withoutRange: number; coverage: { p50: number | null; p80: number | null; p95: number | null } };
};
type DroppedRows = { nullClose: number; nullAdjclose: number; onOrAfterCutoff: number; duplicateDate: number; nonPositive: number };
type ShapeRow = { examPeriods: number; firstHalf: number; secondHalf: number; split: string | null; skippedTooFewRows: number; rvZero: number[]; noForecast: number[]; recentPeriods: number; meanTargetRows: number };
type CorrPair = { worst5pct: number | null; allWeeks: number | null };
export type PortfolioComovement = {
  generatedAt: string; registerId: string; registered: string;
  inputs: { file: string; sha256: string; bytes: number }[];
  touchedBy: string;
  data: { commonRows: number; from: string; to: string; maxGapDays: number; maxGapAt: string; dropped: Record<string, DroppedRows>; notOnCommonDate: Record<string, number>; spikes: { fund: string; date: string; logReturn: number }[] };
  shape: { weekly: ShapeRow; monthly: ShapeRow };
  method: string; passRule: string;
  smallestDetectable: { portfolio: string; horizon: string; c1VsC2: (number | null)[] }[];
  placebo: { method: string; cells: { portfolio: string; horizon: string; replicates: number; beatsAtPassBar: number; positiveBothHalves: number; void: boolean }[]; void: boolean };
  comovement: ComovementCell[];
  helpsByHorizon: { weekly: boolean; monthly: boolean };
  ranges: ComovementRange[];
  rangePassByHorizon: { weekly: boolean; monthly: boolean };
  siteUse: { horizon: string; comovementHelps: boolean; c1RangesCalibrated: boolean; c2RangesCalibrated: boolean; trackerRange: string; wording: string }[];
  mustAlsoReport: {
    qlikePerHalf: string;
    stressCorrelation: { note: string; weeks: number; worstWeeks: number; avgCorrAtOrigin: CorrPair; avgCorrAtWeekEnd: CorrPair; spyIefCorrAtWeekEnd: CorrPair };
    coveragePerTercile: string;
    originsWithoutRange: { portfolio: string; horizon: string; model: string; tooFewZ: number; rvZero: number; examPeriods: number }[];
    userWeights: string;
  };
  pass: boolean; verdict: string; killText: string | null;
};
`;
const text = `// Generated by \`node scripts/backtest-portfolio-comovement.mjs\`. Do not edit by hand.\n${TYPE}\nexport const portfolioComovement: PortfolioComovement = ${JSON.stringify(result, null, 1)};\n`;
const target = root("src/lib/portfolio-comovement-results.ts");
writeFileSync(target, text);
console.log(`Wrote ${target} (${(text.length / 1024).toFixed(1)} KB).`);

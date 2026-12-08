// Scores the two models4 tests registered in research/register.json (commit "Register models4 tests before fitting")
// before this script existed:
//   2026-12-08-m4-vol-forecast-history     boosted trees on HAR residuals vs HAR-RV, 20-session realised variance
//   2026-12-08-m4-direction-once-history   SPY next-5-session direction with one logistic model, tested once
// Writes src/lib/models4-results.ts. OFFLINE: reads only data/cache. Design: research/models4-design.md.
//
//   node --experimental-strip-types scripts/backtest-models4.mjs [--vol-only|--dir-only] [--paths N]
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// Both
// - A "session" of a series is a day with a positive close whose close differs from the previous kept close: days that
//   repeat the previous close exactly (holiday rows in index and fund files) are dropped before anything is computed,
//   so no zero return enters a logarithm. Dates are the exchange's local day (timestamp + the file's gmtoffset).
// - Two-sided normal p from each Newey-West t; the family primary p is the larger (M4-VOL) or largest (M4-DIR) half p.
// M4-VOL
// - Class of each symbol (CLASS below) fixed here. xasset OHLC file preferred over the below-line file for the same
//   symbol; adjusted close where the file has one, else close.
// - A training row for the refit at 1 January Y is a decision whose label's last session index is at most (index of
//   the series' first session on or after Y-01-01) - 20. Decisions dated in year Y are predicted by that refit.
// - The weekly key is the Monday of the decision's ISO week; a week belongs to the half its Monday falls in.
// - VIX: data/cache/xasset-cboe-VIX.csv closes (1990 on); a decision before the first VIX close has no VIX features
//   (NaN goes to the trees' left branch; HAR does not use VIX). Rows before 1990-04 are therefore training-only.
// - Placebo: each path redraws, per row, one other decision of the same series (uniform, seed 20261208 + path) and uses
//   that decision's non-class features for the trees; HAR is the real one. 60 rounds, all other settings unchanged.
// - Report-only vol-targeting: SPY decisions, weight min(1.5, 0.15 / sqrt(exp(yhat) * 252 / 20)), held to the next SPY
//   decision; return w * r(5 sessions) - 0.0002 * |w - w_prev|.
// M4-DIR
// - SPY session t is a decision when t >= 250 (0-based) and (t - 250) % 5 == 0 and t + 5 exists; decisions from
//   1994-01-01. Refit years from 2000; earlier decisions are not predicted (warm-up, not scored).
// - Bills: IRX close on or before t, / 100 x 5 / 252 for the 5 sessions.
// - Platt (reported only) is fitted at each refit on the earlier refits' out-of-sample chances and labels (needs 100).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { benjaminiHochberg, deflatedSharpe, gbtFit, gbtPredict, mulberry32, neweyWestT, olsFit, plattFit, pTwoSided, regressionGain, reliability } from "../src/lib/harness.ts";
import { logisticModel } from "../src/lib/model-eval.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const DIR = `${CACHE}models4/`;
const OUT = at("../src/lib/models4-results.ts");
const ID_VOL = "2026-12-08-m4-vol-forecast-history";
const ID_DIR = "2026-12-08-m4-direction-once-history";
const args = process.argv.slice(2);
const PATHS = args.includes("--paths") ? Number(args[args.indexOf("--paths") + 1]) : 200;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

export function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(DIR, { recursive: true });
  const f = `${DIR}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

// ------------------------------------------------------------------ data

const CLASS = {
  equity: ["SPY", "QQQ", "IWM", "DIA", "MDY", "EFA", "EEM", "EWJ", "EWG", "EWU", "EWC", "EWA", "VEIEX", "GSPC", "IXIC", "RUT", "VGSIX", "VNQ"],
  bond: ["IEF", "TLT", "LQD", "HYG", "VFITX", "VUSTX"],
  commodity: ["GLD", "SLV", "USO", "DBC", "CL_F", "GC_F", "SPGSCI"],
  currency: ["DX-Y_NYB", "UUP"],
  coin: ["BTC-USD", "ETH-USD"],
};
const CLASSES = Object.keys(CLASS);
const classOf = (sym) => (sym.startsWith("idx-") ? "equity" : CLASSES.find((c) => CLASS[c].includes(sym)) ?? null);
const EXCLUDE = new Set(["VIX", "VIX1D", "VIX9D", "BIL"]);

function localDay(ts, off) {
  return new Date((ts + (off ?? 0)) * 1000).toISOString().slice(0, 10);
}

/** [[day, close]] from a Yahoo chart file (adjclose when present). */
function chartCloses(path) {
  const r = JSON.parse(readFileSync(path, "utf8")).chart.result[0];
  const off = r.meta?.gmtoffset ?? 0;
  const adj = r.indicators.adjclose?.[0]?.adjclose;
  const cl = r.indicators.quote[0].close;
  return r.timestamp.map((t, i) => [localDay(t, off), adj?.[i] ?? cl[i]]);
}

/** Sessions: positive closes, one per day (last wins), repeats of the previous close dropped. */
export function sessions(rows) {
  const byDay = new Map();
  for (const [d, c] of rows) if (Number.isFinite(c) && c > 0) byDay.set(d, c);
  const out = [];
  for (const d of [...byDay.keys()].sort()) {
    const c = byDay.get(d);
    if (out.length && out[out.length - 1][1] === c) continue;
    out.push([d, c]);
  }
  return out;
}

function loadSeries() {
  const files = readdirSync(CACHE);
  const series = new Map();
  for (const f of files) {
    const m = /^xasset-yahoo-(.+)\.json$/.exec(f);
    if (!m || EXCLUDE.has(m[1])) continue;
    if (!classOf(m[1])) continue;
    series.set(m[1], sessions(chartCloses(CACHE + f)));
  }
  for (const f of files) {
    const m = /^below-line-swing-yahoo-(.+)\.json$/.exec(f);
    if (!m || EXCLUDE.has(m[1]) || series.has(m[1]) || !classOf(m[1])) continue;
    series.set(m[1], sessions(JSON.parse(readFileSync(CACHE + f, "utf8"))));
  }
  return series;
}

function loadVix() {
  const lines = readFileSync(`${CACHE}xasset-cboe-VIX.csv`, "utf8").trim().split(/\r?\n/).slice(1);
  const out = [];
  for (const l of lines) {
    const [d, , , , c] = l.split(",");
    const [mm, dd, yy] = d.split("/");
    const v = Number(c);
    if (v > 0) out.push([`${yy}-${mm}-${dd}`, v]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** Index of the last row with day <= d (rows sorted), or -1. */
function lastOnOrBefore(rows, d) {
  let lo = 0, hi = rows.length - 1, ans = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (rows[m][0] <= d) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans;
}

function mondayOf(day) {
  const t = Date.parse(`${day}T00:00:00Z`);
  const wd = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - wd * 86400000).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ M4-VOL

const VOL_FEATURES = ["lnRV1", "lnRV5", "lnRV22", "lnRV66", "lnDown22", "lnAbsR", "ret22", "lnVix", "vixDev", ...CLASSES.map((c) => `is_${c}`)];
const MONO = VOL_FEATURES.map((f) => (["lnRV1", "lnRV5", "lnRV22", "lnRV66", "lnDown22", "lnVix"].includes(f) ? 1 : 0));
const VOL_RULE = { loss: "squared", rounds: 300, rate: 0.05, depth: 3, minLeaf: 200, bins: 32, subsample: 0.5, monotone: MONO };

export function volRows(series, vix) {
  const lnVix = vix.map(([d, v]) => [d, Math.log(v)]);
  const vixMean = lnVix.map((_, i) => {
    if (i < 65) return null;
    let s = 0;
    for (let j = i - 65; j <= i; j++) s += lnVix[j][1];
    return s / 66;
  });
  const rows = [];
  for (const [sym, ses] of series) {
    const cls = classOf(sym);
    const r = ses.map((x, i) => (i ? Math.log(x[1] / ses[i - 1][1]) : 0));
    const r2 = r.map((x) => x * x);
    const cum = [0];
    for (let i = 0; i < r2.length; i++) cum.push(cum[i] + r2[i]);
    const dn = r.map((x) => (x < 0 ? x * x : 0));
    const cumDn = [0];
    for (let i = 0; i < dn.length; i++) cumDn.push(cumDn[i] + dn[i]);
    // mean of r2 over j in (i-k, i]  => (cum[i+1] - cum[i+1-k]) / k
    const rv = (i, k) => (20 * (cum[i + 1] - cum[i + 1 - k])) / k;
    for (let i = 66; i + 20 < ses.length; i += 5) {
      const day = ses[i][0];
      const vi = lastOnOrBefore(lnVix, day);
      const y = Math.log(1e-10 + (cum[i + 21] - cum[i + 1]));
      const f = {
        lnRV1: Math.log(rv(i, 1)),
        lnRV5: Math.log(rv(i, 5)),
        lnRV22: Math.log(rv(i, 22)),
        lnRV66: Math.log(rv(i, 66)),
        lnDown22: Math.log(1e-12 + (20 * (cumDn[i + 1] - cumDn[i + 1 - 22])) / 22),
        lnAbsR: Math.log(Math.abs(r[i]) + 1e-6),
        ret22: Math.log(ses[i][1] / ses[i - 22][1]),
        lnVix: vi >= 0 ? lnVix[vi][1] : NaN,
        vixDev: vi >= 0 && vixMean[vi] != null ? lnVix[vi][1] - vixMean[vi] : NaN,
      };
      for (const c of CLASSES) f[`is_${c}`] = cls === c ? 1 : 0;
      rows.push({ sym, i, day, exitIdx: i + 20, y, f, r5: ses[i + 5] ? Math.log(ses[i + 5][1] / ses[i][1]) : null });
    }
  }
  return rows;
}

function scoreVol(series, vix) {
  const hash = guard(ID_VOL);
  const rows = volRows(series, vix);
  const symbols = [...series.keys()].sort();
  log(`M4-VOL: ${symbols.length} series, ${rows.length} decisions`);
  const firstIdxOnOrAfter = new Map(); // sym -> year -> index
  for (const [sym, ses] of series) {
    const m = new Map();
    for (let i = 0; i < ses.length; i++) {
      const yr = Number(ses[i][0].slice(0, 4));
      if (!m.has(yr)) m.set(yr, i);
    }
    firstIdxOnOrAfter.set(sym, m);
  }
  const cutoffIdx = (sym, year) => {
    const m = firstIdxOnOrAfter.get(sym);
    if (m.has(year)) return m.get(year) - 20;
    // The series has no session in that year: every earlier label qualifies if it ended 20 sessions before its end.
    return series.get(sym).length - 21;
  };
  const k = VOL_FEATURES.length;
  const lastYear = Number(rows.reduce((a, r) => (r.day > a ? r.day : a), "0000").slice(0, 4));
  const harPred = new Float64Array(rows.length).fill(NaN);
  const candPred = new Float64Array(rows.length).fill(NaN);
  const persist = Float64Array.from(rows, (r) => r.f.lnRV22);
  const harX = (r) => [1, r.f.lnRV1, r.f.lnRV5, r.f.lnRV22];
  const featX = (r) => VOL_FEATURES.map((n) => r.f[n]);
  const placeboT = [];
  const rndP = Array.from({ length: PATHS }, (_, p) => mulberry32(20261208 + p));
  const placeboPred = Array.from({ length: PATHS }, () => new Float64Array(rows.length).fill(NaN));
  const bySym = new Map();
  rows.forEach((r, j) => {
    if (!bySym.has(r.sym)) bySym.set(r.sym, []);
    bySym.get(r.sym).push(j);
  });
  const refits = [];
  for (let year = 2008; year <= lastYear; year++) {
    const train = [];
    const test = [];
    rows.forEach((r, j) => {
      if (r.exitIdx <= cutoffIdx(r.sym, year)) train.push(j);
      if (Number(r.day.slice(0, 4)) === year) test.push(j);
    });
    if (!test.length) continue;
    const n = train.length;
    const XH = new Float64Array(n * 4);
    const yv = new Float64Array(n);
    train.forEach((j, a) => {
      harX(rows[j]).forEach((v, c) => (XH[a * 4 + c] = v));
      yv[a] = rows[j].y;
    });
    const w = olsFit(XH, yv, n, 4);
    const harTrain = new Float64Array(n);
    for (let a = 0; a < n; a++) harTrain[a] = w[0] + w[1] * XH[a * 4 + 1] + w[2] * XH[a * 4 + 2] + w[3] * XH[a * 4 + 3];
    const XF = new Float64Array(n * k);
    train.forEach((j, a) => featX(rows[j]).forEach((v, c) => (XF[a * k + c] = v)));
    const t0 = Date.now();
    const model = gbtFit(XF, yv, n, k, 20261208, VOL_RULE, harTrain);
    const nt = test.length;
    const XT = new Float64Array(nt * k);
    const harT = new Float64Array(nt);
    test.forEach((j, a) => {
      featX(rows[j]).forEach((v, c) => (XT[a * k + c] = v));
      const h = harX(rows[j]);
      harT[a] = w[0] + w[1] * h[1] + w[2] * h[2] + w[3] * h[3];
    });
    const pc = gbtPredict(model, XT, nt, k, harT);
    test.forEach((j, a) => {
      harPred[j] = harT[a];
      candPred[j] = pc[a];
    });
    refits.push({ year, train: n, test: nt, har: Array.from(w, r6), ms: Date.now() - t0 });
    log(`  refit ${year}: train ${n}, test ${nt}, ${Date.now() - t0} ms`);
    // Placebo paths: non-class features from another decision of the same series.
    const nonClass = VOL_FEATURES.map((nm) => !nm.startsWith("is_"));
    for (let p = 0; p < PATHS; p++) {
      const rnd = rndP[p];
      const draw = (j) => {
        const pool = bySym.get(rows[j].sym);
        return pool[Math.floor(rnd() * pool.length)];
      };
      const XP = new Float64Array(n * k);
      train.forEach((j, a) => {
        const src = rows[draw(j)];
        VOL_FEATURES.forEach((nm, c) => (XP[a * k + c] = nonClass[c] ? src.f[nm] : rows[j].f[nm]));
      });
      const mp = gbtFit(XP, yv, n, k, 20261208 + p, { ...VOL_RULE, rounds: 60 }, harTrain);
      const XPT = new Float64Array(nt * k);
      test.forEach((j, a) => {
        const src = rows[draw(j)];
        VOL_FEATURES.forEach((nm, c) => (XPT[a * k + c] = nonClass[c] ? src.f[nm] : rows[j].f[nm]));
      });
      const pp = gbtPredict(mp, XPT, nt, k, harT);
      test.forEach((j, a) => (placeboPred[p][j] = pp[a]));
    }
    if (PATHS) log(`  placebo ${PATHS} paths for ${year} done`);
  }
  const last = rows.filter((_, j) => Number.isFinite(candPred[j])).reduce((a, r) => (r.day > a ? r.day : a), "0000");
  const halves = [["2008-01-01", "2016-12-31"], ["2017-01-01", last]];
  const scored = rows.map((r, j) => ({ r, j })).filter(({ j }) => Number.isFinite(candPred[j]));
  const keyRows = (pred, base) => scored.map(({ r, j }) => ({ key: mondayOf(r.day), y: r.y, base: base[j], cand: pred[j] }));
  // Halves by the week's Monday: regressionGain filters keys within [from, to].
  const vsHar = regressionGain(keyRows(candPred, harPred), 4, halves);
  const vsPersist = regressionGain(keyRows(candPred, persist), 4, halves);
  const harVsPersist = regressionGain(keyRows(harPred, persist), 4, halves);
  let pHalf = 0, pBoth = 0;
  for (let p = 0; p < PATHS; p++) {
    const g = regressionGain(keyRows(placeboPred[p], harPred), 4, halves);
    const t1 = g.halves[0].nw.t ?? 0, t2 = g.halves[1].nw.t ?? 0;
    placeboT.push([r4(t1), r4(t2)]);
    if (t1 > 2) pHalf++;
    if (t2 > 2) pHalf++;
    if (t1 > 2 && t2 > 2) pBoth++;
  }
  const placeboHalfShare = PATHS ? pHalf / (2 * PATHS) : null;
  const placeboBothShare = PATHS ? pBoth / PATHS : null;
  const voidd = PATHS ? placeboHalfShare > 0.07 || placeboBothShare > 0.01 : null;
  const tHalves = vsHar.halves.map((h) => h.nw.t);
  const primaryP = Math.max(...vsHar.halves.map((h) => h.p ?? 1));
  const barBoth = vsHar.halves.every((h) => h.nw.mean > 0 && (h.nw.t ?? 0) >= 2);
  const barRel = vsHar.relReduction >= 0.01;
  const barPersist = vsPersist.pooled.mean > 0 && (vsPersist.pooled.t ?? 0) >= 2;
  // Report only: SPY vol targeting with each forecast.
  const spy = scored.filter(({ r }) => r.sym === "SPY").sort((a, b) => (a.r.day < b.r.day ? -1 : 1));
  const target = (pred) => {
    let prev = null;
    const out = [];
    for (const { r, j } of spy) {
      if (r.r5 == null) continue;
      const sig = Math.sqrt((Math.exp(pred[j]) * 252) / 20);
      const w = Math.min(1.5, 0.15 / sig);
      out.push(w * r.r5 - (prev == null ? 0 : 0.0002 * Math.abs(w - prev)));
      prev = w;
    }
    return out;
  };
  const tc = target(candPred), th = target(harPred);
  const sharpe = (xs) => {
    const m = xs.reduce((a, x) => a + x, 0) / xs.length;
    const s = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
    return r4((m / s) * Math.sqrt(52));
  };
  return {
    id: ID_VOL,
    registerHash: hash,
    symbols,
    classes: Object.fromEntries(symbols.map((s) => [s, classOf(s)])),
    decisions: rows.length,
    scoredDecisions: scored.length,
    lastDecision: last,
    refits,
    halves,
    vsHar: summarizeGain(vsHar),
    vsPersistence: summarizeGain(vsPersist),
    harVsPersistence: summarizeGain(harVsPersist),
    placebo: { paths: PATHS, shareHalfOver2: r4(placeboHalfShare), shareBothOver2: r4(placeboBothShare), void: voidd, tByPath: placeboT.slice(0, 20) },
    bar: { bothHalvesT2: barBoth, relReductionAtLeast1pct: barRel, beatsPersistenceT2: barPersist },
    tHalves: tHalves.map(r4),
    primaryP: r6(primaryP),
    spyVolTargetReportOnly: { weeks: tc.length, sharpeCandidate: sharpe(tc), sharpeHar: sharpe(th), meanWeeklyCandidate: r6(tc.reduce((a, x) => a + x, 0) / tc.length), meanWeeklyHar: r6(th.reduce((a, x) => a + x, 0) / th.length), costPerWeightChange: 0.0002 },
  };
}

function summarizeGain(g) {
  return {
    rows: g.n,
    weeks: g.dates,
    mseBaseline: r6(g.mseBase),
    mseCandidate: r6(g.mseCand),
    relReduction: r6(g.relReduction),
    pooled: { mean: r6(g.pooled.mean), t: r4(g.pooled.t), weeks: g.pooled.n },
    halves: g.halves.map((h) => ({ from: h.from, to: h.to, weeks: h.dates, mean: r6(h.nw.mean), t: r4(h.nw.t), p: r6(h.p) })),
  };
}

// ------------------------------------------------------------------ M4-DIR

function yahooCloses(path) {
  return sessions(chartCloses(path));
}

const DIR_FEATURES = ["r1", "r5", "r20", "r60", "r250", "lnRV22", "lnVix", "dVix5", "lnMa200", "term"];

function scoreDir(vix) {
  const hash = guard(ID_DIR);
  const spy = sessions(JSON.parse(readFileSync(`${CACHE}below-line-swing-yahoo-SPY.json`, "utf8")));
  const tnx = yahooCloses(`${CACHE}history-us-yahoo-TNX-from1927.json`);
  const irx = yahooCloses(`${CACHE}history-us-yahoo-IRX-from1927.json`);
  const lnVix = vix.map(([d, v]) => [d, Math.log(v)]);
  const c = spy.map((x) => x[1]);
  const lr = (a, b) => Math.log(c[a] / c[b]);
  const rows = [];
  for (let t = 250; t + 5 < spy.length; t += 5) {
    const day = spy[t][0];
    if (day < "1994-01-01") continue;
    let s2 = 0;
    for (let j = t - 21; j <= t; j++) s2 += lr(j, j - 1) ** 2;
    let ma = 0;
    for (let j = t - 199; j <= t; j++) ma += c[j];
    ma /= 200;
    const vi = lastOnOrBefore(lnVix, day);
    const vix5 = lastOnOrBefore(lnVix, spy[t - 5][0]);
    const ti = lastOnOrBefore(tnx, day), ii = lastOnOrBefore(irx, day);
    const f = {
      r1: lr(t, t - 1),
      r5: lr(t, t - 5),
      r20: lr(t, t - 20),
      r60: lr(t, t - 60),
      r250: lr(t, t - 250),
      lnRV22: Math.log(s2 / 22),
      lnVix: vi >= 0 ? lnVix[vi][1] : null,
      dVix5: vi >= 0 && vix5 >= 0 ? lnVix[vi][1] - lnVix[vix5][1] : null,
      lnMa200: Math.log(c[t] / ma),
      term: ti >= 0 && ii >= 0 ? tnx[ti][1] - irx[ii][1] : null,
    };
    const ret = c[t + 5] / c[t] - 1;
    const bill = ii >= 0 ? (irx[ii][1] / 100) * (5 / 252) : 0;
    rows.push({ day, symbol: "SPY", features: f, exitDay: spy[t + 5][0], exitT: t + 5, t, y: ret > 0 ? 1 : 0, ret, bill });
  }
  const model = logisticModel(DIR_FEATURES, { l2: 1 });
  const p = new Float64Array(rows.length).fill(NaN);
  const base = new Float64Array(rows.length).fill(NaN);
  const platt = new Float64Array(rows.length).fill(NaN);
  const lastYear = Number(rows[rows.length - 1].day.slice(0, 4));
  for (let year = 2000; year <= lastYear; year++) {
    const firstT = spy.findIndex((x) => x[0] >= `${year}-01-01`);
    if (firstT < 0) break;
    const train = [];
    const test = [];
    rows.forEach((r, j) => {
      if (r.exitT <= firstT - 5) train.push(j);
      if (r.day.startsWith(String(year))) test.push(j);
    });
    const f = model.fit(rows, train);
    if (!f) continue;
    const br = train.reduce((a, j) => a + rows[j].y, 0) / train.length;
    const prior = rows.map((_, j) => j).filter((j) => Number.isFinite(p[j]) && rows[j].exitT <= firstT - 5);
    const pl = prior.length >= 100 ? plattFit(prior.map((j) => p[j]), prior.map((j) => rows[j].y)) : null;
    for (const j of test) {
      p[j] = f(rows[j], j);
      base[j] = br;
      platt[j] = pl ? pl.apply(p[j]) : NaN;
    }
  }
  const scored = rows.map((r, j) => ({ r, j })).filter(({ j }) => Number.isFinite(p[j]));
  // Strategy series in decision order (switch cost on changes between SPY and bills).
  let prevIn = null;
  const brierGain = [];
  const retGain = [];
  for (const { r, j } of scored) {
    const inn = p[j] > 0.5;
    const cost = prevIn == null || prevIn === inn ? 0 : 0.0002;
    prevIn = inn;
    const cr = (inn ? r.ret : r.bill) - cost;
    retGain.push({ day: r.day, v: cr - r.ret });
    brierGain.push({ day: r.day, v: (base[j] - r.y) ** 2 - (p[j] - r.y) ** 2 });
  }
  const last = scored[scored.length - 1].r.day;
  const halves = [["2006-01-01", "2015-12-31"], ["2016-01-01", last]];
  const inHalf = (xs, [a, b]) => xs.filter((x) => x.day >= a && x.day <= b).map((x) => x.v);
  const stat = (xs) => {
    const nw = neweyWestT(xs, 1);
    return { n: nw.n, mean: r6(nw.mean), t: r4(nw.t), p: r6(pTwoSided(nw.t)) };
  };
  const a = halves.map((h) => stat(inHalf(brierGain, h)));
  const b = halves.map((h) => stat(inHalf(retGain, h)));
  const all = [...a, ...b];
  const primaryP = Math.max(...all.map((x) => x.p ?? 1));
  const pass = all.every((x) => x.mean > 0 && (x.t ?? 0) >= 2);
  // Placebo: labels and returns circularly shifted by 26-260 decisions, same refits.
  let pHalf = 0, pBoth = 0;
  for (let path = 0; path < PATHS; path++) {
    const rnd = mulberry32(20261209 + path);
    const shift = 26 + Math.floor(rnd() * 235);
    const n = rows.length;
    const shifted = rows.map((r, j) => ({ ...r, y: rows[(j + shift) % n].y, ret: rows[(j + shift) % n].ret }));
    const pp = new Float64Array(n).fill(NaN);
    const bb = new Float64Array(n).fill(NaN);
    for (let year = 2000; year <= lastYear; year++) {
      const firstT = spy.findIndex((x) => x[0] >= `${year}-01-01`);
      if (firstT < 0) break;
      const train = [];
      const test = [];
      shifted.forEach((r, j) => {
        if (r.exitT <= firstT - 5) train.push(j);
        if (r.day.startsWith(String(year))) test.push(j);
      });
      const f = model.fit(shifted, train);
      if (!f) continue;
      const br = train.reduce((s, j) => s + shifted[j].y, 0) / train.length;
      for (const j of test) {
        pp[j] = f(shifted[j], j);
        bb[j] = br;
      }
    }
    let pin = null;
    const bg = [], rg = [];
    shifted.forEach((r, j) => {
      if (!Number.isFinite(pp[j])) return;
      const inn = pp[j] > 0.5;
      const cost = pin == null || pin === inn ? 0 : 0.0002;
      pin = inn;
      rg.push({ day: r.day, v: (inn ? r.ret : r.bill) - cost - r.ret });
      bg.push({ day: r.day, v: (bb[j] - r.y) ** 2 - (pp[j] - r.y) ** 2 });
    });
    const okHalf = halves.map((h) => (neweyWestT(inHalf(bg, h), 1).t ?? 0) > 2 && (neweyWestT(inHalf(rg, h), 1).t ?? 0) > 2);
    pHalf += okHalf.filter(Boolean).length;
    if (okHalf.every(Boolean)) pBoth++;
  }
  const placeboHalfShare = PATHS ? pHalf / (2 * PATHS) : null;
  const placeboBothShare = PATHS ? pBoth / PATHS : null;
  const ys = scored.map(({ r }) => r.y);
  const hit = scored.filter(({ r, j }) => (p[j] > 0.5) === (r.y === 1)).length / scored.length;
  const directionTests = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.filter((e) => /direction/i.test(`${e.id} ${e.claim ?? ""}`)).length;
  // Deflated Sharpe of the (b) series (call after cost minus holding), scored decisions from 2006.
  const ds = deflatedSharpe(retGain.filter((x) => x.day >= "2006-01-01").map((x) => x.v), directionTests);
  return {
    id: ID_DIR,
    registerHash: hash,
    decisions: rows.length,
    scoredDecisions: scored.length,
    lastDecision: last,
    halves,
    brierGain: a,
    returnGainAfterCost: b,
    primaryP: r6(primaryP),
    bar: { allFourT2: pass },
    hitRate: r4(hit),
    alwaysUpRate: r4(ys.reduce((s, y) => s + y, 0) / ys.length),
    shareInSpy: r4(scored.filter(({ j }) => p[j] > 0.5).length / scored.length),
    reliability: reliability(scored.map(({ j }) => p[j]), ys, 10).map((x) => ({ lo: x.lo, hi: x.hi, n: x.n, meanP: r4(x.meanP), rate: r4(x.rate) })),
    reliabilityPlatt: reliability(scored.filter(({ j }) => Number.isFinite(platt[j])).map(({ j }) => platt[j]), scored.filter(({ j }) => Number.isFinite(platt[j])).map(({ r }) => r.y), 10).map((x) => ({ lo: x.lo, hi: x.hi, n: x.n, meanP: r4(x.meanP), rate: r4(x.rate) })),
    deflatedSharpeOfCallReturns: ds ? { trials: directionTests, sr: r4(ds.sr), sr0: r4(ds.sr0), dsr: r4(ds.dsr) } : null,
    placebo: { paths: PATHS, shareHalfOver2: r4(placeboHalfShare), shareBothOver2: r4(placeboBothShare), void: PATHS ? placeboHalfShare > 0.07 || placeboBothShare > 0.01 : null },
  };
}

// ------------------------------------------------------------------ main

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const vix = loadVix();
  const out = { generatedAt: new Date().toISOString(), family: "models4-2026-12-08", vol: null, dir: null };
  const prev = existsSync(`${DIR}results.json`) ? JSON.parse(readFileSync(`${DIR}results.json`, "utf8")) : {};
  out.vol = args.includes("--dir-only") ? prev.vol ?? null : scoreVol(loadSeries(), vix);
  out.dir = args.includes("--vol-only") ? prev.dir ?? null : scoreDir(vix);
  // Family BH at q = 0.10 over the two primaries (an unscored one counts as 1).
  const ps = [out.vol?.primaryP ?? null, out.dir?.primaryP ?? null];
  const bh = benjaminiHochberg(ps, 0.1);
  const verdict = (r, k) => {
    if (!r) return "not scored";
    if (r.placebo.void) return "void (placebo)";
    const own = k === 0 ? r.bar.bothHalvesT2 && r.bar.relReductionAtLeast1pct && r.bar.beatsPersistenceT2 : r.bar.allFourT2;
    return own && bh.survives[k] ? "passed" : k === 0 ? "no improvement over HAR" : "no edge";
  };
  out.familyBh = { q: 0.1, primaries: ps, adjusted: bh.adjusted.map(r6), survives: bh.survives };
  if (out.vol) out.vol.verdict = verdict(out.vol, 0);
  if (out.dir) out.dir.verdict = verdict(out.dir, 1);
  // Ledger words (src/lib/test-ledger.ts reads these): the ledger's verdict vocabulary and one plain line per test.
  const pc = (x, d = 2) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
  const tw = (t) => `t ${t == null ? "n/a" : t.toFixed(2)}`;
  const lv = (v) => (v === "passed" ? "passed" : v === "void (placebo)" ? "void" : v === "not scored" ? "not yet run" : "did not pass");
  const why = (r) => (r.verdict === "void (placebo)" ? `The placebo reached the void line (${(r.placebo.shareHalfOver2 * 100).toFixed(1)}% of shuffled half-tests over |t| 2; the line is 7%).` : r.verdict === "passed" ? null : "The bar was not met.");
  out.ledger = {
    vol: out.vol
      ? { registerId: ID_VOL, status: "scored", verdict: lv(out.vol.verdict), why: out.vol.verdict === "void (placebo)" ? `${why(out.vol)} The shuffled paths keep each asset's class and shuffle the other inputs, so a gain they share is a per-class correction of HAR's level, not something the other inputs know.` : why(out.vol), headline: `Boosted trees on top of the standard volatility model (HAR), forecasting the next 20 sessions' swing size for ${Object.keys(out.vol.classes).length} assets weekly, refitted each January: ${out.vol.verdict.toUpperCase()}. Squared error ${(out.vol.vsHar.relReduction * 100).toFixed(1)}% lower than HAR (negative means higher) (${out.vol.vsHar.halves.map((h) => `${h.from.slice(0, 4)}-${h.to.slice(0, 4)} ${tw(h.t)}`).join(", ")}).` }
      : { registerId: ID_VOL, status: "not scored", verdict: "not yet run", why: null, headline: "Not scored yet." },
    dir: out.dir
      ? { registerId: ID_DIR, status: "scored", verdict: lv(out.dir.verdict), why: why(out.dir), headline: `One honest try at next-week direction for SPY (a logistic on 10 inputs, refitted yearly, in SPY or in bills, 0.02% a switch): ${out.dir.verdict.toUpperCase()}. Forecast-score gain ${out.dir.brierGain.map((h) => tw(h.t)).join(" / ")} and after-cost return gain ${out.dir.returnGainAfterCost.map((h) => `${pc(h.mean, 3)} a week (${tw(h.t)})`).join(" / ")} in 2006-2015 / 2016-now; right ${(out.dir.hitRate * 100).toFixed(1)}% of weeks against ${(out.dir.alwaysUpRate * 100).toFixed(1)}% for always-up.` }
      : { registerId: ID_DIR, status: "not scored", verdict: "not yet run", why: null, headline: "Not scored yet." },
  };
  mkdirSync(DIR, { recursive: true });
  writeFileSync(`${DIR}results.json`, JSON.stringify(out, null, 1));
  writeFileSync(OUT, `// Generated by scripts/backtest-models4.mjs (register entries ${ID_VOL} and ${ID_DIR}). Do not edit by hand.\n// research/models4-design.md section 4.\nexport const MODELS4_RESULTS = ${JSON.stringify(out, null, 1)} as const;\n\nexport const m4Vol = ${JSON.stringify(out.ledger.vol, null, 1)} as const;\n\nexport const m4Dir = ${JSON.stringify(out.ledger.dir, null, 1)} as const;\n`);
  log(`M4-VOL ${out.vol?.verdict}; M4-DIR ${out.dir?.verdict}`);
}

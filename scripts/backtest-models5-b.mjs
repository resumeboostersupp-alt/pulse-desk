// models5 stage B (2026-12-13): the swing-forecast upgrade, the market-state label and the cross-sectional ranker.
//
// Register ids (research/register.json; each must exist, unchanged, before its arm is scored):
//   2026-12-13-m5-vol-panel-history   pooled-panel HAR (V1, V2, V3) against the EWMA swing, 5 and 20 sessions
//   2026-12-13-m5-regime-history      calm / mixed / stressed, and the conformal stock range's coverage in each
//   2026-12-13-m5-ranker-history      ridge and gradient-boosted trees, 5 and 20 sessions, top minus bottom tenth after costs
//
// OFFLINE: reads data/cache only (PULSE_CACHE points at the folder that holds it); no network.
//   PULSE_CACHE=/path/to/data/cache nice -n 15 node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-models5-b.mjs [vol|regime|ranker]
//   M5_SMOKE=1 ... runs the mechanics on made-up random walks and writes nothing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { adaptStep, conformalBounds, ewmaVariance, intervalScore, plainBounds } from "../src/lib/conformal.ts";
import { neweyWestT } from "../src/lib/harness.ts";
import { m5Stocks } from "../src/lib/models5-ranges-results.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const SMOKE = process.env.M5_SMOKE === "1";
const OUT = here("../src/lib/models5-b-results.ts");
const WORK = `${CACHE}models5/`;
const which = process.argv[2] ?? "none";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const DAY = 86400000;
const dayNo = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
const dstr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const normP = (t) => (t == null || !Number.isFinite(t) ? 1 : 0.5 * erfc(t / Math.SQRT2));
function erfc(x) { const z = Math.abs(x), t = 1 / (1 + 0.5 * z); const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? r : 2 - r; }
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const IDS = { vol: "2026-12-13-m5-vol-panel-history", regime: "2026-12-13-m5-regime-history", ranker: "2026-12-13-m5-ranker-history" };
const RULE = Object.freeze({
  horizons: [5, 20], step: 5, minPrice: 1, minDollarVol: 1e6, lag: 4,
  vol: { minBars: 120, minTrain: 50000, trainSpanDays: 365, ridge: 1e-6, floor: 1e-8 },
  regime: { lookback: 756, minLookback: 252, minBreadth: 500, band: [0.76, 0.84], cellMin: 2000, widthRatio: 1.2, matchTol: 0.003 },
  ranker: { minBars: 253, minTrain: 100000, ridgePerRow: 0.01, trees: 60, depth: 3, lr: 0.1, minLeaf: 500, bins: 32, maxRows: 100000, seed: 20261213, placeboSeed: 20261214, costs: [0.005, 0.01], cheap: 5, tStat: 3 },
  // The M2 rule of 2026-12-12-m5-conformal-stocks-history, copied.
  m2: { windowDays: 730, warmDays: 365, minPooled: 5000, minGroup: 1000, gamma: 0.02, primary: "m2" },
});

// ------------------------------------------------------------------ register guard
function guard(id) {
  if (SMOKE) return "smoke";
  const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === id);
  if (!entry) throw new Error(`${id} is not in research/register.json: register the test before scoring it.`);
  const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  mkdirSync(WORK, { recursive: true });
  const file = `${WORK}register-hash-${id}.json`;
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    if (kept.hash !== hash) throw new Error(`${id}: the register entry changed after its first scoring run (${kept.at}). A changed test is a new entry.`);
  } else writeFileSync(file, JSON.stringify({ id, hash, at: new Date().toISOString() }));
  return hash;
}

// ------------------------------------------------------------------ loaders
/** Yahoo daily chart -> bars on the exchange's calendar day. `adj`: use adjclose for close. */
function yahooBars(path, adj = false) {
  let j;
  try { j = JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
  const res = j?.chart?.result?.[0];
  const ts = res?.timestamp, q = res?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q?.close) return null;
  const ac = res?.indicators?.adjclose?.[0]?.adjclose;
  const off = Number(res?.meta?.gmtoffset ?? 0);
  const d = [], o = [], h = [], l = [], c = [], v = [];
  let last = "";
  for (let i = 0; i < ts.length; i++) {
    const cc = adj && ac ? ac[i] : q.close[i];
    if (!(cc > 0) || !Number.isFinite(cc)) continue;
    const day = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (day <= last) continue;
    last = day;
    d.push(day); c.push(cc);
    o.push(q.open?.[i] > 0 ? q.open[i] : NaN); h.push(q.high?.[i] > 0 ? q.high[i] : NaN); l.push(q.low?.[i] > 0 ? q.low[i] : NaN);
    v.push(q.volume?.[i] > 0 ? q.volume[i] : 0);
  }
  return d.length ? { d, o: Float64Array.from(o), h: Float64Array.from(h), l: Float64Array.from(l), c: Float64Array.from(c), v: Float64Array.from(v) } : null;
}

function fakeBars(n, seed) {
  const R = rng(seed);
  const norm = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  const d = [], o = [], h = [], l = [], c = [], v = [];
  let x = 20 + 50 * R(), s2 = 0.0004;
  let t = Date.parse("2021-12-02T00:00:00Z");
  for (let i = 0; i < n; i++) {
    while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
    s2 = 0.00001 + 0.9 * s2 + 0.08 * (s2 * norm() ** 2);
    const prev = x;
    x *= Math.exp(Math.sqrt(s2) * norm());
    d.push(new Date(t).toISOString().slice(0, 10)); o.push(prev * Math.exp(0.3 * Math.sqrt(s2) * norm()));
    h.push(Math.max(prev, x) * (1 + Math.abs(Math.sqrt(s2) * norm()) / 2)); l.push(Math.min(prev, x) * (1 - Math.abs(Math.sqrt(s2) * norm()) / 2));
    c.push(x); v.push(1e6 * (1 + R()));
    t += DAY;
  }
  return { d, o: Float64Array.from(o), h: Float64Array.from(h), l: Float64Array.from(l), c: Float64Array.from(c), v: Float64Array.from(v) };
}

function earningsCalendar() {
  const dir = `${CACHE}earnings-swing-nasdaq/`;
  const by = new Map();
  for (const f of readdirSync(dir)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
    let j;
    try { j = JSON.parse(readFileSync(dir + f, "utf8")); } catch { continue; }
    const d = dayNo(j.date ?? f.slice(0, 10));
    for (const row of j.rows ?? []) {
      const s = String(row.symbol ?? "").toUpperCase();
      if (!s) continue;
      if (!by.has(s)) by.set(s, []);
      by.get(s).push(d);
    }
  }
  for (const v of by.values()) v.sort((a, b) => a - b);
  return by;
}
function anyIn(days, from, to) {
  if (!days) return false;
  let lo = 0, hi = days.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] <= from) lo = m + 1; else hi = m; }
  return lo < days.length && days[lo] <= to;
}

function loadVix() {
  const lines = readFileSync(`${CACHE}xasset-cboe-VIX.csv`, "utf8").trim().split(/\r?\n/);
  const ci = lines[0].split(",").indexOf("CLOSE");
  const days = [], vals = [];
  for (const l of lines.slice(1)) {
    const p = l.split(",");
    const [mm, dd, yy] = p[0].split("/");
    const v = Number(p[ci]);
    if (v > 0) { days.push(dayNo(`${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`)); vals.push(v); }
  }
  return (d) => { let lo = 0, hi = days.length - 1, best = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m] <= d) { best = m; lo = m + 1; } else hi = m - 1; } return best < 0 ? null : vals[best]; };
}

function shortVolume() {
  const dir = `${CACHE}squeeze-shortvol/`;
  const by = new Map(); // symbol -> Map(day -> share)
  for (const f of readdirSync(dir)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
    let j;
    try { j = JSON.parse(readFileSync(dir + f, "utf8")); } catch { continue; }
    const d = f.slice(0, 10);
    for (const [s, v] of Object.entries(j.rows ?? {})) {
      if (!(v?.[1] > 0)) continue;
      if (!by.has(s)) by.set(s, new Map());
      by.get(s).set(d, v[0] / v[1]);
    }
  }
  return by;
}

let PANEL = null;
function panel() {
  if (PANEL) return PANEL;
  let series, spy, cal;
  if (SMOKE) {
    series = Array.from({ length: 700 }, (_, j) => ({ id: `S${j}`, ...fakeBars(1255, 100 + j) }));
    spy = fakeBars(1255, 7);
    cal = new Map(series.map((s, j) => [s.id, s.d.filter((_, q) => q % 63 === j % 63).map(dayNo)]));
  } else {
    const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f));
    series = [];
    for (const f of files) {
      const s = yahooBars(CACHE + f);
      if (s) series.push({ id: f.slice("cheap-stocks-yahoo-".length, -5), ...s });
    }
    log(`stocks: ${series.length} of ${files.length} files read.`);
    spy = yahooBars(`${CACHE}xasset-yahoo-SPY.json`, true);
    cal = earningsCalendar();
  }
  const master = spy.d;
  const mIdx = new Map(master.map((d, i) => [d, i]));
  const decide = new Set(master.filter((_, j) => j % RULE.step === 0));
  for (const s of series) {
    const n = s.c.length;
    s.ret = new Float64Array(n);
    for (let t = 1; t < n; t++) s.ret[t] = Math.log(s.c[t] / s.c[t - 1]);
    s.ewma = ewmaVariance(s.ret.subarray(1)); // s.ewma[t-1] = variance through bar t
    s.sq = new Float64Array(n + 1);
    for (let t = 1; t < n; t++) s.sq[t + 1] = s.sq[t] + s.ret[t] * s.ret[t];
    s.mi = Int32Array.from(s.d, (d) => mIdx.get(d) ?? -1);
    s.at = new Int32Array(master.length).fill(-1);
    s.mi.forEach((m, i) => { if (m >= 0) s.at[m] = i; });
    s.earn = cal.get(s.id);
  }
  PANEL = { series, spy, master, mIdx, decide };
  return PANEL;
}
const rv60Of = (s, t) => Math.sqrt((s.sq[t + 1] - s.sq[t - 59]) / 60);
function eligibleAt(s, t) {
  if (s.c[t] < RULE.minPrice || t < 19) return null;
  const dv = [];
  for (let k = t - 19; k <= t; k++) dv.push(s.c[k] * s.v[k]);
  dv.sort((a, b) => a - b);
  return dv[10] >= RULE.minDollarVol ? dv[10] : null;
}

// ------------------------------------------------------------------ small linear algebra
function solve(A, b, p) {
  const M = A.slice(), x = b.slice();
  for (let i = 0; i < p; i++) {
    let piv = i;
    for (let r = i + 1; r < p; r++) if (Math.abs(M[r * p + i]) > Math.abs(M[piv * p + i])) piv = r;
    if (piv !== i) { for (let c = 0; c < p; c++) { const tmp = M[i * p + c]; M[i * p + c] = M[piv * p + c]; M[piv * p + c] = tmp; } const tb = x[i]; x[i] = x[piv]; x[piv] = tb; }
    const d = M[i * p + i];
    if (!(Math.abs(d) > 1e-300)) return null;
    for (let r = i + 1; r < p; r++) { const f = M[r * p + i] / d; if (!f) continue; for (let c = i; c < p; c++) M[r * p + c] -= f * M[i * p + c]; x[r] -= f * x[i]; }
  }
  for (let i = p - 1; i >= 0; i--) { let s = x[i]; for (let c = i + 1; c < p; c++) s -= M[i * p + c] * x[c]; x[i] = s / M[i * p + i]; }
  return x;
}
const nw = (xs) => { const r = neweyWestT(xs, RULE.lag); return { mean: r6(r.mean), t: r4(r.t), n: xs.length }; };

// ------------------------------------------------------------------ vol-panel
const VOL_COLS = ["const", "lnRV1", "lnRV5", "lnRV22", "lnPK1", "lnPK5", "lnPK22", "lnGAP5", "E", "lnVIX"];
const TRIES = { V1: [0, 1, 2, 3], V2: [0, 1, 2, 3, 4, 5, 6, 7], V3: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] };

function volRows(h) {
  const { series, decide } = panel();
  const vix = SMOKE ? () => 18 : loadVix();
  const F = RULE.vol.floor;
  const P = VOL_COLS.length;
  const cap = 1_200_000;
  const X = new Float64Array(cap * P), y = new Float64Array(cap), RV = new Float64Array(cap), fE = new Float64Array(cap), fA = new Float64Array(cap);
  const d = new Int32Array(cap), xi = new Int32Array(cap), di = new Int32Array(cap), earn = new Uint8Array(cap), rv60 = new Float64Array(cap), sid = new Int32Array(cap);
  let n = 0;
  const dropped = { zeroRV: 0, noEwma: 0, offCalendar: 0 };
  const pk = (s, k) => { const H = s.h[k], L = s.l[k]; return H > L && L > 0 ? Math.log(H / L) ** 2 / (4 * Math.LN2) : s.ret[k] ** 2; };
  series.forEach((s, j) => {
    const N = s.c.length;
    for (let t = RULE.vol.minBars; t + h < N; t++) {
      if (!decide.has(s.d[t])) continue;
      if (eligibleAt(s, t) == null) continue;
      if (s.mi[t] < 0 || s.mi[t + h] < 0) { dropped.offCalendar++; continue; }
      const sig2 = s.ewma[t - 1];
      if (!(sig2 > 0)) { dropped.noEwma++; continue; }
      let rv = 0;
      for (let k = t + 1; k <= t + h; k++) rv += s.ret[k] ** 2;
      if (!(rv > 0)) { dropped.zeroRV++; continue; }
      const m = (f, w) => { let a = 0; for (let k = t - w + 1; k <= t; k++) a += f(k); return a / w; };
      const r2 = (k) => s.ret[k] ** 2;
      const pkk = (k) => pk(s, k);
      const gap = (k) => { const o = s.o[k]; return o > 0 ? Math.log(o / s.c[k - 1]) ** 2 : 0; };
      const o = n * P;
      X[o] = 1;
      X[o + 1] = Math.log(Math.max(r2(t), F)); X[o + 2] = Math.log(Math.max(m(r2, 5), F)); X[o + 3] = Math.log(Math.max(m(r2, 22), F));
      X[o + 4] = Math.log(Math.max(pkk(t), F)); X[o + 5] = Math.log(Math.max(m(pkk, 5), F)); X[o + 6] = Math.log(Math.max(m(pkk, 22), F));
      X[o + 7] = Math.log(Math.max(m(gap, 5), F));
      const D0 = dayNo(s.d[t]), D1 = dayNo(s.d[t + h]);
      const e = anyIn(s.earn, D0, D1) ? 1 : 0;
      X[o + 8] = e;
      X[o + 9] = Math.log(vix(D0) ?? 18);
      y[n] = Math.log(rv / h); RV[n] = rv; fE[n] = h * sig2;
      let tr = 0;
      for (let k = t - 13; k <= t; k++) tr += Math.max(s.h[k], s.c[k - 1]) - Math.min(s.l[k], s.c[k - 1]);
      fA[n] = h * (tr / 14 / s.c[t]) ** 2;
      d[n] = D0; xi[n] = s.mi[t + h]; di[n] = s.mi[t]; earn[n] = e; rv60[n] = rv60Of(s, t); sid[n] = j;
      n++;
      if (n >= cap) throw new Error("row cap");
    }
  });
  return { n, P, X, y, RV, fE, fA, d, xi, di, earn, rv60, sid, dropped };
}

const qlike = (rv, f) => (f > 0 ? rv / f - Math.log(rv / f) - 1 : NaN);

function volArm() {
  const hash = guard(IDS.vol);
  const out = { registerId: IDS.vol, entrySha256: hash, generatedAt: new Date().toISOString(), horizons: [] };
  const finalFits = {};
  for (const h of RULE.horizons) {
    const R = volRows(h);
    log(`vol h=${h}: ${R.n.toLocaleString("en-US")} rows`, JSON.stringify(R.dropped));
    const { n, P, X } = R;
    // Order rows by exit index (training) and by decision index (scoring).
    const byExit = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => R.xi[a] - R.xi[b]);
    const byDec = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => R.di[a] - R.di[b]);
    const XtX = new Float64Array(P * P), Xty = new Float64Array(P);
    let used = 0, firstExitDay = null;
    const pred = { V1: new Float64Array(n).fill(NaN), V2: new Float64Array(n).fill(NaN), V3: new Float64Array(n).fill(NaN) };
    const { master } = panel();
    let lastFit = null, refits = 0;
    let k = 0;
    while (k < n) {
      const D = R.di[byDec[k]];
      const month = master[D].slice(0, 7);
      // the decisions of this month
      let k2 = k;
      while (k2 < n && master[R.di[byDec[k2]]].slice(0, 7) === month) k2++;
      const refitIdx = D; // the month's first decision
      while (used < n && R.xi[byExit[used]] <= refitIdx - h) {
        const i = byExit[used++];
        firstExitDay ??= dayNo(master[R.xi[i]]);
        const o = i * P;
        for (let a = 0; a < P; a++) { Xty[a] += X[o + a] * R.y[i]; for (let b = a; b < P; b++) XtX[a * P + b] += X[o + a] * X[o + b]; }
      }
      const span = firstExitDay == null ? 0 : dayNo(master[refitIdx]) - firstExitDay;
      if (used >= RULE.vol.minTrain && span >= RULE.vol.trainSpanDays) {
        const fits = {};
        for (const [name, cols] of Object.entries(TRIES)) {
          const p = cols.length;
          const A = new Float64Array(p * p), b = new Float64Array(p);
          cols.forEach((ca, a) => { b[a] = Xty[ca]; cols.forEach((cb, bb) => { const lo = Math.min(ca, cb), hi = Math.max(ca, cb); A[a * p + bb] = XtX[lo * P + hi] + (a === bb ? RULE.vol.ridge * used : 0); }); });
          const beta = solve(A, b, p);
          // smearing: training mean of (RV/h) / exp(yhat)
          let sm = 0;
          for (let q = 0; q < used; q++) { const i = byExit[q]; let e = 0; cols.forEach((c, a) => (e += beta[a] * X[i * P + c])); sm += Math.exp(R.y[i] - e); }
          fits[name] = { cols, beta, c: sm / used };
        }
        refits++;
        lastFit = { through: master[refitIdx], rows: used, fits };
        for (let q = k; q < k2; q++) {
          const i = byDec[q];
          for (const [name, f] of Object.entries(fits)) { let e = 0; f.cols.forEach((c, a) => (e += f.beta[a] * X[i * P + c])); pred[name][i] = h * Math.exp(e) * f.c; }
        }
      }
      k = k2;
    }
    // per-date gains
    const dates = new Map();
    const rowsAcc = { earn: { V1: [], V2: [], V3: [] }, wild: { V1: [], V2: [], V3: [] } };
    // wildest third per date by rv60
    const byDate = new Map();
    for (let i = 0; i < n; i++) if (Number.isFinite(pred.V1[i])) { if (!byDate.has(R.d[i])) byDate.set(R.d[i], []); byDate.get(R.d[i]).push(i); }
    const sortedDates = [...byDate.keys()].sort((a, b) => a - b);
    const per = [];
    let mzX = 0, mzY = 0, mzXX = 0, mzXY = 0, mzN = 0;
    const yearAcc = new Map();
    for (const D of sortedDates) {
      const ids = byDate.get(D);
      const cut = [...ids].map((i) => R.rv60[i]).sort((a, b) => a - b)[Math.floor((2 * ids.length) / 3)];
      const g = { d: D, n: ids.length, E: 0, A: 0, V1: 0, V2: 0, V3: 0, mseE: 0, mseV3: 0 };
      for (const i of ids) {
        const lE = qlike(R.RV[i], R.fE[i]), lA = qlike(R.RV[i], R.fA[i]);
        g.E += lE; g.A += Number.isFinite(lA) ? lA : 0;
        for (const v of ["V1", "V2", "V3"]) {
          const l = qlike(R.RV[i], pred[v][i]);
          g[v] += l;
          if (R.earn[i]) rowsAcc.earn[v].push(lE - l);
          if (R.rv60[i] >= cut) rowsAcc.wild[v].push(lE - l);
        }
        g.mseE += (R.RV[i] - R.fE[i]) ** 2; g.mseV3 += (R.RV[i] - pred.V3[i]) ** 2;
        mzN++; mzX += pred.V3[i]; mzY += R.RV[i]; mzXX += pred.V3[i] ** 2; mzXY += pred.V3[i] * R.RV[i];
      }
      for (const key of ["E", "A", "V1", "V2", "V3", "mseE", "mseV3"]) g[key] /= ids.length;
      per.push(g);
      const yr = dstr(D).slice(0, 4);
      const ya = yearAcc.get(yr) ?? { n: 0, gain: 0 };
      ya.n++; ya.gain += g.E - g.V3; yearAcc.set(yr, ya);
    }
    const half = Math.floor(per.length / 2);
    const tries = {};
    const prev = { V2: "V1", V3: "V2" };
    for (const v of ["V1", "V2", "V3"]) {
      const g = per.map((p) => p.E - p[v]);
      const parts = {
        overall: nw(g),
        halves: [nw(g.slice(0, half)), nw(g.slice(half))],
        earnings: { mean: r6(mean(rowsAcc.earn[v])), n: rowsAcc.earn[v].length },
        wildThird: { mean: r6(mean(rowsAcc.wild[v])), n: rowsAcc.wild[v].length },
        vsPrevious: prev[v] ? nw(per.map((p) => p[prev[v]] - p[v])) : null,
        vsAtr: nw(per.map((p) => p.A - p[v])),
        qlike: r6(mean(per.map((p) => p[v]))),
      };
      tries[v] = parts;
    }
    const mzSlope = (mzN * mzXY - mzX * mzY) / (mzN * mzXX - mzX * mzX);
    out.horizons.push({
      h, rows: R.n, dropped: R.dropped, scoredDates: per.length, scoredRows: per.reduce((s, p) => s + p.n, 0),
      from: per.length ? dstr(per[0].d) : null, to: per.length ? dstr(per.at(-1).d) : null, refits,
      qlikeEwma: r6(mean(per.map((p) => p.E))), qlikeAtr: r6(mean(per.map((p) => p.A))),
      tries,
      mseGainV3: nw(per.map((p) => p.mseE - p.mseV3)),
      mincerZarnowitzV3: r4(mzSlope),
      years: [...yearAcc].map(([year, v]) => ({ year, dates: v.n, gainV3: r6(v.gain / v.n) })),
    });
    finalFits[h] = lastFit ? { through: lastFit.through, rows: lastFit.rows, fits: Object.fromEntries(Object.entries(lastFit.fits).map(([k2, f]) => [k2, { cols: f.cols.map((c) => VOL_COLS[c]), beta: Array.from(f.beta, r6), c: r6(f.c) }])) } : null;
    // Means of the inputs in the final training set, for "the three inputs that moved the reading most".
    if (lastFit) {
      const mu = new Float64Array(P);
      let cnt = 0;
      for (let i = 0; i < n; i++) if (R.xi[i] <= panel().mIdx.get(lastFit.through) - h) { cnt++; for (let a = 0; a < P; a++) mu[a] += X[i * P + a]; }
      finalFits[h].inputMeans = Object.fromEntries(VOL_COLS.map((c, a) => [c, r6(mu[a] / cnt)]));
    }
    log(`vol h=${h}:`, JSON.stringify(out.horizons.at(-1).tries.V3.overall), "earn", out.horizons.at(-1).tries.V3.earnings.mean);
  }
  // ---- verdicts
  const verdicts = {};
  for (const v of ["V1", "V2", "V3"]) {
    const fails = [];
    for (const H of out.horizons) {
      const T = H.tries[v];
      if (!(T.overall.mean > 0 && T.overall.t >= 2)) fails.push(`h=${H.h}: gain against EWMA ${T.overall.mean} with t ${T.overall.t} (needs above 0 and t 2)`);
      else if (!T.halves.every((x) => x.mean > 0 && x.t >= 2)) fails.push(`h=${H.h}: halves ${T.halves.map((x) => `${x.mean} (t ${x.t})`).join(" / ")}`);
      else if (!(T.earnings.mean > 0 && T.wildThird.mean > 0)) fails.push(`h=${H.h}: earnings windows ${T.earnings.mean}, wildest third ${T.wildThird.mean}`);
      else if (T.vsPrevious && !(T.vsPrevious.mean > 0 && T.vsPrevious.t >= 2)) fails.push(`h=${H.h}: adds nothing over the simpler try (gain ${T.vsPrevious.mean}, t ${T.vsPrevious.t})`);
    }
    verdicts[v] = { verdict: fails.length ? "did not pass" : "passed on survivors", failed: fails[0] ?? null, primaryP: r6(Math.max(...out.horizons.map((H) => normP(H.tries[v].overall.t)))) };
  }
  out.verdicts = verdicts;
  out.finalFits = finalFits;
  return out;
}

// ------------------------------------------------------------------ regime
function regimeStates() {
  const { series, spy, master, decide } = panel();
  const n = spy.c.length;
  const r = new Float64Array(n);
  for (let t = 1; t < n; t++) r[t] = Math.log(spy.c[t] / spy.c[t - 1]);
  const v20 = new Float64Array(n).fill(NaN);
  for (let t = 20; t < n; t++) { let s = 0; for (let k = t - 19; k <= t; k++) s += r[k] * r[k]; v20[t] = Math.sqrt(s / 20); }
  const state = new Map();
  const counts = {};
  for (let t = 0; t < n; t++) {
    if (!decide.has(master[t]) || !Number.isFinite(v20[t])) continue;
    const from = Math.max(20, t - RULE.regime.lookback);
    if (t - from < RULE.regime.minLookback) continue;
    let below = 0;
    for (let k = from; k < t; k++) if (v20[k] <= v20[t]) below++;
    const pct = below / (t - from);
    let up = 0, cnt = 0;
    for (const s of series) {
      const i = s.at[t];
      if (i < 120 || eligibleAt(s, i) == null) continue;
      let m = 0;
      for (let k = i - 49; k <= i; k++) m += s.c[k];
      cnt++; if (s.c[i] > m / 50) up++;
    }
    if (cnt < RULE.regime.minBreadth) continue;
    const breadth = up / cnt;
    const st = pct >= 2 / 3 && breadth < 0.5 ? "stressed" : pct < 1 / 3 && breadth >= 0.5 ? "calm" : "mixed";
    state.set(dayNo(master[t]), { st, pct: r4(pct), breadth: r4(breadth) });
    counts[st] = (counts[st] ?? 0) + 1;
  }
  return { state, counts };
}

/** The M2 range of 2026-12-12-m5-conformal-stocks-history, scored per state (a copy of that script's rule, M2 only). */
function m2ByState(rows, states) {
  const rule = RULE.m2;
  rows.sort((a, b) => a.d - b.d);
  const byExit = [...rows].sort((a, b) => a.x - b.x);
  const dates = [...new Set(rows.map((r) => r.d))];
  const roll = { q: [], head: 0 };
  const groups = new Map();
  const groupOf = (g) => { if (!groups.has(g)) groups.set(g, { q: [], head: 0 }); return groups.get(g); };
  const sortedOf = (pool) => { const a = new Float64Array(pool.q.length - pool.head); for (let j = pool.head; j < pool.q.length; j++) a[j - pool.head] = pool.q[j].z; return a.sort(); };
  let rel = 0, firstRel = null, i = 0;
  const acc = new Map();
  const cellOf = (k) => { if (!acc.has(k)) acc.set(k, { n: 0, held: { 0.5: 0, 0.8: 0, 0.95: 0 }, below: 0, above: 0, width: 0 }); return acc.get(k); };
  const alphaOf = { 0.5: 0.5, 0.8: 0.2, 0.95: 0.05 };
  for (const D of dates) {
    while (rel < byExit.length && byExit[rel].x <= D) { const r = byExit[rel++]; firstRel ??= r.x; roll.q.push(r); groupOf(r.g).q.push(r); }
    const cut = D - rule.windowDays;
    while (roll.head < roll.q.length && roll.q[roll.head].x < cut) roll.head++;
    for (const G of groups.values()) while (G.head < G.q.length && G.q[G.head].x < cut) G.head++;
    const mine = [];
    while (i < rows.length && rows[i].d === D) mine.push(rows[i++]);
    const warm = firstRel != null && D - firstRel >= rule.warmDays && roll.q.length - roll.head >= rule.minPooled;
    if (!warm || !mine.length) continue;
    const sRoll = sortedOf(roll);
    const pooled = Object.fromEntries([0.5, 0.8, 0.95].map((L) => [L, conformalBounds(sRoll, alphaOf[L])]));
    const T = new Map();
    for (const g of new Set(mine.map((r) => r.g))) {
      const G = groupOf(g);
      if (G.q.length - G.head < rule.minGroup) { T.set(g, null); continue; }
      const s = sortedOf(G);
      T.set(g, Object.fromEntries([0.5, 0.8, 0.95].map((L) => [L, conformalBounds(s, alphaOf[L])])));
    }
    const st = states.get(D)?.st ?? "unlabelled";
    for (const r of mine) {
      const b = Object.fromEntries([0.5, 0.8, 0.95].map((L) => [L, T.get(r.g)?.[L] ?? pooled[L]]));
      if (!b[0.8]) continue;
      for (const key of ["all", st]) {
        const c = cellOf(key);
        c.n++;
        for (const L of [0.5, 0.8, 0.95]) if (b[L] && r.z >= b[L].lo && r.z <= b[L].hi) c.held[L]++;
        if (r.z < b[0.8].lo) c.below++;
        if (r.z > b[0.8].hi) c.above++;
        c.width += (b[0.8].hi - b[0.8].lo) * r.k;
      }
    }
  }
  return Object.fromEntries([...acc].map(([k, c]) => [k, { n: c.n, held80: r4(c.held[0.8] / c.n), held50: r4(c.held[0.5] / c.n), held95: r4(c.held[0.95] / c.n), below80: r4(c.below / c.n), above80: r4(c.above / c.n), width80: r6(c.width / c.n) }]));
}

function regimeArm() {
  const hash = guard(IDS.regime);
  const { series, decide } = panel();
  const { state, counts } = regimeStates();
  log("regime states", JSON.stringify(counts));
  const out = { registerId: IDS.regime, entrySha256: hash, generatedAt: new Date().toISOString(), decisionDays: counts, horizons: [] };
  // the longest stressed stretch
  const sd = [...state].sort((a, b) => a[0] - b[0]);
  let best = null, cur = null;
  for (const [d, v] of sd) { if (v.st === "stressed") { cur = cur ? { ...cur, to: d, n: cur.n + 1 } : { from: d, to: d, n: 1 }; if (!best || cur.n > best.n) best = cur; } else cur = null; }
  out.longestStressed = best ? { from: dstr(best.from), to: dstr(best.to), decisions: best.n } : null;
  for (const h of RULE.horizons) {
    const rows = [];
    for (const s of series) {
      const n = s.c.length;
      if (n < 120 + h + 1) continue;
      for (let t = 120; t + h < n; t++) {
        if (!decide.has(s.d[t])) continue;
        const sig = Math.sqrt(s.ewma[t - 1]);
        if (!(sig > 0) || eligibleAt(s, t) == null) continue;
        const k = sig * Math.sqrt(h);
        const z = Math.log(s.c[t + h] / s.c[t]) / k;
        if (!Number.isFinite(z)) continue;
        const d = dayNo(s.d[t]), x = dayNo(s.d[t + h]);
        rows.push({ d, x, z, k, rv: rv60Of(s, t), earn: anyIn(s.earn, d, x) ? 1 : 0, g: "" });
      }
    }
    // swing thirds per date, as the stocks entry
    const by = new Map();
    for (const r of rows) { if (!by.has(r.d)) by.set(r.d, []); by.get(r.d).push(r); }
    for (const list of by.values()) {
      const s = list.map((r) => r.rv).sort((a, b) => a - b);
      const a = s[Math.floor(s.length / 3)], b = s[Math.floor((2 * s.length) / 3)];
      for (const r of list) r.g = `${r.earn ? "report" : "plain"}|${r.rv < a ? "calm" : r.rv < b ? "middling" : "wild"}`;
    }
    const cells = m2ByState(rows, state);
    const scored = m5Stocks.horizons.find((x) => x.h === h)?.methods?.m2?.held?.["0.8"] ?? null;
    const match = SMOKE || (scored != null && Math.abs(cells.all.held80 - scored) <= RULE.regime.matchTol);
    out.horizons.push({ h, cells, scoredEntryHeld80: scored, recomputedHeld80: cells.all.held80, match });
    log(`regime h=${h}`, JSON.stringify(cells));
    if (!match) { out.verdict = "not scored"; out.why = `The recomputed M2 coverage ${cells.all.held80} does not match the scored entry's ${scored} within ${RULE.regime.matchTol}; the run stops as registered.`; return out; }
  }
  const fails = [];
  let tooFew = false;
  for (const H of out.horizons) {
    const judged = ["calm", "mixed", "stressed"].filter((s) => (H.cells[s]?.n ?? 0) >= RULE.regime.cellMin);
    if (judged.length < 2) { tooFew = true; continue; }
    for (const s of judged) if (!(H.cells[s].held80 >= RULE.regime.band[0] && H.cells[s].held80 <= RULE.regime.band[1])) fails.push(`h=${H.h}: ${s} held ${H.cells[s].held80}`);
    const ratio = H.cells.stressed && H.cells.calm ? H.cells.stressed.width80 / H.cells.calm.width80 : null;
    H.widthRatio = r4(ratio);
    if (!(ratio >= RULE.regime.widthRatio)) fails.push(`h=${H.h}: stressed width / calm width ${r4(ratio)} (needs ${RULE.regime.widthRatio})`);
  }
  out.verdict = tooFew ? "too few to tell" : fails.length ? "did not pass" : "passed on survivors";
  out.failed = fails[0] ?? null;
  return out;
}

// ------------------------------------------------------------------ ranker
const RK_COLS = ["mom12_1", "mom6_1", "rev21", "rev5", "vol60", "size", "vsurge", "hi52", "earn", "short"];

function rankScale(vals) {
  // ranks scaled to -0.5..0.5, ties share the mean rank, NaN -> 0
  const idx = [];
  for (let i = 0; i < vals.length; i++) if (Number.isFinite(vals[i])) idx.push(i);
  idx.sort((a, b) => vals[a] - vals[b]);
  const out = new Float64Array(vals.length);
  const m = idx.length;
  let i = 0;
  while (i < m) {
    let j = i;
    while (j + 1 < m && vals[idx[j + 1]] === vals[idx[i]]) j++;
    const rk = (i + j) / 2;
    for (let k = i; k <= j; k++) out[idx[k]] = m > 1 ? rk / (m - 1) - 0.5 : 0;
    i = j + 1;
  }
  return out;
}

function rankerRows(h, sv) {
  const { series, decide, master } = panel();
  const perDate = new Map(); // decision master index -> list of {sid, t, raw[]}
  series.forEach((s, j) => {
    const N = s.c.length;
    const svm = sv?.get(s.id);
    for (let t = RULE.ranker.minBars; t + h < N; t++) {
      if (!decide.has(s.d[t]) || s.mi[t] < 0 || s.mi[t + h] < 0) continue;
      const dv = eligibleAt(s, t);
      if (dv == null) continue;
      const c = s.c;
      let mx = 0; for (let k = t - 251; k <= t; k++) mx = Math.max(mx, c[k]);
      let v5 = 0, v60 = 0; for (let k = t - 4; k <= t; k++) v5 += s.v[k]; for (let k = t - 59; k <= t; k++) v60 += s.v[k];
      let sh = 0, shn = 0;
      if (svm) for (let k = t - 19; k <= t; k++) { const x = svm.get(s.d[k]); if (x != null) { sh += x; shn++; } }
      const D0 = dayNo(s.d[t]), D1 = dayNo(s.d[t + h]);
      const raw = [c[t - 21] / c[t - 252] - 1, c[t - 21] / c[t - 126] - 1, c[t] / c[t - 21] - 1, c[t] / c[t - 5] - 1, rv60Of(s, t), Math.log(dv), v60 > 0 && v5 > 0 ? Math.log((v5 / 5) / (v60 / 60)) : NaN, c[t] / mx - 1, anyIn(s.earn, D0, D1) ? 1 : 0, shn ? sh / shn : NaN];
      const D = s.mi[t];
      if (!perDate.has(D)) perDate.set(D, []);
      perDate.get(D).push({ sid: j, ret: c[t + h] / c[t] - 1, cheap: c[t] < RULE.ranker.cheap, raw, exit: s.mi[t + h] });
    }
  });
  const dates = [...perDate.keys()].sort((a, b) => a - b);
  const P = RK_COLS.length;
  let n = 0;
  for (const D of dates) n += perDate.get(D).length;
  const X = new Float64Array(n * P), y = new Float64Array(n), ret = new Float64Array(n), di = new Int32Array(n), xi = new Int32Array(n), sid = new Int32Array(n), cheap = new Uint8Array(n);
  const start = new Map();
  let k = 0;
  for (const D of dates) {
    const L = perDate.get(D);
    start.set(D, [k, k + L.length]);
    const cols = RK_COLS.map((_, a) => rankScale(L.map((r) => r.raw[a])));
    const lab = rankScale(L.map((r) => r.ret));
    L.forEach((r, q) => {
      for (let a = 0; a < P; a++) X[(k + q) * P + a] = cols[a][q];
      y[k + q] = lab[q]; ret[k + q] = r.ret; di[k + q] = D; xi[k + q] = r.exit; sid[k + q] = r.sid; cheap[k + q] = r.cheap ? 1 : 0;
    });
    k += L.length;
  }
  log(`ranker h=${h}: ${n.toLocaleString("en-US")} rows over ${dates.length} dates (${master[dates[0]]} to ${master[dates.at(-1)]})`);
  return { n, P, X, y, ret, di, xi, sid, cheap, dates, start };
}

function fitRidge(R, rows, labels) {
  const P = R.P + 1;
  const A = new Float64Array(P * P), b = new Float64Array(P);
  for (const i of rows) {
    const x = [1];
    for (let a = 0; a < R.P; a++) x.push(R.X[i * R.P + a]);
    for (let a = 0; a < P; a++) { b[a] += x[a] * labels[i]; for (let c = 0; c < P; c++) A[a * P + c] += x[a] * x[c]; }
  }
  const lam = RULE.ranker.ridgePerRow * rows.length;
  for (let a = 1; a < P; a++) A[a * P + a] += lam;
  const beta = solve(A, b, P);
  return { kind: "ridge", beta, predict: (i) => { let e = beta[0]; for (let a = 0; a < R.P; a++) e += beta[a + 1] * R.X[i * R.P + a]; return e; } };
}

function fitGbt(R, rowsAll, labels, seed) {
  const G = RULE.ranker;
  const rand = rng(seed);
  let rows = rowsAll;
  if (rows.length > G.maxRows) {
    const a = Int32Array.from(rows);
    for (let i = 0; i < G.maxRows; i++) { const j = i + Math.floor(rand() * (a.length - i)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    rows = Array.from(a.subarray(0, G.maxRows));
  }
  const m = rows.length, P = R.P, B = G.bins;
  // quantile cut points per input from the training rows
  const cuts = [];
  for (let a = 0; a < P; a++) {
    const v = rows.map((i) => R.X[i * P + a]).sort((x, z) => x - z);
    const cs = [];
    for (let q = 1; q < B; q++) { const c = v[Math.floor((q * m) / B)]; if (!cs.length || c > cs.at(-1)) cs.push(c); }
    cuts.push(cs);
  }
  const binOf = (a, x) => { const cs = cuts[a]; let lo = 0, hi = cs.length; while (lo < hi) { const md = (lo + hi) >> 1; if (x > cs[md]) lo = md + 1; else hi = md; } return lo; };
  const bins = new Uint8Array(m * P);
  for (let r = 0; r < m; r++) for (let a = 0; a < P; a++) bins[r * P + a] = binOf(a, R.X[rows[r] * P + a]);
  let base = 0;
  for (const i of rows) base += labels[i];
  base /= m;
  const F = new Float64Array(m).fill(base);
  const trees = [];
  const gainBy = new Float64Array(P);
  const node = new Int32Array(m);
  for (let tr = 0; tr < G.trees; tr++) {
    const g = new Float64Array(m);
    for (let r = 0; r < m; r++) g[r] = labels[rows[r]] - F[r];
    node.fill(0);
    const splits = []; // per depth level: node -> {a, bin}
    let nodes = 1;
    for (let dep = 0; dep < G.depth; dep++) {
      const S = new Float64Array(nodes * P * B), N = new Int32Array(nodes * P * B), tS = new Float64Array(nodes), tN = new Int32Array(nodes);
      for (let r = 0; r < m; r++) {
        const nd = node[r];
        if (nd < 0) continue;
        tS[nd] += g[r]; tN[nd]++;
        const o = nd * P * B;
        for (let a = 0; a < P; a++) { const k = o + a * B + bins[r * P + a]; S[k] += g[r]; N[k]++; }
      }
      const level = [];
      for (let nd = 0; nd < nodes; nd++) {
        let best = null;
        for (let a = 0; a < P; a++) {
          let sl = 0, nl = 0;
          for (let b = 0; b < B - 1; b++) {
            const k = nd * P * B + a * B + b;
            sl += S[k]; nl += N[k];
            const nr = tN[nd] - nl;
            if (nl < G.minLeaf || nr < G.minLeaf) continue;
            const sr = tS[nd] - sl;
            const gain = (sl * sl) / nl + (sr * sr) / nr - (tS[nd] * tS[nd]) / tN[nd];
            if (!best || gain > best.gain) best = { a, b, gain };
          }
        }
        level.push(best);
        if (best) gainBy[best.a] += best.gain;
      }
      splits.push(level);
      for (let r = 0; r < m; r++) {
        const nd = node[r];
        if (nd < 0) continue;
        const sp = level[nd];
        node[r] = sp ? nd * 2 + (bins[r * P + sp.a] > sp.b ? 1 : 0) : nd * 2;
      }
      nodes *= 2;
    }
    const lS = new Float64Array(nodes), lN = new Int32Array(nodes);
    for (let r = 0; r < m; r++) { lS[node[r]] += g[r]; lN[node[r]]++; }
    const leaf = Array.from(lS, (s, q) => (lN[q] ? (G.lr * s) / lN[q] : 0));
    for (let r = 0; r < m; r++) F[r] += leaf[node[r]];
    trees.push({ splits: splits.map((lv) => lv.map((sp) => (sp ? { a: sp.a, cut: sp.b < cuts[sp.a].length ? cuts[sp.a][sp.b] : Infinity } : null))), leaf });
  }
  const predict = (i) => {
    let e = base;
    for (const t of trees) {
      let nd = 0;
      for (const lv of t.splits) { const sp = lv[nd]; nd = sp ? nd * 2 + (R.X[i * R.P + sp.a] > sp.cut ? 1 : 0) : nd * 2; }
      e += t.leaf[nd];
    }
    return e;
  };
  const tot = gainBy.reduce((s, x) => s + x, 0);
  return { kind: "gbt", predict, gainShare: Object.fromEntries(RK_COLS.map((c, a) => [c, r4(tot ? gainBy[a] / tot : 0)])) };
}

function spearman(a, b) {
  const ra = rankScale(a), rb = rankScale(b);
  let sa = 0, sb = 0, sab = 0;
  for (let i = 0; i < ra.length; i++) { sa += ra[i] ** 2; sb += rb[i] ** 2; sab += ra[i] * rb[i]; }
  return sa && sb ? sab / Math.sqrt(sa * sb) : 0;
}

function walkRanker(R, h, kind, labels, refitEvery = 1) {
  const { master } = panel();
  const order = Int32Array.from({ length: R.n }, (_, i) => i).sort((a, b) => R.xi[a] - R.xi[b]);
  let used = 0;
  const train = [];
  const per = [];
  let model = null, refits = 0, monthNo = -1, lastMonth = "";
  const prevLegs = [];
  for (const D of R.dates) {
    const month = master[D].slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month; monthNo++;
      while (used < R.n && R.xi[order[used]] <= D - h) train.push(order[used++]);
      if (train.length >= RULE.ranker.minTrain && (model == null || monthNo % refitEvery === 0)) {
        model = kind === "ridge" ? fitRidge(R, train, labels) : fitGbt(R, train, labels, RULE.ranker.seed + refits);
        refits++;
      }
    }
    if (!model) { prevLegs.push(null); continue; }
    const [a, b] = R.start.get(D);
    const ids = [];
    for (let i = a; i < b; i++) ids.push(i);
    const p = ids.map((i) => model.predict(i));
    const ic = spearman(p, ids.map((i) => labels[i]));
    const ord = ids.map((i, q) => [p[q], i]).sort((x, z) => z[0] - x[0]);
    const k = Math.floor(ids.length / 10);
    const top = ord.slice(0, k).map((x) => x[1]), bot = ord.slice(-k).map((x) => x[1]);
    const legMean = (L) => L.reduce((s, i) => s + R.ret[i], 0) / L.length;
    const gross = legMean(top) - legMean(bot);
    const lagBack = h / RULE.step;
    const prior = prevLegs.length >= lagBack ? prevLegs[prevLegs.length - lagBack] : null;
    const cost = (L, prevSet) => {
      const inPrev = prevSet ? L.filter((i) => prevSet.has(R.sid[i])).length : 0;
      const turnover = 1 - inPrev / L.length;
      const c = L.reduce((s, i) => s + (R.cheap[i] ? RULE.ranker.costs[1] : RULE.ranker.costs[0]), 0) / L.length;
      return { turnover, cost: turnover * c };
    };
    const ct = cost(top, prior?.top), cb = cost(bot, prior?.bot);
    prevLegs.push({ top: new Set(top.map((i) => R.sid[i])), bot: new Set(bot.map((i) => R.sid[i])) });
    per.push({ d: D, n: ids.length, ic, gross, net: gross - ct.cost - cb.cost, tTop: ct.turnover, tBot: cb.turnover });
  }
  return { per, refits, model };
}

function rankerArm() {
  const hash = guard(IDS.ranker);
  const { master } = panel();
  const sv = SMOKE ? null : shortVolume();
  log("short volume", sv?.size ?? 0, "symbols");
  const out = { registerId: IDS.ranker, entrySha256: hash, generatedAt: new Date().toISOString(), tries: [] };
  for (const h of RULE.horizons) {
    const R = rankerRows(h, sv);
    const shuffled = Float64Array.from(R.y);
    const rand = rng(RULE.ranker.placeboSeed + h);
    for (const D of R.dates) { const [a, b] = R.start.get(D); for (let i = b - 1; i > a; i--) { const j = a + Math.floor(rand() * (i - a + 1)); const t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t; } }
    for (const kind of ["ridge", "gbt"]) {
      const W = walkRanker(R, h, kind, R.y);
      const Pl = walkRanker(R, h, kind, shuffled, kind === "gbt" ? 3 : 1);
      const half = Math.floor(W.per.length / 2);
      const ic = nw(W.per.map((p) => p.ic)), net = nw(W.per.map((p) => p.net)), gross = nw(W.per.map((p) => p.gross));
      const halves = [nw(W.per.slice(0, half).map((p) => p.net)), nw(W.per.slice(half).map((p) => p.net))];
      const placeboIc = nw(Pl.per.map((p) => p.ic));
      const years = new Map();
      for (const p of W.per) { const y = master[p.d].slice(0, 4); const a = years.get(y) ?? []; a.push(p.ic); years.set(y, a); }
      const T = RULE.ranker.tStat;
      const fails = [];
      if (Math.abs(placeboIc.t ?? 0) >= T) fails.push(`VOID: the shuffled-label placebo's rank correlation has t ${placeboIc.t}`);
      if (!(ic.mean > 0 && ic.t >= T)) fails.push(`rank correlation ${ic.mean} with t ${ic.t} (needs above 0 and t ${T})`);
      if (!(net.mean > 0 && net.t >= T)) fails.push(`net spread ${net.mean} with t ${net.t} (needs above 0 and t ${T})`);
      if (!halves.every((x) => x.mean > 0)) fails.push(`net spread by half ${halves.map((x) => x.mean).join(" / ")}`);
      const verdict = fails[0]?.startsWith("VOID") ? "void" : fails.length ? "did not pass" : "passed on survivors";
      const tri = {
        id: `${kind}-${h}`, kind, h, rows: R.n, scoredDates: W.per.length, from: W.per.length ? master[W.per[0].d] : null, to: W.per.length ? master[W.per.at(-1).d] : null, refits: W.refits,
        ic, gross, net, halves, turnoverTop: r4(mean(W.per.map((p) => p.tTop))), turnoverBottom: r4(mean(W.per.map((p) => p.tBot))),
        placebo: { ic: placeboIc, refits: Pl.refits },
        icByYear: [...years].map(([year, a]) => ({ year, dates: a.length, ic: r4(mean(a)) })),
        lastFit: kind === "ridge" ? Object.fromEntries(["intercept", ...RK_COLS].map((c, a) => [c, r6(W.model?.beta?.[a])])) : W.model?.gainShare ?? null,
        verdict, failed: fails[0] ?? null, primaryP: r6(normP(net.t)),
      };
      out.tries.push(tri);
      log(`ranker ${tri.id}: IC ${ic.mean} (t ${ic.t}), gross ${gross.mean}, net ${net.mean} (t ${net.t}), placebo t ${placeboIc.t}: ${verdict}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ main
const arms = { vol: volArm, regime: regimeArm, ranker: rankerArm };
const KEEP = `${WORK}b-results.json`;
const kept = !SMOKE && existsSync(KEEP) ? JSON.parse(readFileSync(KEEP, "utf8")) : {};
const todo = which === "all" ? Object.keys(arms) : arms[which] ? [which] : [];
for (const a of todo) {
  const r = arms[a]();
  if (SMOKE) { log(a, JSON.stringify(r).slice(0, 1500)); continue; }
  kept[a] = r;
  mkdirSync(WORK, { recursive: true });
  writeFileSync(KEEP, JSON.stringify(kept));
}
if (!SMOKE) {
  // Family Benjamini-Hochberg (q = 0.10) on the return and gain tests' primaries; unscored tries count as p = 1.
  const prim = [];
  for (const v of ["V1", "V2", "V3"]) prim.push({ id: `vol-${v}`, p: kept.vol?.verdicts?.[v]?.primaryP ?? 1 });
  for (const t of ["ridge-5", "gbt-5", "ridge-20", "gbt-20"]) prim.push({ id: `ranker-${t}`, p: kept.ranker?.tries?.find((x) => x.id === t)?.primaryP ?? 1 });
  let commodity = null;
  try { commodity = JSON.parse(readFileSync(`${WORK}b-commodity.json`, "utf8")); } catch { /* not run */ }
  prim.push({ id: "commodity-hp-10", p: commodity?.primaryP ?? 1 });
  const m = prim.length;
  const sorted = [...prim].sort((a, b) => a.p - b.p);
  let adj = 1;
  for (let i = m - 1; i >= 0; i--) { adj = Math.min(adj, (sorted[i].p * m) / (i + 1)); sorted[i].q = r6(adj); }
  const family = { q: 0.1, tries: prim.map((x) => ({ ...x, survives: x.q <= 0.1 })) };
  const notRun = (id) => ({ registerId: id, status: "not yet run" });
  const body = `// Written by scripts/backtest-models5-b.mjs (and scripts/backtest-models5-commodity.mjs for the commodity entry). Do not edit by hand.
// models5 stage B history tests: research/register.json entries 2026-12-13-m5-vol-panel-history, -regime-history,
// -ranker-history and -commodity-hp-history (family models5-b-2026-12-13).
/* eslint-disable */
export const m5Vol: any = ${JSON.stringify(kept.vol ?? notRun(IDS.vol))};
export const m5Regime: any = ${JSON.stringify(kept.regime ?? notRun(IDS.regime))};
export const m5Ranker: any = ${JSON.stringify(kept.ranker ?? notRun(IDS.ranker))};
export const m5CommodityHp: any = ${JSON.stringify(commodity ?? notRun("2026-12-13-m5-commodity-hp-history"))};
export const m5BFamily: { q: number; tries: Array<{ id: string; p: number; q: number; survives: boolean }> } = ${JSON.stringify(family)};
`;
  writeFileSync(OUT, body);
  log(`wrote ${OUT}`);
}

// Explosive round 4's history tests, registered 2026-12-08 in research/register.json (before this script existed):
//   2026-12-08-explosive4-stocks-history        stocks: chance of a 25% move either way within 10 sessions (and 15%/5)
//   2026-12-08-explosive4-assets-history        coins; futures: chance of a 2-sigma move either way within 10 bars (and 5)
//   2026-12-08-explosive4-coins-vs-implied-history  BTC and ETH: our chance against Deribit DVOL's implied chance
// Writes src/lib/explosive4-results.ts. Reads only caches (no host is contacted). Every definition is in the entries,
// research/explosive4-design.md and src/lib/explosive4.ts (imported, never copied); the stock rows are built by the
// squeeze tests' own loaders, and the "current score" baselines by squeeze-rebuilt's and explosive-v3's own code.
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-explosive4.mjs [stocks|assets|all]
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// - Stocks: training negatives are thinned to one in three (kept when a stable hash of symbol and date is 0 mod 3) and
//   weighted 3, so a month's fit is the same in expectation and the shared machine is not tied up; positives all kept.
//   Predictions, calibration and every judged figure use all rows.
// - The embargo cutoff of month M: stocks, the 5th NYSE session before M-01; assets, 7 calendar days before M-01.
// - Calibration rows for M: rows of months M-12..M-1 with a raw prediction and an exit before M's cutoff.
// - A month's Brier gain is the mean over that month's rows; JUDGE halves split the JUDGE months in order (an odd
//   count gives the extra month to the later half).
// - Calibration slope: Newton fit of outcome on [1, logit(chance)] over JUDGE rows.
// - p20: per date, the hit rate of the 20 highest chances (dates with at least 20 rows); PR-AUC: average precision.
// - The date bootstrap for the AUC interval: 200 draws (seed 20261208).
// - Assets' baseline (b): the ten A-flags with null read as 0.
// - Implied: DVOL's close on the bar's UTC day, else the day before; rows without either are left out.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nextSession, previousSession } from "../src/lib/nyse-calendar.ts";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as V from "../src/lib/squeeze-v2.ts";
import * as R from "../src/lib/squeeze-rebuilt.ts";
import * as X3 from "../src/lib/explosive-v3.ts";
import * as E from "../src/lib/explosive4.ts";
import { CUTOFF, PUBLISH_LAG, addSessions, eligible, loadCalendar, loadStocks, norm } from "./backtest-squeeze.mjs";
import { loadSv } from "./backtest-squeeze-rebuilt.mjs";

const L = E.E4;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = `${CACHE}explosive4/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const OUT = at("../src/lib/explosive4-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const pc = (x, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const fin = (x) => typeof x === "number" && Number.isFinite(x);

function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

function hash32(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ------------------------------------------------------------------ evaluation helpers

const brier = (p, y) => (p - y) * (p - y);
const ll = (p, y) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
};
const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function nwT(xs, lags = L.nwLags) {
  if (xs.length < 3) return { mean: meanOf(xs), t: null };
  const m = meanOf(xs);
  const se = Q.nwSe(xs, lags);
  return { mean: m, t: se ? m / se : null };
}

/** AUC (ties half) over rows {p, y} pre-sorted by p, with optional integer weights per row. */
export function aucSorted(sorted, w) {
  let negW = 0;
  let sum = 0;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    let tp = 0;
    let tn = 0;
    while (j < sorted.length && sorted[j].p === sorted[i].p) {
      const wt = w ? w(sorted[j]) : 1;
      if (sorted[j].y) tp += wt;
      else tn += wt;
      j++;
    }
    sum += tp * (negW + tn / 2);
    negW += tn;
    pos += tp;
    neg += tn;
    i = j;
  }
  return pos > 0 && neg > 0 ? sum / (pos * neg) : null;
}

function avgPrecision(rows) {
  const s = rows.slice().sort((a, b) => b.p - a.p);
  const P = s.reduce((a, r) => a + r.y, 0);
  if (!P) return null;
  let tp = 0;
  let ap = 0;
  s.forEach((r, k) => {
    if (r.y) {
      tp++;
      ap += tp / (k + 1);
    }
  });
  return ap / P;
}

export function armStats(rows) {
  const n = rows.length;
  if (!n) return { n: 0, brier: null, logLoss: null, auc: null, meanP: null, rate: null, top10Rate: null, p20: null, prAuc: null };
  const sorted = rows.slice().sort((a, b) => a.p - b.p);
  const top = sorted.slice(Math.floor(n * 0.9));
  const byDay = new Map();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const p20s = [];
  for (const [, rs] of byDay) {
    if (rs.length < 20) continue;
    const t = rs.slice().sort((a, b) => b.p - a.p).slice(0, 20);
    p20s.push(meanOf(t.map((r) => r.y)));
  }
  return {
    n,
    brier: r6(meanOf(rows.map((r) => brier(r.p, r.y)))),
    logLoss: r6(meanOf(rows.map((r) => ll(r.p, r.y)))),
    auc: r4(aucSorted(sorted)),
    meanP: r6(meanOf(rows.map((r) => r.p))),
    rate: r6(meanOf(rows.map((r) => r.y))),
    top10Rate: r4(meanOf(top.map((r) => r.y))),
    p20: r4(meanOf(p20s)),
    prAuc: r4(avgPrecision(rows)),
  };
}

function bootAuc(rows, draws = 200) {
  const sorted = rows.slice().sort((a, b) => a.p - b.p);
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const rnd = Q.mulberry32(L.seed);
  const out = [];
  for (let b = 0; b < draws; b++) {
    const cnt = new Map();
    for (let k = 0; k < days.length; k++) {
      const d = days[Math.floor(rnd() * days.length)];
      cnt.set(d, (cnt.get(d) ?? 0) + 1);
    }
    const a = aucSorted(sorted, (r) => cnt.get(r.day) ?? 0);
    if (a != null) out.push(a);
  }
  out.sort((a, b) => a - b);
  const q = (p) => (out.length ? out[Math.min(out.length - 1, Math.max(0, Math.floor(p * out.length)))] : null);
  return { lo: r4(q(0.025)), hi: r4(q(0.975)) };
}

/** Calibration slope: logistic of y on [1, logit p] by Newton. */
function calSlope(rows) {
  let a = 0;
  let b = 1;
  for (let it = 0; it < 30; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (const r of rows) {
      const q = Math.min(1 - 1e-6, Math.max(1e-6, r.p));
      const z = Math.log(q / (1 - q));
      const p = 1 / (1 + Math.exp(-(a + b * z)));
      const w = p * (1 - p);
      g0 += r.y - p;
      g1 += (r.y - p) * z;
      h00 += w;
      h01 += w * z;
      h11 += w * z * z;
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return b;
}

function calTable(rows) {
  const rs = rows.slice().sort((a, b) => a.p - b.p);
  const out = [];
  for (let b = 0; b < 10; b++) {
    const part = rs.slice(Math.floor((b * rs.length) / 10), Math.floor(((b + 1) * rs.length) / 10));
    out.push({ bin: b + 1, n: part.length, meanP: r6(meanOf(part.map((r) => r.p))), rate: r6(meanOf(part.map((r) => r.y))) });
  }
  return out;
}

function monthlyGain(rows, arm, ref) {
  const by = new Map();
  for (const r of rows) {
    const a = r[arm];
    const b = r[ref];
    if (!fin(a) || !fin(b)) continue;
    const g = brier(b, r.y) - brier(a, r.y);
    const x = by.get(r.month) ?? { s: 0, n: 0 };
    x.s += g;
    x.n++;
    by.set(r.month, x);
  }
  return [...by.keys()].sort().map((m) => ({ month: m, v: by.get(m).s / by.get(m).n }));
}

function gainStat(series) {
  const t = nwT(series.map((x) => x.v));
  const h = Math.floor(series.length / 2);
  const early = meanOf(series.slice(0, h).map((x) => x.v));
  const late = meanOf(series.slice(h).map((x) => x.v));
  return { mean: r6(t.mean), t: r3(t.t), early: r6(early), late: r6(late), months: series.length };
}
const barMet = (g) => g.mean != null && g.mean > 0 && g.t != null && g.t >= L.passT && g.early != null && g.early > 0 && g.late != null && g.late > 0;

// ------------------------------------------------------------------ walk-forward

/**
 * One arm's walk-forward. rows: {month, exit, w?}; xs: vectors; ys: 0/1. For each month M from firstIdx: fit on rows of
 * earlier months whose exit < cut(M); predict M's rows raw; calibrate with the isotonic map of the previous 12 months'
 * out-of-sample raw predictions with exits < cut(M). Returns raw and calibrated chances, the base rate per row, and
 * the last month's fit and map.
 */
export function walk(rows, xs, ys, months, firstIdx, cut, opts) {
  const n = rows.length;
  const raw = new Float64Array(n).fill(NaN);
  const cal = new Float64Array(n).fill(NaN);
  const base = new Float64Array(n).fill(NaN);
  const byMonth = new Map();
  rows.forEach((r, j) => byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), j]));
  let last = null;
  for (let mi = firstIdx; mi < months.length; mi++) {
    const M = months[mi];
    const c = cut(M);
    const tx = [];
    const ty = [];
    const tw = [];
    let W = 0;
    let Y = 0;
    for (let j = 0; j < n; j++) {
      const r = rows[j];
      if (!(r.month < M && r.exit < c)) continue;
      const wt = opts.weightOf ? opts.weightOf(j) : 1;
      W += wt === 0 ? 0 : 1;
      Y += wt === 0 ? 0 : ys[j];
      if (wt === 0) continue;
      tx.push(xs[j]);
      ty.push(ys[j]);
      tw.push(wt);
    }
    // The base rate counts every training row (thinning only speeds the fit).
    let bN = 0;
    let bY = 0;
    for (let j = 0; j < n; j++) if (rows[j].month < M && rows[j].exit < c) {
      bN++;
      bY += ys[j];
    }
    void W;
    void Y;
    if (!tx.length) continue;
    const fit = E.fitLogit(tx, ty, { weights: opts.weightOf ? tw : null });
    const ids = byMonth.get(M) ?? [];
    for (const j of ids) raw[j] = E.logitP(fit, xs[j]);
    // Isotonic map from earlier out-of-sample predictions.
    const lo = months[Math.max(0, mi - L.isoMonths)];
    const cp = [];
    const cy = [];
    for (let j = 0; j < n; j++) {
      const r = rows[j];
      if (r.month >= lo && r.month < M && r.exit < c && fin(raw[j])) {
        cp.push(raw[j]);
        cy.push(ys[j]);
      }
    }
    const iso = cp.length >= opts.isoMin ? E.fitIso(cp, cy) : null;
    const br = bN ? bY / bN : NaN;
    for (const j of ids) {
      cal[j] = iso ? E.applyIso(iso, raw[j]) : raw[j];
      base[j] = br;
    }
    last = { month: M, fit, iso, base: br, calibrated: iso != null };
  }
  return { raw, cal, base, last };
}

export function firstMonthIdx(rows, months, cut, minMonths) {
  for (let mi = 0; mi < months.length; mi++) {
    const c = cut(months[mi]);
    const set = new Set(rows.filter((r) => r.month < months[mi] && r.exit < c).map((r) => r.month));
    if (set.size >= minMonths) return mi;
  }
  return months.length;
}

export function shuffleWithinDate(rows, xs, seed) {
  const rnd = Q.mulberry32(seed);
  const out = xs.slice();
  const byDay = new Map();
  rows.forEach((r, j) => byDay.set(r.day, [...(byDay.get(r.day) ?? []), j]));
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    const vals = ids.map((j) => xs[j]);
    for (let i = vals.length - 1; i > 0; i--) {
      const k = Math.floor(rnd() * (i + 1));
      [vals[i], vals[k]] = [vals[k], vals[i]];
    }
    ids.forEach((j, q) => (out[j] = vals[q]));
  }
  return out;
}

export function frozenOf(last, features) {
  if (!last) return null;
  const iso = last.iso ? E.thinIso(last.iso, 80) : null;
  return {
    month: last.month,
    features,
    a: r6(last.fit.a),
    w: last.fit.w.map((x) => r6(x)),
    mean: last.fit.std.mean.map((x) => r6(x)),
    sd: last.fit.std.sd.map((x) => r6(x)),
    iso: iso ? { x: iso.x.map((x) => r6(x)), y: iso.y.map((x) => r6(x)) } : null,
    base: r6(last.base),
  };
}

/**
 * Everything for one target of one group: the model, the current score, volatility alone and the base rate walked
 * forward on the same rows; the placebo; the judged figures and the bars.
 */
function judgeTarget({ rows, xs, xb, xv, ys, months, firstIdx, cut, judgeFrom, opts, words, target, features, placebo }) {
  const m = walk(rows, xs, ys, months, firstIdx, cut, opts);
  log(`  ${target}: model fitted`);
  const b = walk(rows, xb, ys, months, firstIdx, cut, opts);
  const v = walk(rows, xv, ys, months, firstIdx, cut, opts);
  log(`  ${target}: baselines fitted`);
  let placeboA = null;
  if (placebo) {
    const px = shuffleWithinDate(rows, xs, L.seed);
    const pw = walk(rows, px, ys, months, firstIdx, cut, opts);
    const prow = [];
    rows.forEach((r, j) => {
      if (r.month >= judgeFrom && fin(pw.cal[j])) prow.push({ month: r.month, y: ys[j], model: pw.cal[j], base: pw.base[j] });
    });
    placeboA = barMet(gainStat(monthlyGain(prow, "model", "base")));
    log(`  ${target}: placebo ${placeboA ? "MEETS A (void)" : "does not meet A"}`);
  }
  const all = [];
  rows.forEach((r, j) => {
    if (!fin(m.cal[j]) || !fin(b.cal[j]) || !fin(v.cal[j])) return;
    all.push({ day: r.day, month: r.month, y: ys[j], up: r.up, down: r.down, model: m.cal[j], current: b.cal[j], vol: v.cal[j], base: m.base[j] });
  });
  const judge = all.filter((r) => r.month >= judgeFrom);
  const dev = all.filter((r) => r.month < judgeFrom);
  const as = (arm) => judge.map((r) => ({ p: r[arm], y: r.y, day: r.day }));
  const gainBase = gainStat(monthlyGain(judge, "model", "base"));
  const gainCurrent = gainStat(monthlyGain(judge, "model", "current"));
  const gainVol = gainStat(monthlyGain(judge, "model", "vol"));
  const mp = meanOf(judge.map((r) => r.model));
  const rate = meanOf(judge.map((r) => r.y));
  const inLarge = rate ? (mp - rate) / rate : null;
  const slope = judge.length ? calSlope(as("model")) : null;
  const A = barMet(gainBase);
  const B = barMet(gainCurrent);
  const C = inLarge != null && Math.abs(inLarge) <= L.calInLarge && slope != null && slope >= L.calSlopeLo && slope <= L.calSlopeHi;
  const fails = [];
  if (!A) fails.push(`A: gain over the base rate ${r6(gainBase.mean)} (t ${gainBase.t}; halves ${gainBase.early} / ${gainBase.late})`);
  if (!B) fails.push(`B: gain over the current score ${r6(gainCurrent.mean)} (t ${gainCurrent.t}; halves ${gainCurrent.early} / ${gainCurrent.late})`);
  if (!C) fails.push(`C: mean chance ${pc(mp, 2)} against ${pc(rate, 2)} (off by ${pc(inLarge, 0)}), slope ${r3(slope)}`);
  const big = judge.filter((r) => r.y === 1);
  const months0 = (xs2) => new Set(xs2.map((r) => r.month)).size;
  const jm = [...new Set(judge.map((r) => r.month))].sort();
  return {
    result: {
      target,
      words,
      dev: { rows: dev.length, months: months0(dev), rate: r6(meanOf(dev.map((r) => r.y))) },
      judge: { rows: judge.length, months: jm.length, from: jm[0] ?? null, to: jm[jm.length - 1] ?? null, big: big.length, rate: r6(rate), up: r4(meanOf(big.map((r) => r.up))), down: r4(meanOf(big.map((r) => r.down))) },
      arms: { model: armStats(as("model")), base: armStats(as("base")), current: armStats(as("current")), vol: armStats(as("vol")) },
      aucCi: judge.length ? bootAuc(as("model")) : { lo: null, hi: null },
      gainBase,
      gainCurrent,
      gainVol,
      cal: { inLarge: r4(inLarge), slope: r3(slope), table: calTable(as("model")) },
      bars: { A, B, C },
      placeboA,
      why: fails.length ? fails.join("; ") : "Every bar met.",
    },
    frozen: frozenOf(m.last, features),
    cal: m.cal,
  };
}

function groupVerdict(p, s) {
  if (p.placeboA === true) return "void";
  if (p.judge.rows < 200 || p.judge.big < 20) return "too few to tell";
  if (p.bars.A && p.bars.B && p.bars.C) return "passed";
  if ((p.bars.A && p.bars.C) || (s.bars.A && s.bars.B && s.bars.C)) return "passed in part";
  return "did not pass";
}

// ------------------------------------------------------------------ stocks

function prevDays(t, n) {
  const out = [];
  let d = t;
  for (let k = 0; k < n; k++) {
    d = previousSession(d);
    out.push(d);
  }
  return out;
}

export function stockRows() {
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  const { byDay: sv, files } = loadSv();
  const cal = loadCalendar("2021-06-01");
  log(`FINRA reports ${reports.length}; short-volume files ${files}; calendar days ${cal.size}`);
  const { listed, stocks } = loadStocks();
  log(`stocks ${stocks.length} of ${listed}`);
  const rows = [];
  let formations = 0;
  for (let ri = 0; ri < reports.length; ri++) {
    const rep = reports[ri];
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t > CUTOFF) continue;
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + L.stockH >= s.b.close.length) continue;
      const row = rep.rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, row, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const ranks = Q.percentileRanks(ranked.map((x) => x.dtc));
    const store = R.storeOf(prevDays(t, V.SV_DAYS).map((d) => ({ day: d, rows: sv.get(d) ?? null })).filter((d) => sv.has(d.day)));
    const ahead = [];
    let d = t;
    for (let k = 0; k < 10; k++) {
      d = nextSession(d);
      ahead.push(d);
    }
    const behind = [t, ...prevDays(t, 2)];
    ranked.forEach((x, k) => {
      const { s, i, row } = x;
      const b = s.b;
      const ohlcv = { o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume };
      const bar = E.stockBarFeatures(ohlcv, i);
      if (!bar) return;
      const lab = E.bigMove(b.close, i, L.stockH, L.stockMove);
      const lab2 = E.bigMove(b.close, i, L.stockH2, L.stockMove2);
      if (!lab || !lab2) return;
      const trend = V.shortVolTrend(s.sym, store);
      const brk20 = V.brk20At(b.close, b.volume, i) === true;
      const rvol = Q.rvol2Within5(b.volume, i) === true;
      const { parts: pr } = R.rebuiltParts({ dtcRank: ranks[k], sv: trend, brk20, rvol2in5: rvol });
      if (!pr) return;
      let earnAhead = null;
      for (let q = 0; q < ahead.length; q++) if (cal.get(ahead[q])?.has(s.sym)) {
        earnAhead = q + 1;
        break;
      }
      let earnSince = null;
      for (let q = 0; q < behind.length; q++) if (cal.get(behind[q])?.has(s.sym)) {
        earnSince = q;
        break;
      }
      const prev = row[1];
      const xs = E.stockVector(bar, {
        earnAhead,
        earnSince,
        svRise: trend ? trend.r5 - trend.r20 : null,
        dtcRank: ranks[k],
        siChange: prev != null && prev > 0 && row[0] > 0 ? Math.log(row[0] / prev) : null,
      });
      rows.push({
        sym: s.sym,
        day: t,
        month: t.slice(0, 7),
        x: Float64Array.from(xs),
        xb: R.rVector(pr),
        xv: [bar[0]],
        y: lab.big,
        up: lab.up,
        down: lab.down,
        y2: lab2.big,
        up2: lab2.up,
        down2: lab2.down,
        exit: b.days[i + L.stockH],
        exit2: b.days[i + L.stockH2],
        keep: lab.big === 1 || hash32(`${s.sym}|${t}`) % 3 === 0,
        keep2: lab2.big === 1 || hash32(`${s.sym}|${t}|5`) % 3 === 0,
      });
    });
  }
  return { rows, formations };
}

export function stockCut(M) {
  let d = `${M}-01`;
  for (let k = 0; k < L.embargo; k++) d = previousSession(d);
  return d;
}

function runStocks() {
  const hash = guard(E.STOCKS_ID);
  const { rows, formations } = stockRows();
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${rows.length} on ${formations} formations`);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(rows, months, stockCut, L.minTrainMonths);
  const common = { months, firstIdx: idx1, cut: stockCut, judgeFrom: L.judgeFromStocks, features: E.STOCK_FEATURES };
  const p = judgeTarget({
    ...common,
    rows,
    xs: rows.map((r) => r.x),
    xb: rows.map((r) => r.xb),
    xv: rows.map((r) => r.xv),
    ys: rows.map((r) => r.y),
    opts: { weightOf: (j) => (rows[j].y === 1 ? 1 : rows[j].keep ? 3 : 0), isoMin: L.isoMinRows },
    words: "A close at least 25% above or below within 10 sessions",
    target: "BIG25_10",
    placebo: true,
  });
  // The secondary target judges on its own exits.
  const rows2 = rows.map((r) => ({ ...r, y: r.y2, up: r.up2, down: r.down2, exit: r.exit2, keep: r.keep2 }));
  const s = judgeTarget({
    ...common,
    rows: rows2,
    xs: rows2.map((r) => r.x),
    xb: rows2.map((r) => r.xb),
    xv: rows2.map((r) => r.xv),
    ys: rows2.map((r) => r.y),
    opts: { weightOf: (j) => (rows2[j].y === 1 ? 1 : rows2[j].keep ? 3 : 0), isoMin: L.isoMinRows },
    words: "A close at least 15% above or below within 5 sessions",
    target: "BIG15_5",
    placebo: false,
  });
  const verdict = groupVerdict(p.result, s.result);
  const g = {
    group: "stocks",
    verdict,
    showNumber: p.result.bars.A && p.result.bars.C && verdict !== "void",
    primary: p.result,
    secondary: s.result,
    frozen: p.frozen,
    frozen2: s.frozen,
    coverage: { rows: rows.length, markets: new Set(rows.map((r) => r.sym)).size, formations, from: rows[0]?.day ?? null, to: rows[rows.length - 1]?.day ?? null },
  };
  const P = p.result;
  const headline = `Explosive4 stocks, walk-forward on ${rows.length.toLocaleString("en-US")} stock-dates (judged ${P.judge.from ?? "–"} to ${P.judge.to ?? "–"}, ${P.judge.rows.toLocaleString("en-US")} rows, ${P.judge.big.toLocaleString("en-US")} moved 25% either way): ${verdict.toUpperCase()}.`;
  const answer =
    `On held-out months the chance of a 25% move in 10 sessions had Brier ${P.arms.model.brier} against ${P.arms.base.brier} for the base rate, ${P.arms.current.brier} for the current explosive score's parts and ${P.arms.vol.brier} for recent swings alone; AUC ${P.arms.model.auc} (95% ${P.aucCi.lo} to ${P.aucCi.hi}) against ${P.arms.current.auc} and ${P.arms.vol.auc}. ` +
    `Top tenth by chance moved 25% ${pc(P.arms.model.top10Rate)} of the time (all rows ${pc(P.judge.rate)}). ${P.why}`;
  return { registerId: E.STOCKS_ID, status: "scored", generatedAt: new Date().toISOString(), entrySha256: hash, verdict, headline, answer, groups: [g], caveats: [
    "Run 2 (2026-12-08). Run 1 of this script diverged on the stocks: the Newton fit without step control ran to an intercept of -2.6e8 on heavy-tailed features, every stock got the same 0.1% chance, and the scored result was meaningless (AUC 0.5, Brier 0.050331 vs base 0.047985). The fit now halves a step until the penalised likelihood does not fall; the registered estimator, features, targets, months and bars are unchanged. Run 1's file is kept beside the patch.",
    "Today's listings only: companies that failed or were bought are missing, so falls are understated.",
    "Closes only: an intraday spike that closed back does not count.",
    "Two usable dates a month (8 sessions after each FINRA settlement); live, the chance is read every session.",
    "Earnings dates are the cached calendar's; a few may have been confirmed later than the date they are used.",
    "Not in the model (no history here): halts, news coverage spikes, options volume and implied volatility, float, offerings, FDA dates, lockups.",
    "Five years at most: one market cycle.",
  ] };
}

// ------------------------------------------------------------------ assets

function assetCut(M) {
  return new Date(Date.parse(`${M}-01T00:00:00Z`) - 7 * 86400_000).toISOString().slice(0, 10);
}

function assetMarkets() {
  const dir = `${CACHE}breakout/`;
  const markets = [];
  for (const [id, yahoo, name, kind] of breakoutForwardList.markets) {
    if (kind === "equity") continue;
    const g = X3.assetGroup(id, kind);
    if (!g) continue;
    const f = `${dir}yahoo-${yahoo.replace(/=/g, "_")}.json`;
    if (!existsSync(f)) continue;
    const json = JSON.parse(readFileSync(f, "utf8"));
    const bars = parseYahooBars(json, kind, CUTOFF);
    if (!bars || bars.close.length < 300) continue;
    let v = null;
    if (kind === "crypto") {
      const eq = parseYahooBars(json, "equity", CUTOFF);
      if (eq) {
        const m = new Map(eq.days.map((d, k) => [d, eq.volume[k]]));
        v = Float64Array.from(bars.days, (d) => m.get(d) ?? NaN);
      }
    }
    const b = { c: Float64Array.from(bars.close), h: Float64Array.from(bars.high), l: Float64Array.from(bars.low), o: Float64Array.from(bars.open), v };
    markets.push({ id, name, kind, group: g, days: bars.days, b, prep: X3.prepare(b), idx: new Map(bars.days.map((d, i) => [d, i])) });
  }
  return markets;
}

function assetRowsFor(markets, dayFilter) {
  const allDays = [...new Set(markets.flatMap((m) => m.days))].filter(dayFilter).sort();
  const rows = [];
  for (const day of allDays) {
    const byGroup = new Map();
    for (const m of markets) {
      const i = m.idx.get(day);
      if (i == null || i < 271) continue;
      const x = E.assetVector({ o: m.b.o, h: m.b.h, l: m.b.l, c: m.b.c, v: m.b.v }, i, m.group);
      if (!x) continue;
      const lab = E.bigMoveSigma(m.b.c, i, L.assetH);
      const lab2 = E.bigMoveSigma(m.b.c, i, L.assetH2);
      if (!lab || !lab2) continue;
      const rd = X3.assetReading(m.prep, i, m.kind === "crypto");
      const r = { id: m.id, cls: m.group, grp: m.group === "coin" ? "coins" : "futures", day, month: day.slice(0, 7), x: Float64Array.from(x), xv: [x[0]], rd, y: lab.big, up: lab.up, down: lab.down, y2: lab2.big, up2: lab2.up, down2: lab2.down, exit: m.days[i + L.assetH], exit2: m.days[i + L.assetH2], thr: lab.x, i, m };
      const list = byGroup.get(m.group) ?? [];
      list.push(r);
      byGroup.set(m.group, list);
    }
    for (const [, list] of byGroup) {
      const flags = X3.assetFlags(list.map((r) => r.rd));
      list.forEach((r, k) => {
        r.xb = X3.A_IDS.map((a) => (flags[k][a] === true ? 1 : 0));
        delete r.rd;
        rows.push(r);
      });
    }
  }
  return rows;
}

function runAssets() {
  const hash = guard(E.ASSETS_ID);
  const markets = assetMarkets();
  log(`asset markets ${markets.length}`);
  const rowsAll = assetRowsFor(markets, (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 3 && d <= CUTOFF);
  const groups = [];
  const lastFits = {};
  for (const grp of ["coins", "futures"]) {
    const rows = rowsAll.filter((r) => r.grp === grp);
    const months = [...new Set(rows.map((r) => r.month))].sort();
    const idx1 = firstMonthIdx(rows, months, assetCut, L.minTrainMonthsAssets);
    log(`${grp}: ${rows.length} rows, ${months.length} months, first predicted ${months[idx1]}`);
    const common = { months, firstIdx: idx1, cut: assetCut, judgeFrom: L.judgeFromAssets, features: E.ASSET_FEATURES, opts: { weightOf: null, isoMin: L.isoMinRowsAssets } };
    const p = judgeTarget({ ...common, rows, xs: rows.map((r) => r.x), xb: rows.map((r) => r.xb), xv: rows.map((r) => r.xv), ys: rows.map((r) => r.y), words: "A close at least 2 of its own daily swings x sqrt(10) away, either way, within 10 bars", target: "BIG2S_10", placebo: true });
    const rows2 = rows.map((r) => ({ ...r, y: r.y2, up: r.up2, down: r.down2, exit: r.exit2 }));
    const s = judgeTarget({ ...common, rows: rows2, xs: rows2.map((r) => r.x), xb: rows2.map((r) => r.xb), xv: rows2.map((r) => r.xv), ys: rows2.map((r) => r.y), words: "The same with 5 bars", target: "BIG2S_5", placebo: false });
    const verdict = groupVerdict(p.result, s.result);
    // Per class (JUDGE rows): the model's chance against what happened. Recomputed from the same walk for the record.
    const classes = [];
    for (const cls of [...new Set(rows.map((r) => r.cls))].sort()) {
      const ids = [];
      rows.forEach((r, j) => {
        if (r.cls === cls && r.month >= L.judgeFromAssets && fin(p.cal[j])) ids.push(j);
      });
      classes.push({ cls, rows: ids.length, rate: r4(meanOf(ids.map((j) => rows[j].y))), meanP: r4(meanOf(ids.map((j) => p.cal[j]))) });
    }
    groups.push({
      group: grp,
      verdict,
      showNumber: p.result.bars.A && p.result.bars.C && verdict !== "void",
      primary: p.result,
      secondary: s.result,
      frozen: p.frozen,
      frozen2: s.frozen,
      coverage: { rows: rows.length, markets: new Set(rows.map((r) => r.id)).size, formations: new Set(rows.map((r) => r.day)).size, from: rows[0]?.day ?? null, to: rows[rows.length - 1]?.day ?? null },
      classes,
    });
    lastFits[grp] = { rows, months, idx1 };
  }
  const vs = groups.map((g) => g.verdict);
  const verdict = vs.every((v) => v === "passed") ? "passed" : vs.some((v) => v === "passed" || v === "passed in part") ? "passed in part" : vs.every((v) => v === "void") ? "void" : vs.every((v) => v === "too few to tell") ? "too few to tell" : "did not pass";
  const line = (g) => `${g.group}: ${g.verdict.toUpperCase()} (Brier ${g.primary.arms.model.brier} vs base ${g.primary.arms.base.brier}, vs A-flags ${g.primary.arms.current.brier}; AUC ${g.primary.arms.model.auc}; ${g.primary.judge.big} big moves in ${g.primary.judge.rows} held-out rows)`;
  const headline = `Explosive4 assets (coins; futures), 2-sigma moves within 10 bars, judged from ${L.judgeFromAssets}: ${verdict.toUpperCase()}.`;
  const answer = `${groups.map(line).join("; ")}. ${groups.map((g) => `${g.group}: ${g.primary.why}`).join(" ")}`;
  return {
    out: { registerId: E.ASSETS_ID, status: "scored", generatedAt: new Date().toISOString(), entrySha256: hash, verdict, headline, answer, groups, caveats: [
    "Run 2 (2026-12-08). Run 1 of this script diverged on the stocks: the Newton fit without step control ran to an intercept of -2.6e8 on heavy-tailed features, every stock got the same 0.1% chance, and the scored result was meaningless (AUC 0.5, Brier 0.050331 vs base 0.047985). The fit now halves a step until the penalised likelihood does not fall; the registered estimator, features, targets, months and bars are unchanged. Run 1's file is kept beside the patch.",
      "Yahoo continuous futures roll from one contract to the next; a roll jump can count as a move.",
      "Coins listed today only; coins trade every day, so 10 bars are 10 days.",
      "Not in the model (no history here): funding, open interest, flows, macro release days, inventory reports, COT.",
    ] },
    markets,
  };
}

// ------------------------------------------------------------------ BTC and ETH against DVOL

function loadDvol(coin) {
  const f = `${CACHE}xasset-deribit-DVOL-${coin}.json`;
  if (!existsSync(f)) return new Map();
  const j = JSON.parse(readFileSync(f, "utf8"));
  const out = new Map();
  for (const row of j.data ?? []) {
    const day = new Date(row[0]).toISOString().slice(0, 10);
    if (fin(row[4]) && row[4] > 0) out.set(day, row[4]);
  }
  return out;
}

function runImplied(markets, coinsGroup) {
  const hash = guard(E.COINS_IMPLIED_ID);
  // The coins group's own walk, re-run here to get each month's fit and map (same rows, same code, same results).
  const coinRows = assetRowsFor(markets.filter((m) => m.group === "coin"), (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 3 && d <= CUTOFF).filter((r) => r.grp === "coins");
  const months = [...new Set(coinRows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(coinRows, months, assetCut, L.minTrainMonthsAssets);
  const fits = new Map();
  {
    // Rebuild per-month fit + iso exactly as walk() does, keeping them.
    const ys = coinRows.map((r) => r.y);
    const raw = new Float64Array(coinRows.length).fill(NaN);
    for (let mi = idx1; mi < months.length; mi++) {
      const M = months[mi];
      const c = assetCut(M);
      const tx = [];
      const ty = [];
      coinRows.forEach((r, j) => {
        if (r.month < M && r.exit < c) {
          tx.push(r.x);
          ty.push(ys[j]);
        }
      });
      if (!tx.length) continue;
      const fit = E.fitLogit(tx, ty);
      coinRows.forEach((r, j) => {
        if (r.month === M) raw[j] = E.logitP(fit, r.x);
      });
      const lo = months[Math.max(0, mi - L.isoMonths)];
      const cp = [];
      const cy = [];
      coinRows.forEach((r, j) => {
        if (r.month >= lo && r.month < M && r.exit < c && fin(raw[j])) {
          cp.push(raw[j]);
          cy.push(ys[j]);
        }
      });
      fits.set(M, { fit, iso: cp.length >= L.isoMinRowsAssets ? E.fitIso(cp, cy) : null });
    }
  }
  // Consistency check against the assets entry's coins group (same frozen month and intercept).
  if (coinsGroup?.frozen && fits.has(coinsGroup.frozen.month) && Math.abs(r6(fits.get(coinsGroup.frozen.month).fit.a) - coinsGroup.frozen.a) > 1e-5) throw new Error("the coins fit here differs from the assets test's");
  const rows = [];
  for (const coin of ["BTC", "ETH"]) {
    const m = markets.find((x) => x.id === `${coin}-USD`);
    if (!m) continue;
    const dv = loadDvol(coin);
    for (let i = 271; i < m.days.length; i++) {
      const day = m.days[i];
      const M = day.slice(0, 7);
      if (M < L.judgeFromAssets || day > CUTOFF) continue;
      const f = fits.get(M);
      if (!f) continue;
      const x = E.assetVector({ o: m.b.o, h: m.b.h, l: m.b.l, c: m.b.c, v: m.b.v }, i, "coin");
      const lab = E.bigMoveSigma(m.b.c, i, L.assetH);
      if (!x || !lab) continue;
      const prevDay = new Date(Date.parse(`${day}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
      const d = dv.get(day) ?? dv.get(prevDay);
      if (!fin(d)) continue;
      const ours = f.iso ? E.applyIso(f.iso, E.logitP(f.fit, x)) : E.logitP(f.fit, x);
      const implied = E.touchChance(d / 100 / Math.sqrt(365), L.assetH, lab.x, lab.x);
      rows.push({ coin, day, month: M, y: lab.big, ours, implied, play: ours - implied >= L.playGap });
    }
  }
  const plays = rows.filter((r) => r.play);
  const byMonth = new Map();
  for (const r of rows) {
    const a = byMonth.get(r.month) ?? { ps: 0, pn: 0, os: 0, on: 0 };
    if (r.play) {
      a.ps += r.y - r.implied;
      a.pn++;
    } else {
      a.os += r.y - r.implied;
      a.on++;
    }
    byMonth.set(r.month, a);
  }
  const series = [...byMonth.keys()].sort().filter((k) => byMonth.get(k).pn > 0 && byMonth.get(k).on > 0).map((k) => ({ month: k, v: byMonth.get(k).ps / byMonth.get(k).pn - byMonth.get(k).os / byMonth.get(k).on }));
  const t = nwT(series.map((x) => x.v), 1);
  const h = Math.floor(series.length / 2);
  const D = { mean: r6(t.mean), t: r3(t.t), early: r6(meanOf(series.slice(0, h).map((x) => x.v))), late: r6(meanOf(series.slice(h).map((x) => x.v))), months: series.length };
  let verdict;
  if (plays.length < L.minPlays) verdict = "too few to tell";
  else verdict = D.mean > 0 && D.t != null && D.t >= L.passT && D.early > 0 && D.late > 0 ? "passed" : "did not pass";
  const brierOf = (k) => r6(meanOf(rows.map((r) => brier(r[k], r.y))));
  const out = {
    registerId: E.COINS_IMPLIED_ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline: `Bitcoin and Ether against Deribit's implied volatility, ${rows.length} coin-days from ${L.judgeFromAssets} (${plays.length} with our chance 5+ points above the implied one): ${verdict.toUpperCase()}.`,
    answer: `On those ${plays.length} days the coins moved 2 sigma within 10 days ${pc(meanOf(plays.map((r) => r.y)))} of the time against an implied ${pc(meanOf(plays.map((r) => r.implied)))}; on the other days ${pc(meanOf(rows.filter((r) => !r.play).map((r) => r.y)))} against ${pc(meanOf(rows.filter((r) => !r.play).map((r) => r.implied)))}. Monthly difference of the two gaps ${r4(D.mean)} (t ${D.t}; halves ${D.early} / ${D.late}). Brier: ours ${brierOf("ours")}, implied ${brierOf("implied")}.`,
    rows: rows.length,
    plays: plays.length,
    D,
    brier: { ours: brierOf("ours"), implied: brierOf("implied") },
    meanImplied: r6(meanOf(rows.map((r) => r.implied))),
    meanOurs: r6(meanOf(rows.map((r) => r.ours))),
    rate: r6(meanOf(rows.map((r) => r.y))),
    byCoin: ["BTC", "ETH"].map((coin) => {
      const rr = rows.filter((r) => r.coin === coin);
      return { coin, rows: rr.length, plays: rr.filter((r) => r.play).length, rate: r4(meanOf(rr.map((r) => r.y))), meanImplied: r4(meanOf(rr.map((r) => r.implied))), meanOurs: r4(meanOf(rr.map((r) => r.ours))) };
    }),
    caveats: [
    "Run 2 (2026-12-08). Run 1 of this script diverged on the stocks: the Newton fit without step control ran to an intercept of -2.6e8 on heavy-tailed features, every stock got the same 0.1% chance, and the scored result was meaningless (AUC 0.5, Brier 0.050331 vs base 0.047985). The fit now halves a step until the penalised likelihood does not fall; the registered estimator, features, targets, months and bars are unchanged. Run 1's file is kept beside the patch.",
      "DVOL is Deribit's 30-day implied volatility index; it is used here for a 10-day window (the term structure is ignored).",
      "The implied chance is risk-neutral: options usually price more movement than happens (a premium), so the test compares gaps.",
      "Two coins that move together: about 700 days each, overlapping 10-day windows; low power.",
    ],
  };
  return out;
}

// ------------------------------------------------------------------ main

function readExisting() {
  if (!existsSync(OUT)) return {};
  const s = readFileSync(OUT, "utf8");
  const grab = (name) => {
    const m = s.match(new RegExp(`export const ${name}: [A-Za-z0-9]+ = (\\{[\\s\\S]*?\\});\\n(?=export|$)`));
    if (!m) return null;
    try {
      return JSON.parse(m[1]);
    } catch {
      return null; // the hand-written "not yet scored" stub is not JSON
    }
  };
  return { stocks: grab("explosive4Stocks"), assets: grab("explosive4Assets"), implied: grab("explosive4CoinsImplied") };
}

function write(parts) {
  const header =
    "// Generated by scripts/backtest-explosive4.mjs. Do not edit by hand.\n" +
    "// Register entries 2026-12-08-explosive4-stocks-history, -assets-history and -coins-vs-implied-history: calibrated chances of a\n" +
    "// big move either way, walk-forward with held-out months. Size, not direction. Descriptive statistics of past moves. Not advice.\n" +
    'import type { E4History, E4Implied } from "./explosive4.ts";\n\n';
  const body = [
    `export const explosive4Stocks: E4History = ${JSON.stringify(parts.stocks, null, 1)};\n`,
    `export const explosive4Assets: E4History = ${JSON.stringify(parts.assets, null, 1)};\n`,
    `export const explosive4CoinsImplied: E4Implied = ${JSON.stringify(parts.implied, null, 1)};\n`,
  ].join("");
  writeFileSync(OUT, header + body);
}

async function main() {
  const which = process.argv[2] ?? "all";
  const have = readExisting();
  const pending = (id) => ({ registerId: id, status: "not run", generatedAt: null, entrySha256: null, verdict: "not yet run", headline: "Written down in advance; not yet scored.", answer: "", groups: [], caveats: [] });
  const parts = {
    stocks: have.stocks ?? pending(E.STOCKS_ID),
    assets: have.assets ?? pending(E.ASSETS_ID),
    implied: have.implied ?? { ...pending(E.COINS_IMPLIED_ID), groups: undefined, rows: 0, plays: 0, D: { mean: null, t: null, early: null, late: null, months: 0 }, brier: { ours: null, implied: null }, meanImplied: null, meanOurs: null, rate: null, byCoin: [] },
  };
  if (which === "assets" || which === "all") {
    const { out, markets } = runAssets();
    parts.assets = out;
    log(out.headline);
    log(out.answer);
    const imp = runImplied(markets, out.groups.find((g) => g.group === "coins"));
    parts.implied = imp;
    log(imp.headline);
    log(imp.answer);
    write(parts);
  }
  if (which === "stocks" || which === "all") {
    const out = runStocks();
    parts.stocks = out;
    log(out.headline);
    log(out.answer);
    write(parts);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

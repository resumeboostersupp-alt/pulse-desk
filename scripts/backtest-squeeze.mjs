// The squeeze setup history test, registered 2026-12-06 in research/register.json as 2026-12-07-squeeze-setup-history.
// Writes src/lib/squeeze-results.ts. Reads only caches: the FINRA reports and price bars H1 read
// (scripts/backtest-explosive.mjs) and the Nasdaq earnings calendar pages the earnings study cached. Every definition
// is in the register entry and in src/lib/squeeze.ts (imported, never copied).
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-squeeze.mjs
//
// Its loaders and walk-forward helpers are exported for scripts/backtest-squeeze-v2.mjs (squeeze-v2 compares itself
// against v1 fitted by this very code); importing does not run main().
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - Symbols are matched across the FINRA rows, the price files and the calendar after upper-casing and turning '.', '/'
//   and ' ' into '-'.
// - The same-date mean for excess returns is over every eligible stock on t (H1's universeAt, DTC not required).
// - The entry's SHA-256 is written to data/cache/squeeze/register-hash.json at the first scoring run; a later run with
//   a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import * as E from "../src/lib/explosive-rules.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as Q from "../src/lib/squeeze.ts";

const ID = Q.HISTORY_ID;
export const CUTOFF = "2026-12-01";
export const PUBLISH_LAG = 8;
export const MIN_TRAIN_MONTHS = 12;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SQDIR = `${CACHE}squeeze/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const CAL_DIR = `${CACHE}earnings-swing-nasdaq/`;
const OUT = at("../src/lib/squeeze-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const pct = (x, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
export const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(SQDIR, { recursive: true });
  const f = `${SQDIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

// ------------------------------------------------------------------ stocks (as H1)

export function loadStocks() {
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    let json;
    try {
      json = JSON.parse(readFileSync(CACHE + f, "utf8"));
    } catch {
      continue;
    }
    const b = parseYahooBars(json, "equity", CUTOFF);
    if (!b || b.close.length < 80) continue;
    const sym = norm(f.slice("cheap-stocks-yahoo-".length, -5));
    const n = b.close.length;
    const dv20 = new Float64Array(n).fill(NaN);
    const sig20 = new Float64Array(n).fill(NaN);
    const r = E.dailyReturns(b.close);
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += b.close[i] * b.volume[i];
      if (i >= 20) s -= b.close[i - 20] * b.volume[i - 20];
      if (i >= 19) dv20[i] = s / 20;
      if (i >= 20) {
        const ms = E.meanSd(r, i - 19, i, 20);
        sig20[i] = ms ? ms.sd : NaN;
      }
    }
    const ex = E.explode1d(b.close);
    const cumEx = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) cumEx[i + 1] = cumEx[i] + (ex[i] === true ? 1 : 0);
    out.push({ sym, b, dv20, sig20, ex, cumEx, idx: new Map(b.days.map((d, i) => [d, i])) });
  }
  return { listed: files.length, stocks: out };
}

export const eligible = (s, i) => i >= 61 && s.b.close[i] >= 1 && s.dv20[i] >= 1e6;
const exWithin = (s, i, h) => s.cumEx[Math.min(s.b.close.length, i + h + 1)] - s.cumEx[i + 1] > 0;
const retH = (s, i, h) => s.b.close[i + h] / s.b.close[i] - 1;

function universeMean(stocks, day, h) {
  let n = 0;
  let sum = 0;
  for (const s of stocks) {
    const i = s.idx.get(day);
    if (i == null || !eligible(s, i) || i + h >= s.b.close.length) continue;
    n++;
    sum += retH(s, i, h);
  }
  return n ? sum / n : null;
}

export function addSessions(day, n) {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

// ------------------------------------------------------------------ calendar

export function loadCalendar(from) {
  const out = new Map();
  if (!existsSync(CAL_DIR)) return out;
  for (const f of readdirSync(CAL_DIR)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m || m[1] < from) continue;
    try {
      const j = JSON.parse(readFileSync(CAL_DIR + f, "utf8"));
      out.set(m[1], new Set((j.rows ?? []).map((r) => norm(r.symbol ?? "")).filter(Boolean)));
    } catch {
      /* a bad file counts as no file */
    }
  }
  return out;
}

// ------------------------------------------------------------------ observations

function buildObs(stocks, reports, cal) {
  const obs = [];
  const settle = reports.map((r) => r.date);
  // SQUEEZE run starts per stock, exactly as H1.
  const squeezeStarts = new Map();
  for (const s of stocks) {
    const set = new Map();
    for (const run of E.explodeRuns(s.ex)) {
      const startDay = s.b.days[run.start];
      const endDay = s.b.days[run.end];
      let before = null;
      let after = null;
      for (let k = settle.length - 1; k >= 0; k--) if (settle[k] < startDay && reports[k].rows[s.sym]) {
        before = reports[k].rows[s.sym][0];
        break;
      }
      for (let k = 0; k < settle.length; k++) if (settle[k] > endDay && reports[k].rows[s.sym]) {
        after = reports[k].rows[s.sym][0];
        break;
      }
      set.set(run.start, before == null || after == null ? null : after < before);
    }
    squeezeStarts.set(s.sym, set);
  }
  const squeezeWithin = (s, i, h) => {
    const set = squeezeStarts.get(s.sym);
    let unknown = false;
    for (let j = i + 1; j <= i + h; j++) {
      if (!set.has(j)) continue;
      const v = set.get(j);
      if (v === true) return true;
      if (v == null) unknown = true;
    }
    return unknown ? null : false;
  };
  let formations = 0;
  for (const rep of reports) {
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t > CUTOFF) continue;
    const rows = rep.rows;
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + Q.MAX_H >= s.b.close.length) continue;
      const row = rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, row, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const ranks = Q.percentileRanks(ranked.map((x) => x.dtc));
    const next10 = [];
    let d = t;
    for (let k = 0; k < 10; k++) {
      d = nextSession(d);
      next10.push(d);
    }
    const uMean10 = universeMean(stocks, t, 10);
    ranked.forEach((x, k) => {
      const { s, i, row } = x;
      const c = s.b.close;
      const v = s.b.volume;
      const inputs = {
        siFloatRank: null,
        dtcRank: ranks[k],
        siRising: row[1] != null && row[0] > row[1],
        above20: Q.above20At(c, i) === true,
        rvol2: Q.rvol2Within5(v, i) === true,
        catalyst: next10.some((dd) => cal.get(dd)?.has(s.sym) === true),
        up5: Q.up5At(c, i) === true,
        borrowHot: null,
        util80: null,
        optionsHot: null,
      };
      const lab = Q.labelsFrom(c, i);
      const tier = E.tierOf(s.dv20[i]);
      const cost = tier ? E.roundTrip(tier, s.sig20[i], s.dv20[i]) : null;
      const mm = Q.mfeMae(c, i, 10);
      obs.push({
        sym: s.sym,
        day: t,
        month: t.slice(0, 7),
        dtcRank: ranks[k],
        a: Q.setupScore(inputs),
        b: Q.stagePoints(inputs).total,
        y: Q.TARGETS.map((tg) => (lab[tg.id] ? 1 : 0)),
        exit: Q.TARGETS.map((tg) => s.b.days[i + tg.h]),
        mfe: mm.mfe,
        mae: mm.mae,
        net10: uMean10 == null || cost == null ? null : retH(s, i, 10) - uMean10 - cost,
        ex10: exWithin(s, i, 10),
        sq10: squeezeWithin(s, i, 10),
        catalyst: inputs.catalyst,
      });
    });
  }
  return { obs, formations };
}

// ------------------------------------------------------------------ walk-forward

/** One arm's walk-forward for one target. Returns per-row predictions (NaN where not predicted) and the last fit. */
export function walk(obs, xs, k, months, firstPredIdx) {
  const pred = new Float64Array(obs.length).fill(NaN);
  let last = null;
  for (let mi = firstPredIdx; mi < months.length; mi++) {
    const M = months[mi];
    const start = `${M}-01`;
    const groups = Q.groupXY(xs, obs.map((o) => o.y[k]), (j) => obs[j].month < M && obs[j].exit[k] < start);
    const fit = Q.fitLogistic(groups);
    last = { month: M, a: fit.a, b: fit.b };
    for (let j = 0; j < obs.length; j++) if (obs[j].month === M) pred[j] = Q.sigmoid(fit.a + fit.b * xs[j]);
  }
  return { pred, last };
}

export function baseWalk(obs, k, months, firstPredIdx) {
  const pred = new Float64Array(obs.length).fill(NaN);
  for (let mi = firstPredIdx; mi < months.length; mi++) {
    const M = months[mi];
    const start = `${M}-01`;
    let n = 0;
    let y = 0;
    for (const o of obs) if (o.month < M && o.exit[k] < start) {
      n++;
      y += o.y[k];
    }
    const p = n ? y / n : 0.5;
    for (let j = 0; j < obs.length; j++) if (obs[j].month === M) pred[j] = p;
  }
  return pred;
}

export function monthlyGains(obs, k, pArm, pRef) {
  const m = new Map();
  for (let j = 0; j < obs.length; j++) {
    if (!Number.isFinite(pArm[j]) || !Number.isFinite(pRef[j])) continue;
    const y = obs[j].y[k];
    const g = Q.brier(pRef[j], y) - Q.brier(pArm[j], y);
    const c = m.get(obs[j].month) ?? { s: 0, n: 0 };
    c.s += g;
    c.n++;
    m.set(obs[j].month, c);
  }
  return [...m.keys()].sort().map((month) => ({ month, v: m.get(month).s / m.get(month).n }));
}

export function halves(series) {
  const h = Math.floor(series.length / 2);
  const part = (xs) => ({ from: xs[0]?.month ?? null, to: xs[xs.length - 1]?.month ?? null, months: xs.length, mean: Q.meanOf(xs.map((x) => x.v)) });
  return { early: part(series.slice(0, h)), late: part(series.slice(h)) };
}

export function meanScore(obs, k, p, f) {
  let s = 0;
  let n = 0;
  for (let j = 0; j < obs.length; j++) if (Number.isFinite(p[j])) {
    s += f(p[j], obs[j].y[k]);
    n++;
  }
  return n ? s / n : null;
}

function shuffleWithinDate(obs, xs, seed) {
  const rnd = Q.mulberry32(seed);
  const out = Float64Array.from(xs);
  const byDay = new Map();
  obs.forEach((o, j) => {
    const a = byDay.get(o.day) ?? [];
    a.push(j);
    byDay.set(o.day, a);
  });
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    const vals = ids.map((j) => xs[j]);
    for (let i = vals.length - 1; i > 0; i--) {
      const r = Math.floor(rnd() * (i + 1));
      [vals[i], vals[r]] = [vals[r], vals[i]];
    }
    ids.forEach((j, q) => (out[j] = vals[q]));
  }
  return out;
}

// ------------------------------------------------------------------ bands

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function bandRows(obs, arm, bandOf, bands, words) {
  const totals = Q.TARGETS.map((_, k) => obs.reduce((a, o) => a + o.y[k], 0));
  const order = new Map(bands.map((b, i) => [b, i]));
  return bands.map((band) => {
    const xs = obs.filter((o) => bandOf(o) === band);
    const atOrAbove = obs.filter((o) => order.get(bandOf(o)) >= order.get(band));
    const below = obs.filter((o) => order.get(bandOf(o)) < order.get(band));
    const sq = xs.filter((o) => o.sq10 != null);
    const net = new Map();
    for (const o of xs) if (o.net10 != null) {
      const c = net.get(o.month) ?? { s: 0, n: 0 };
      c.s += o.net10;
      c.n++;
      net.set(o.month, c);
    }
    const nt = Q.tStat([...net.values()].map((c) => c.s / c.n));
    return {
      arm,
      band,
      words: words[band],
      n: xs.length,
      rates: Q.TARGETS.map((_, k) => r6(xs.length ? xs.reduce((a, o) => a + o.y[k], 0) / xs.length : null)),
      atOrAbove: Q.TARGETS.map((_, k) => {
        const tp = atOrAbove.reduce((a, o) => a + o.y[k], 0);
        const fp = atOrAbove.length - tp;
        const negBelow = below.reduce((a, o) => a + (1 - o.y[k]), 0);
        return { precision: r6(atOrAbove.length ? tp / atOrAbove.length : null), recall: r6(totals[k] ? tp / totals[k] : null), fpr: r6(fp + negBelow ? fp / (fp + negBelow) : null) };
      }),
      explode1d10: r6(xs.length ? xs.filter((o) => o.ex10).length / xs.length : null),
      squeeze10: r6(sq.length ? sq.filter((o) => o.sq10 === true).length / sq.length : null),
      squeezeN: sq.length,
      mfe: { mean: r6(Q.meanOf(xs.map((o) => o.mfe))), median: r6(median(xs.map((o) => o.mfe))) },
      mae: { mean: r6(Q.meanOf(xs.map((o) => o.mae))), median: r6(median(xs.map((o) => o.mae))) },
      excessAfterCost: { mean: r6(nt.mean), t: r3(nt.t), months: nt.n },
    };
  });
}

// ------------------------------------------------------------------ main

async function main() {
  const hash = guard();
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  log(`FINRA reports: ${reports.length}`);
  const { listed, stocks } = loadStocks();
  log(`stocks: ${stocks.length} of ${listed}`);
  const cal = loadCalendar("2021-06-01");
  log(`calendar days: ${cal.size}`);
  const { obs, formations } = buildObs(stocks, reports, cal);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates: ${obs.length} on ${formations} formations`);
  const months = [...new Set(obs.map((o) => o.month))].sort();
  // First predicted month: the first with at least 12 earlier months that hold training rows (any target's window).
  let firstPredIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(obs.filter((o) => o.month < months[mi] && o.exit[Q.TARGETS.length - 2] < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= MIN_TRAIN_MONTHS) {
      firstPredIdx = mi;
      break;
    }
  }
  log(`predicting ${months[firstPredIdx]} to ${months[months.length - 1]} (${months.length - firstPredIdx} months)`);
  const xsA = Float64Array.from(obs.map((o) => o.a));
  const xsB = Float64Array.from(obs.map((o) => o.b));
  const xsD = Float64Array.from(obs.map((o) => o.dtcRank));
  const plA = shuffleWithinDate(obs, xsA, Q.SEED);
  const plB = shuffleWithinDate(obs, xsB, Q.SEED + 1);
  const pairs = [];
  for (let k = 0; k < Q.TARGETS.length; k++) {
    const tg = Q.TARGETS[k];
    const base = baseWalk(obs, k, months, firstPredIdx);
    const dtc = walk(obs, xsD, k, months, firstPredIdx).pred;
    for (const [arm, xs, pl] of [["A", xsA, plA], ["B", xsB, plB]]) {
      const w = walk(obs, xs, k, months, firstPredIdx);
      const pw = walk(obs, pl, k, months, firstPredIdx).pred;
      const gB = monthlyGains(obs, k, w.pred, base);
      const gD = monthlyGains(obs, k, w.pred, dtc);
      const gP = monthlyGains(obs, k, pw, base);
      const tB = Q.tStat(gB.map((x) => x.v));
      const tD = Q.tStat(gD.map((x) => x.v));
      const tP = Q.tStat(gP.map((x) => x.v));
      const hB = halves(gB);
      const hD = halves(gD);
      const hP = halves(gP);
      const pB = Q.pTwo(tB.t);
      const pD = Q.pTwo(tD.t);
      const ps = [];
      const ys = [];
      for (let j = 0; j < obs.length; j++) if (Number.isFinite(w.pred[j])) {
        ps.push(w.pred[j]);
        ys.push(obs[j].y[k]);
      }
      const cal = ps.length ? Q.calibration(ps, ys) : { slope: null, intercept: null };
      const placeboPasses = tP.mean != null && tP.mean > 0 && Q.pTwo(tP.t) != null && Q.pTwo(tP.t) < 0.05 && (hP.early.mean ?? 0) > 0 && (hP.late.mean ?? 0) > 0;
      pairs.push({
        arm,
        target: tg.id,
        predictions: ps.length,
        months: gB.length,
        baseRate: r6(ys.length ? ys.reduce((a, y) => a + y, 0) / ys.length : null),
        brier: { arm: r6(meanScore(obs, k, w.pred, Q.brier)), base: r6(meanScore(obs, k, base, Q.brier)), dtc: r6(meanScore(obs, k, dtc, Q.brier)) },
        logLoss: { arm: r6(meanScore(obs, k, w.pred, Q.logLoss)), base: r6(meanScore(obs, k, base, Q.logLoss)), dtc: r6(meanScore(obs, k, dtc, Q.logLoss)) },
        gainBase: { mean: tB.mean, t: r3(tB.t), p: r6(pB) },
        gainDtc: { mean: tD.mean, t: r3(tD.t), p: r6(pD) },
        primaryP: pB == null || pD == null ? null : r6(Math.max(pB, pD)),
        bhP: null,
        early: { from: hB.early.from, to: hB.early.to, months: hB.early.months, gainBase: hB.early.mean, gainDtc: hD.early.mean },
        late: { from: hB.late.from, to: hB.late.to, months: hB.late.months, gainBase: hB.late.mean, gainDtc: hD.late.mean },
        calibration: { slope: r3(cal.slope), intercept: r3(cal.intercept) },
        placebo: { gainBase: tP.mean, t: r3(tP.t), early: hP.early.mean, late: hP.late.mean, passes: placeboPasses },
        lastFit: w.last ? { month: w.last.month, a: r6(w.last.a), b: r6(w.last.b) } : null,
        verdict: "did not pass",
        why: "",
      });
      log(`${arm} ${tg.id}: gain vs base ${tB.mean?.toExponential(3)} (t ${tB.t?.toFixed(2)}), vs dtc ${tD.mean?.toExponential(3)} (t ${tD.t?.toFixed(2)}), slope ${cal.slope?.toFixed(3)}`);
    }
  }
  const adj = Q.bh(pairs.map((p) => p.primaryP));
  pairs.forEach((p, i) => {
    p.bhP = r6(adj[i]);
    p.verdict = Q.pairVerdict({ gainBase: p.gainBase.mean, gainDtc: p.gainDtc.mean, pBh: p.bhP, earlyBase: p.early.gainBase, earlyDtc: p.early.gainDtc, lateBase: p.late.gainBase, lateDtc: p.late.gainDtc, slope: p.calibration.slope, months: p.months, placeboPass: p.placebo.passes });
    const fails = [];
    if (!(p.gainBase.mean > 0)) fails.push(`no Brier gain over the base rate (${p.gainBase.mean?.toExponential(2) ?? "–"})`);
    if (!(p.gainDtc.mean > 0)) fails.push(`no Brier gain over days to cover alone (${p.gainDtc.mean?.toExponential(2) ?? "–"})`);
    if (!(p.bhP != null && p.bhP < 0.05)) fails.push(`BH-adjusted p ${p.bhP ?? "–"}`);
    if (!((p.early.gainBase ?? 0) > 0 && (p.early.gainDtc ?? 0) > 0 && (p.late.gainBase ?? 0) > 0 && (p.late.gainDtc ?? 0) > 0)) fails.push("not positive in both halves against both baselines");
    if (!(p.calibration.slope != null && p.calibration.slope >= Q.SLOPE_RANGE[0] && p.calibration.slope <= Q.SLOPE_RANGE[1])) fails.push(`calibration slope ${p.calibration.slope ?? "–"} outside ${Q.SLOPE_RANGE[0]}–${Q.SLOPE_RANGE[1]}`);
    p.why = p.verdict === "passed" ? "Every part of the rule met." : p.verdict === "void" ? "The placebo (score shuffled within each date) passed against the base rate." : p.verdict === "too few to tell" ? `Only ${p.months} predicted months (24 needed).` : fails.join("; ");
    for (const key of ["gainBase", "gainDtc"]) p[key].mean = r6(p[key].mean);
    p.early.gainBase = r6(p.early.gainBase);
    p.early.gainDtc = r6(p.early.gainDtc);
    p.late.gainBase = r6(p.late.gainBase);
    p.late.gainDtc = r6(p.late.gainDtc);
    p.placebo.gainBase = r6(p.placebo.gainBase);
    p.placebo.early = r6(p.placebo.early);
    p.placebo.late = r6(p.placebo.late);
  });
  const verdict = Q.fileVerdict(pairs.map((p) => p.verdict));
  const bands = [
    ...bandRows(obs, "A", (o) => Q.bandA(o.a), Q.BANDS_A, Q.BAND_A_WORDS),
    ...bandRows(obs, "B", (o) => Q.bandB(o.b), Q.BANDS_B, Q.BAND_B_WORDS),
  ];
  const baseRates = Object.fromEntries(Q.TARGETS.map((t, k) => [t.id, r6(obs.length ? obs.reduce((a, o) => a + o.y[k], 0) / obs.length : null)]));
  const pa = (t) => pairs.find((p) => p.arm === "A" && p.target === t);
  const word = (p) => (p.verdict === "passed" ? "PASSED" : p.verdict.toUpperCase());
  const top = bands.find((b) => b.arm === "A" && b.band === "top");
  const low = bands.find((b) => b.arm === "A" && b.band === "low");
  const answer = `Asked whether squeezes can be predicted 1 to 10 sessions ahead: +10% within 5 sessions ${word(pa("UP10_5"))} (Brier gain over the base rate ${pa("UP10_5").gainBase.mean ?? "–"}, t ${pa("UP10_5").gainBase.t ?? "–"}; over days to cover alone ${pa("UP10_5").gainDtc.mean ?? "–"}, t ${pa("UP10_5").gainDtc.t ?? "–"}); +25% within 10 sessions ${word(pa("UP25_10"))} (gains ${pa("UP25_10").gainBase.mean ?? "–"} and ${pa("UP25_10").gainDtc.mean ?? "–"}). Top setup band: +10%/5 came true ${top?.rates[0] != null ? Math.round(top.rates[0] * 100) : "–"} in 100 and −10%/5 ${top?.rates[3] != null ? Math.round(top.rates[3] * 100) : "–"} in 100 (lowest band: ${low?.rates[0] != null ? Math.round(low.rates[0] * 100) : "–"} and ${low?.rates[3] != null ? Math.round(low.rates[3] * 100) : "–"}).`;
  const headline = `Squeeze setup score, walk-forward on ${obs.length.toLocaleString("en-US")} stock-dates (${months[firstPredIdx]} to ${months[months.length - 1]} predicted): ${pairs.filter((p) => p.verdict === "passed").length} of 8 (arm, target) pairs passed. Verdict: ${verdict}.`;
  const out = {
    registerId: ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline,
    answer,
    coverage: {
      reports: `${reports.length} FINRA reports read (${reports[0]?.date} to ${reports[reports.length - 1]?.date}); ${formations} usable`,
      formations,
      stockDates: obs.length,
      distinct: new Set(obs.map((o) => o.sym)).size,
      from: obs[0]?.day ?? null,
      to: obs[obs.length - 1]?.day ?? null,
      predictedFrom: months[firstPredIdx] ?? null,
      predictedTo: months[months.length - 1] ?? null,
    },
    baseRates,
    pairs,
    bands,
    missing: Object.values(Q.MISSING_WHY),
    caveats: [
      "Today's listings only (companies that failed or were bought in the five years are missing), which flatters long figures.",
      "Closes only: an intraday spike that closed lower does not count as reaching a move.",
      "Earnings dates are as Nasdaq's calendar shows them on the day; a date moved at short notice is a small look-ahead.",
      "FINRA's publication time is not in the data; an 8-session lag after settlement is used.",
      "Costs: H1's assumed half spreads by liquidity tier plus square-root slippage for a $10,000 order; longs pay no borrow.",
      "Five years at most: one market cycle.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-squeeze.mjs. Do not edit by hand.\n" +
    "// Register entry 2026-12-07-squeeze-setup-history: the squeeze setup score's walk-forward calibration test.\n" +
    "// Descriptive statistics of past moves. A probability is shown as a forecast only for a pair that passed. Not advice.\n" +
    'import type { SqueezeHistory } from "./squeeze.ts";\n\n';
  writeFileSync(OUT, `${header}export const squeezeHistory: SqueezeHistory = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  log(answer);
  for (const p of pairs) log(p.arm, p.target, p.verdict, p.why);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

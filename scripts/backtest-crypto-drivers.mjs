// The crypto drivers history test, registered 2026-12-06 in research/register.json as 2026-12-07-crypto-drivers-history.
// Writes src/lib/crypto-drivers-results.ts. Reads only caches: data/cache/crypto-drivers/ (scripts/crypto-drivers-fetch.mjs)
// and the Deribit funding history cached by the H8 test (data/cache/explosive/). Every definition is imported from
// src/lib/crypto-drivers.ts; the statistics helpers are src/lib/explosive-rules.ts's and coin-flow-forward.ts's.
//
//   node --experimental-strip-types scripts/crypto-drivers-fetch.mjs      (download, once)
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-crypto-drivers.mjs   (score)
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - p values from t use the normal approximation (the repository's convention, explosive-rules.ts).
// - Halves split the scored months at the middle month (odd counts give the extra month to the first half).
// - The calibration slope is a plain (unpenalized) logistic of UP on logit(p) over every scored row.
// - The quintile cut points of SCORE_A are taken over the scored 7-day rows (descriptive only).
// - The entry's SHA-256 is written to data/cache/crypto-drivers/register-hash.json at the first scoring run; a later
//   run with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as D from "../src/lib/crypto-drivers.ts";
import { BOARD_COIN_IDS } from "../src/lib/market-lists.ts";
import { bhAdjust, fisherGreater, holmAdjust, normCdf } from "../src/lib/explosive-rules.ts";
import { mulberry32, nwT } from "../src/lib/coin-flow-forward.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DIR = at("../data/cache/crypto-drivers/");
const FUND_DIR = at("../data/cache/explosive/");
const OUT = at("../src/lib/crypto-drivers-results.ts");
const CUT = D.dayFromIso("2026-12-05");
const ELIGIBLE_BY = D.dayFromIso("2024-12-05");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const read = (f) => (existsSync(DIR + f) ? JSON.parse(readFileSync(DIR + f, "utf8")) : null);
const safe = (s) => s.replace(/[^A-Za-z0-9._-]/g, "_");
const PLACEBO = Number(process.env.CD_PLACEBO ?? D.PLACEBO_RUNS);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === D.HISTORY_ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  const f = `${DIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${D.HISTORY_ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: D.HISTORY_ID, hash }));
  return hash;
}

const hash = guard();

// ------------------------------------------------------------------ inputs
const market = {
  fng: D.parseFng(read("fng.json")),
  stables: D.parseStables(read("stables-all.json")),
  dxy: D.parseYahooDaily(read("yahoo-dxy.json")),
  tnx: D.parseYahooDaily(read("yahoo-tnx.json")),
};
log("market series", Object.fromEntries(Object.entries(market).map(([k, v]) => [k, `${v.length} days from ${v[0] ? D.isoDay(v[0][0]) : "–"}`])));
if (!market.fng.length || !market.dxy.length) throw new Error("market inputs missing; run the fetch first");

function funding(coin) {
  const f = `${FUND_DIR}deribit-funding-${coin}.json`;
  // The entry names this cache: without it the derivatives driver would be silently empty, so stop instead.
  if (!existsSync(f)) throw new Error(`${f} is missing: copy the H8 test's Deribit funding cache before scoring`);
  const w = JSON.parse(readFileSync(f, "utf8")).windows ?? {};
  const out = [];
  for (const rows of Object.values(w)) for (const r of rows) if (Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1])) out.push([r[0], r[1]]);
  out.sort((a, b) => a[0] - b[0]);
  return out.filter((r, i) => i === 0 || r[0] !== out[i - 1][0]);
}

const coins = [];
const ineligible = [];
const first = {};
const dropped = { equalClose: 0 };
for (const id of BOARD_COIN_IDS) {
  const coin = id.replace(/-USD$/, "");
  const j = read(`coinbase-${safe(coin)}.json`);
  const raw = (j?.candles ?? []).map((r) => ({ day: D.dayOf(r[0] * 1000), close: Number(r[4]), volume: Number(r[5]) })).filter((c) => c.close > 0 && Number.isFinite(c.volume) && c.day <= CUT);
  const byDay = new Map(raw.map((c) => [c.day, c]));
  const candles = [...byDay.values()].sort((a, b) => a.day - b.day);
  if (!candles.length) {
    ineligible.push(`${coin} (no candles)`);
    continue;
  }
  first[coin] = D.isoDay(candles[0].day);
  if (candles[0].day > ELIGIBLE_BY) {
    ineligible.push(coin);
    continue;
  }
  const tvl = D.LLAMA_CHAIN[coin] ? D.parseChainTvl(read(`llama-tvl-${safe(coin)}.json`)) : undefined;
  const fees = D.LLAMA_CHAIN[coin] || D.LLAMA_PROTOCOL[coin] ? D.parseFeesChart(read(`llama-fees-${safe(coin)}.json`)) : undefined;
  coins.push({ coin, candles, tvl, fees, funding: coin === "BTC" || coin === "ETH" ? funding(coin) : undefined });
}
log("eligible", coins.length, coins.map((c) => c.coin).join(" "));

// ------------------------------------------------------------------ rows
const H = D.HORIZONS;
const R = []; // one per coin-day
for (const [ci, c] of coins.entries()) {
  const rows = D.coinFeatureRows(c, market, { to: CUT });
  const pc = Object.fromEntries(D.FEATURES.map((k) => [k, D.percentileColumn(rows, k)]));
  const closeBy = new Map(c.candles.map((x) => [x.day, x.close]));
  rows.forEach((row, i) => {
    const p = Object.fromEntries(D.FEATURES.map((k) => [k, pc[k][i]]));
    const a = D.armA(p);
    const out = {};
    for (const h of H) {
      const c1 = closeBy.get(row.day + h);
      if (c1 == null || row.day + h > CUT) continue;
      if (c1 === row.close) {
        dropped.equalClose++;
        continue;
      }
      out[h] = { up: c1 > row.close ? 1 : 0, r: Math.log(c1 / row.close) };
    }
    const fundPct = row.f.FUND7 == null ? null : pc.FUND7[i];
    R.push({ ci, coin: c.coin, day: row.day, month: D.isoDay(row.day).slice(0, 7), raw: D.rawInputs(row.f), f: row.f, scoreA: a.score, vol90: row.vol90, out, combo: D.combo4(row.f, fundPct) });
  });
}
R.sort((a, b) => a.day - b.day || a.ci - b.ci);
log("rows", R.length);

const monthStart = (m) => D.dayFromIso(`${m}-01`);
const months = [...new Set(R.map((r) => r.month))].sort().filter((m) => m >= D.FIRST_SCORED_MONTH);

// ------------------------------------------------------------------ walk-forward
// inputs per row: X (feature matrix rows) can be swapped for the placebo
function walk(h, rowsX, scoreAOf, opts = { quant: true, mom: true }) {
  const pred = new Map(); // row index -> {base, mom, pA, pB, q: {..}, qb: {..}}
  let wA, wB, wM, wQ = {};
  for (const m of months) {
    const s = monthStart(m);
    const train = [];
    const test = [];
    for (let i = 0; i < R.length; i++) {
      const r = R[i];
      if (!r.out[h]) continue;
      if (r.day + h < s) train.push(i);
      else if (r.month === m) test.push(i);
    }
    if (!test.length || train.length < 500) continue;
    const y = train.map((i) => R[i].out[h].up);
    const base = y.reduce((a, b) => a + b, 0) / y.length;
    // arm A
    wA = D.fitLogistic(train.map((i) => [scoreAOf(i) - 0.5]), y, 0, wA);
    // arm B
    const sc = D.fitScaler(train.map((i) => rowsX(i)));
    const XB = train.map((i) => D.scale(rowsX(i), sc));
    wB = D.fitLogistic(XB, y, D.RIDGE, wB);
    // momentum (always the real feature)
    let scM = null;
    if (opts.mom) {
      scM = D.fitScaler(train.map((i) => [R[i].f.MOM30 ?? NaN]));
      wM = D.fitLogistic(train.map((i) => D.scale([R[i].f.MOM30 ?? NaN], scM)), y, 0, wM);
    }
    let qb = null;
    if (opts.quant) {
      const z = train.map((i) => R[i].out[h].r / (R[i].vol90 * Math.sqrt(h)));
      for (const tau of D.QUANT_TAUS) wQ[tau] = D.fitQuantile(XB, z, tau, D.QR_ITERATIONS, wQ[tau]);
      const zs = [...z].sort((a, b) => a - b);
      qb = Object.fromEntries(D.QUANT_TAUS.map((t) => [t, D.quantile(zs, t)]));
    }
    for (const i of test) {
      const xb = D.scale(rowsX(i), sc);
      const o = { base, pA: D.predictLogistic(wA, [scoreAOf(i) - 0.5]), pB: D.predictLogistic(wB, xb) };
      if (opts.mom) o.mom = D.predictLogistic(wM, D.scale([R[i].f.MOM30 ?? NaN], scM));
      if (opts.quant) {
        o.q = Object.fromEntries(D.QUANT_TAUS.map((t) => [t, D.predictLinear(wQ[t], xb)]));
        o.qb = qb;
      }
      pred.set(i, o);
    }
  }
  return pred;
}

function monthly(pred, h, fn) {
  const by = new Map();
  for (const [i, o] of pred) {
    const r = R[i];
    const v = fn(o, r.out[h], r);
    if (v == null) continue;
    const m = r.month;
    const x = by.get(m) ?? { s: 0, n: 0 };
    x.s += v;
    x.n++;
    by.set(m, x);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([m, x]) => ({ m, v: x.s / x.n }));
}

function gainStat(series, h) {
  const xs = series.map((x) => x.v);
  if (xs.length < 3) return { mean: null, t: null, p: null, early: null, late: null };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const t = nwT(xs, h === 30 ? 1 : 0);
  const half = Math.ceil(xs.length / 2);
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  return { mean, t, p: t == null ? null : 1 - normCdf(t), early: avg(xs.slice(0, half)), late: avg(xs.slice(half)) };
}

function calibSlope(pred, h, key) {
  const X = [], y = [];
  for (const [i, o] of pred) {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, o[key]));
    X.push([Math.log(p / (1 - p))]);
    y.push(R[i].out[h].up);
  }
  return X.length ? D.fitLogistic(X, y, 0)[1] : null;
}

const meanOf = (pred, h, fn) => {
  let s = 0, n = 0;
  for (const [i, o] of pred) {
    s += fn(o, R[i].out[h]);
    n++;
  }
  return n ? s / n : null;
};

/** Everything the pass rule needs for one arm and horizon from one walk-forward. */
function judge(pred, h, key) {
  const vsBase = gainStat(monthly(pred, h, (o, y) => D.brier(o.base, y.up) - D.brier(o[key], y.up)), h);
  const vsMom = gainStat(monthly(pred, h, (o, y) => D.brier(o.mom, y.up) - D.brier(o[key], y.up)), h);
  const primaryP = vsBase.p == null || vsMom.p == null ? null : Math.max(vsBase.p, vsMom.p);
  const slope = calibSlope(pred, h, key);
  const monthsN = monthly(pred, h, () => 0).length;
  return { vsBase, vsMom, primaryP, slope, monthsN };
}
const restPasses = (j, adjP) => adjP != null && adjP < 0.05 && [j.vsBase.early, j.vsBase.late, j.vsMom.early, j.vsMom.late].every((x) => x != null && x > 0) && j.slope != null && j.slope >= 0.5 && j.slope <= 1.5 && j.monthsN >= 24;

// ------------------------------------------------------------------ the real run
const realX = (i) => R[i].raw;
const realA = (i) => R[i].scoreA;
const preds = {};
for (const h of H) {
  log("walk-forward h =", h);
  preds[h] = walk(h, realX, realA);
}

const ARMS = [["A", "pA", "Owner's weights (fixed score on percentile-ranked drivers)"], ["B", "pB", "Walk-forward logistic on the eleven features"]];
const cells = [];
for (const [arm, key, label] of ARMS) for (const h of H) cells.push({ arm, key, label, h, j: judge(preds[h], h, key) });
const bh = bhAdjust(cells.map((c) => c.j.primaryP));
const holm = holmAdjust(cells.map((c) => c.j.primaryP));

// ------------------------------------------------------------------ placebo
const placebo = Object.fromEntries(cells.map((c) => [`${c.arm}${c.h}`, { gains: [], wouldPass: 0 }]));
for (let run = 0; run < PLACEBO; run++) {
  const rnd = mulberry32(D.SEED + run);
  // within each coin, shuffle which day's features sit on which day's outcome
  const perm = new Array(R.length);
  const byCoin = new Map();
  R.forEach((r, i) => {
    if (!byCoin.has(r.ci)) byCoin.set(r.ci, []);
    byCoin.get(r.ci).push(i);
  });
  for (const idx of byCoin.values()) {
    const sh = [...idx];
    for (let k = sh.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [sh[k], sh[j]] = [sh[j], sh[k]];
    }
    idx.forEach((i, k) => (perm[i] = sh[k]));
  }
  const pj = [];
  for (const h of H) {
    const p = walk(h, (i) => R[perm[i]].raw, (i) => R[perm[i]].scoreA, { quant: false, mom: false });
    // the momentum benchmark is the real one
    for (const [i, o] of p) o.mom = preds[h].get(i)?.mom ?? o.base;
    for (const [arm, key] of ARMS) pj.push({ arm, h, j: judge(p, h, key) });
  }
  const pbh = bhAdjust(pj.map((c) => c.j.primaryP));
  pj.forEach((c, k) => {
    const slot = placebo[`${c.arm}${c.h}`];
    slot.gains.push(c.j.vsBase.mean ?? 0);
    if (restPasses(c.j, pbh[k])) slot.wouldPass++;
  });
  log(`placebo ${run + 1}/${PLACEBO}`);
}

const arms = cells.map((c, k) => {
  const pl = placebo[`${c.arm}${c.h}`];
  const g = [...pl.gains].sort((a, b) => a - b);
  const real = c.j.vsBase.mean ?? -Infinity;
  const beatenBy = g.filter((x) => x >= real).length;
  const rest = restPasses(c.j, bh[k]);
  const placeboOk = PLACEBO - beatenBy >= Math.ceil((19 / 20) * PLACEBO);
  let verdict = "NO EDGE", why;
  if (pl.wouldPass >= 2) {
    verdict = "VOID";
    why = `${pl.wouldPass} of ${PLACEBO} placebo runs would pass the rest of the rule.`;
  } else if (rest && placeboOk) {
    verdict = "PASS";
    why = "Beat the base rate and momentum in both halves after correction, calibrated, above the placebo runs.";
  } else {
    const miss = [];
    if (!(bh[k] != null && bh[k] < 0.05)) miss.push(`BH-adjusted p ${bh[k] == null ? "–" : bh[k].toFixed(3)} is not below 0.05`);
    const halves = [c.j.vsBase.early, c.j.vsBase.late, c.j.vsMom.early, c.j.vsMom.late];
    if (!halves.every((x) => x != null && x > 0)) miss.push("not above both benchmarks in both halves");
    if (!(c.j.slope != null && c.j.slope >= 0.5 && c.j.slope <= 1.5)) miss.push(`calibration slope ${c.j.slope == null ? "–" : c.j.slope.toFixed(2)} outside 0.5-1.5`);
    if (!placeboOk) miss.push(`${beatenBy} of ${PLACEBO} placebo runs did as well`);
    if (c.j.monthsN < 24) miss.push(`${c.j.monthsN} months scored`);
    why = miss.join("; ") + ".";
  }
  const p = preds[c.h];
  return {
    arm: c.arm, h: c.h, label: c.label, rows: p.size, months: c.j.monthsN,
    brier: { arm: r6(meanOf(p, c.h, (o, y) => D.brier(o[c.key], y.up))), base: r6(meanOf(p, c.h, (o, y) => D.brier(o.base, y.up))), momentum: r6(meanOf(p, c.h, (o, y) => D.brier(o.mom, y.up))) },
    logLoss: { arm: r6(meanOf(p, c.h, (o, y) => D.logLoss(o[c.key], y.up))), base: r6(meanOf(p, c.h, (o, y) => D.logLoss(o.base, y.up))), momentum: r6(meanOf(p, c.h, (o, y) => D.logLoss(o.mom, y.up))) },
    vsBase: roundStat(c.j.vsBase), vsMomentum: roundStat(c.j.vsMom),
    primaryP: r6(c.j.primaryP), bhP: r6(bh[k]), holmP: r6(holm[k]), calibrationSlope: r6(c.j.slope),
    placebo: { runs: PLACEBO, median: r6(D.quantile(g, 0.5)), p95: r6(D.quantile(g, 0.95)), beatenBy, wouldPass: pl.wouldPass },
    verdict, why,
  };
});
function roundStat(s) {
  return { mean: r6(s.mean), t: s.t == null ? null : Math.round(s.t * 100) / 100, p: r6(s.p), early: r6(s.early), late: r6(s.late) };
}

// ------------------------------------------------------------------ quantiles (arm B)
const quantiles = H.map((h) => {
  const p = preds[h];
  const z = (i) => R[i].out[h].r / (R[i].vol90 * Math.sqrt(h));
  let inside = 0, insideB = 0, n = 0, pin = 0, pinB = 0;
  const half = Math.ceil(months.length / 2);
  const early = new Set(months.slice(0, half));
  let inE = 0, nE = 0, inL = 0, nL = 0;
  for (const [i, o] of p) {
    if (!o.q) continue;
    const y = z(i);
    const ok = y >= o.q[0.1] && y <= o.q[0.9];
    inside += ok ? 1 : 0;
    insideB += y >= o.qb[0.1] && y <= o.qb[0.9] ? 1 : 0;
    if (early.has(R[i].month)) {
      inE += ok ? 1 : 0;
      nE++;
    } else {
      inL += ok ? 1 : 0;
      nL++;
    }
    for (const t of D.QUANT_TAUS) {
      pin += D.pinball(t, y, o.q[t]) / 3;
      pinB += D.pinball(t, y, o.qb[t]) / 3;
    }
    n++;
  }
  const gain = gainStat(monthly(p, h, (o, y, r) => (o.q ? D.QUANT_TAUS.reduce((s, t) => s + (D.pinball(t, y.r / (r.vol90 * Math.sqrt(h)), o.qb[t]) - D.pinball(t, y.r / (r.vol90 * Math.sqrt(h)), o.q[t])) / 3, 0) : null)), h);
  const cov = n ? inside / n : null, ce = nE ? inE / nE : null, cl = nL ? inL / nL : null;
  const inBand = (x) => x != null && x >= 0.75 && x <= 0.85;
  const pass = inBand(cov) && inBand(ce) && inBand(cl) && gain.early != null && gain.early > 0 && gain.late != null && gain.late > 0 && gain.t != null && gain.t >= 2;
  const miss = [];
  if (!(inBand(cov) && inBand(ce) && inBand(cl))) miss.push(`band covered ${pc(cov)} (halves ${pc(ce)}, ${pc(cl)}), outside 75-85%`);
  if (!(gain.early > 0 && gain.late > 0)) miss.push("pinball loss not below the baseline's in both halves");
  if (!(gain.t != null && gain.t >= 2)) miss.push(`month-block t ${gain.t == null ? "–" : gain.t.toFixed(2)} below 2`);
  return { h, rows: n, coverage: r6(cov), coverageEarly: r6(ce), coverageLate: r6(cl), baselineCoverage: r6(n ? insideB / n : null), pinball: r6(n ? pin / n : null), baselinePinball: r6(n ? pinB / n : null), gain: roundStat(gain), verdict: pass ? "PASS" : "NO EDGE", why: pass ? "Covered 75-85% in both halves and beat the baseline's pinball loss." : miss.join("; ") + "." };
});
function pc(x) {
  return x == null ? "–" : `${(x * 100).toFixed(1)}%`;
}

// ------------------------------------------------------------------ descriptive: combos, quintiles, base rates
function comboStat(label, test, need) {
  const coinsIn = new Set();
  const rows = R.filter((r) => r.out[7] && need(r));
  for (const r of rows) coinsIn.add(r.coin);
  const all = R.filter((r) => r.out[7] && coinsIn.has(r.coin));
  const yes = rows.filter((r) => test(r));
  const no = all.filter((r) => !(need(r) && test(r)));
  const a = yes.reduce((s, r) => s + r.out[7].up, 0);
  const b = no.reduce((s, r) => s + r.out[7].up, 0);
  const base = all.length ? all.reduce((s, r) => s + r.out[7].up, 0) / all.length : null;
  const byM = new Map();
  for (const r of yes) {
    if (!byM.has(r.month)) byM.set(r.month, []);
    byM.get(r.month).push(r.out[7].up - base);
  }
  const ms = [...byM.values()].map((xs) => xs.reduce((s, x) => s + x, 0) / xs.length);
  return { label, coins: [...coinsIn].sort(), n: yes.length, upRate: r6(yes.length ? a / yes.length : null), baseRate: r6(base), lift: r6(yes.length && base ? a / yes.length / base : null), fisherP: r6(fisherGreater(a, yes.length, b, no.length)), monthT: (() => { const t = nwT(ms, 1); return t == null ? null : Math.round(t * 100) / 100; })(), months: ms.length };
}
const combos = [
  comboStat("All four testable parts (network growth, spot volume rising, funding not in its top tenth, dollar falling)", (r) => r.combo.network && r.combo.spotVolume && r.combo.funding && r.combo.macro, (r) => r.combo.network != null && r.combo.spotVolume != null && r.combo.funding != null && r.combo.macro != null),
  comboStat("Three parts without funding (network growth, spot volume rising, dollar falling)", (r) => r.combo.network && r.combo.spotVolume && r.combo.macro, (r) => r.combo.network != null && r.combo.spotVolume != null && r.combo.macro != null),
];

const scored7 = [...preds[7].keys()].map((i) => R[i]);
const sA = scored7.map((r) => r.scoreA).sort((a, b) => a - b);
const scoreCuts = [0.2, 0.4, 0.6, 0.8].map((q) => r6(D.quantile(sA, q)));
const quintiles = [0, 1, 2, 3, 4].map((q) => {
  const lo = q === 0 ? -Infinity : scoreCuts[q - 1], hi = q === 4 ? Infinity : scoreCuts[q];
  const rows = scored7.filter((r) => r.scoreA >= lo && r.scoreA < hi);
  const r30 = rows.filter((r) => r.out[30]);
  const rs = rows.map((r) => r.out[7].r).sort((a, b) => a - b);
  return { quintile: q + 1, from: Number.isFinite(lo) ? lo : null, to: Number.isFinite(hi) ? hi : null, n: rows.length, up7: r6(rows.length ? rows.reduce((s, r) => s + r.out[7].up, 0) / rows.length : null), up30: r6(r30.length ? r30.reduce((s, r) => s + r.out[30].up, 0) / r30.length : null), median7: r6(D.quantile(rs, 0.5)) };
});

// ------------------------------------------------------------------ frozen models: refit on every row with an outcome
const frozen = H.map((h) => {
  const idx = R.map((r, i) => (r.out[h] ? i : -1)).filter((i) => i >= 0);
  const y = idx.map((i) => R[i].out[h].up);
  const sc = D.fitScaler(idx.map((i) => R[i].raw));
  const XB = idx.map((i) => D.scale(R[i].raw, sc));
  const scM = D.fitScaler(idx.map((i) => [R[i].f.MOM30 ?? NaN]));
  const z = idx.map((i) => R[i].out[h].r / (R[i].vol90 * Math.sqrt(h)));
  const zs = [...z].sort((a, b) => a - b);
  const round = (b) => b.map((x) => r6(x));
  const rs = (s) => ({ mean: round(s.mean), sd: round(s.sd) });
  return {
    h,
    base: r6(y.reduce((a, b) => a + b, 0) / y.length),
    momentum: { scaler: rs(scM), b: round(D.fitLogistic(idx.map((i) => D.scale([R[i].f.MOM30 ?? NaN], scM)), y, 0)) },
    armA: round(D.fitLogistic(idx.map((i) => [R[i].scoreA - 0.5]), y, 0)),
    armB: { scaler: rs(sc), b: round(D.fitLogistic(XB, y, D.RIDGE)) },
    quant: { scaler: rs(sc), b: Object.fromEntries(D.QUANT_TAUS.map((t) => [String(t), round(D.fitQuantile(XB, z, t))])) },
    quantBaseline: Object.fromEntries(D.QUANT_TAUS.map((t) => [String(t), r6(D.quantile(zs, t))])),
  };
});
const coefficients = Object.fromEntries(frozen.map((f) => [`B${f.h}`, Object.fromEntries(["intercept", ...D.INPUTS].map((k, j) => [k, f.armB.b[j]]))]));

// ------------------------------------------------------------------ verdict and file
const passed = [...arms.filter((a) => a.verdict === "PASS").map((a) => ({ arm: a.arm, h: a.h })), ...quantiles.filter((q) => q.verdict === "PASS").map((q) => ({ arm: "quantiles", h: q.h }))];
const verdict = passed.length === 0 ? "did not pass" : passed.length === arms.length + quantiles.length ? "passed" : "passed in part";
const scoredDays = [...preds[1].keys()].map((i) => R[i].day);
const word = (a) => `${a.arm === "A" ? "owner's weights" : "model"} ${a.h}d ${a.verdict}`;
const headline = passed.length
  ? `Passed: ${passed.map((p) => `${p.arm === "quantiles" ? "range" : p.arm === "A" ? "owner's weights" : "model"} at ${p.h} days`).join(", ")}; everything else no edge.`
  : `Neither the owner's weights nor the walk-forward model told the 1-, 7- or 30-day direction of ${coins.length} coins better than the base rate and momentum (${arms.map(word).join(", ")}); the move ranges did not pass either.`;
const results = {
  registerId: D.HISTORY_ID,
  version: D.VERSION,
  status: "scored",
  generatedAt: new Date().toISOString(),
  registerHash: hash,
  sources: ["api.exchange.coinbase.com daily candles", "api.alternative.me fng", "stablecoins.llama.fi stablecoincharts/all", "api.llama.fi chain TVL, chain and protocol fees", "query1.finance.yahoo.com DX-Y.NYB and ^TNX", "Deribit funding history cached by the H8 test"],
  refusals: [],
  coins: { asked: BOARD_COIN_IDS.length, eligible: coins.map((c) => c.coin), ineligible, first },
  span: { from: R.length ? D.isoDay(R[0].day) : null, to: R.length ? D.isoDay(R[R.length - 1].day) : null, scoredFrom: scoredDays.length ? D.isoDay(Math.min(...scoredDays)) : null, scoredTo: scoredDays.length ? D.isoDay(Math.max(...scoredDays)) : null },
  rows: Object.fromEntries([["features", R.length], ...H.map((h) => [`h${h}`, preds[h].size])]),
  dropped,
  arms,
  quantiles,
  combos,
  quintiles,
  scoreCuts,
  baseRates: Object.fromEntries(frozen.map((f) => [`h${f.h}`, f.base])),
  frozen,
  coefficients,
  verdict,
  passed,
  headline,
  caveats: [
    "Coins move together, so the evidence is closer to the number of months than the number of coin-days.",
    "Only drivers with a free long history are in the test: exchange reserves, whale wallets, active addresses, unlocks, news, developer commits, Bitcoin dominance and market value are not.",
    "Funding history covers Bitcoin and Ether from March 2023 only (Deribit); other coins' derivatives driver is neutral.",
    "Today's Coinbase listings only (coins that were delisted are not in the sample).",
    "The 7- and 30-day outcomes of neighbouring days overlap.",
  ],
};
const header = `// Generated by scripts/backtest-crypto-drivers.mjs. Do not edit by hand.\n// The test registered as research/register.json entry ${D.HISTORY_ID}.\nimport type { CryptoDriversResults } from "./crypto-drivers.ts";\n\n`;
writeFileSync(OUT, `${header}export const cryptoDriversResults: CryptoDriversResults = ${JSON.stringify(results, null, 1)};\n`);
log("wrote", OUT);
log(headline);
for (const a of arms) log(a.arm, a.h, a.verdict, "gain vs base", a.vsBase.mean, "t", a.vsBase.t, "vs mom", a.vsMomentum.mean, "t", a.vsMomentum.t, "bh", a.bhP, "slope", a.calibrationSlope, a.why);
for (const q of quantiles) log("Q", q.h, q.verdict, q.coverage, q.why);
for (const c of combos) log("combo", c.label, c.n, c.upRate, c.baseRate, c.fisherP);

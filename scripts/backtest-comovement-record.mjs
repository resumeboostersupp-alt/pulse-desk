// Register id: 2026-12-02-xasset-comovement-record (research/register.json),
// written down before any result was computed. Descriptive only: no pass or fail.
//
//   node scripts/backtest-comovement-record.mjs
//
// For 14 fixed asset classes, on a fund layer (F) and a long index or
// older-fund layer (L): how they have moved together (weekly correlation over
// the whole record, by decade and over the last year; in calm and in stressed
// stretches, with stress known only from what was known at the time); how
// often each fell in weeks when US large stocks fell 5% or more; and each
// holdable asset's worst fall and typical within-year fall. Every figure has
// an error band from a block bootstrap that allows for neighbouring weeks
// (or days) moving together.
//
// Stage A (assembly: dates and counts) runs at once. Stage B (any
// correlation, share or fall) is refused by code unless the co-movement
// short list (data/cache/xasset-comovement-shortlist.json) and the confirm
// results (src/lib/comovement-search-results.ts) exist and the short list's
// sha256 matches the value recorded in the confirm results.
//
// No network. Every input is read from data/cache/ and checked against the
// sha256 in the register; the script stops on any mismatch.
// Writes src/lib/comovement-record-results.ts (compact, under 300 KB) and
// data/cache/xasset-comovement-record-full.json (every table).
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import * as X from "./xasset-comovement-lib.mjs";

const REGISTER_ID = "2026-12-02-xasset-comovement-record";
const entry = X.registerEntry(REGISTER_ID);
const REGISTERED = entry.registered;
const TARGET = `${X.ROOT}src/lib/comovement-record-results.ts`;
const FULL = `${X.CACHE}xasset-comovement-record-full.json`;
const SEARCH = `${X.ROOT}src/lib/comovement-search-results.ts`;
const SHORTLIST = `${X.CACHE}xasset-comovement-shortlist.json`;
const DRAWS = 2000;
const log = (...a) => console.log(...a);

// ---------- Stage A: assembly ----------
const data = X.loadAll();
const { F, L, gspc } = data;
log(`Register id ${REGISTER_ID} (registered ${REGISTERED}). All ${Object.keys(data.hashes).length} pinned files match their sha256.`);
const stress = X.stressState(gspc);
const weekState = X.weekStateFn(stress);
const dayState = X.stateBefore(stress);

const PAIRS = [];
for (let i = 0; i < X.ASSETS.length; i++) for (let j = i + 1; j < X.ASSETS.length; j++) PAIRS.push([X.ASSETS[i], X.ASSETS[j]]);
const sameFL = (k) => F[k] === L[k];
const cells = [];
for (const [A, B] of PAIRS) {
  for (const layer of ["F", "L"]) {
    const a = (layer === "F" ? F : L)[A];
    const b = (layer === "F" ? F : L)[B];
    const c = X.common(a, b);
    const daily = X.dailyPair(c);
    const weekly = X.weeklyPair(c);
    cells.push({
      pair: `${A}-${B}`, A, B, layer, a, b, sync: X.isSync(a) && X.isSync(b),
      duplicateOfF: layer === "L" && sameFL(A) && sameFL(B),
      start: c.dates[0] || null, end: c.dates.at(-1) || null,
      daily, weekly,
    });
  }
}
log("\n=== STAGE A: shape counts (no statistic computed) ===");
for (const lay of ["F", "L"]) for (const k of X.ASSETS) {
  const s = (lay === "F" ? F : L)[k];
  if (lay === "L" && sameFL(k)) continue;
  log(`  ${lay} ${k.padEnd(5)} ${s.name.padEnd(42)} ${s.dates[0]}..${s.dates.at(-1)} rows ${String(s.dates.length).padStart(6)} ${s.sync ? "NY 16:00" : "asynchronous"} dropped ${JSON.stringify(s.drops)}`);
}
log(`  Bond-fund rule: VUSTX ${L.LTSY.bondInfo.distributions} distribution dates (${L.LTSY.bondInfo.atLeast1pct} at or above 1%); VFITX ${L.ITSY.bondInfo.distributions} (${L.ITSY.bondInfo.atLeast1pct}).`);
log(`  DX-Y.NYB: ${L.USD.drops.null} null rows dropped, ${L.USD.drops.nullSunday} of them empty Sunday placeholders. CL=F: ${JSON.stringify(L.OIL.nonPositiveDates)} dropped with the returns touching it.`);
log(`  Pair-layers: ${cells.length} (${PAIRS.length} pairs x 2 layers); ${cells.filter((c) => c.duplicateOfF).length} L cells duplicate F (both members have F = L).`);
let thin = 0;
for (const c of cells) if (c.weekly.x.length < 52) thin++;
log(`  Weekly returns per pair-layer: min ${Math.min(...cells.map((c) => c.weekly.x.length))}, max ${Math.max(...cells.map((c) => c.weekly.x.length))}; ${thin} with fewer than 52 (counts only).`);
log(`  Smallest detectable correlation (two naive SEs, 2/sqrt(n-3)) at the median weekly count: ${(2 / Math.sqrt(X.quantile(cells.map((c) => c.weekly.x.length), 0.5) - 3)).toFixed(3)}; at 52 weeks: ${(2 / Math.sqrt(49)).toFixed(3)}.`);

// ---------- Stage B gate ----------
if (!existsSync(SHORTLIST) || !existsSync(SEARCH)) throw new Error("Stage B refused: the co-movement short list or confirm results do not exist yet. Run node scripts/backtest-comovement-search.mjs first.");
const searchText = readFileSync(SEARCH, "utf8");
const m = searchText.match(/xasset-comovement-shortlist\.json",\s*"sha256":\s*"([0-9a-f]{64})"/);
const shortHash = X.sha256(readFileSync(SHORTLIST));
if (!m || m[1] !== shortHash) throw new Error("Stage B refused: the short list's sha256 does not match the value recorded in the confirm results.");
if (!/"stage": "DISCOVER"/.test(readFileSync(SHORTLIST, "utf8")) || !/"candidates":/.test(searchText)) throw new Error("Stage B refused: confirm results incomplete.");
const searchHash = X.sha256(Buffer.from(searchText));
log(`\nStage B allowed: short list sha256 ${shortHash} matches the confirm results (sha256 ${searchHash}).`);

// ---------- stress state ----------
const classified = stress.state.filter((s) => s != null).length;
const stressedDays = stress.state.filter((s) => s === 1).length;
const firstClassified = stress.dates[stress.state.findIndex((s) => s != null)];
const byDecade = new Map();
stress.dates.forEach((d, k) => {
  if (stress.state[k] == null) return;
  const dec = `${d.slice(0, 3)}0s`;
  const o = byDecade.get(dec) || { days: 0, stressed: 0 };
  o.days++;
  if (stress.state[k] === 1) o.stressed++;
  byDecade.set(dec, o);
});
const weekLast = new Map();
for (const d of stress.dates) weekLast.set(X.weekIndex(d), d);
let wClass = 0, wStress = 0;
for (const d of weekLast.values()) { const s = weekState(d); if (s != null) { wClass++; if (s === 1) wStress++; } }
const stressInfo = {
  source: "history-us-yahoo-GSPC-from1927.json (no Saturday sessions before 1952)",
  firstClassified, classifiedDays: classified, stressedDays, classifiedWeeks: wClass, stressedWeeks: wStress,
  shareStressedByDecade: [...byDecade.entries()].map(([decade, o]) => ({ decade, days: o.days, shareStressed: X.r3(o.stressed / o.days) })),
  current: { date: stress.dates.at(-1), stressed: stress.state.at(-1) === 1 },
};
log(`  Stress state: first classified ${firstClassified}; ${stressedDays} of ${classified} days stressed; ${wStress} of ${wClass} weeks. Latest (${stressInfo.current.date}): ${stressInfo.current.stressed ? "stressed" : "calm"}.`);

// ---------- helpers ----------
const MIN_W = 52, MIN_D = 250, MIN_STRESS_W = 26, MIN_STRESS_D = 130;
function corrCell(x, y, block, seed, min) {
  const n = x.length;
  if (n < min) return { n, rho: null, se: null, lo: null, hi: null, fisherSe: null, shown: false };
  const rho = X.pearson(x, y);
  const b = X.bootCorr(x, y, block, DRAWS, seed);
  return { n, rho, se: b.se, lo: b.lo, hi: b.hi, fisherSe: 1 / Math.sqrt(n - 3), shown: true };
}
function withStates(dates, x, y, stateFn) {
  const xs = [], ys = [], st = [];
  for (let k = 0; k < dates.length; k++) {
    const s = stateFn(dates[k]);
    if (s == null) continue;
    xs.push(x[k]); ys.push(y[k]); st.push(s);
  }
  return { xs, ys, st };
}
// Forbes-Rigobon delta from USL's own returns, per layer and frequency.
function uslDelta(layer, weekly) {
  const s = (layer === "F" ? F : L).USL;
  const c = X.common(s, s);
  const p = weekly ? X.weeklyPair(c) : X.dailyPair(c);
  const fn = weekly ? weekState : dayState;
  const calm = [], str = [];
  p.dates.forEach((d, k) => { const st = fn(d); if (st === 1) str.push(p.x[k]); else if (st === 0) calm.push(p.x[k]); });
  const v = (a) => { const m = X.mean(a); return a.reduce((s2, z) => s2 + (z - m) ** 2, 0) / (a.length - 1); };
  return v(str) / v(calm) - 1;
}
const DELTA = { F: { w: uslDelta("F", true), d: uslDelta("F", false) }, L: { w: uslDelta("L", true), d: uslDelta("L", false) } };
function stressCell(dates, x, y, stateFn, block, delta, minStressed) {
  const { xs, ys, st } = withStates(dates, x, y, stateFn);
  const nS = st.filter((s) => s === 1).length;
  const nC = st.length - nS;
  if (nS < minStressed || nC < minStressed) return { calm: nC, stressed: nS, rhoCalm: null, rhoStressed: null, diffZ: null, se: null, lo: null, hi: null, rhoStar: null, shown: false };
  const pick = (want) => { const a = [], b = []; st.forEach((s, k) => { if (s === want) { a.push(xs[k]); b.push(ys[k]); } }); return [a, b]; };
  const rc = X.pearson(...pick(0));
  const rs = X.pearson(...pick(1));
  const bt = X.bootStressDiff(xs, ys, st, block, DRAWS, 20261204);
  return { calm: nC, stressed: nS, rhoCalm: rc, rhoStressed: rs, diffZ: X.atanh(rs) - X.atanh(rc), se: bt.se, lo: bt.lo, hi: bt.hi, rhoStar: rs / Math.sqrt(1 + delta * (1 - rs * rs)), shown: true };
}

// ---------- placebos (run before any stage-B figure is shown) ----------
log("\n=== PLACEBOS (run before any figure is shown) ===");
let paTotal = 0, paHits = 0, pbTotal = 0, pbHits = 0, paPairs = 0, pbPairs = 0;
for (const c of cells) {
  if (c.duplicateOfF) continue;
  const { x, y, dates } = c.weekly;
  const T = x.length;
  if (T < MIN_W || T <= 104) continue;
  // (P-a) shift one series against the other by [52, T-52] weeks
  paPairs++;
  const rA = X.mulberry32(20261207);
  for (let s = 0; s < 200; s++) {
    const k = 52 + Math.floor(rA() * (T - 104 + 1));
    const ys = y.map((_, i) => y[(i + k) % T]);
    const rho = X.pearson(x, ys);
    const b = X.bootCorr(x, ys, 8, DRAWS, 20261202);
    paTotal++;
    if (Math.abs(rho) / b.se > 1.96) paHits++;
  }
  // (P-b) shift the stress state series against the paired returns
  const st0 = dates.map((d) => weekState(d));
  const nStressed = st0.filter((s) => s === 1).length;
  if (nStressed < MIN_STRESS_W) continue;
  pbPairs++;
  const rB = X.mulberry32(20261209);
  for (let s = 0; s < 200; s++) {
    const k = 52 + Math.floor(rB() * (T - 104 + 1));
    const sh = st0.map((_, i) => st0[(i + k) % T]);
    const xs = [], ys = [], st = [];
    for (let i = 0; i < T; i++) if (sh[i] != null) { xs.push(x[i]); ys.push(y[i]); st.push(sh[i]); }
    const nS = st.filter((v) => v === 1).length;
    if (nS < 4 || st.length - nS < 4) continue;
    const pk = (want) => { const a = [], b = []; st.forEach((v, i) => { if (v === want) { a.push(xs[i]); b.push(ys[i]); } }); return [a, b]; };
    const dz = X.atanh(X.pearson(...pk(1))) - X.atanh(X.pearson(...pk(0)));
    const bt = X.bootStressDiff(xs, ys, st, 13, DRAWS, 20261204);
    pbTotal++;
    if (Math.abs(dz) / bt.se > 1.96) pbHits++;
  }
}
const placebo = {
  pa: { pairLayers: paPairs, shifts: paTotal, shareOverBar: paHits / paTotal, bar: 0.1, passes: paHits / paTotal <= 0.1, covers: "every correlation band (FULL, BY DECADE, LAST1Y; weekly and daily)" },
  pb: { pairLayers: pbPairs, shifts: pbTotal, shareOverBar: pbHits / pbTotal, bar: 0.1, passes: pbHits / pbTotal <= 0.1, covers: "every calm-versus-stressed difference band" },
};
log(`  P-a (shifted series, weekly FULL): ${(100 * placebo.pa.shareOverBar).toFixed(1)}% of ${paTotal} shifted correlations over 1.96 bootstrap SEs (bar 10%) -> ${placebo.pa.passes ? "bands stand" : "bands carry 'error bands too narrow'"}.`);
log(`  P-b (shifted stress state, weekly): ${(100 * placebo.pb.shareOverBar).toFixed(1)}% of ${pbTotal} shifted differences over 1.96 SEs (bar 10%) -> ${placebo.pb.passes ? "bands stand" : "bands carry 'error bands too narrow'"}.`);
const WARN_A = placebo.pa.passes ? null : "error bands too narrow";
const WARN_B = placebo.pb.passes ? null : "error bands too narrow";

// ---------- figures ----------
log("\n=== FIGURES ===");
const fullRows = [];
for (const c of cells) {
  const w = c.weekly, d = c.daily;
  const row = {
    pair: c.pair, layer: c.layer, a: c.a.name, b: c.b.name, synchronous: c.sync, duplicateOfF: c.duplicateOfF,
    start: c.start, end: c.end, commonDays: d.x.length, commonWeeks: w.x.length, skippedWeeks: w.skipped, droppedBridgingReturns: d.droppedBad,
  };
  row.fullWeekly = corrCell(w.x, w.y, 8, 20261202, MIN_W);
  row.fullDaily = corrCell(d.x, d.y, 21, 20261202, MIN_D);
  row.dailyFlag = c.sync ? null : "biased toward zero by different closing times (reference only)";
  // by decade
  const decs = new Map();
  w.dates.forEach((dt, k) => { const dec = `${dt.slice(0, 3)}0s`; if (!decs.has(dec)) decs.set(dec, { x: [], y: [] }); decs.get(dec).x.push(w.x[k]); decs.get(dec).y.push(w.y[k]); });
  row.byDecade = [...decs.entries()].map(([decade, v]) => ({ decade, ...corrCell(v.x, v.y, 8, 20261208, 104) }));
  // last year
  const lw = w.x.length >= 52 ? { x: w.x.slice(-52), y: w.y.slice(-52), from: w.dates.at(-52), to: w.dates.at(-1) } : null;
  row.last1yWeekly = lw ? { from: lw.from, to: lw.to, ...corrCell(lw.x, lw.y, 4, 20261203, 52) } : { from: null, to: null, ...corrCell([], [], 4, 0, 52) };
  const ld = d.x.length >= 252 ? { x: d.x.slice(-252), y: d.y.slice(-252), from: d.dates.at(-252), to: d.dates.at(-1) } : null;
  row.last1yDaily = ld ? { from: ld.from, to: ld.to, ...corrCell(ld.x, ld.y, 10, 20261203, 250) } : { from: null, to: null, ...corrCell([], [], 10, 0, 250) };
  // calm vs stressed
  row.stressWeekly = stressCell(w.dates, w.x, w.y, weekState, 13, DELTA[c.layer].w, MIN_STRESS_W);
  row.stressDaily = stressCell(d.dates, d.x, d.y, dayState, 63, DELTA[c.layer].d, MIN_STRESS_D);
  fullRows.push(row);
}
// F-versus-L difference over the F span
for (const r of fullRows.filter((x) => x.layer === "F")) {
  const lr = fullRows.find((x) => x.layer === "L" && x.pair === r.pair);
  const lc = cells.find((x) => x.layer === "L" && x.pair === r.pair);
  if (lr.duplicateOfF || r.fullWeekly.rho == null) { r.fVsL = null; continue; }
  const xs = [], ys = [];
  lc.weekly.dates.forEach((d, k) => { if (d >= r.start && d <= r.end) { xs.push(lc.weekly.x[k]); ys.push(lc.weekly.y[k]); } });
  if (xs.length < 52) { r.fVsL = null; continue; }
  const rl = X.pearson(xs, ys);
  r.fVsL = { from: r.start, to: r.end, rhoF: r.fullWeekly.rho, rhoLSameYears: rl, difference: r.fullWeekly.rho - rl, weeksL: xs.length };
}
for (const r of fullRows.filter((x) => x.layer === "F")) {
  const lr = fullRows.find((x) => x.layer === "L" && x.pair === r.pair);
  const useF = r.commonWeeks >= 260;
  r.siteLayer = useF ? "F" : "L";
  lr.siteLayer = useF ? "F" : "L";
  if (lr.fVsL === undefined) lr.fVsL = null;
}

// ---------- S&P down weeks ----------
function downWeeks(layer) {
  const out = [];
  for (const B of X.ASSETS) {
    if (B === "USL" || B === "VIX") continue;
    const c = cells.find((x) => x.layer === layer && x.pair === `USL-${B}`);
    const { dates, x, y } = c.weekly;
    const idx = [];
    for (let k = 0; k < x.length; k++) if (Math.exp(x[k]) - 1 <= -0.05) idx.push(k);
    // episodes: down weeks less than 8 weeks apart are merged
    const eps = [];
    for (const k of idx) {
      const w = X.weekIndex(dates[k]);
      if (eps.length && w - eps.at(-1).lastWeek < 8) { eps.at(-1).ks.push(k); eps.at(-1).lastWeek = w; }
      else eps.push({ ks: [k], lastWeek: w });
    }
    const fell = idx.filter((k) => y[k] < 0).length;
    const rets = idx.map((k) => Math.exp(y[k]) - 1);
    const shown = idx.length >= 10 && eps.length >= 5;
    let se = null;
    if (shown) {
      const rnd = X.mulberry32(20261205);
      const draws = [];
      for (let b = 0; b < DRAWS; b++) {
        let f = 0, n = 0;
        for (let e = 0; e < eps.length; e++) { const ep = eps[Math.floor(rnd() * eps.length)]; for (const k of ep.ks) { n++; if (y[k] < 0) f++; } }
        draws.push(f / n);
      }
      se = X.sd(draws);
    }
    out.push({
      asset: B, series: c.b.name, from: c.start, to: c.end, downWeeks: idx.length, episodes: eps.length, shown,
      shareFell: idx.length ? fell / idx.length : null, se, medianReturn: rets.length ? X.quantile(rets, 0.5) : null, p10Return: rets.length ? X.quantile(rets, 0.1) : null,
      shareFellAllWeeks: x.length ? y.filter((v) => v < 0).length / y.length : null, firstDownWeekYear: idx.length ? dates[idx[0]].slice(0, 4) : null,
    });
  }
  return out;
}
const down = { F: downWeeks("F"), L: downWeeks("L") };

// ---------- falls ----------
function falls(label, dates, lv, note) {
  let peak = lv[0], peakI = 0, worst = 0, wPeak = 0, wTrough = 0;
  for (let k = 1; k < lv.length; k++) {
    if (lv[k] > peak) { peak = lv[k]; peakI = k; }
    const dd = Math.exp(lv[k] - peak) - 1;
    if (dd < worst) { worst = dd; wPeak = peakI; wTrough = k; }
  }
  let rec = null;
  for (let k = wTrough + 1; k < lv.length; k++) if (lv[k] >= lv[wPeak]) { rec = dates[k]; break; }
  const years = new Map();
  dates.forEach((d, k) => { const y = +d.slice(0, 4); if (!years.has(y)) years.set(y, []); years.get(y).push(lv[k]); });
  const y0 = +dates[0].slice(0, 4), y1 = +dates.at(-1).slice(0, 4);
  const yearly = [];
  for (const [y, v] of years) {
    if (y <= y0 || y >= y1) continue; // complete calendar years only
    let p = v[0], w = 0;
    for (const z of v) { if (z > p) p = z; w = Math.min(w, Math.exp(z - p) - 1); }
    yearly.push(w);
  }
  const mags = yearly.map((w) => -w);
  let seMedian = null;
  if (mags.length >= 5) {
    const rnd = X.mulberry32(20261206);
    const meds = [];
    for (let b = 0; b < DRAWS; b++) meds.push(X.quantile(mags.map(() => mags[Math.floor(rnd() * mags.length)]), 0.5));
    seMedian = X.sd(meds);
  }
  return {
    series: label, note, from: dates[0], to: dates.at(-1),
    worstFall: -worst, worstPeak: dates[wPeak], worstTrough: dates[wTrough], recovered: rec ?? "not recovered",
    typicalYears: mags.length, typicalMedian: mags.length ? X.quantile(mags, 0.5) : null, typicalP75: mags.length ? X.quantile(mags, 0.75) : null, typicalP90: mags.length ? X.quantile(mags, 0.9) : null, typicalMedianSe: seMedian,
  };
}
const fallList = [];
for (const k of ["USL", "USS", "DEV", "EM", "LTSY", "ITSY", "RE", "GOLD", "COM", "OIL", "USD", "TECH"]) fallList.push({ asset: k, layer: "F", ...falls(F[k].name, F[k].dates, F[k].lv, "total return (adjclose)") });
fallList.push({ asset: "USL", layer: "L", ...falls("French US market", data.frenchUS.dates, data.frenchUS.lv, "total return") });
fallList.push({ asset: "USS", layer: "L", ...falls(L.USS.name, L.USS.dates, L.USS.lv, "total return") });
fallList.push({ asset: "DEV", layer: "L", ...falls(L.DEV.name, L.DEV.dates, L.DEV.lv, "total return in dollars") });
fallList.push({ asset: "EM", layer: "L", ...falls("VEIEX", L.EM.dates, L.EM.lv, "total return (adjclose)") });
fallList.push({ asset: "LTSY", layer: "L", ...falls("VUSTX", L.LTSY.dates, L.LTSY.adjLv, "total return (adjclose levels)") });
fallList.push({ asset: "ITSY", layer: "L", ...falls("VFITX", L.ITSY.dates, L.ITSY.adjLv, "total return (adjclose levels)") });
fallList.push({ asset: "RE", layer: "L", ...falls("VGSIX", L.RE.dates, L.RE.lv, "total return (adjclose)") });
fallList.push({ asset: "TECH", layer: "L", ...falls("^IXIC", L.TECH.dates, L.TECH.lv, "price only") });
fallList.push({ asset: "USD", layer: "L", ...falls("DX-Y.NYB", L.USD.dates, L.USD.lv, "price only") });

// ---------- print ----------
const f2 = (v) => (v == null ? "  -  " : v.toFixed(2));
for (const key of ["USL-LTSY", "USL-ITSY", "USL-GOLD", "USL-DEV", "USL-EM", "USL-USD", "USL-BTC", "USL-VIX"]) {
  for (const r of fullRows.filter((x) => x.pair === key)) {
    if (r.duplicateOfF) continue;
    log(`  ${r.pair.padEnd(9)} ${r.layer} ${r.start}..${r.end} weeks ${r.commonWeeks}: weekly rho ${f2(r.fullWeekly.rho)} [${f2(r.fullWeekly.lo)}, ${f2(r.fullWeekly.hi)}]; last year ${f2(r.last1yWeekly.rho)}; calm ${f2(r.stressWeekly.rhoCalm)} stressed ${f2(r.stressWeekly.rhoStressed)} (${r.stressWeekly.stressed} stressed weeks)`);
  }
}
for (const key of ["USL-LTSY", "USL-GOLD"]) {
  const r = fullRows.find((x) => x.pair === key && x.layer === "L");
  log(`  ${key} by decade (L): ${r.byDecade.filter((d) => d.shown).map((d) => `${d.decade} ${f2(d.rho)}`).join(", ")}`);
}
for (const d of down.L.filter((x) => x.shown)) log(`  Down weeks (L, US stocks <= -5%): ${d.asset.padEnd(5)} fell in ${d.downWeeks ? Math.round(100 * d.shareFell) : "-"}% of ${d.downWeeks} weeks (${d.episodes} episodes), SE ${(100 * d.se).toFixed(0)} points; falls in ${(100 * d.shareFellAllWeeks).toFixed(0)}% of all weeks.`);
for (const f of fallList) log(`  Falls ${f.layer} ${f.series.padEnd(26)} worst ${(100 * f.worstFall).toFixed(1)}% (${f.worstPeak} -> ${f.worstTrough}, recovered ${f.recovered}); typical within-year median ${f.typicalMedian == null ? "-" : (100 * f.typicalMedian).toFixed(1) + "%"} over ${f.typicalYears} years`);

// ---------- outputs ----------
const num = (x) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(4)));
const fix = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "number" ? num(v) : v)));
const SITE_DECADE_PAIRS = ["USL-LTSY", "USL-ITSY", "USL-GOLD"];
const compactCorr = (c) => ({ n: c.n, rho: c.rho, se: c.se, lo: c.lo, hi: c.hi, fisherSe: c.fisherSe });
const compactStress = (s) => ({ calm: s.calm, stressed: s.stressed, rhoCalm: s.rhoCalm, rhoStressed: s.rhoStressed, diffZ: s.diffZ, se: s.se, rhoStar: s.rhoStar });
const pairsOut = fullRows.map((r) => ({
  pair: r.pair, layer: r.layer, a: r.a, b: r.b, synchronous: r.synchronous, duplicateOfF: r.duplicateOfF, siteLayer: r.siteLayer,
  start: r.start, end: r.end, commonDays: r.commonDays, commonWeeks: r.commonWeeks, skippedWeeks: r.skippedWeeks,
  weekly: compactCorr(r.fullWeekly), daily: compactCorr(r.fullDaily), dailyBiasedTowardZero: !r.synchronous,
  last1y: { from: r.last1yWeekly.from, to: r.last1yWeekly.to, rho: r.last1yWeekly.rho, se: r.last1yWeekly.se },
  stress: compactStress(r.stressWeekly),
  fVsL: r.fVsL ? { rhoLSameYears: r.fVsL.rhoLSameYears, difference: r.fVsL.difference } : null,
  byDecade: SITE_DECADE_PAIRS.includes(r.pair) ? r.byDecade.filter((d) => d.shown).map((d) => ({ decade: d.decade, n: d.n, rho: d.rho, se: d.se })) : null,
}));
const common = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  pass: null,
  passMeaning: "none: the record is descriptive and is published whatever it shows",
  inputHashes: data.hashes,
  stageBGate: { shortlistSha256: shortHash, confirmResultsSha256: searchHash },
  cutoff: X.CUTOFF,
  labels: {
    bands: "sampling error only; does not show how much the relationship changed over time",
    layerL: "index or older-fund stand-in",
    async: "biased toward zero by different closing times",
    forbesRigobon: "part of any rise in stress is a side effect of bigger swings",
    bandWarningFull: WARN_A,
    bandWarningStress: WARN_B,
  },
  smallestDetectable: { note: "two naive standard errors of a correlation, 2/sqrt(n-3)", at52Weeks: 2 / Math.sqrt(49), at260Weeks: 2 / Math.sqrt(257), at1000Weeks: 2 / Math.sqrt(997) },
  placebo,
  forbesRigobonDelta: DELTA,
  stress: stressInfo,
  downWeeks: down,
  falls: fallList,
  mustAlsoReport: {
    droppedBars: Object.fromEntries([...X.ASSETS.map((k) => [`F ${k}`, F[k]]), ...X.ASSETS.filter((k) => !sameFL(k)).map((k) => [`L ${k}`, L[k]])].map(([k, s]) => [k, { series: s.name, null: s.drops?.null ?? s.drops?.missing ?? 0, nullSunday: s.drops?.nullSunday ?? 0, nonPositive: s.drops?.nonPositive ?? 0, duplicateDate: s.drops?.duplicateDate ?? 0, afterCutoff: s.drops?.afterCutoff ?? 0 }])),
    clNonPositive: L.OIL.nonPositiveDates.map((x) => ({ date: x.date, value: x.value })),
    bondFundRule: { vustxDistributions: L.LTSY.bondInfo.distributions, vustxAtLeast1pct: L.LTSY.bondInfo.atLeast1pct, vfitxDistributions: L.ITSY.bondInfo.distributions, vfitxAtLeast1pct: L.ITSY.bondInfo.atLeast1pct },
    uslAppended: { from: L.USL.appended.from, rows: L.USL.appended.rows, note: "USL L layer: French Mkt-RF+RF to 2026-09-30, then SPY adjclose log returns (labelled)" },
    notes: [
      "Price-only series (GC=F, CL=F, ^SPGSCI, DX-Y.NYB, ^IXIC) leave out income and roll yield; GC=F and CL=F close at futures settlement times.",
      "BTC is priced 3-4 hours after the US close; the daily figures of every asynchronous pair are biased toward zero.",
      "USO changed its holdings in April 2020.",
      "The US series, the nine funds, French DEV, GC=F, CL=F, BTC, QQQ and USO were read before for direction or swing questions (never for correlation), which does not matter for a description.",
      "No WORST or TYPICAL fall is shown for CL=F, GC=F or ^SPGSCI (not holdable; roll seams). Gold, oil and commodity falls are on GLD, USO and DBC.",
      "The user's own funds map to these 14 classes; anything unmapped is 'not in the record'.",
    ],
  },
  fullTables: "data/cache/xasset-comovement-record-full.json",
};
const out = fix({ ...common, pairs: pairsOut });
const full = fix({ ...common, pairs: fullRows.map((r) => ({ ...r })) });
writeFileSync(FULL, JSON.stringify(full));
const typeName = "ComovementRecordResults";
const ts = `// Generated by \`node scripts/backtest-comovement-record.mjs\`. Do not edit by hand.
// Register id ${REGISTER_ID}. Full tables: data/cache/xasset-comovement-record-full.json.
export type ${typeName} = ${X.tsType([out])};

export const comovementRecord: ${typeName} = ${JSON.stringify(out)};
`;
writeFileSync(TARGET, ts);
log(`\nWrote src/lib/comovement-record-results.ts (${(Buffer.byteLength(ts) / 1024).toFixed(1)} KB) and data/cache/xasset-comovement-record-full.json (${(Buffer.byteLength(JSON.stringify(full)) / 1024).toFixed(0)} KB). No pass or fail (descriptive).`);

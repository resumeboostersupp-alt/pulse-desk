// Register id: 2026-12-02-options-implied-swing (registered 2026-12-02).
// Does the options market's own swing figure (Cboe VIX, VIX9D, VXEFA, VXEEM, VXTLT, GVZ) forecast the size of next
// week's or next month's move better or worse than the model (HAR, falling back to EWMA as in the swing-size test),
// by QLIKE, by 2 SE in both halves, with the same verdict when the gauge's previous-session close is used?
// Deribit DVOL (BTC, ETH) is reported only.
// Plain Node, no dependencies. Run after backtest-swing-size.mjs: node scripts/backtest-options-swing.mjs
// Uses the shared forecasts cached as data/cache/xasset-forecasts-*.json.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-ranges-lib.mjs";

const REGISTER_ID = "2026-12-02-options-implied-swing";
const REGISTERED = "2026-12-02";
const OUT = fileURLToPath(new URL("../src/lib/options-swing-results.ts", import.meta.url));
const SWING = fileURLToPath(new URL("../src/lib/swing-size-results.ts", import.meta.url));
const T_PASS = 2;
const MIN_HALF = [100, 60];
const MIN_Z = [1000, 2500];
const LEVELS = [0.5, 0.8, 0.95];
const PROBS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975];
const QIDX = { 0.5: [2, 3], 0.8: [1, 4], 0.95: [0, 5] };
const CELLS = [
  { market: "SPY", h: 0, gauge: "VIX9D", from: "2011-01-01" },
  { market: "SPY", h: 1, gauge: "VIX", from: "1997-01-01" },
  { market: "EFA", h: 0, gauge: "VXEFA", from: "2008-01-01", mismatch: true },
  { market: "EFA", h: 1, gauge: "VXEFA", from: "2008-01-01" },
  { market: "EEM", h: 0, gauge: "VXEEM", from: "2011-04-01", mismatch: true },
  { market: "EEM", h: 1, gauge: "VXEEM", from: "2011-04-01" },
  { market: "TLT", h: 0, gauge: "VXTLT", from: "2006-01-01", mismatch: true },
  { market: "TLT", h: 1, gauge: "VXTLT", from: "2006-01-01" },
  { market: "GLD", h: 0, gauge: "GVZ", from: "2009-10-01", mismatch: true },
  { market: "GLD", h: 1, gauge: "GVZ", from: "2009-10-01" },
];
const GAUGE_FILES = ["VIX", "VIX9D", "VXEFA", "VXEEM", "VXTLT", "GVZ", "OVX"].map((g) => `xasset-cboe-${g}.csv`);
const DVOL_FILES = ["xasset-deribit-DVOL-BTC.json", "xasset-deribit-DVOL-ETH.json"];
const log = (...a) => console.log(...a);
const r4 = (v) => X.sig(v, 4);

log(`${REGISTER_ID}: does the options market's swing figure beat the model?`);
const inputHashes = X.verifyHashes([...X.SERIES_FILES, ...GAUGE_FILES, ...DVOL_FILES]);
log(`Step 1. ${Object.keys(inputHashes).length} pinned files re-verified against data/cache/xasset-ranges-manifest.json (no network used).`);
const classes = X.loadAll();
X.getForecasts(classes, inputHashes, (m) => log(m));
const swing = X.readTsData(SWING);
if (!swing) throw new Error("STOP: run node scripts/backtest-swing-size.mjs first; the model choice (HAR, else EWMA) comes from its results.");
const modelFor = (cls, h) => swing.cells.find((x) => x.cls === cls && x.horizon === X.HORIZONS[h])?.siteModel ?? "har";
const seriesById = new Map(classes.flatMap((c) => c.list.map((s) => [s.id, s])));

// ---------- gauges ----------
function loadCboe(name) {
  const lines = readFileSync(X.CACHE + `xasset-cboe-${name}.csv`, "utf8").trim().split(/\r?\n/);
  const head = lines[0].split(",").map((x) => x.trim().toUpperCase());
  const ci = head.indexOf("CLOSE") >= 0 ? head.indexOf("CLOSE") : 1;
  const dates = [], vals = [];
  let identical = 0, bad = 0;
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const [mm, dd, yy] = c[0].trim().split("/");
    const d = `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const v = Number(c[ci]);
    if (!(v > 0) || d >= X.CUTOFF) { bad++; continue; }
    if (vals.length && vals[vals.length - 1] === v) identical++;
    dates.push(d); vals.push(v);
  }
  return { name, dates, vals, identical, dropped: bad, first: dates[0], last: dates[dates.length - 1], rows: dates.length };
}
function loadDvol(file) {
  const j = JSON.parse(readFileSync(X.CACHE + file, "utf8"));
  const dates = [], vals = [];
  let identical = 0, bad = 0;
  for (const row of j.data) {
    const d = new Date(row[0]).toISOString().slice(0, 10); // candle stamped at the start of the UTC day
    const v = row[4];
    if (!(v > 0) || d >= X.CUTOFF) { bad++; continue; }
    if (vals.length && vals[vals.length - 1] === v) identical++;
    dates.push(d); vals.push(v);
  }
  return { name: file.replace("xasset-deribit-", "").replace(".json", ""), dates, vals, identical, dropped: bad, first: dates[0], last: dates[dates.length - 1], rows: dates.length };
}
const gauges = Object.fromEntries(["VIX", "VIX9D", "VXEFA", "VXEEM", "VXTLT", "GVZ", "OVX"].map((g) => [g, loadCboe(g)]));
const dvol = { "BTC-USD": loadDvol(DVOL_FILES[0]), "ETH-USD": loadDvol(DVOL_FILES[1]) };
/** Index of the gauge close dated the origin day, or the latest within the previous 3 calendar days; -1 if none. */
function gaugeAt(g, date) {
  let lo = 0, hi = g.dates.length - 1, k = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (g.dates[mid] <= date) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  if (k < 0 || X.daysBetween(g.dates[k], date) > 3) return -1;
  return k;
}
log("\nStep 2. Gauge files (stale prints = identical consecutive closes).");
const gaugeShapes = [...Object.values(gauges), ...Object.values(dvol)].map((g) => ({ gauge: g.name, rows: g.rows, first: g.first, last: g.last, identicalConsecutiveCloses: g.identical, dropped: g.dropped, usedToDecide: !["OVX", "DVOL-BTC", "DVOL-ETH"].includes(g.name) }));
for (const g of gaugeShapes) log(`  ${g.gauge.padEnd(9)} ${g.rows} rows ${g.first}..${g.last}, identical consecutive closes ${g.identicalConsecutiveCloses}${g.usedToDecide ? "" : " (not deciding)"}`);

// ---------- records ----------
const fImp = (G, from, to) => (G / 100) ** 2 * X.daysBetween(from, to) / 365;
function cellRecords(s, h, g, fromDate, model, cats = ["exam"]) {
  const { recs } = X.records(s, s.prep, h, s.ret, s.fc[h], {});
  const out = [];
  let noGauge = 0, inWindow = 0;
  for (const r of recs) {
    if (!cats.includes(r.cat) || r.firstDate < fromDate) continue;
    inWindow++;
    const k = gaugeAt(g, r.originDate);
    if (k < 0) { noGauge++; continue; }
    const F = { model: r.F[model], imp: fImp(g.vals[k], r.originDate, r.lastDate), prev: k >= 1 ? fImp(g.vals[k - 1], r.originDate, r.lastDate) : NaN, stale: k >= 252 ? fImp(g.vals[k - 252], r.originDate, r.lastDate) : NaN };
    out.push({ key: r.key, cat: r.cat, RV: r.RV, R: r.R, n: r.n, t: r.t, originDate: r.originDate, lastDate: r.lastDate, F });
  }
  return { recs: out, noGauge, inWindow };
}
function compare(recs, h, seed, split, variant) {
  return [0, 1].map((hi) => {
    const rs = recs.filter((r) => (hi === 0 ? r.key < split : r.key >= split) && r.F[variant] > 0);
    const d = rs.map((r) => X.qlike(r.RV, r.F.model) - X.qlike(r.RV, r.F[variant]));
    const st = X.stat(d, h, seed);
    return { half: hi + 1, periods: rs.length, from: rs[0]?.key ?? null, to: rs[rs.length - 1]?.key ?? null, mean: r4(st.mean), seNeweyWest: r4(st.seNeweyWest), seBootstrap: r4(st.seBootstrap), se: r4(st.se), t: X.round(st.t, 3), smallestDetectable: r4(2 * st.se) };
  });
}
const readOf = (halves) => (halves.every((x) => (x.t ?? 0) >= T_PASS) ? "options figure better" : halves.every((x) => (x.t ?? 0) <= -T_PASS) ? "model better" : "no clear difference");
function impliedRanges(s, h, g, fromDate, recs, split) {
  // report only: z = R / sqrt(F_imp) from earlier daily origins, pooled quantiles refit each 1 January
  const { H, M } = X.consts(s.crypto, h);
  const C = X.prefixSum(s.ret);
  const zs = [];
  for (let i = M; i + H < s.ret.length; i++) {
    const k = gaugeAt(g, s.dates[i]);
    if (k < 0) continue;
    const F = fImp(g.vals[k], s.dates[i], s.dates[i + H]);
    if (F > 0) zs.push({ end: s.dates[i + H], z: (C[i + H + 1] - C[i + 1]) / Math.sqrt(F) });
  }
  const tbl = new Map();
  const years = [...new Set(recs.map((r) => Number(r.originDate.slice(0, 4))))].sort((a, b) => a - b);
  let k = 0;
  const vals = [];
  for (const Y of years) {
    const lim = `${Y - 1}-12-31`;
    while (k < zs.length && zs[k].end <= lim) vals.push(zs[k++].z);
    tbl.set(Y, vals.length >= MIN_Z[h] ? PROBS.map((p) => X.quantile7(Float64Array.from(vals).sort(), p)) : null);
  }
  return [0, 1].map((hi) => {
    const rs = recs.filter((r) => (hi === 0 ? r.key < split : r.key >= split));
    let n = 0, noQ = 0;
    const held = LEVELS.map(() => 0);
    for (const r of rs) {
      const q = tbl.get(Number(r.originDate.slice(0, 4)));
      if (!q) { noQ++; continue; }
      n++;
      const sd = Math.sqrt(r.F.imp);
      LEVELS.forEach((p, li) => { if (r.R >= q[QIDX[p][0]] * sd && r.R <= q[QIDX[p][1]] * sd) held[li]++; });
    }
    return { half: hi + 1, withRange: n, noQuantiles: noQ, held: LEVELS.map((p, li) => ({ level: p, held: n ? r4(held[li] / n) : null })) };
  });
}
function extras(recs, split) {
  return [0, 1].map((hi) => {
    const rs = recs.filter((r) => (hi === 0 ? r.key < split : r.key >= split));
    const mean = (f) => (rs.length ? rs.reduce((a, r) => a + f(r), 0) / rs.length : null);
    return {
      half: hi + 1,
      meanQlikeModel: r4(mean((r) => X.qlike(r.RV, r.F.model))), meanQlikeImplied: r4(mean((r) => X.qlike(r.RV, r.F.imp))), meanQlikeAverage: r4(mean((r) => X.qlike(r.RV, (r.F.model + r.F.imp) / 2))),
      meanImpliedOverRealised: r4(mean((r) => r.F.imp / r.RV)), medianImpliedOverRealised: r4((() => { const v = rs.map((r) => r.F.imp / r.RV).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; })()),
      meanModelOverRealised: r4(mean((r) => r.F.model / r.RV)),
      squaredErrorModel: r4(mean((r) => (r.RV - r.F.model) ** 2)), squaredErrorImplied: r4(mean((r) => (r.RV - r.F.imp) ** 2)),
    };
  });
}

// ---------- shapes and smallest detectable, before any score ----------
log("\nStep 3. Shape counts and smallest detectable QLIKE gain (2 x deciding SE) per cell, before any score.");
const built = CELLS.map((cell, ci) => {
  const s = seriesById.get(cell.market);
  const cls = classes.find((c) => c.series.includes(cell.market)).id;
  const model = modelFor(cls, cell.h);
  const { recs, noGauge, inWindow } = cellRecords(s, cell.h, gauges[cell.gauge], cell.from, model);
  const keys = X.splitKeys(recs.map((r) => r.key));
  const seed = 20261202 + 70000 + ci;
  const main = compare(recs, cell.h, seed, keys.splitKey, "imp");
  const tooFew = main.some((x) => x.periods < MIN_HALF[cell.h]);
  log(`  ${cell.market} ${X.HORIZONS[cell.h].padEnd(5)} ${cell.gauge.padEnd(6)} model ${model.toUpperCase().padEnd(4)} periods in window ${inWindow}, with a gauge reading ${recs.length} (no reading ${noGauge}); halves ${main.map((x) => `${x.periods} (${x.from}..${x.to})`).join(" / ")}; smallest detectable ${main.map((x) => x.smallestDetectable).join(" / ")}${tooFew ? "  -> too few to tell" : ""}`);
  return { cell, ci, s, cls, model, recs, noGauge, inWindow, split: keys.splitKey, main, tooFew, seed };
});

// ---------- placebo ----------
log("\nStep 4. Stale-gauge placebo (reading from 252 rows earlier) on SPY weekly and monthly: must NOT read 'options figure better'.");
const placebo = built.filter((b) => b.cell.market === "SPY").map((b) => {
  const halves = compare(b.recs, b.cell.h, b.seed, b.split, "stale");
  const reading = readOf(halves);
  log(`  SPY ${X.HORIZONS[b.cell.h]}: stale gauge t ${halves.map((x) => x.t).join(" / ")} -> ${reading}`);
  return { market: "SPY", horizon: X.HORIZONS[b.cell.h], gauge: b.cell.gauge, halves, reading, voids: reading === "options figure better" };
});
const placeboVoid = placebo.some((p) => p.voids);

// ---------- scores ----------
log("\nStep 5. Scores. gain = model QLIKE minus options QLIKE (positive = the options figure was better).");
const cells = built.map((b) => {
  const timing = compare(b.recs, b.cell.h, b.seed, b.split, "prev");
  const main = b.main;
  const rMain = readOf(main), rTiming = readOf(timing);
  let verdict;
  if (b.tooFew) verdict = "too few to tell";
  else if (rMain !== "no clear difference" && rMain === rTiming) verdict = rMain;
  else if (rMain !== "no clear difference") verdict = "timing-sensitive; no clear difference";
  else verdict = "no clear difference";
  const row = {
    market: b.cell.market, horizon: X.HORIZONS[b.cell.h], gauge: b.cell.gauge, cls: b.cls, model: b.model, verdict,
    horizonMismatch: b.cell.mismatch ? "weekly cell uses a 30-day gauge (labelled horizon mismatch)" : null,
    windowFrom: b.cell.from, periodsInWindow: b.inWindow, periodsWithGauge: b.recs.length, noGaugeReading: b.noGauge, splitKey: b.split,
    halves: main, readingOriginDayClose: rMain,
    timingCheck: { halves: timing, reading: rTiming, sameVerdict: rMain === rTiming },
    extras: extras(b.recs, b.split),
    impliedRangeCoverage: impliedRanges(b.s, b.cell.h, gauges[b.cell.gauge], b.cell.from, b.recs, b.split),
    leadsPage: verdict === "options figure better" && !placeboVoid,
  };
  log(`  ${row.market} ${row.horizon.padEnd(5)} ${row.gauge.padEnd(6)} t ${main.map((x) => x.t).join(" / ")} (previous-session gauge: ${timing.map((x) => x.t).join(" / ")}) -> ${verdict}; options/realised ${row.extras.map((x) => x.meanImpliedOverRealised).join(" / ")} (median ${row.extras.map((x) => x.medianImpliedOverRealised).join(" / ")})`);
  return row;
});

// ---------- DVOL report only ----------
log("\nStep 6. Deribit DVOL (report only: partly seen period, too short clean history).");
const dvolRows = [];
for (const id of ["BTC-USD", "ETH-USD"]) for (const h of [0, 1]) {
  const s = seriesById.get(id);
  const model = modelFor("crypto", h);
  const g = dvol[id];
  const clean = cellRecords(s, h, g, "2021-04-01", model, ["exam"]);
  const keys = X.splitKeys(clean.recs.map((r) => r.key));
  const seed = 20261202 + 70000 + 10 + dvolRows.length;
  const halves = compare(clean.recs, h, seed, keys.splitKey, "imp");
  const recent = cellRecords(s, h, g, "2023-01-01", model, ["recent"]);
  const rk = recent.recs.map((r) => X.qlike(r.RV, r.F.model) - X.qlike(r.RV, r.F.imp));
  const rs = X.stat(rk, h, seed);
  const row = { market: id, horizon: X.HORIZONS[h], gauge: g.name, model, label: "report only: partly seen period, too short clean history", cleanPeriods: clean.recs.length, halves, reading: readOf(halves), extras: extras(clean.recs, keys.splitKey), recent: { periods: rk.length, mean: r4(rs.mean), se: r4(rs.se), t: X.round(rs.t, 3), meanImpliedOverRealised: r4(recent.recs.reduce((a, r) => a + r.F.imp / r.RV, 0) / Math.max(1, recent.recs.length)) } };
  dvolRows.push(row);
  log(`  ${id} ${X.HORIZONS[h].padEnd(5)} clean 2021-04..2022-12: ${clean.recs.length} periods, t ${halves.map((x) => x.t).join(" / ")}; recent 2023 on: ${rk.length} periods, t ${row.recent.t} (report only)`);
}

const pass = cells.some((c) => c.verdict === "options figure better") && !placeboVoid;
log(`\nStale-gauge placebo: ${placeboVoid ? "VOID" : "passed (did not read 'options figure better')"}. Top-level pass (some market-horizon reads 'options figure better'): ${pass}.`);
const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  inputHashes: Object.entries(inputHashes).map(([file, sha256]) => ({ file, sha256 })),
  forecastCache: X.CLASSES.map((c) => `data/cache/xasset-forecasts-${c.id}.json`),
  passRule: "Per market-horizon: 'options figure better' if t >= 2 in both halves and the same with the gauge's previous-session close; 'model better' if t <= -2 in both halves and the same in the timing check; 'timing-sensitive; no clear difference' if the verdict holds only with the origin-day close; otherwise 'no clear difference'; 'too few to tell' if either half has fewer than 100 weekly or 60 monthly periods. Never changes the swing-size pass; decides only which figure a page leads with.",
  pass,
  placeboVoid,
  impliedFormula: "F_imp = (G/100)^2 x D/365, D = calendar days from the origin date to the last row date of the target period.",
  cells,
  placebo: { rule: "Each gauge's reading from 252 rows earlier must not reach 'options figure better' on SPY monthly or weekly; if it does, the line is VOID. Weak check.", rows: placebo },
  mustAlsoReport: {
    gaugeShapes,
    dvol: dvolRows,
    statements: [
      "VIX and VIX9D are on the S&P 500 index while SPY includes dividends (a small gap for swing).",
      "VXEFA, VXEEM, VXTLT and GVZ come from options on the funds themselves.",
      "Weekly EFA, EEM, TLT and GLD use 30-day gauges: a labelled horizon mismatch.",
      "Cboe gauges close at 16:15 ET and the funds at 16:00; the timing check repeats every cell with the gauge's previous-session close.",
      "Options figures usually run above what then happens, because option buyers pay for insurance (Carr and Wu 2009).",
      "Cboe answered 403 for the euro volatility index (EVZ) when the data was fetched; it was not retried, so there is no options figure for currencies. VIX1D and OVX are excluded.",
    ],
  },
};
const bytes = X.writeTs(OUT, "backtest-options-swing.mjs", "OptionsSwing", "optionsSwing", data, "Results of register entry 2026-12-02-options-implied-swing. mean = model QLIKE minus options QLIKE (positive = the options figure was better); se = the larger of Newey-West and the circular block bootstrap; smallestDetectable = 2 x se.");
log(`\nWrote src/lib/options-swing-results.ts (${(bytes / 1024).toFixed(0)} KB).`);

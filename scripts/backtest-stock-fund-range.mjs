// Register id: 2026-12-02-stock-fund-range-repair (registered 2026-12-02).
// ONE fixed repair of the weekly stock-fund range that failed in 2026-12-02-range-calibration: EWMA-T, the EWMA swing
// forecast (lambda 0.94) times standardised-move quantiles set separately for calm, middling and wild origins, from
// moves that finished before 1 January of the origin's year. Exams never used for weekly ranges:
//   Arm I: the 49 French US industry portfolios (decides for SPY, IWM, VNQ);
//   Arm F: eight unreserved foreign stock indexes (decides for EFA, EEM).
// Plain Node, no dependencies, no network: node scripts/backtest-stock-fund-range.mjs
// Order: hashes -> shapes, exclusions and the half boundary -> power runs -> P-LABEL placebo -> scores -> results file.
// Writes src/lib/stock-fund-range-results.ts. POWER_REPS (environment) overrides the 200 power runs for a quick dry run only.
import { fileURLToPath } from "node:url";
import * as L from "./stock-ranges-lib.mjs";

const REGISTER_ID = "2026-12-02-stock-fund-range-repair";
const REGISTERED = "2026-12-02";
const OUT = fileURLToPath(new URL("../src/lib/stock-fund-range-results.ts", import.meta.url));
const REPS = Number(process.env.POWER_REPS ?? 200);
const log = (...a) => console.log(...a);
const pct = (v) => (v == null ? "-" : (100 * v).toFixed(1));
const sig = L.sig;

log(`${REGISTER_ID}: does the one fixed repair (EWMA-T) make weekly stock-fund ranges hold as often as they say?`);

// ---------------- Step 1. hashes ----------------
const ARM_I_FILE = "history-us-french-49_Industry_Portfolios_daily.zip";
const ARM_F = [
  { id: "ISEQ", file: "levels-yahoo-idx-ISEQ.json", note: "ISEQ All Share, EUR, price" },
  { id: "GD.AT", file: "levels-yahoo-GD.AT.json", note: "Athens Composite, EUR, price" },
  { id: "OBX.OL", file: "levels-yahoo-OBX.OL.json", note: "OBX Total Return index, NOK" },
  { id: "OMX", file: "levels-yahoo-idx-OMX.json", note: "OMX Stockholm 30, SEK, price" },
  { id: "OMXH25", file: "levels-yahoo-idx-OMXH25.json", note: "OMX Helsinki 25, EUR, price" },
  { id: "PSI20.LS", file: "levels-yahoo-PSI20.LS.json", note: "PSI, EUR, price" },
  { id: "OMXC25", file: "levels-yahoo-idx-OMXC25.json", note: "OMX Copenhagen 25, DKK, price (New York stamps, same Copenhagen date)" },
  { id: "JN0U.JO", file: "levels-yahoo-idx-JN0U.JO.json", note: "FTSE/JSE Top 40 USD net total return" },
];
const REPORTED_F = [
  { id: "TA125.TA", file: "levels-yahoo-idx-TA125.TA.json", note: "Tel Aviv 125: calendar cannot form weeks (reported only)" },
  { id: "XU100.IS", file: "levels-yahoo-XU100.IS.json", note: "BIST 100: lira inflation drift (reported only)" },
];
const FUNDS = [
  { id: "SPY", cls: "us-stock-funds", arm: 0 }, { id: "IWM", cls: "us-stock-funds", arm: 0 }, { id: "VNQ", cls: "us-stock-funds", arm: 0 },
  { id: "EFA", cls: "foreign-stock-funds", arm: 1 }, { id: "EEM", cls: "foreign-stock-funds", arm: 1 },
];
const levelsHashes = L.verifyHashes("levels-manifest.json", [ARM_I_FILE, ...ARM_F.map((x) => x.file), ...REPORTED_F.map((x) => x.file)]);
const fundHashes = L.verifyHashes("xasset-ranges-manifest.json", FUNDS.map((f) => `xasset-yahoo-${f.id}.json`));
log(`Step 1. ${Object.keys(levelsHashes).length} files re-verified against data/cache/levels-manifest.json and ${Object.keys(fundHashes).length} fund files against data/cache/xasset-ranges-manifest.json (sha256). All match.`);

// ---------------- Step 2. load and shape ----------------
log("\nStep 2. Shapes and exclusions (no range, coverage or hit is computed here).");
const tab = L.industryTable(ARM_I_FILE);
const armISeries = tab.names.map((name, i) => {
  let start = 0;
  tab.rows.forEach((row, t) => { const x = row[i]; if (!Number.isFinite(x) || x <= -99) start = t + 1; });
  const rows = [];
  let p = 1;
  rows.push({ date: tab.dates[start - 1] ?? "1926-06-30", price: 1, close: 1 }); // base row: the first kept row's return is ln(1 + x/100)
  for (let t = start; t < tab.dates.length; t++) { p *= 1 + tab.rows[t][i] / 100; rows.push({ date: tab.dates[t], price: p, close: p }); }
  const s = L.buildSeries(name, rows);
  s.startNote = start > 0 ? `starts ${tab.dates[start]} (day after its last -99.99)` : "from the first row";
  return s;
});
log(`  Arm I: 49 French industries, value-weighted daily, ${tab.dates.length} rows ${tab.dates[0]}..${tab.dates[tab.dates.length - 1]}; ${armISeries.filter((s) => s.firstDate > tab.dates[0]).length} industries start later; Saturday rows ${tab.dates.filter((d) => L.dow(L.dayOf(d)) === 6).length}.`);
const loadIndex = (x) => {
  const y = L.loadYahoo(x.file);
  const s = L.buildSeries(x.id, y.rows.map((r) => ({ date: r.date, price: r.close, close: r.close })), { gapDays: 15, stale: true });
  s.meta = { symbol: y.symbol, name: y.longName, currency: y.currency, tz: y.tz, dropped: y.dropped, note: x.note };
  return s;
};
const armFSeries = ARM_F.map(loadIndex);
const repFSeries = REPORTED_F.map(loadIndex);
const fundSeries = FUNDS.map((f) => {
  const y = L.loadYahoo(`xasset-yahoo-${f.id}.json`);
  const rows = y.rows.filter((r) => r.adj != null && r.adj > 0).map((r) => ({ date: r.date, price: r.adj, close: r.close }));
  const s = L.buildSeries(f.id, rows);
  s.meta = { dropped: y.dropped, dividends: y.dividends };
  return s;
});
const examStartOf = (s) => L.dayOf(`${Number(s.dates[749].slice(0, 4)) + 1}-01-01`);
const EXAM_END_I = L.dayOf("2025-12-31"), EXAM_END_F = L.dayOf("2026-11-29");
const shapeRows = [];
for (const [arm, list] of [["I", armISeries], ["F", armFSeries], ["F reported", repFSeries], ["funds", fundSeries]]) for (const s of list) {
  s.examStart = examStartOf(s);
  const row = { arm, series: s.id, rows: s.ret.length + 1, first: s.firstDate, last: s.lastDate, examFrom: L.dateOf(s.examStart), removedReturns: s.removedLog.map((r) => [r.date, r.reason]), staleWeeks: s.staleWeeks, movesOver25pct: s.bigMoves, longRunDailySd: sig(s.sdLong, 4) };
  if (s.meta?.note) row.note = s.meta.note;
  if (s.meta?.currency) row.currency = s.meta.currency;
  shapeRows.push(row);
  log(`  ${arm.padEnd(10)} ${s.id.padEnd(9)} ${s.firstDate}..${s.lastDate} returns ${String(s.ret.length).padStart(6)}; exam from ${L.dateOf(s.examStart)}; removed returns ${s.removedLog.length}${s.removedLog.length ? ` (${s.removedLog.slice(0, 3).map((r) => r.date + " " + r.reason).join("; ")}${s.removedLog.length > 3 ? "; ..." : ""})` : ""}; stale weeks ${s.staleWeeks}; |r| > 0.25 kept: ${s.bigMoves.length ? s.bigMoves.map((b) => b.join(" ")).join(", ") : "none"}`);
}

// ---------------- arms, skeletons, models ----------------
const lastDayOfWeek = (s, g) => s.day[g.end];
const firstDayOfWeek = (s, g) => s.day[g.start];
const armI = { name: "I", index: 0, label: "Arm I (49 French US industries)", series: armISeries };
const armF = { name: "F", index: 1, label: "Arm F (8 foreign stock indexes)", series: armFSeries };
armI.skel = L.skeleton(armISeries, (j, s, g) => (firstDayOfWeek(s, g) < s.examStart ? null : lastDayOfWeek(s, g) <= EXAM_END_I ? "exam" : "r2026"));
armF.skel = L.skeleton(armFSeries, (j, s, g) => (firstDayOfWeek(s, g) < s.examStart || lastDayOfWeek(s, g) > EXAM_END_F ? null : "exam"));
const YEARS = (list) => { const y0 = Math.min(...list.map((s) => Number(s.firstDate.slice(0, 4)))); return Array.from({ length: 2026 - y0 + 1 }, (_, k) => y0 + k); };
function model(arm, { V, Gq, Gt, minZ = 500, gauss = false, cats = ["exam"], series = arm.series, tables = null }) {
  const nL = Gq ? 3 : 1;
  const tb = tables ?? (gauss ? null : L.quantTables(series.map((s, j) => L.zBuckets(s, V[j], Gq ? Gq[j] : null, nL)), YEARS(series), nL, minZ));
  const r = L.records(series, arm.skel.sk, V, Gq, Gt, tb, { gauss, cats });
  return { ...r, tables: tb };
}
for (const arm of [armI, armF]) {
  arm.V = arm.series.map((s) => L.ewma(s.ret));
  arm.G = arm.series.map((s) => L.regimes(s.ret));
  arm.main = model(arm, { V: arm.V, Gq: arm.G, Gt: arm.G, cats: ["exam", "r2026"] });
  const exam = arm.main.recs.filter((r) => r.cat === "exam");
  const keys = [...new Set(exam.map((r) => r.key))].sort((a, b) => a - b);
  const cut = Math.floor(keys.length / 2);
  const nominal = Math.sqrt(0.16 / keys.length);
  arm.shape = {
    calendarWeeks: keys.length, seriesWeeks: exam.length, firstWeek: L.dateOf(keys[0]), lastWeek: L.dateOf(keys[keys.length - 1]),
    half1: { weeks: cut, from: L.dateOf(keys[0]), to: L.dateOf(keys[cut - 1]) }, half2: { weeks: keys.length - cut, from: L.dateOf(keys[cut]), to: L.dateOf(keys[keys.length - 1]) },
    targetWeeksNotScored: { structural: arm.skel.skipped, noRange: arm.main.skipped },
    nominalTwoSe80IfWeeksIndependent: sig(2 * nominal, 4),
  };
  log(`  ${arm.label}: ${keys.length} calendar weeks with a range (${exam.length} series-weeks), ${arm.shape.firstWeek}..${arm.shape.lastWeek}. HALF BOUNDARY: half 1 ${arm.shape.half1.from}..${arm.shape.half1.to} (${cut} weeks), half 2 from ${arm.shape.half2.from}.`);
  log(`    weeks not scored: structural ${JSON.stringify(arm.skel.skipped)}; no range ${JSON.stringify(arm.main.skipped)}; nominal 2 x SE of 80% coverage if weeks were independent ${(200 * nominal).toFixed(2)} points (gate 4).`);
}

// ---------------- Step 3. power ----------------
log(`\nStep 3. Power runs (${REPS} synthetic histories per arm and process, on each arm's exact dates, series and removals), before any real hit is read.`);
function oneRun(arm, rets, rep) {
  const series = L.withReturns(arm.series, rets);
  const V = series.map((s) => L.ewma(s.ret));
  const G = series.map((s) => L.regimes(s.ret));
  const m = model(arm, { V, Gq: G, Gt: G, series });
  const seedBase = 20261203 + 70000 + 100 * arm.index;
  const e1 = L.evaluate(m.recs, { seedBase, light: true });
  const e9 = L.evaluate(m.recs, { seedBase, light: true, factor: 0.9 });
  return { cal: e1.calibrated, cal9: e9.calibrated, twoSe: e1.twoSe80, pmWeeks: e1.postMissWeeks, verdict: e1.verdict, rep };
}
const power = {};
for (const arm of [armI, armF]) {
  const rho = arm.index === 0 ? 0.6 : 0.35;
  power[arm.name] = {};
  for (const dgp of ["ewma", "garch"]) {
    const t0 = Date.now();
    const runs = [];
    const clips = [];
    for (let rep = 0; rep < REPS; rep++) {
      const seed = 20261203 + 1000 * arm.index + (dgp === "garch" ? 500 : 0) + rep;
      const sim = dgp === "ewma" ? L.simEwma(arm.series, rho, seed) : L.simGarch(arm.series, rho, seed);
      if (sim.clipShare != null) clips.push(sim.clipShare);
      runs.push(oneRun(arm, sim.rets, rep));
    }
    const a = runs.filter((r) => r.cal).length / runs.length;
    const b = runs.filter((r) => r.cal9).length / runs.length;
    const verdicts = {};
    for (const r of runs) verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
    power[arm.name][dgp] = {
      process: dgp === "ewma" ? `DECIDING: EWMA-T exactly right (clipped 0.94/0.06 recursion, t(5) shocks, common factor rho ${rho})` : "REPORTED (model wrong): GARCH(1,1) t(5), market 0.08/0.90, own 0.05/0.93",
      reps: runs.length, shareCalibrated: sig(a, 4), shareCalibratedWithBoundsX09: sig(b, 4), medianTwoSe80: sig(L.median(runs.map((r) => r.twoSe)), 4), medianPostMissWeeks: L.median(runs.map((r) => r.pmWeeks)), verdicts,
      clipBindsShareOfSteps: clips.length ? sig(clips.reduce((x, y) => x + y, 0) / clips.length, 4) : null,
    };
    log(`  Arm ${arm.name} ${dgp.padEnd(5)}: (a) share calibrated ${pct(a)}%, (b) share passing with bounds x 0.9 ${pct(b)}%, (c) median 2 x SE ${pct(power[arm.name][dgp].medianTwoSe80)} pts, post-miss weeks (median) ${power[arm.name][dgp].medianPostMissWeeks}${clips.length ? `, clip binds on ${(100 * power[arm.name][dgp].clipBindsShareOfSteps).toFixed(2)}% of steps` : ""}; verdicts ${JSON.stringify(verdicts)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  const d = power[arm.name].ewma;
  arm.preLabelFail = d.shareCalibrated < 0.5;
  arm.preLabelPass = d.shareCalibratedWithBoundsX09 > 0.2;
  log(`  Arm ${arm.name} pre-labels (deciding process): a fail reads 'not shown calibrated': ${arm.preLabelFail}; a pass reads 'could not rule out ranges about 10% too narrow': ${arm.preLabelPass}.`);
}

// ---------------- Step 4. placebos ----------------
log("\nStep 4. Placebos. DECIDING P-LABEL: forecast from 756 rows earlier, label kept current; must FAIL (ii)-(vi).");
const seedOf = (arm) => 20261203 + 70000 + 100 * arm.index;
for (const arm of [armI, armF]) {
  const Vs = arm.V.map((v) => L.staleOf(v));
  const Gs = arm.G.map((g) => L.staleOf(g));
  const pl = model(arm, { V: Vs, Gq: arm.G, Gt: arm.G });
  arm.pLabel = L.evaluate(pl.recs, { seedBase: seedOf(arm), series: arm.series });
  arm.void = arm.pLabel.passesIItoVI;
  const se = model(arm, { V: Vs, Gq: Gs, Gt: arm.G });
  arm.staleAll = L.evaluate(se.recs, { seedBase: seedOf(arm), series: arm.series });
  log(`  Arm ${arm.name}: P-LABEL 80% held ${pct(arm.pLabel.pooled[1].coverage[0])}, terciles ${arm.pLabel.terciles.map((t) => pct(t.coverage80[0])).join("/")}, post-miss ${pct(arm.pLabel.postMiss.coverage80[0])} -> ${arm.void ? "PASSES (ii)-(vi): arm VOID" : "fails (ii)-(vi), as it must"}; stale-everything (reported) 80% held ${pct(arm.staleAll.pooled[1].coverage[0])}, verdict ${arm.staleAll.verdict}.`);
}

// ---------------- Step 5. scores ----------------
log("\nStep 5. Scores (EWMA-T, exam weeks).");
const CRISES = [["1929-10..1932-06", "1929-10", "1932-06"], ["1987-10", "1987-10", "1987-10"], ["2008-09..2009-03", "2008-09", "2009-03"], ["2011-08", "2011-08", "2011-08"], ["2015-06..2015-08", "2015-06", "2015-08"], ["2020-02..2020-04", "2020-02", "2020-04"]];
const ARM_LABEL = {
  I: "never used for weekly ranges; seen for monthly swing questions, including one pass; same US market as a seen failure",
  F: "fresh as series, not fresh in time (these markets sit inside EFA and EEM, whose weekly ranges 2005-2026 were read); six of the eight indexes carry no currency moves, while EFA and EEM are priced in USD",
};
const quantRows = (tables, years) => years.filter((Y) => tables.has(Y)).flatMap((Y) => tables.get(Y).map((e, l) => [Y, l, e.count, ...(e.q ? e.q.map((v) => sig(v, 4)) : [null, null, null, null, null, null])]));
for (const arm of [armI, armF]) {
  const exam = arm.main.recs.filter((r) => r.cat === "exam");
  const ev = L.evaluate(exam, { seedBase: seedOf(arm), series: arm.series });
  arm.ev = ev;
  // reported cuts
  const Vq = arm.series.map((s, j) => L.rankBins(arm.V[j], L.M, 250, [0.2, 0.4, 0.6, 0.8]));
  arm.vQuintiles = [0, 1, 2, 3, 4].map((b) => ({ quintile: b + 1, ...L.simpleShares(exam, ev, (r) => Vq[r.j][r.t] === b) }));
  arm.crises = CRISES.map(([id, from, to]) => ({ window: id, ...L.simpleShares(exam, ev, (r) => { const m = L.dateOf(r.key).slice(0, 7); return m >= from && m <= to; }) })).filter((c) => c.seriesWeeks > 0);
  // comparators
  const years = [...new Set(exam.map((r) => r.key))].map((k) => Number(L.dateOf(k).slice(0, 4)));
  const yearsU = [...new Set(years)].sort((a, b) => a - b);
  const unrep = model(arm, { V: arm.V, Gq: null, Gt: arm.G, minZ: 1000 });
  const H = arm.series.map((s) => L.har(s.ret, s.dates));
  const harM = model(arm, { V: H, Gq: null, Gt: arm.G, minZ: 1000 });
  const gauss = model(arm, { V: arm.V, Gq: null, Gt: arm.G, gauss: true });
  const Y2 = arm.series.map((s) => L.expandingVar(s.ret));
  const cons = model(arm, { V: Y2, Gq: null, Gt: arm.G, minZ: 1000 });
  arm.unrepEwma = L.evaluate(unrep.recs, { seedBase: seedOf(arm), series: arm.series });
  arm.har = L.evaluate(harM.recs, { seedBase: seedOf(arm), series: arm.series });
  arm.gauss = L.evaluate(gauss.recs, { seedBase: seedOf(arm), series: arm.series });
  arm.constant = L.evaluate(cons.recs, { seedBase: seedOf(arm), series: arm.series });
  arm.r2026 = arm.name === "I" ? L.evaluate(arm.main.recs.filter((r) => r.cat === "r2026"), { seedBase: seedOf(arm), series: arm.series }) : null;
  arm.quantiles = quantRows(arm.main.tables, yearsU.concat([2026]).filter((v, i, a) => a.indexOf(v) === i));
  arm.unrepQuantiles2026 = unrep.tables.get(2026)?.[0] ?? null;
  // verdict string with pre-labels and VOID
  const d = power[arm.name].ewma;
  let v;
  if (arm.void) v = "VOID: the check could not tell a stale forecast from a fresh one";
  else if (ev.verdict === "calibrated") v = arm.preLabelPass ? "calibrated, but this test could not rule out ranges about 10% too narrow" : "calibrated";
  else if (ev.verdict === "too few to tell") v = "too few to tell";
  else v = arm.preLabelFail ? `not shown calibrated (this test fails correctly built ranges ${Math.round(100 * (1 - d.shareCalibrated))} in 100 times)` : "not calibrated";
  arm.verdictString = v;
  arm.calibratedAndNotVoid = ev.calibrated && !arm.void;
  arm.unrepairedAlsoCalibrated = arm.unrepEwma.calibrated;
  log(`  ${arm.label}: ${v}  [${ARM_LABEL[arm.name]}]`);
  log(`    80% held ${ev.halves.map((h) => pct(h.levels[1].coverage[0])).join(" / ")} by half (pooled ${pct(ev.pooled[1].coverage[0])}, 90% CI ${pct(ev.ci80[0])}-${pct(ev.ci80[1])}, 2 x SE ${pct(ev.twoSe80)} pts); 50% ${pct(ev.pooled[0].coverage[0])}; 95% ${pct(ev.pooled[2].coverage[0])}`);
  log(`    tails pooled (below/above): 50% ${pct(ev.pooled[0].lowerMiss[0])}/${pct(ev.pooled[0].upperMiss[0])}, 80% ${pct(ev.pooled[1].lowerMiss[0])}/${pct(ev.pooled[1].upperMiss[0])}, 95% ${pct(ev.pooled[2].lowerMiss[0])}/${pct(ev.pooled[2].upperMiss[0])}; half tail t: ${ev.halves.map((h) => h.levels.map((l) => `${l.lowerMiss[5]}/${l.upperMiss[5]}`).join(" ")).join(" | ")}`);
  log(`    calm/middling/wild 80%: ${ev.terciles.map((t) => `${pct(t.coverage80[0])} (t ${t.coverage80[5]})`).join(", ")}; wild 95% tails below ${pct(ev.wildTails95[0].missRate[0])} (t ${ev.wildTails95[0].missRate[5]}), above ${pct(ev.wildTails95[1].missRate[0])} (t ${ev.wildTails95[1].missRate[5]}); post-miss 80% ${pct(ev.postMiss.coverage80[0])} (t ${ev.postMiss.coverage80[5]}, ${ev.postMiss.calendarWeeks} weeks)`);
  log(`    checks: ${Object.entries(ev.checks).filter(([k, x]) => typeof x === "boolean").map(([k, x]) => `${k} ${x}`).join(", ")}`);
  log(`    comparators 80% held: unrepaired EWMA ${pct(arm.unrepEwma.pooled[1].coverage[0])} (${arm.unrepEwma.verdict}), HAR ${pct(arm.har.pooled[1].coverage[0])} (${arm.har.verdict}), Gaussian EWMA ${pct(arm.gauss.pooled[1].coverage[0])}; width vs constant ${sig(ev.meanWidth80 / arm.constant.meanWidth80, 4)}, interval score ${ev.intervalScore80} vs constant ${arm.constant.intervalScore80}`);
}
// reported: TA125 and XU100 scored with Arm F's table; the five funds with their arm's table
function scoreWith(arm, list, catOf, cats) {
  const V = list.map((s) => L.ewma(s.ret));
  const G = list.map((s) => L.regimes(s.ret));
  const pseudo = { ...arm, series: list, skel: L.skeleton(list, catOf) };
  const r = L.records(list, pseudo.skel.sk, V, G, G, arm.main.tables, { cats });
  return { r, V, G, skipped: { structural: pseudo.skel.skipped, noRange: r.skipped } };
}
const repF = scoreWith(armF, repFSeries, (j, s, g) => (firstDayOfWeek(s, g) < s.examStart || lastDayOfWeek(s, g) > EXAM_END_F ? null : "exam"), ["exam"]);
const repFEv = repFSeries.map((s, j) => { const recs = repF.r.recs.filter((r) => r.j === j); return { series: s.id, note: REPORTED_F[j].note, ...L.summary(L.evaluate(recs, { seedBase: seedOf(armF), series: repFSeries })) }; });
for (const x of repFEv) log(`  reported ${x.series}: 80% held ${pct(x.pooled[1][1])} (${x.seriesWeeks} weeks), with Arm F's table.`);
const fundBlocks = {};
for (const [cls, arm] of [["us-stock-funds", armI], ["foreign-stock-funds", armF]]) {
  const list = fundSeries.filter((s, k) => FUNDS[k].cls === cls);
  const R = scoreWith(arm, list, (j, s, g) => {
    const f = firstDayOfWeek(s, g), l = lastDayOfWeek(s, g);
    if (f >= s.examStart && l <= L.dayOf("2022-12-31")) return "exam1998to2022";
    if (f >= L.dayOf("2023-01-02") && l <= L.dayOf("2026-11-29")) return "recent2023to2026";
    return null;
  }, ["exam1998to2022", "recent2023to2026"]);
  const blk = {};
  for (const cat of ["exam1998to2022", "recent2023to2026"]) {
    const recs = R.r.recs.filter((r) => r.cat === cat);
    const ev = L.evaluate(recs, { seedBase: seedOf(arm), series: list });
    blk[cat] = { label: cat === "exam1998to2022" ? "seen failing; repair designed after reading it" : "seen (published recent block; 5-day entry-level work)", ...L.summary(ev), perSeries80: ev.perSeries.map((p) => [p.series, p.weeks, p.coverage[1]]) };
  }
  const recent80 = blk.recent2023to2026.pooled[1][1];
  blk.guard = { rule: "EWMA-T 80% coverage on 2023-01-02..2026-11-29 below 72 or above 88 -> the class shows no range and the card gives the number", coverage80: recent80, holds: recent80 != null && recent80 >= 0.72 && recent80 <= 0.88 };
  blk.series = list.map((s) => s.id);
  blk.tableFrom = arm.label;
  blk._R = R;
  blk._list = list;
  fundBlocks[cls] = blk;
  log(`  ${cls}: EWMA-T with ${arm.label}'s table: 1998-2022 block 80% held ${pct(blk.exam1998to2022.pooled[1][1])}; 2023-01..2026-11 block ${pct(recent80)} -> guard ${blk.guard.holds ? "holds" : "FAILS (no range)"}.`);
}

// ---------------- Step 6. site block ----------------
log("\nStep 6. What the site needs to issue a range live.");
const CLASS_OF = { "us-stock-funds": armI, "foreign-stock-funds": armF };
const tableFor = (arm, Y) => { const t = arm.main.tables.get(Y); return t ? Object.fromEntries(L.TERCILES.map((name, l) => [name, { zCount: t[l].count, q: t[l].q ? t[l].q.map((v) => sig(v, 5)) : null }])) : null; };
const siteClasses = Object.entries(CLASS_OF).map(([cls, arm]) => {
  const ev = arm.ev;
  const blk = fundBlocks[cls];
  const show = arm.calibratedAndNotVoid && blk.guard.holds;
  const years = `${arm.shape.firstWeek.slice(0, 4)}-${arm.shape.lastWeek.slice(0, 4)}`;
  const n80 = Math.round(100 * ev.pooled[1].coverage[0]);
  const terc = ev.terciles.map((t) => Math.round(100 * t.coverage80[0]));
  const evidence = cls === "us-stock-funds" ? `on 49 US industry groups, ${years}` : `on 8 foreign stock markets, mostly in local currency, ${years}`;
  const who = cls === "us-stock-funds" ? "US" : "foreign";
  return {
    cls, funds: FUNDS.filter((f) => f.cls === cls).map((f) => f.id), arm: arm.name, verdict: arm.verdictString, armLabel: ARM_LABEL[arm.name],
    showRange: show, void: arm.void, guardHolds: blk.guard.holds, guardCoverage80: blk.guard.coverage80, mayCallItARepair: !arm.unrepairedAlsoCalibrated,
    widthLabel: cls === "foreign-stock-funds" ? "width not shown to beat a constant range" : null,
    heldOutOfSample: { coverage80: ev.pooled[1].coverage[0], coverage50: ev.pooled[0].coverage[0], coverage95: ev.pooled[2].coverage[0], calm80: ev.terciles[0].coverage80[0], middling80: ev.terciles[1].coverage80[0], wild80: ev.terciles[2].coverage80[0], postMiss80: ev.postMiss.coverage80[0], weeks: ev.weeks, years },
    quantiles: { year: 2026, zThrough: "2025-12-31", probs: L.PROBS, byLabel: tableFor(arm, 2026) },
    wording: show
      ? {
          card: `Range for the week ending Fri <date>: $A to $B (set at last week's close). In tests, the week ended inside ranges built this way ${n80} times in 100, ${evidence}. Wider in wild weeks, narrower in calm ones. It does not say which way the price goes.${cls === "foreign-stock-funds" ? " Width not shown to beat a constant range." : ""}`,
          payout: "Lowered by this week's $<d> payout.",
          payoutUnknown: "A payout during the week lowers the price by its amount.",
          edges: "About 1 week in 10, the price ENDED the week below the lower edge, and about 1 in 10 above the upper edge. During the week it dips past an edge more often; that was not tested. So the edges are not buy or sell signals and not fill odds.",
        }
      : {
          card: arm.void
            ? `No weekly range for ${who} stock funds: the check could not tell a stale forecast from a fresh one.`
            : !blk.guard.holds && arm.calibratedAndNotVoid
              ? `No weekly range for ${who} stock funds: on 2023-2026 these funds' 80-in-100 ranges held ${Math.round(100 * blk.guard.coverage80)} in 100.`
              : `Weekly ranges for ${who} stock funds were tested twice and did not hold as stated: first 80-in-100 ranges held 82-83 in 100, more often in calm weeks than wild ones; a repair held ${n80} in 100 on ${cls === "us-stock-funds" ? "49 US industry groups" : "8 foreign stock markets"} (${terc.join("/")}).`,
          payout: null, payoutUnknown: null, edges: null,
        },
  };
});
const markets = fundSeries.map((s, k) => {
  const f = FUNDS[k];
  const arm = CLASS_OF[f.cls];
  const blk = fundBlocks[f.cls];
  const j = blk._list.indexOf(s);
  const V = blk._R.V[j], G = blk._R.G[j];
  const t = s.ret.length - 1;
  const lab = G[t];
  const tb = arm.main.tables.get(Number(s.dates[t].slice(0, 4)))?.[lab];
  const sd = Math.sqrt(5 * V[t]);
  const base = s.close[t];
  const th = L.labelThresholds(s.ret);
  const ranges = tb?.q ? L.LEVELS.map((p, l) => { const lo = tb.q[L.QIDX[l][0]] * sd, hi = tb.q[L.QIDX[l][1]] * sd; return [p, sig(lo, 5), sig(hi, 5), sig(base * Math.exp(lo), 6), sig(base * Math.exp(hi), 6)]; }) : null;
  const row = { symbol: s.id, cls: f.cls, showRange: siteClasses.find((c) => c.cls === f.cls).showRange, originDate: s.dates[t], targetWeek: L.dateOf(L.mondayOfDay(s.day[t]) + 7), rows: 5, closeAtOrigin: sig(base, 6), ewmaDailyVariance: sig(V[t], 6), swingLog5d: sig(sd, 5), label: lab >= 0 ? L.TERCILES[lab] : null, thresholds: { trailing22MeanSqNow: sig(th.trailing22Now, 6), calmMax: sig(th.calmMax, 6), middlingMax: sig(th.middlingMax, 6), valuesCounted: th.values }, ranges };
  log(`  ${s.id}: issued ${row.originDate} (${row.label}) for the week of ${row.targetWeek}: 80-in-100 ${ranges ? `${ranges[1][3]} to ${ranges[1][4]}` : "-"} (shown: ${row.showRange})`);
  return row;
});

// ---------------- results ----------------
const armOut = (arm) => {
  const ev = arm.ev;
  const { _hits, ...e } = ev;
  return {
    arm: arm.name, label: arm.label, seenLabel: ARM_LABEL[arm.name], series: arm.series.map((s) => s.id), verdict: arm.verdictString, calibrated: ev.calibrated, void: arm.void,
    preLabels: { failReadsNotShownCalibrated: arm.preLabelFail, passReadsCouldNotRuleOut10pctNarrow: arm.preLabelPass },
    shape: arm.shape,
    ...L.stripPrivate(e),
    vQuintiles80: arm.vQuintiles, crises: arm.crises,
    quantileTables: arm.quantiles,
    sharpness: { meanWidth80: ev.meanWidth80, meanWidth80Constant: arm.constant.meanWidth80, widthRelativeToConstant: sig(ev.meanWidth80 / arm.constant.meanWidth80, 4), intervalScore80: ev.intervalScore80, intervalScore80Constant: arm.constant.intervalScore80 },
    comparators: { unrepairedEwma: L.summary(arm.unrepEwma), har: L.summary(arm.har), gaussianEwma: L.summary(arm.gauss), constantWidth: L.summary(arm.constant), unrepairedAlsoCalibrated: arm.unrepairedAlsoCalibrated },
    placebos: { pLabel: { deciding: true, rule: "must FAIL (ii)-(vi), else VOID", passesIItoVI: arm.pLabel.passesIItoVI, ...L.summary(arm.pLabel) }, staleEverything: { deciding: false, ...L.summary(arm.staleAll) } },
    ...(arm.r2026 ? { rows2026: { label: "Arm I 2026 rows (target weeks ending after 2025-12-31): reported only", ...L.summary(arm.r2026) } } : {}),
    power: power[arm.name],
  };
};
const passTop = armI.calibratedAndNotVoid || armF.calibratedAndNotVoid;
const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  inputHashes: [...Object.entries(levelsHashes), ...Object.entries(fundHashes)].map(([file, sha256]) => ({ file, sha256 })),
  pass: passTop,
  passMeaning: "true when Arm I or Arm F is CALIBRATED under (i)-(vi) and its P-LABEL placebo did not void it. Whether a fund class shows a range also needs its 2023-2026 guard (site.classes[].showRange).",
  arms: [armOut(armI), armOut(armF)],
  columns: {
    stat: ["value (share held, or share missed for a tail)", "mean (value minus the stated level or tail share)", "seNeweyWest (lag 6)", "seBootstrap (26-week circular blocks, 2,000 draws)", "se (deciding: the larger)", "t", "calendar weeks"],
    tail: ["...stat columns", "observed misses", "expected misses"],
    quantileTables: ["year Y (z ending on or before 31 Dec Y-1)", "label (0 calm, 1 middling, 2 wild)", "z count", "q2.5", "q10", "q25", "q75", "q90", "q97.5"],
    summaryPooled: ["level", "share held", "deciding SE", "ended below", "ended above"],
    perSeriesHalves: ["weeks", "80% coverage"],
  },
  reportedOnly: { indexesWithArmFTable: repFEv, fundBlocks: Object.fromEntries(Object.entries(fundBlocks).map(([k, v]) => [k, L.stripPrivate(v)])) },
  site: {
    note: "Ranges are set only at the last close of the previous week (the week's first origin) and are not rebuilt midweek. Bound = q(label at the origin) x sqrt(rows x EWMA variance at the origin), as a log move from the origin's quoted close. The label: trailing 22-day mean of squared daily log returns; calm if <= calmMax, middling if <= middlingMax, else wild (thresholds from the series' own past values only). Quantiles for weeks in 2026 use z through 2025-12-31; the registered script refreshes them each January. Fund ranges were tested on value with payouts; on the card the price range is lowered by any dividend whose ex-date already appears in Yahoo's dividend events for the target week.",
    probs: L.PROBS,
    classes: siteClasses,
    markets,
  },
  mustAlsoReport: {
    shapes: shapeRows,
    statements: [
      "Industries are value with payouts in USD; OBX is total return in NOK and JN0U is net total return in USD; the other six indexes are price-only in local currency.",
      "EFA and EEM carry currency moves that six of the eight indexes do not.",
      "A range is not a direction call.",
      "The fund card's price range is lowered by any dividend whose ex-date already appears in Yahoo's dividend events for the target week; otherwise the card says a payout during the week lowers the price by its amount.",
      "The edges are where the week's LAST CLOSE ended beyond them; the price touches them during the week more often, which was not tested. They are not fill odds.",
    ],
  },
};
const bytes = L.writeTs(OUT, "backtest-stock-fund-range.mjs", "StockFundRange", "stockFundRange", L.stripPrivate(data), `Results of register entry ${REGISTER_ID}. Stat rows are arrays (see columns). Nothing here is a direction call.`);
log(`\nTop-level pass: ${passTop}. Arm I: ${armI.verdictString}. Arm F: ${armF.verdictString}.`);
log(`Wrote src/lib/stock-fund-range-results.ts (${(bytes / 1024).toFixed(0)} KB).`);

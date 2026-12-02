// Register id: 2026-12-02-stock-weekly-ranges (registered 2026-12-02).
// For single large US stocks, is a weekly 50-, 80- and 95-in-100 range for the next ISO week's last quoted close,
// built per stock with EWMA-T (as defined in 2026-12-02-stock-fund-range-repair; quantiles pooled across Dow members
// from earlier years, separately for calm, middling and wild origins), calibrated out of sample: overall, in both
// halves, in each regime, in the week after a miss, and stock by stock? Universe: the point-in-time Dow Jones
// Industrial Average, scored only on weeks while a stock was a member, 2004-04-12 to 2016-11-27.
// Plain Node, no dependencies, no network: node scripts/backtest-stock-ranges.mjs
// Order: hashes -> shapes, removed sessions, exclusions and the half boundary -> power runs -> placebos -> scores -> results.
// Writes src/lib/stock-ranges-results.ts. POWER_REPS (environment) overrides the 200 power runs for a quick dry run only.
import { fileURLToPath } from "node:url";
import * as L from "./stock-ranges-lib.mjs";

const REGISTER_ID = "2026-12-02-stock-weekly-ranges";
const REGISTERED = "2026-12-02";
const OUT = fileURLToPath(new URL("../src/lib/stock-ranges-results.ts", import.meta.url));
const REPS = Number(process.env.POWER_REPS ?? 200);
const log = (...a) => console.log(...a);
const pct = (v) => (v == null ? "-" : (100 * v).toFixed(1));
const sig = L.sig;
const SEED = 20261203 + 80000;

log(`${REGISTER_ID}: do weekly EWMA-T ranges hold as often as they say for large US stocks (Dow members 2004-2016)?`);

// ---------------- membership (first session as member; first session not a member) ----------------
const WHOLE = ["MMM", "AXP", "BA", "CAT", "KO", "DD", "XOM", "GE", "HD", "INTC", "IBM", "JNJ", "JPM", "MCD", "MRK", "MSFT", "PFE", "PG", "RTX", "VZ", "WMT", "DIS"];
const SPANS = [
  ...WHOLE.map((t) => [t, "2004-04-08", null]),
  ["MO", "2004-04-08", "2008-02-19"], ["HON", "2004-04-08", "2008-02-19"], ["AIG", "2004-04-08", "2008-09-22"], ["C", "2004-04-08", "2009-06-08"],
  ["HPQ", "2004-04-08", "2013-09-23"], ["T", "2004-04-08", "2015-03-19"], ["BAC", "2008-02-19", "2013-09-23"], ["CVX", "2008-02-19", null],
  ["MDLZ", "2008-09-22", "2012-09-24"], ["CSCO", "2009-06-08", null], ["TRV", "2009-06-08", null], ["UNH", "2012-09-24", null],
  ["GS", "2013-09-23", null], ["NKE", "2013-09-23", null], ["V", "2013-09-23", null], ["AAPL", "2015-03-19", null],
];
const MISSING = [{ name: "Alcoa (old Alcoa; HWM starts 2016-11-01)", from: "2004-04-08", to: "2013-09-23" }, { name: "General Motors (bankrupt 2009; Yahoo's GM is the new company from 2010)", from: "2004-04-08", to: "2009-06-08" }];
const FWD = ["MMM", "AXP", "AMGN", "AMZN", "AAPL", "BA", "CAT", "CVX", "CSCO", "KO", "DIS", "GS", "HD", "HON", "IBM", "JNJ", "JPM", "MCD", "MRK", "MSFT", "NKE", "NVDA", "PG", "CRM", "SHW", "TRV", "UNH", "VZ", "V", "WMT"];
const isMember = (t, d) => SPANS.some(([x, from, to]) => x === t && from <= d && (to == null || d < to));
const membersAt = (d) => SPANS.filter(([x, from, to]) => from <= d && (to == null || d < to)).map(([x]) => x);
const EXAM_TICKERS = [...new Set(SPANS.map(([t]) => t))].sort();
const R1 = membersAt("2016-11-28").sort();
const ALL = [...new Set([...EXAM_TICKERS, ...FWD])].sort();

// ---------------- Step 1. hashes ----------------
const fileOf = (t) => `levels-yahoo-${t}.json`;
const hashes = L.verifyHashes("levels-manifest.json", ALL.map(fileOf));
log(`Step 1. ${Object.keys(hashes).length} stock files re-verified against data/cache/levels-manifest.json (sha256). All match.`);

// ---------------- Step 2. shapes, removed sessions ----------------
log("\nStep 2. Shapes, removed sessions and exclusions (no range, coverage or hit is computed here).");
const UNRECORDED = { AXP: ["2005-10-03"], VZ: ["2006-11-20", "2008-04-01", "2010-07-02"], DIS: ["2007-06-13"], HON: ["2016-10-03"] };
const REGISTERED_SPLITS = ["GE 2019-02-26", "GE 2023-01-04", "GE 2024-04-02", "DD 2019-04-02", "DD 2019-06-03", "DD 2025-11-03", "RTX 2020-04-03", "PFE 2020-11-17", "MRK 2021-06-03", "IBM 2021-11-04", "T 2022-04-11", "MMM 2024-04-01", "HON 2018-10-01", "HON 2018-10-29", "HON 2025-10-30", "HON 2026-06-29", "HPQ 2015-11-02"];
const isInt = (x) => Math.abs(x - Math.round(x)) < 1e-9;
const removalList = [];
const notOnARow = [];
const stocks = ALL.map((t) => {
  const y = L.loadYahoo(fileOf(t));
  const rows = y.rows;
  const byDate = new Map(rows.map((r, k) => [r.date, k]));
  const remove = new Map();
  const add = (d, why) => { if (!remove.has(d)) { remove.set(d, why); removalList.push({ ticker: t, date: d, rule: why }); } };
  for (const dv of y.dividends) {
    const k = byDate.get(dv.date);
    if (k == null || k === 0) { notOnARow.push({ ticker: t, date: dv.date, event: `dividend ${dv.amount}` }); continue; }
    const share = dv.amount / rows[k - 1].close;
    if (share >= 0.03) add(dv.date, `(1) dividend ${sig(dv.amount, 5)} = ${(100 * share).toFixed(1)}% of the previous close`);
  }
  for (const sp of y.splits) {
    const r = sp.num / sp.den;
    if (isInt(r) || isInt(1 / r)) continue;
    if (!byDate.has(sp.date)) { notOnARow.push({ ticker: t, date: sp.date, event: `split ${sp.ratio}` }); continue; }
    add(sp.date, `(2) fractional split ${sp.ratio}`);
  }
  for (const d of UNRECORDED[t] ?? []) {
    const k = byDate.get(d);
    if (k == null) { notOnARow.push({ ticker: t, date: d, event: "unrecorded spin-off date" }); continue; }
    add(d, "(3) unrecorded spin-off (listed session)");
    if (rows[k + 1]) add(rows[k + 1].date, "(3) unrecorded spin-off (next session)");
  }
  if (t === "DD") for (const r of rows) if (r.date >= "2015-06-22" && r.date <= "2015-07-10") add(r.date, "(4) DD Chemours window 2015-06-22..2015-07-10");
  const s = L.buildSeries(t, rows.map((r) => ({ date: r.date, price: r.close, close: r.close })), { remove });
  s.meta = { name: y.longName, dropped: y.dropped, dividends: y.dividends };
  return s;
});
const S = Object.fromEntries(stocks.map((s) => [s.id, s]));
const found = removalList.filter((r) => r.rule.startsWith("(2)")).map((r) => `${r.ticker} ${r.date}`);
log(`  ${stocks.length} files: ${ALL.join(" ")}.`);
log(`  Removed sessions by rule (${removalList.length}):`);
for (const r of removalList) log(`    ${r.ticker.padEnd(5)} ${r.date} ${r.rule}`);
log(`  Registered fractional-split list not found in the files: ${REGISTERED_SPLITS.filter((x) => !found.includes(x)).join(", ") || "none"}; found but not in the registered list: ${found.filter((x) => !REGISTERED_SPLITS.includes(x)).join(", ") || "none"}.`);
if (notOnARow.length) log(`  Events not on a kept row (ignored): ${notOnARow.map((x) => `${x.ticker} ${x.date} ${x.event}`).join("; ")}`);
const bigMoves = stocks.flatMap((s) => s.bigMoves.map(([d, r]) => [s.id, d, r]));
log(`  |r| > 0.25 kept (${bigMoves.length}): ${bigMoves.map((b) => b.join(" ")).join(", ") || "none"}`);
const shapeRows = stocks.map((s) => ({ ticker: s.id, first: s.firstDate, last: s.lastDate, returns: s.ret.length, removedReturns: s.removedLog.length, longRunDailySd: sig(s.sdLong, 4) }));

// ---------------- blocks ----------------
const D = L.dayOf;
const EX_FROM = D("2004-04-12"), EX_TO = D("2016-11-27");
const examSeries = EXAM_TICKERS.map((t) => S[t]);
const examIdx = new Map(EXAM_TICKERS.map((t, j) => [t, j]));
const memberIdxFor = (Y) => { const d = Y === 2004 ? "2004-04-08" : `${Y - 1}-12-31`; return membersAt(d).map((t) => examIdx.get(t)); };
const skelExam = L.skeleton(examSeries, (j, s, g) => (g.key >= EX_FROM && g.key + 6 <= EX_TO ? "exam" : null), (j, s, g, t) => (!isMember(s.id, s.dates[t]) ? "notMemberAtOrigin" : t + 1 < 750 ? "fewerThan750Returns" : null));
const R1_END = { DD: D("2017-08-27"), RTX: D("2020-03-29") };
const r1Series = R1.map((t) => S[t]);
const skelR1 = L.skeleton(r1Series, (j, s, g) => (g.key >= D("2016-11-28") && g.key + 6 <= Math.min(D("2026-11-29"), R1_END[s.id] ?? Infinity) ? "r1" : null), (j, s, g, t) => (t + 1 < 750 ? "fewerThan750Returns" : null));
const YEARS = Array.from({ length: 2026 - 1962 + 1 }, (_, k) => 1962 + k);
function model(series, skel, { V, Gq, Gt, minZ = 500, gauss = false, members = null, years = YEARS }) {
  const nL = Gq ? 3 : 1;
  const tb = gauss ? null : L.quantTables(series.map((s, j) => L.zBuckets(s, V[j], Gq ? Gq[j] : null, nL)), years, nL, minZ, members);
  return { ...L.records(series, skel.sk, V, Gq, Gt, tb, { gauss }), tables: tb };
}
const EXAM_YEARS = Array.from({ length: 13 }, (_, k) => 2004 + k);
const V = examSeries.map((s) => L.ewma(s.ret));
const G = examSeries.map((s) => L.regimes(s.ret));
const main = model(examSeries, skelExam, { V, Gq: G, Gt: G, members: memberIdxFor, years: EXAM_YEARS });
const keys = [...new Set(main.recs.map((r) => r.key))].sort((a, b) => a - b);
const cut = Math.floor(keys.length / 2);
const perWeek = new Map();
for (const r of main.recs) perWeek.set(r.key, (perWeek.get(r.key) ?? 0) + 1);
const pw = [...perWeek.values()];
const shape = {
  calendarWeeks: keys.length, stockWeeks: main.recs.length, firstWeek: L.dateOf(keys[0]), lastWeek: L.dateOf(keys[keys.length - 1]),
  half1: { weeks: cut, from: L.dateOf(keys[0]), to: L.dateOf(keys[cut - 1]) }, half2: { weeks: keys.length - cut, from: L.dateOf(keys[cut]), to: L.dateOf(keys[keys.length - 1]) },
  weeksNotScored: { structural: skelExam.skipped, noRange: main.skipped },
  scoredStocksPerWeek: { min: Math.min(...pw), max: Math.max(...pw), mean: sig(pw.reduce((a, b) => a + b, 0) / pw.length, 4) },
  membersPresentByEpoch: [["2004-04-08", membersAt("2004-04-08").length], ["2008-02-19", membersAt("2008-02-19").length], ["2008-09-22", membersAt("2008-09-22").length], ["2009-06-08", membersAt("2009-06-08").length], ["2012-09-24", membersAt("2012-09-24").length], ["2013-09-23", membersAt("2013-09-23").length], ["2015-03-19", membersAt("2015-03-19").length]],
  missingNames: MISSING,
};
log(`  Exam: ${keys.length} calendar weeks with a range (${main.recs.length} stock-weeks), ${shape.firstWeek}..${shape.lastWeek}; stocks scored per week ${shape.scoredStocksPerWeek.min}-${shape.scoredStocksPerWeek.max} (mean ${shape.scoredStocksPerWeek.mean}). HALF BOUNDARY: half 1 ${shape.half1.from}..${shape.half1.to} (${cut} weeks), half 2 from ${shape.half2.from}.`);
log(`  Members present by epoch: ${shape.membersPresentByEpoch.map(([d, n]) => `${d} ${n}`).join(", ")}. Missing: ${MISSING.map((m) => `${m.name} ${m.from}..${m.to}`).join("; ")}.`);
log(`  Weeks not scored: structural ${JSON.stringify(skelExam.skipped)}; no range ${JSON.stringify(main.skipped)}. Nominal 2 x SE of 80% coverage if weeks were independent ${(200 * Math.sqrt(0.16 / keys.length)).toFixed(2)} points (gate 4).`);

// ---------------- Step 3. power ----------------
log(`\nStep 3. Power runs (${REPS} synthetic histories per process on the real calendar, membership and removed sessions), before any real hit is read.`);
const power = {};
for (const dgp of ["ewma", "garch"]) {
  const t0 = Date.now();
  const runs = [], clips = [];
  for (let rep = 0; rep < REPS; rep++) {
    const seed = 20261203 + 3000 + (dgp === "garch" ? 500 : 0) + rep;
    const sim = dgp === "ewma" ? L.simEwma(examSeries, 0.3, seed) : L.simGarch(examSeries, 0.3, seed);
    if (sim.clipShare != null) clips.push(sim.clipShare);
    const ser = L.withReturns(examSeries, sim.rets);
    const Vs = ser.map((s) => L.ewma(s.ret)), Gs = ser.map((s) => L.regimes(s.ret));
    const m = model(ser, skelExam, { V: Vs, Gq: Gs, Gt: Gs, members: memberIdxFor, years: EXAM_YEARS });
    const e1 = L.evaluate(m.recs, { seedBase: SEED, light: true, stocks: true, perStockSe: true });
    const e9 = L.evaluate(m.recs, { seedBase: SEED, light: true, stocks: true, factor: 0.9 });
    runs.push({ cal: e1.calibrated, cal9: e9.calibrated, twoSe: e1.twoSe80, half: e1.halfTwoSe80, pm: e1.postMissWeeks, v: e1.verdict, perStock: e1.perStockSe80, out: e1.stocksOutside });
  }
  const a = runs.filter((r) => r.cal).length / runs.length, b = runs.filter((r) => r.cal9).length / runs.length;
  const verdicts = {};
  for (const r of runs) verdicts[r.v] = (verdicts[r.v] ?? 0) + 1;
  power[dgp] = {
    process: dgp === "ewma" ? "DECIDING: EWMA-T exactly right (clipped 0.94/0.06 recursion, t(5) shocks, common factor rho 0.3)" : "REPORTED (model wrong): GARCH(1,1) t(5), market 0.08/0.90, own 0.05/0.93",
    reps: runs.length, shareCalibrated: sig(a, 4), shareCalibratedWithBoundsX09: sig(b, 4),
    medianTwoSe80: sig(L.median(runs.map((r) => r.twoSe)), 4), medianTwoSe80ByHalf: [0, 1].map((h) => sig(L.median(runs.map((r) => r.half[h])), 4)),
    perStockSe80: { median: sig(L.median(runs.flatMap((r) => r.perStock)), 4), p10: sig(quantileOf(runs.flatMap((r) => r.perStock), 0.1), 4), p90: sig(quantileOf(runs.flatMap((r) => r.perStock), 0.9), 4) },
    medianStocksOutside70to90: L.median(runs.map((r) => r.out)), medianPostMissWeeks: L.median(runs.map((r) => r.pm)), verdicts,
    clipBindsShareOfSteps: clips.length ? sig(clips.reduce((x, y) => x + y, 0) / clips.length, 4) : null,
  };
  log(`  ${dgp.padEnd(5)}: (a) share calibrated ${pct(a)}%, (b) bounds x 0.9 pass ${pct(b)}%, (c) median 2 x SE ${pct(power[dgp].medianTwoSe80)} pts (halves ${power[dgp].medianTwoSe80ByHalf.map(pct).join("/")}), (d) per-stock SE median ${pct(power[dgp].perStockSe80.median)} pts, stocks outside 70-90 (median) ${power[dgp].medianStocksOutside70to90}, post-miss weeks ${power[dgp].medianPostMissWeeks}${clips.length ? `, clip binds ${(100 * power[dgp].clipBindsShareOfSteps).toFixed(2)}% of steps` : ""}; ${JSON.stringify(verdicts)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
function quantileOf(a, p) { const s = Float64Array.from(a.filter(Number.isFinite)).sort(); return s.length ? L.quantile7(s, p) : null; }
const preLabelFail = power.ewma.shareCalibrated < 0.5;
const preLabelPass = power.ewma.shareCalibratedWithBoundsX09 > 0.2;
log(`  Pre-labels (deciding process): a fail reads 'not shown calibrated': ${preLabelFail}; a pass reads 'could not rule out ranges about 10% too narrow': ${preLabelPass}.`);

// ---------------- Step 4. placebos ----------------
log("\nStep 4. Placebos.");
const Vstale = V.map((v) => L.staleOf(v)), Gstale = G.map((g) => L.staleOf(g));
const pl = model(examSeries, skelExam, { V: Vstale, Gq: G, Gt: G, members: memberIdxFor, years: EXAM_YEARS });
const pLabel = L.evaluate(pl.recs, { seedBase: SEED, stocks: true, series: examSeries });
const voidPL = pLabel.passesIItoVI;
log(`  DECIDING P-LABEL (stale forecast, fresh label): 80% held ${pct(pLabel.pooled[1].coverage[0])}, terciles ${pLabel.terciles.map((t) => pct(t.coverage80[0])).join("/")}, post-miss ${pct(pLabel.postMiss.coverage80[0])}, stocks outside 70-90 ${pLabel.stocksOutside} -> ${voidPL ? "PASSES (ii)-(vi): VOID" : "fails (ii)-(vi), as it must"}.`);
// P2: borrowed forecast from the next member in alphabetical ticker order at that date (wrapping)
const dayIdx = examSeries.map((s) => { const m = new Map(); s.day.forEach((d, i) => m.set(d, i)); return m; });
const epochs = [...new Set(SPANS.flatMap(([, f, t]) => [f, t]).filter(Boolean))].sort();
const listAt = (d) => (d < "2004-04-08" ? membersAt("2004-04-08") : membersAt(d)).sort();
const epochLists = new Map(epochs.map((e) => [e, listAt(e)]));
const epochOf = (d) => { let e = epochs[0]; for (const x of epochs) if (x <= d) e = x; return e; };
const Vb = [], Gb = [];
examSeries.forEach((s, j) => {
  const vb = new Float64Array(s.ret.length).fill(NaN), gb = new Int8Array(s.ret.length).fill(-1);
  let lastE = null, k = -1;
  for (let i = 0; i < s.ret.length; i++) {
    const e = epochOf(s.dates[i]);
    if (e !== lastE) { const list = epochLists.get(e).filter((x) => x !== s.id); const nxt = list.find((x) => x > s.id) ?? list[0]; k = examIdx.get(nxt); lastE = e; }
    const i2 = dayIdx[k].get(s.day[i]);
    if (i2 != null) { vb[i] = V[k][i2]; gb[i] = G[k][i2]; }
  }
  Vb.push(vb); Gb.push(gb);
});
const p2m = model(examSeries, skelExam, { V: Vb, Gq: Gb, Gt: Gb, members: memberIdxFor, years: EXAM_YEARS });
const p2 = L.evaluate(p2m.recs, { seedBase: SEED, stocks: true, series: examSeries });
const voidP2 = p2.checks.v_perStock;
log(`  DECIDING P2 (borrowed forecast): 80% held ${pct(p2.pooled[1].coverage[0])}; stocks with own 80% coverage outside 70-90: ${p2.stocksOutside} of ${p2.stocksJudged} -> ${voidP2 ? "PASSES (v): per-stock wording VOID" : "fails (v), as it must"}.`);
const seAll = model(examSeries, skelExam, { V: Vstale, Gq: Gstale, Gt: G, members: memberIdxFor, years: EXAM_YEARS });
const staleAll = L.evaluate(seAll.recs, { seedBase: SEED, stocks: true, series: examSeries });
log(`  REPORTED stale-everything: 80% held ${pct(staleAll.pooled[1].coverage[0])}, verdict ${staleAll.verdict}.`);

// ---------------- Step 5. scores ----------------
log("\nStep 5. Scores (EWMA-T, exam weeks 2004-04-12..2016-11-27).");
const ev = L.evaluate(main.recs, { seedBase: SEED, stocks: true, series: examSeries });
let verdictString;
if (voidPL) verdictString = "VOID: the check could not tell a stale forecast from a fresh one";
else if (ev.verdict === "calibrated") verdictString = preLabelPass ? "calibrated for large US stocks, but this test could not rule out ranges about 10% too narrow" : "calibrated for large US stocks";
else if (ev.verdict === "too few to tell") verdictString = "too few to tell";
else verdictString = preLabelFail ? `not shown calibrated (this test fails correctly built ranges ${Math.round(100 * (1 - power.ewma.shareCalibrated))} in 100 times)` : "not calibrated";
const pass = ev.calibrated && !voidPL;
log(`  Verdict: ${verdictString}.`);
log(`    80% held ${ev.halves.map((h) => pct(h.levels[1].coverage[0])).join(" / ")} by half (pooled ${pct(ev.pooled[1].coverage[0])}, 90% CI ${pct(ev.ci80[0])}-${pct(ev.ci80[1])}, 2 x SE ${pct(ev.twoSe80)} pts); 50% ${pct(ev.pooled[0].coverage[0])}; 95% ${pct(ev.pooled[2].coverage[0])}`);
log(`    tails pooled (below/above): 50% ${pct(ev.pooled[0].lowerMiss[0])}/${pct(ev.pooled[0].upperMiss[0])}, 80% ${pct(ev.pooled[1].lowerMiss[0])}/${pct(ev.pooled[1].upperMiss[0])}, 95% ${pct(ev.pooled[2].lowerMiss[0])}/${pct(ev.pooled[2].upperMiss[0])}; half tail t: ${ev.halves.map((h) => h.levels.map((l) => `${l.lowerMiss[5]}/${l.upperMiss[5]}`).join(" ")).join(" | ")}`);
log(`    calm/middling/wild 80%: ${ev.terciles.map((t) => `${pct(t.coverage80[0])} (t ${t.coverage80[5]})`).join(", ")}; wild 95% tails below ${pct(ev.wildTails95[0].missRate[0])} (t ${ev.wildTails95[0].missRate[5]}), above ${pct(ev.wildTails95[1].missRate[0])} (t ${ev.wildTails95[1].missRate[5]}); post-miss 80% ${pct(ev.postMiss.coverage80[0])} (t ${ev.postMiss.coverage80[5]}, ${ev.postMiss.calendarWeeks} weeks)`);
log(`    per stock (>= 100 weeks): ${ev.stocksOutside} of ${ev.stocksJudged} outside 70-90${ev.perStockOutside.length ? ` (${ev.perStockOutside.join(", ")})` : ""}`);
log(`    checks: ${Object.entries(ev.checks).filter(([, x]) => typeof x === "boolean").map(([k, x]) => `${k} ${x}`).join(", ")}`);
// reported cuts
const vq = examSeries.map((s, j) => L.rankBins(V[j], L.M, 250, [0.2, 0.4, 0.6, 0.8]));
const vQuintiles = [0, 1, 2, 3, 4].map((b) => ({ quintile: b + 1, ...L.simpleShares(main.recs, ev, (r) => vq[r.j][r.t] === b) }));
const inSeason = (key) => { const d = L.dateOf(key).slice(5); return (d >= "01-15" && d <= "02-14") || (d >= "04-15" && d <= "05-14") || (d >= "07-15" && d <= "08-14") || (d >= "10-15" && d <= "11-14"); };
const season = { rule: "target-week Monday in 15 Jan-14 Feb, 15 Apr-14 May, 15 Jul-14 Aug or 15 Oct-14 Nov = in season", inSeason: { ...L.simpleShares(main.recs, ev, (r) => inSeason(r.key)), coverage80: L.subsetStat80(main.recs, ev, (r) => inSeason(r.key), SEED + 80) }, offSeason: { ...L.simpleShares(main.recs, ev, (r) => !inSeason(r.key)), coverage80: L.subsetStat80(main.recs, ev, (r) => !inSeason(r.key), SEED + 81) } };
const crises = [["2008-09..2009-03", "2008-09", "2009-03"], ["2011-08", "2011-08", "2011-08"]].map(([id, f, t]) => ({ window: id, ...L.simpleShares(main.recs, ev, (r) => { const m = L.dateOf(r.key).slice(0, 7); return m >= f && m <= t; }) }));
const ddJ = examIdx.get("DD");
const withoutDD = L.simpleShares(main.recs, ev, (r) => r.j !== ddJ);
log(`    reporting season 80%: in ${pct(season.inSeason.held[1])} (${season.inSeason.seriesWeeks}), off ${pct(season.offSeason.held[1])} (${season.offSeason.seriesWeeks}); crises ${crises.map((c) => `${c.window} ${pct(c.held[1])}`).join(", ")}; v quintiles ${vQuintiles.map((q) => pct(q.held[1])).join("/")}`);
// comparators
const H = examSeries.map((s) => L.har(s.ret, s.dates));
const Y2 = examSeries.map((s) => L.expandingVar(s.ret));
const cmp = (VV, opt = {}) => L.evaluate(model(examSeries, skelExam, { V: VV, Gq: null, Gt: G, minZ: 1000, members: memberIdxFor, years: EXAM_YEARS, ...opt }).recs, { seedBase: SEED, stocks: true, series: examSeries });
const unrep = cmp(V), harE = cmp(H), gaussE = cmp(V, { gauss: true }), consE = cmp(Y2);
log(`    comparators 80% held: unrepaired EWMA ${pct(unrep.pooled[1].coverage[0])} (${unrep.verdict}), HAR ${pct(harE.pooled[1].coverage[0])} (${harE.verdict}), Gaussian EWMA ${pct(gaussE.pooled[1].coverage[0])}; width vs constant ${sig(ev.meanWidth80 / consE.meanWidth80, 4)}; interval score ${ev.intervalScore80} vs constant ${consE.intervalScore80}`);
// R1 block (reported)
const r1V = r1Series.map((s) => L.ewma(s.ret)), r1G = r1Series.map((s) => L.regimes(s.ret));
const r1m = model(r1Series, skelR1, { V: r1V, Gq: r1G, Gt: r1G, years: Array.from({ length: 11 }, (_, k) => 2016 + k) });
const r1 = L.evaluate(r1m.recs, { seedBase: SEED, stocks: true, series: r1Series });
log(`  R1 block (partly seen; 30 members on 2016-11-28, weeks to 2026-11-29): 80% held ${pct(r1.pooled[1].coverage[0])}, terciles ${r1.terciles.map((t) => pct(t.coverage80[0])).join("/")}, verdict under the same rule ${r1.verdict} (reported only).`);

// ---------------- Step 6. site block (FWD 30) ----------------
log("\nStep 6. What the site needs to issue a range live (the 30 FWD names only).");
const fwdSeries = FWD.map((t) => S[t]);
const fwdV = fwdSeries.map((s) => L.ewma(s.ret)), fwdG = fwdSeries.map((s) => L.regimes(s.ret));
const fwdTables = L.quantTables(fwdSeries.map((s, j) => L.zBuckets(s, fwdV[j], fwdG[j], 3)), [2026], 3, 500);
const fwdQ = fwdTables.get(2026);
const liveTable = Object.fromEntries(L.TERCILES.map((name, l) => [name, { zCount: fwdQ[l].count, q: fwdQ[l].q ? fwdQ[l].q.map((v) => sig(v, 5)) : null }]));
const showStock = pass;
const markets = fwdSeries.map((s, j) => {
  const t = s.ret.length - 1;
  const lab = fwdG[j][t];
  const q = lab >= 0 ? fwdQ[lab].q : null;
  const sd = Math.sqrt(5 * fwdV[j][t]);
  const base = s.close[t];
  const th = L.labelThresholds(s.ret);
  const ranges = q ? L.LEVELS.map((p, l) => { const lo = q[L.QIDX[l][0]] * sd, hi = q[L.QIDX[l][1]] * sd; return [p, sig(lo, 5), sig(hi, 5), sig(base * Math.exp(lo), 6), sig(base * Math.exp(hi), 6)]; }) : null;
  const row = { symbol: s.id, showRange: showStock, originDate: s.dates[t], targetWeek: L.dateOf(L.mondayOfDay(s.day[t]) + 7), rows: 5, closeAtOrigin: sig(base, 6), ewmaDailyVariance: sig(fwdV[j][t], 6), swingLog5d: sig(sd, 5), label: lab >= 0 ? L.TERCILES[lab] : null, thresholds: { trailing22MeanSqNow: sig(th.trailing22Now, 6), calmMax: sig(th.calmMax, 6), middlingMax: sig(th.middlingMax, 6), valuesCounted: th.values }, ranges };
  log(`  ${s.id.padEnd(5)} issued ${row.originDate} (${row.label}) for the week of ${row.targetWeek}: 80-in-100 ${ranges ? `${ranges[1][3]} to ${ranges[1][4]}` : "-"} (shown: ${showStock})`);
  return row;
});
const n80 = Math.round(100 * ev.pooled[1].coverage[0]);
const terc = ev.terciles.map((t) => Math.round(100 * t.coverage80[0]));
const site = {
  verdict: verdictString, showRange: showStock, perStockWordingVoid: voidP2,
  scope: { names: FWD, otherHolding: "No weekly range: tested only on large US companies." },
  heldOutOfSample: { coverage80: ev.pooled[1].coverage[0], coverage50: ev.pooled[0].coverage[0], coverage95: ev.pooled[2].coverage[0], calm80: ev.terciles[0].coverage80[0], middling80: ev.terciles[1].coverage80[0], wild80: ev.terciles[2].coverage80[0], postMiss80: ev.postMiss.coverage80[0], weeks: ev.weeks, stockWeeks: ev.seriesWeeks, years: "2004-2016" },
  quantiles: { year: 2026, zThrough: "2025-12-31", pooledOver: "the 30 FWD names, whole histories", probs: L.PROBS, byLabel: liveTable },
  wording: showStock
    ? {
        card: voidP2
          ? `Range for the week ending Fri <date>: $A to $B: a typical large-company range scaled to this stock's recent swing. Ranges like this held ${n80} in 100 for large US companies, 2004-2016. It does not know whether <company> reports results this week; report weeks usually move more. Price only: payouts not added.`
          : `Range for the week ending Fri <date>: $A to $B. Ranges like this held ${n80} in 100 for large US companies, 2004-2016. It does not know whether <company> reports results this week; report weeks usually move more. Price only: payouts not added.`,
        likelyZone: "The 50-in-100 band can sit inside it as the likely zone.",
        edges: "About 1 week in 10, the price ENDED the week below the lower edge, and about 1 in 10 above the upper edge. During the week it dips past an edge more often; that was not tested. So the edges are not buy or sell signals and not fill odds.",
        specialPayout: "A large special payout or spin-off lowers the price by its amount; such weeks were removed from the test.",
      }
    : {
        card: voidPL
          ? "No weekly range for single stocks: the check could not tell a stale forecast from a fresh one."
          : `No weekly range for single stocks: tested 80-in-100 ranges held ${n80} in 100 for large US companies (2004-2016), and ${terc.join("/")} in calm, middling and wild weeks.`,
        likelyZone: null, edges: null, specialPayout: null,
      },
  forwardLedger: { names: FWD, firstWeek: "2026-12-07", firstRead: "after the week ending 2027-12-26", guard: "if pooled 80% coverage is below 72 or above 88 at the first read, stock ranges are withdrawn with the number", weeks: [] },
  markets,
  note: "Ranges are set only at the last close of the previous week and are not rebuilt midweek. Bound = q(label at the origin) x sqrt(rows x EWMA variance at the origin), as a log move from the origin's quoted close (price only, no payouts). The label: trailing 22-day mean of squared daily log returns; calm if <= calmMax, middling if <= middlingMax, else wild (thresholds from the stock's own past values only). The live table pools the 30 FWD names with z through 2025-12-31 and is refreshed each January by the registered script.",
};

// ---------------- results ----------------
const strip = (e) => { const { _hits, ...rest } = e; return L.stripPrivate(rest); };
const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  inputHashes: Object.entries(hashes).map(([file, sha256]) => ({ file, sha256 })),
  pass,
  passMeaning: "true when the stock ranges are CALIBRATED under (i)-(vi) and the deciding P-LABEL placebo did not void them.",
  verdict: verdictString,
  calibrated: ev.calibrated,
  preLabels: { failReadsNotShownCalibrated: preLabelFail, passReadsCouldNotRuleOut10pctNarrow: preLabelPass },
  shape,
  result: { ...strip(ev), quantileTables: EXAM_YEARS.flatMap((Y) => main.tables.get(Y).map((e, l) => [Y, l, e.count, ...(e.q ? e.q.map((v) => sig(v, 4)) : [null, null, null, null, null, null])])) },
  power,
  placebos: {
    pLabel: { deciding: true, rule: "stale forecast (756 rows earlier), fresh label: must FAIL (ii)-(vi), else VOID", void: voidPL, ...L.summary(pLabel) },
    p2Borrowed: { deciding: true, rule: "each stock's v and label replaced by the next member's in alphabetical ticker order at that date (the last takes the first): must FAIL (v), else the per-stock wording is VOID", perStockWordingVoid: voidP2, ...L.summary(p2) },
    staleEverything: { deciding: false, ...L.summary(staleAll) },
  },
  mustAlsoReport: {
    reportingSeason: season,
    crises,
    vQuintiles80: vQuintiles,
    sharpness: { meanWidth80: ev.meanWidth80, meanWidth80Constant: consE.meanWidth80, widthRelativeToConstant: sig(ev.meanWidth80 / consE.meanWidth80, 4), intervalScore80: ev.intervalScore80, intervalScore80Constant: consE.intervalScore80 },
    comparators: { unrepairedEwma: L.summary(unrep), har: L.summary(harE), gaussianEwma: L.summary(gaussE), constantWidth: L.summary(consE) },
    blockR1: { label: "partly seen: the 30 members on 2016-11-28, weeks 2016-11-28..2026-11-29 (DD to 2017-08-27, RTX to 2020-03-29); quantiles pooled over these 30 names", names: R1, ...L.summary(r1) },
    blockFWD: { label: "the 30 names fixed on 2026-12-02; ISO weeks from 2026-12-07; first read after the week ending 2027-12-26", names: FWD, weeks: [] },
    missingNames: MISSING,
    removedSessions: removalList,
    eventsNotOnARow: notOnARow,
    movesOver25pctKept: bigMoves,
    shapes: shapeRows,
    ddIdentityCaveat: { note: "The levels review (research/levels-and-card-2026-12-02.md) found that Yahoo's DD line before 2017-09-01 is Dow Chemical's price, not E.I. du Pont's. This entry registered DD for the whole 2004-2016 window, so it is scored as registered; shares without DD are reported here only.", withoutDD: withoutDD },
    statements: [
      "Ranges are for the quoted price without dividends; a special dividend or spin-off lowers the price by its amount and was removed from the test.",
      "The sample is large US companies only (point-in-time Dow members, 2004-2016).",
      "The range does not know earnings dates; earnings weeks are included.",
      "A range is not a direction call or a buy signal.",
      "The edges are where the week's LAST CLOSE ended beyond them about 1 week in 10 (at 80); the price touches them during the week more often, which was not tested.",
    ],
  },
  columns: {
    stat: ["value (share held, or share missed for a tail)", "mean (value minus the stated level or tail share)", "seNeweyWest (lag 6)", "seBootstrap (26-week circular blocks, 2,000 draws)", "se (deciding: the larger)", "t", "calendar weeks"],
    tail: ["...stat columns", "observed misses", "expected misses"],
    quantileTables: ["year Y (z ending on or before 31 Dec Y-1, members on 31 Dec Y-1)", "label (0 calm, 1 middling, 2 wild)", "z count", "q2.5", "q10", "q25", "q75", "q90", "q97.5"],
    summaryPooled: ["level", "share held", "deciding SE", "ended below", "ended above"],
    perSeriesHalves: ["weeks", "80% coverage"],
    siteRange: ["level", "low (log move from the origin)", "high (log move)", "low price", "high price"],
  },
  site,
};
const bytes = L.writeTs(OUT, "backtest-stock-ranges.mjs", "StockRanges", "stockRanges", L.stripPrivate(data), `Results of register entry ${REGISTER_ID}. Stat rows are arrays (see columns). Nothing here is a direction call.`);
log(`\nTop-level pass: ${pass}. Verdict: ${verdictString}. P-LABEL void: ${voidPL}. P2 per-stock wording void: ${voidP2}.`);
log(`Wrote src/lib/stock-ranges-results.ts (${(bytes / 1024).toFixed(0)} KB).`);

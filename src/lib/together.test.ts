import assert from "node:assert/strict";
import { test } from "node:test";
import { comovementRecord } from "./comovement-record-results.ts";
import { comovementSearch } from "./comovement-search-results.ts";
import { PORTFOLIO_ASSETS } from "./portfolio.ts";
import {
  FUND_CLASS, barDate, decadesFor, estimateFor, fundCardLine, holdingRead, isStockBond, lastFullQuarter, mapHolding,
  quarterCorrs, siteRow, stressStateSentence, togetherRead, type DayBar,
} from "./together.ts";

const TODAY = "2026-12-02";
const r2 = (x: number) => x.toFixed(2).replace("-", "−");
const row = (pair: string) => comovementRecord.pairs.find((p) => p.pair === pair && p.layer === p.siteLayer)!;
const BANNED = /\bwill\b|discover|VIX|after (a )?stress|lead|lag/i;

test("the nine funds map directly to their record class, read from the record's own rows", () => {
  const want: Record<string, string> = { SPY: "USL", IWM: "USS", EFA: "DEV", EEM: "EM", VNQ: "RE", TLT: "LTSY", IEF: "ITSY", GLD: "GOLD", DBC: "COM" };
  for (const [symbol] of PORTFOLIO_ASSETS) {
    const m = mapHolding({ symbol, kind: "equity" });
    assert.equal(m.how, "fund", symbol);
    assert.equal(m.cls, want[symbol], symbol);
    assert.equal(m.note, null);
  }
  // The other fund-layer series in the record map too; VIX never does (it cannot be held).
  assert.equal(FUND_CLASS.QQQ, "TECH");
  assert.equal(FUND_CLASS.USO, "OIL");
  assert.equal(FUND_CLASS.UUP, "USD");
  assert.ok(!Object.values(FUND_CLASS).includes("VIX"));
});

test("a single stock is read as US large stocks with the plain note; a coin as Bitcoin; anything else gets no entry", () => {
  const aapl = mapHolding({ symbol: "AAPL", kind: "equity" });
  assert.equal(aapl.cls, "USL");
  assert.equal(aapl.how, "stock");
  assert.match(aapl.note!, /single stock moves more than the index/);
  const btc = mapHolding({ symbol: "BTC", kind: "crypto" });
  assert.equal(btc.cls, "BTC");
  assert.equal(btc.note, null);
  const eth = mapHolding({ symbol: "ETH", kind: "crypto" });
  assert.equal(eth.cls, "BTC");
  assert.match(eth.note!, /Bitcoin's record/);
  for (const [symbol, kind] of [["EURUSD", "fx"], ["GC=F", "futures"], ["CL=F", "futures"], ["XLK", "equity"], ["HYG", "equity"], ["TSM", "equity"], ["^GSPC", "equity"]]) {
    const m = mapHolding({ symbol, kind });
    assert.equal(m.cls, null, symbol);
    assert.equal(m.how, "none", symbol);
  }
  // A fund the hand-kept list does not know is not read as a single stock when its name says it is a fund.
  for (const name of ["Some Sector ETF", "An Index Fund", "A Gold Trust", "A Note ETN"]) {
    assert.equal(mapHolding({ symbol: "ZZZQ", kind: "equity", name }).cls, null, name);
  }
  assert.equal(mapHolding({ symbol: "ZZZQ", kind: "equity", name: "Zeta Corp" }).cls, "USL");
});

test("every stock-bond figure the panel shows has decades beside it; every calm-and-stressed line carries both labels", () => {
  const syms = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC", "QQQ", "USO", "UUP", "AAPL", "BTC"];
  const read = togetherRead(syms.map((symbol) => ({ symbol, kind: symbol === "BTC" ? "crypto" : "equity" })), TODAY)!;
  const all = [...read.pairs, ...read.holdings.map((h) => h.vsUS).filter((p) => p != null)];
  assert.ok(all.length > 0);
  for (const p of all) {
    if (isStockBond(p.pair)) assert.ok(p.decades && p.decades.rows.length, p.pair);
    assert.equal(p.stress.forbesRigobon, comovementRecord.labels.forbesRigobon);
    assert.equal(p.stress.bandWarning, "error bands too narrow");
    assert.equal(p.bands, comovementRecord.labels.bands);
  }
});

test("each pair is read from the row whose layer equals its siteLayer, in either order", () => {
  for (const r of comovementRecord.pairs.filter((p) => p.layer === p.siteLayer)) {
    const [a, b] = r.pair.split("-");
    assert.equal(siteRow(a, b), r);
    assert.equal(siteRow(b, a), r);
  }
  assert.equal(siteRow("USL", "USL"), null);
  assert.equal(siteRow("USL", "XYZ"), null);
});

test("the grid sentence carries the weekly figure, its band, its start and the last 52 weeks, with the bands label", () => {
  const read = togetherRead([{ symbol: "SPY", kind: "equity" }, { symbol: "IWM", kind: "equity" }], TODAY)!;
  const r = row("USL-USS");
  const p = read.pairs[0];
  assert.equal(p.pair, "USL-USS");
  assert.equal(
    p.sentence,
    `Weekly, these have moved together at ${r2(r.weekly.rho)} (${r2(r.weekly.lo)} to ${r2(r.weekly.hi)}) since ${r.start}; last 52 weeks (${r.last1y.from} to ${r.last1y.to}): ${r2(r.last1y.rho)}.`,
  );
  assert.equal(p.bands, comovementRecord.labels.bands);
  assert.equal(p.layerNote, r.layer === "L" ? comovementRecord.labels.layerL : null);
  assert.equal(p.decades, null, "no decades for a pair the wording does not name");
});

test("decades: the three named pairs carry their own; another stock-bond pair carries the US-stock pair's, named; others none", () => {
  for (const pair of ["USL-LTSY", "USL-ITSY", "USL-GOLD"]) {
    const d = decadesFor(row(pair))!;
    assert.equal(d.fromPair, pair);
    assert.deepEqual(d.rows.map((x) => x.rho), row(pair).byDecade!.map((x) => x.rho));
    assert.match(d.sentence, /^By decade: /);
  }
  assert.ok(isStockBond("EM-LTSY"));
  const em = decadesFor(row("EM-LTSY"))!;
  assert.equal(em.fromPair, "USL-LTSY");
  assert.match(em.sentence, /for US large stocks and long Treasuries/);
  assert.equal(decadesFor(row("DEV-EM")), null);
  assert.equal(decadesFor(row("LTSY-GOLD")), null);
  // Every stock-bond pair the panel can show has decades beside it.
  for (const r of comovementRecord.pairs.filter((p) => p.layer === p.siteLayer && isStockBond(p.pair))) assert.ok(decadesFor(r), r.pair);
});

test("the calm and stressed line always carries both required labels", () => {
  const read = togetherRead([{ symbol: "SPY", kind: "equity" }, { symbol: "TLT", kind: "equity" }, { symbol: "GLD", kind: "equity" }], TODAY)!;
  assert.equal(read.pairs.length, 3);
  for (const p of read.pairs) {
    const r = row(p.pair);
    assert.equal(p.stress.sentence, `In calm weeks ${r2(r.stress.rhoCalm)}, in stressed weeks ${r2(r.stress.rhoStressed)} (${r.stress.stressed} stressed weeks).`);
    assert.equal(p.stress.forbesRigobon, comovementRecord.labels.forbesRigobon);
    assert.equal(p.stress.bandWarning, "error bands too narrow");
  }
});

test("down-week tally only where shown, from the layer the grid shows, rounded from the share", () => {
  const h = holdingRead(mapHolding({ symbol: "TLT", kind: "equity" }), TODAY);
  const d = comovementRecord.downWeeks.F.find((x) => x.asset === "LTSY")!;
  assert.equal(h.vsUS!.layer, "F");
  assert.equal(h.downWeeks!.sentence, `In the ${d.downWeeks} weeks since ${d.firstDownWeekYear} when US stocks fell 5% or more, TLT fell in ${Math.round(d.shareFell * d.downWeeks)} of them.`);
  // US large stocks themselves, and anything unmapped, get none.
  assert.equal(holdingRead(mapHolding({ symbol: "SPY", kind: "equity" }), TODAY).downWeeks, null);
  assert.equal(holdingRead(mapHolding({ symbol: "AAPL", kind: "equity" }), TODAY).downWeeks, null);
  assert.equal(holdingRead(mapHolding({ symbol: "EURUSD", kind: "fx" }), TODAY).downWeeks, null);
  // A coin's tally is Bitcoin's, and named as Bitcoin.
  const eth = holdingRead(mapHolding({ symbol: "ETH", kind: "crypto" }), TODAY);
  const btc = comovementRecord.downWeeks.F.find((x) => x.asset === "BTC")!;
  if (btc.shown) assert.match(eth.downWeeks!.sentence, /Bitcoin fell in/);
  else assert.equal(eth.downWeeks, null);
});

test("the tally appears exactly where the record marks it shown, for every fund in the record", () => {
  for (const [symbol, cls] of Object.entries(FUND_CLASS)) {
    if (cls === "USL") continue;
    const h = holdingRead(mapHolding({ symbol, kind: "equity" }), TODAY);
    const d = comovementRecord.downWeeks[h.vsUS!.layer as "F" | "L"].find((x) => x.asset === cls);
    assert.equal(h.downWeeks != null, d?.shown === true, symbol);
  }
});

test("falls: holdable funds that are the series itself; nothing for stocks, coins, futures or the spot index", () => {
  for (const [symbol] of PORTFOLIO_ASSETS) {
    const f = comovementRecord.falls.find((x) => x.layer === "F" && x.series === symbol)!;
    const h = holdingRead(mapHolding({ symbol, kind: "equity" }), TODAY);
    assert.ok(h.falls, symbol);
    const recovered = /^\d{4}-\d{2}-\d{2}$/.test(f.recovered) ? `recovered ${f.recovered}` : f.recovered;
    assert.equal(
      h.falls!.sentence,
      `Worst fall ${Math.round(f.worstFall * 100)}% (${f.worstPeak} to ${f.worstTrough}; ${recovered}); typical within-year fall ${Math.round(f.typicalMedian * 100)}% over ${f.typicalYears} years.`,
    );
  }
  for (const [symbol, kind] of [["AAPL", "equity"], ["BTC", "crypto"], ["GC=F", "futures"], ["CL=F", "futures"], ["^SPGSCI", "equity"]]) {
    assert.equal(holdingRead(mapHolding({ symbol, kind }), TODAY).falls, null, symbol);
  }
});

test("current stress state with its date", () => {
  const s = comovementRecord.stress.current;
  assert.equal(stressStateSentence(), `Current market stress state: ${s.stressed ? "stressed" : "calm"} as of ${s.date}.`);
});

// A synthetic pair of daily series: weekday bars stamped 14:30 UTC, with a known common factor.
function synth(from: string, days: number, seed: number, mix: number): { a: DayBar[]; b: DayBar[] } {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  const a: DayBar[] = [];
  const b: DayBar[] = [];
  let pa = 100, pb = 100;
  const start = Date.parse(`${from}T14:30:00Z`);
  for (let k = 0; k < days; k++) {
    const t = start + k * 86400000;
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const common = rnd();
    pa *= Math.exp(0.01 * common + 0.01 * rnd());
    pb *= Math.exp(0.01 * mix * common + 0.01 * rnd());
    a.push({ t, c: pa });
    b.push({ t, c: pb });
  }
  return { a, b };
}

test("dates and quarters follow the registered rules", () => {
  assert.equal(barDate(Date.parse("2026-09-30T13:30:00Z")), "2026-09-30");
  assert.equal(barDate(Date.parse("2026-09-30T00:00:00Z")), "2026-09-30");
  assert.equal(lastFullQuarter("2026-12-02"), "2026Q3");
  assert.equal(lastFullQuarter("2027-01-05"), "2026Q4");
  assert.equal(lastFullQuarter("2026-03-31"), "2025Q4");
});

test("the quarterly estimate: only the 55 tested pairs; the registered formula when both series are on the page", () => {
  const tested = new Set(comovementSearch.siteInputs.k1PairLongRunZ.map((p) => p.pair));
  assert.equal(tested.size, 55);
  assert.equal(estimateFor("USL", "BTC", TODAY), null);
  assert.equal(estimateFor("USL", "TECH", TODAY), null);
  const lr = comovementSearch.siteInputs.k1PairLongRunZ.find((p) => p.pair === "USL-LTSY")!;
  const k1 = comovementSearch.candidates.find((c) => c.id === "K1")!;

  // Without the series: the long-run figure alone, saying the estimate needs both series.
  const alone = estimateFor("LTSY", "USL", TODAY)!;
  assert.equal(alone.value, null);
  assert.equal(alone.longRunShown, lr.longRunCorr);
  assert.match(alone.sentence, /needs both funds' daily prices/);
  assert.equal(alone.testedLabel, comovementSearch.siteInputs.testedLabel);
  assert.equal(alone.verdict, k1.verdict);
  assert.equal(alone.pOneSided, k1.confirm.pOneSided);
  assert.equal(alone.disclosure, comovementSearch.disclosures[0]);
  assert.match(alone.disclosure, /replication, not a discovery/);

  // With the series covering 2026Q3 and a bar after it: the formula, with no continuation (the file runs to 2026Q3).
  const { a, b } = synth("2026-06-01", 140, 7, 0.8);
  const est = estimateFor("USL", "LTSY", TODAY, a, b)!;
  const q = quarterCorrs(a, b).get("2026Q3")!;
  assert.ok(q.days >= 40);
  assert.equal(est.continuedQuarters, 0);
  assert.ok(Math.abs(est.value! - Math.tanh(0.5 * Math.atanh(q.r) + 0.5 * lr.meanZ)) < 1e-12);
  assert.doesNotMatch(est.sentence, BANNED);
  assert.doesNotMatch(est.sentence, /range|how often|held/);

  // Series that stop before the quarter ends give the long-run figure alone.
  const cut = (x: DayBar[]) => x.filter((bar) => bar.t < Date.parse("2026-09-20T00:00:00Z"));
  assert.equal(estimateFor("USL", "LTSY", TODAY, cut(a), cut(b))!.value, null);

  // A later quarter continues the mean z with the funds' own quarters.
  const later = synth("2026-06-01", 240, 11, 0.5);
  const est2 = estimateFor("USL", "LTSY", "2027-01-15", later.a, later.b)!;
  const qs = quarterCorrs(later.a, later.b);
  const z4 = Math.atanh(qs.get("2026Q4")!.r);
  const meanZ = (lr.meanZ * lr.quarters + z4) / (lr.quarters + 1);
  assert.equal(est2.continuedQuarters, 1);
  assert.ok(Math.abs(est2.value! - Math.tanh(0.5 * z4 + 0.5 * meanZ)) < 1e-12);
});

test("panel estimates use the funds' own prices only: a single stock or coin pair never gets a computed figure", () => {
  const { a, b } = synth("2026-06-01", 140, 3, 0.6);
  const two = togetherRead([{ symbol: "SPY", kind: "equity" }, { symbol: "TLT", kind: "equity" }], TODAY, { SPY: a, TLT: b })!;
  assert.notEqual(two.pairs[0].estimate!.value, null);
  const stock = togetherRead([{ symbol: "AAPL", kind: "equity" }, { symbol: "TLT", kind: "equity" }], TODAY, { AAPL: a, TLT: b })!;
  assert.equal(stock.pairs[0].estimate!.value, null);
});

test("headline: the closest and the least close pair, in plain words, from the weekly figures", () => {
  const read = togetherRead(["SPY", "IWM", "TLT", "GLD"].map((symbol) => ({ symbol, kind: "equity" })), TODAY)!;
  const sorted = [...read.pairs].sort((p, q) => q.rho - p.rho);
  const top = sorted[0];
  const bottom = sorted[sorted.length - 1];
  assert.equal(read.headline!.mostPair, top);
  assert.equal(read.headline!.leastPair, bottom);
  assert.equal(read.headline!.most, `${top.a} and ${top.b} have moved together about as closely as any pair you hold (${top.rho.toFixed(1)} on a scale where 1 is in lockstep and 0 is unrelated).`);
  assert.match(read.headline!.least!, new RegExp(`^${bottom.a} and ${bottom.b} have moved together least`));
  if (bottom.rho < 0) assert.match(read.headline!.least!, /opposite directions/);
  for (const line of [read.headline!.most, read.headline!.least!, ...read.pairs.flatMap((p) => [p.sentence, p.stress.sentence, p.decades?.sentence ?? ""])]) {
    assert.doesNotMatch(line, BANNED, line);
  }
});

test("one holding: its line against US stocks; US large stocks alone: a note and no pair; none: nothing", () => {
  const one = togetherRead([{ symbol: "GLD", kind: "equity" }], TODAY)!;
  assert.equal(one.pairs.length, 0);
  assert.equal(one.headline, null);
  assert.equal(one.single!.pair, "USL-GOLD");
  assert.ok(one.single!.decades, "stock-gold carries its decades");
  const spy = togetherRead([{ symbol: "SPY", kind: "equity" }], TODAY)!;
  assert.equal(spy.single, null);
  assert.match(spy.singleNote!, /no pair to show/);
  assert.equal(togetherRead([], TODAY), null);
});

test("same-class holdings and unknown holdings are listed, not paired", () => {
  const read = togetherRead(
    [{ symbol: "SPY", kind: "equity" }, { symbol: "AAPL", kind: "equity" }, { symbol: "EURUSD", kind: "fx" }, { symbol: "SPY", kind: "equity" }],
    TODAY,
  )!;
  assert.equal(read.pairs.length, 0);
  assert.deepEqual(read.sameClass, [{ a: "SPY", b: "AAPL", className: "US large stocks" }]);
  assert.deepEqual(read.notInRecord, ["EURUSD"]);
  assert.equal(read.headline, null);
});

test("fund-card line: record funds other than US large stocks, with decades beside stock-bond and stock-gold", () => {
  const tlt = fundCardLine("TLT", "equity")!;
  const r = row("USL-LTSY");
  assert.equal(tlt.sentence, `Weekly, TLT and US large stocks have moved together at ${r2(r.weekly.rho)} (${r2(r.weekly.lo)} to ${r2(r.weekly.hi)}) since ${r.start}; last 52 weeks (${r.last1y.from} to ${r.last1y.to}): ${r2(r.last1y.rho)}.`);
  assert.equal(tlt.bands, comovementRecord.labels.bands);
  assert.equal(tlt.decades!.fromPair, "USL-LTSY");
  assert.ok(fundCardLine("GLD", "equity")!.decades);
  assert.equal(fundCardLine("EFA", "equity")!.decades, null);
  for (const [symbol, kind] of [["SPY", "equity"], ["AAPL", "equity"], ["BTC", "crypto"], ["EURUSD", "fx"], ["GC=F", "futures"]]) {
    assert.equal(fundCardLine(symbol, kind), null, symbol);
  }
});

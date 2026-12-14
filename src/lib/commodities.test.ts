// The Commodities tab (2026-12-06): parsers against fixtures trimmed from live replies read that day, the reads
// against those parsed figures, and the loaders against a fake fetch and an in-memory kv table (PGLite).
//
//   node --experimental-strip-types --test src/lib/commodities.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import {
  COMMODITIES,
  buildCurve,
  buildSpreads,
  commodityById,
  commodityCotUrl,
  curveSymbols,
  parseCommodityCot,
  parseSpark,
  monthEnds,
  priceRows,
  seasonality,
} from "./outside/commodities.ts";
import { latestWasdeTxt, looksLikeChallenge, parseEiaLeaf, parseRealYields, parseWasde, parseWngsr, weeklyStat } from "./outside/commodity-supply.ts";
import { noSupplyNote, readLines, supplyFacts, type ReadInputs } from "./commodity-reads.ts";
import { collectCommodities, loadCommodities } from "./commodities.server.ts";
import { noteState } from "./collector-budget.ts";
import type { Close } from "./tab-extras.ts";

const F = new URL("./__fixtures__/commodities/", import.meta.url);
const text = (n: string) => readFileSync(new URL(n, F), "latin1");
const json = (n: string) => JSON.parse(readFileSync(new URL(n, F), "utf8").replace(/^﻿/, "")) as unknown;
const NOW = Date.parse("2026-12-06T15:00:00Z");
const def = (id: string) => commodityById(id)!;

// ---------------------------------------------------------------- prices, curves, seasons, spreads

test("spark: a year of daily closes per symbol, one per day, oldest first", () => {
  const m = parseSpark(json("yahoo-1y.json"));
  assert.deepEqual([...m.keys()].sort(), ["CL=F", "GC=F", "ZC=F"]);
  const cl = m.get("CL=F")!;
  assert.ok(cl.length >= 240);
  assert.equal(cl[cl.length - 1].c, 83.15);
  for (let i = 1; i < cl.length; i++) assert.ok(cl[i].t > cl[i - 1].t);
  const rows = priceRows(m);
  assert.equal(rows.length, COMMODITIES.length);
  const r = rows.find((x) => x.id === "CL")!.changes;
  assert.equal(r.price, 83.15);
  assert.ok(r.lo52! <= 83.15 && r.hi52! >= 83.15);
  assert.equal(rows.find((x) => x.id === "NG")!.changes.price, null, "a symbol not in the answer is blank, not a guess");
  assert.equal(parseSpark({ spark: { error: "x" } }).size, 0);
  assert.equal(parseSpark(null).size, 0);
});

test("curve symbols: listed months only, from this month on, none in delivery (dataaudit3 item 2)", () => {
  // December is past its first notice day (the last business day of November) on 2026-12-06, so it is not the front.
  assert.deepEqual(curveSymbols(def("CL"), NOW).map((s) => s.symbol), ["CLF27.NYM", "CLG27.NYM", "CLH27.NYM", "CLJ27.NYM", "CLK27.NYM"]);
  assert.deepEqual(curveSymbols(def("GC"), NOW).map((s) => s.symbol), ["GCG27.CMX", "GCJ27.CMX", "GCM27.CMX", "GCQ27.CMX", "GCV27.CMX"]);
  assert.deepEqual(curveSymbols(def("ZS"), NOW).map((s) => s.symbol).slice(0, 3), ["ZSF27.CBT", "ZSH27.CBT", "ZSK27.CBT"]);
  assert.equal(curveSymbols(def("KC"), NOW)[0].label, "Mar 2027");
});

test("curve: the live answer drops expired months; front against next gives the shape", () => {
  const a = parseSpark(json("yahoo-curve-1.json"));
  for (const [k, v] of parseSpark(json("yahoo-curve-2.json"))) a.set(k, v);
  const cl = buildCurve(def("CL"), a, NOW)!;
  assert.equal(cl.points[0].symbol, "CLF27.NYM", "December WTI had expired and did not answer");
  assert.equal(cl.points[0].price, 83.15);
  assert.equal(cl.points[1].price, 82.05);
  assert.equal(cl.shape, "backwardation");
  assert.ok(Math.abs(cl.frontToNext! - (82.05 / 83.15 - 1)) < 1e-4);
  const gc = buildCurve(def("GC"), a, NOW)!;
  // December gold (in delivery since late November) answered but is not the front (dataaudit3 item 2).
  assert.deepEqual(gc.points.map((p) => p.symbol), ["GCG27.CMX", "GCJ27.CMX"]);
  assert.equal(gc.shape, "contango");
  assert.equal(buildCurve(def("PA"), a, NOW), null, "one month alone is not a curve");
  // A month whose last price is a week older than the rest is left out.
  const stale = new Map<string, Close[]>([
    ["NGZ26.NYM", [{ t: NOW - 10 * 86400_000, c: 4 }]],
    ["NGF27.NYM", [{ t: NOW, c: 3.5 }]],
    ["NGG27.NYM", [{ t: NOW, c: 3.1 }]],
  ]);
  assert.equal(buildCurve(def("NG"), stale, NOW)!.points[0].symbol, "NGF27.NYM");
});

test("seasonality: calendar-month changes, the running month left out", () => {
  const daily = parseSpark(json("yahoo-10y.json")).get("CL=F")!;
  const months = monthEnds(daily);
  assert.equal(months[0].t, Date.UTC(2016, 11, 1, 12));
  assert.ok(months.length >= 120, `${months.length} month-ends, none skipped`);
  const dec = seasonality(months, 11, NOW);
  assert.equal(dec.years, 9, "Decembers 2017-2025: December 2016 has no November before it, December 2026 is still running");
  assert.ok(dec.upShare! >= 0 && dec.upShare! <= 1);
  const nov = seasonality(months, 10, NOW);
  assert.equal(nov.years, 10, "Novembers 2017-2026");
  // Synthetic: every January +10%, every other month flat; the running January (2027) is not counted.
  const bars: Close[] = [];
  let c = 100;
  for (let y = 2020; y <= 2027; y++)
    for (let mo = 0; mo < 12; mo++) {
      if (y === 2027 && mo > 0) break;
      if (mo === 0) c *= 1.1;
      bars.push({ t: Date.UTC(y, mo, 1, 5), c });
    }
  const jan = seasonality(bars, 0, Date.UTC(2027, 0, 15));
  assert.equal(jan.years, 6, "2021-2026: 2020 has no December before it, 2027 is still running");
  assert.equal(jan.avg, 0.1);
  assert.equal(jan.upShare, 1);
  assert.equal(seasonality(bars, 5, Date.UTC(2027, 0, 15)).avg, 0);
  assert.equal(seasonality([], 0, NOW).avg, null);
});

test("spreads: crack, crush and ratios by day from front months", () => {
  const day = (i: number) => Date.UTC(2025, 10, 1) + i * 86400_000;
  const series = (f: (i: number) => number) => Array.from({ length: 400 }, (_, i) => ({ t: day(i), c: f(i) }));
  const m = new Map<string, Close[]>([
    ["CL=F", series(() => 80)],
    ["RB=F", series(() => 2.5)],
    ["HO=F", series((i) => (i === 399 ? 3.0 : 2.8))],
    ["ZS=F", series(() => 1200)],
    ["ZM=F", series(() => 350)],
    ["ZL=F", series(() => 50)],
    ["GC=F", series(() => 4000)],
    ["SI=F", series(() => 50)],
    ["ZC=F", series(() => 450)],
  ]);
  const s = buildSpreads(m);
  const crack = s.find((x) => x.id === "crack")!;
  assert.equal(crack.value, 32, "((2 × 2.5 + 3.0) × 42 − 3 × 80) ÷ 3");
  assert.equal(crack.lo52, Math.round(((2 * 2.5 * 42 + 2.8 * 42 - 240) / 3) * 100) / 100);
  assert.equal(crack.place52, 1);
  assert.ok(crack.yearAgo != null);
  assert.equal(s.find((x) => x.id === "crush")!.value, 1.2, "350 × 0.022 + 50 × 0.11 − 1200 ÷ 100");
  assert.equal(s.find((x) => x.id === "goldSilver")!.value, 80);
  assert.equal(s.find((x) => x.id === "soyCorn")!.value, 2.667);
  // Days on which a leg is missing are skipped, never filled.
  const gap = new Map(m);
  gap.set("HO=F", series(() => 2.8).slice(0, 10));
  assert.equal(buildSpreads(gap).find((x) => x.id === "crack")!.date, new Date(day(9)).toISOString().slice(0, 10));
  assert.deepEqual(buildSpreads(new Map()), []);
});

// ---------------------------------------------------------------- CFTC

test("CFTC: every market's newest week, change and producers from the live reply", () => {
  const xs = parseCommodityCot(json("cftc-disagg.json"))!;
  assert.equal(xs.length, 25);
  const cl = xs.find((x) => x.code === "067651")!;
  assert.equal(cl.date, "2026-12-01");
  assert.equal(cl.mmNet, 143915 - 131953);
  assert.equal(cl.mmChange, 143915 - 131953 - (147143 - 135229));
  assert.equal(cl.prodNet, 664125 - 275439);
  assert.equal(cl.swapNet, 137577 - 582178);
  assert.equal(cl.mmNetShare, Math.round(((143915 - 131953) / 1850112) * 1000) / 1000);
  assert.equal(cl.mmPercentile, null, "two weeks are too few for a place in the range");
  assert.ok(cl.prodNet != null && cl.swapNet != null);
  // The fixture is the 2026-12-06 reply; the round-2 markets (added 2026-12-07) were checked live that day instead.
  for (const c of COMMODITIES.filter((d) => !d.added)) assert.ok(xs.some((x) => x.code === c.cftc), `${c.id} code answered`);
  // Twenty-one weeks: the newest is the highest, so it sits above every other week.
  const rows = Array.from({ length: 21 }, (_, i) => ({ report_date_as_yyyy_mm_dd: new Date(Date.UTC(2026, 6, 7) + i * 7 * 86400_000).toISOString().slice(0, 23), cftc_contract_market_code: "088691", open_interest_all: "1000", m_money_positions_long_all: String(100 + i), m_money_positions_short_all: "0" }));
  assert.equal(parseCommodityCot(rows)![0].mmPercentile, 1);
  assert.equal(parseCommodityCot([]), null);
  const url = commodityCotUrl("2023-11-25");
  assert.match(url, /72hh-3qpy\.json/);
  assert.ok(url.includes("swap__positions_short_all"));
  assert.ok(decodeURIComponent(url).includes("'058644'"), "lumber joined the tab in round 2 (2026-12-07)");
  assert.equal(decodeURIComponent(url).match(/'[0-9A-Z]{6}'/g)!.length, new Set(COMMODITIES.map((c) => c.cftc).filter(Boolean)).size, "one code per market, no repeats");
});

// ---------------------------------------------------------------- EIA, USDA, Treasury

test("EIA history page: weekly stocks against the five years before", () => {
  const pts = parseEiaLeaf(text("eia-leaf-crude.html"))!;
  assert.equal(pts[pts.length - 1].date, "2026-11-27");
  assert.equal(pts[pts.length - 1].value, 422194);
  const s = weeklyStat(pts)!;
  assert.equal(s.weekChange, 422194 - 418906);
  assert.equal(s.yearAgo, 427503, "matches the Weekly Petroleum Status Report's year-ago figure (427.503 M)");
  assert.equal(s.years5, "2021–2025");
  assert.ok(s.min5! <= s.avg5! && s.avg5! <= s.max5!);
  assert.ok(Math.abs(s.vsAvg5! - (422194 / s.avg5! - 1)) < 1e-4);
  assert.equal(s.recent.length, 26);
  const u = weeklyStat(parseEiaLeaf(text("eia-leaf-util.html")), true)!;
  assert.equal(u.value, 97.8);
  assert.equal(u.yearAgo, 94.1);
  assert.equal(u.vsAvg5, Math.round((97.8 - u.avg5!) * 100) / 100, "a percent series compares in points");
  // A January row can hold a week that ended in December of the year before.
  const html = "<tr> <td class='B6'>&nbsp;&nbsp;2026-Jan</td> <td class='B5'>12/30&nbsp;</td> <td class='B3'>1,000&nbsp;</td> <td class='B5'>01/06&nbsp;</td> <td class='B3'>1,100&nbsp;</td> </tr>";
  assert.deepEqual(parseEiaLeaf(html), [{ date: "2025-12-30", value: 1000 }, { date: "2026-01-06", value: 1100 }]);
  assert.equal(parseEiaLeaf("<html></html>"), null);
  assert.equal(weeklyStat(null), null);
});

test("EIA gas storage: Lower 48 and regions with EIA's own 5-year average", () => {
  const g = parseWngsr(readFileSync(new URL("eia-wngsr.json", F), "utf8"))!;
  assert.equal(g.week, "2026-11-27");
  assert.equal(g.released, "2026-12-03");
  assert.equal(g.total.value, 3834);
  assert.equal(g.total.avg5, 3738);
  assert.equal(g.total.netChange, -24);
  assert.equal(g.total.vsAvg5, 0.026);
  assert.equal(g.total.yearAgo, 3925);
  assert.ok(g.regions.length >= 5);
  assert.equal(g.avgYears, "2021-25");
  assert.equal(parseWngsr("not json"), null);
});

test("WASDE: newest text file and the US balance sheets", () => {
  const html = text("esmis-wasde.html");
  assert.deepEqual(latestWasdeTxt(html), { url: "https://usda.library.cornell.edu/sites/default/release-files/796142/wasde1126.txt", month: "2026-11" });
  assert.equal(latestWasdeTxt(html.split("\n").reverse().join("\n"))!.month, "2026-11", "by the file's own date, not its place on the page");
  const w = parseWasde(text("wasde-us.txt"))!;
  assert.equal(w.report, "November 2026");
  const corn = w.sheets.find((s) => s.id === "corn")!;
  assert.deepEqual(corn.cols.map((c) => c.label), ["2024/25", "2025/26 est.", "2026/27 proj. (Oct)", "2026/27 proj. (Nov)"]);
  assert.equal(corn.cols[3].endingStocks, 1758);
  assert.equal(corn.cols[3].totalUse, 16255);
  assert.equal(corn.cols[3].stocksToUse, Math.round((1758 / 16255) * 1e4) / 1e4);
  assert.equal(corn.cols[3].price, 4.6);
  assert.equal(corn.cols[3].production, 15893);
  assert.equal(w.sheets.find((s) => s.id === "wheat")!.cols[3].endingStocks, 743);
  assert.equal(w.sheets.find((s) => s.id === "soybeans")!.cols[3].endingStocks, 300);
  assert.equal(w.sheets.find((s) => s.id === "soybeans")!.cols[3].exports, 1720, "the soybean rows, not soybean oil's");
  assert.equal(w.sheets.find((s) => s.id === "cotton")!.cols[3].endingStocks, 3.7);
  assert.equal(w.sheets.find((s) => s.id === "sugar")!.cols[3].stocksToUse, 0.139, "USDA's own ratio");
  const beef = w.meats.find((m) => m.id === "beef")!;
  assert.deepEqual(beef.years.map((y) => y.label), ["2025", "2026 proj.", "2027 proj."]);
  assert.equal(beef.years[1].production, 24830);
  assert.equal(beef.years[1].priorProduction, 24870);
  assert.equal(w.meats.find((m) => m.id === "pork")!.years[0].production, 27593);
  assert.equal(parseWasde("nothing here"), null);
});

test("Treasury real yields: newest row, a month back, the year's range", () => {
  const r = parseRealYields(text("treasury-real.csv"))!;
  assert.equal(r.date, "2026-12-03");
  assert.equal(r.y10, 2.95);
  assert.equal(r.y5, 2.77);
  assert.ok(r.y10MonthAgo != null);
  assert.equal(parseRealYields("x,y\n1,2"), null);
});

test("a bot-check page is recognised; data is not", () => {
  assert.equal(looksLikeChallenge("<!DOCTYPE html><html><head><title>Just a moment...</title></head>"), true);
  assert.equal(looksLikeChallenge('<div id="cf-chl-widget"></div>'), true);
  assert.equal(looksLikeChallenge(text("treasury-real.csv")), false);
  assert.equal(looksLikeChallenge(text("eia-leaf-crude.html")), false);
});

// ---------------------------------------------------------------- reads

const blank = (): ReadInputs => ({ changes: null, curve: null, cot: null, seasons: null, petroleum: null, gas: null, sheets: null, meats: null, wasdeReport: null, realYields: null, spreads: null, drought: null, nino: null, now: NOW });

test("reads: specific figures with their dates; nothing missing turns into NaN", () => {
  const w = parseWasde(text("wasde-us.txt"))!;
  const x: ReadInputs = { ...blank(), petroleum: { crude: weeklyStat(parseEiaLeaf(text("eia-leaf-crude.html")))!, refinery: weeklyStat(parseEiaLeaf(text("eia-leaf-util.html")), true)! }, sheets: w.sheets, meats: w.meats, wasdeReport: w.report, gas: parseWngsr(readFileSync(new URL("eia-wngsr.json", F), "utf8")) };
  const cl = supplyFacts(def("CL"), x);
  assert.equal(cl[0].label, "US commercial crude stocks");
  assert.equal(cl[0].value, "422.2 M bbl");
  assert.match(cl[0].compare, /vs the 2021–2025 average/);
  assert.equal(cl[0].date, "Nov 27, 2026");
  assert.ok(cl.some((f) => f.label === "US refinery utilisation" && f.value === "97.8%"));
  const zc = supplyFacts(def("ZC"), x);
  assert.equal(zc[0].value, "1,758 million bushels");
  assert.match(zc[0].compare, /−91 from last month/);
  assert.equal(zc[1].value, "10.8%");
  const ng = supplyFacts(def("NG"), x);
  assert.equal(ng[0].value, "3,834 Bcf");
  assert.match(ng[0].compare, /\+2\.6% vs the 5-year average/);
  const le = supplyFacts(def("LE"), x);
  assert.match(le[0].label, /beef production, 2026 proj\./);
  assert.equal(supplyFacts(def("HG"), x).length, 0);
  assert.match(noSupplyNote(def("HG")), /warehouse/);
  const corn = readLines(def("ZC"), x).join(" ");
  assert.match(corn, /tighter than 2025\/26 est\. \(12\.7%\)/);
  assert.match(corn, /cut projected ending stocks from last month \(1,849 to 1,758\)/);
  for (const c of COMMODITIES) {
    for (const s of [...supplyFacts(c, blank()).flatMap((f) => [f.value, f.compare]), ...readLines(c, blank())]) assert.ok(!/NaN|undefined|null/.test(s), `${c.id}: ${s}`);
    for (const s of [...supplyFacts(c, x).flatMap((f) => [f.label, f.value, f.compare, f.date]), ...readLines(c, x)]) assert.ok(!/NaN|undefined|null/.test(s), `${c.id}: ${s}`);
  }
});

test("reads never give advice or a direction to trade", () => {
  const x: ReadInputs = { ...blank(), changes: { price: 90, lastAt: NOW, d1: 0.01, w1: 0.02, m1: 0.03, y1: 0.1, lo52: 50, hi52: 95, place52: 0.9, closes: 250 }, cot: { code: "067651", date: "2026-12-01", openInterest: 1e6, mmNet: 6338, mmNetShare: 0.006, mmChange: -6503, mmPercentile: 0.2, prodNet: 1, prodChange: 1, swapNet: 1, weeks: 157, firstDate: "2023-11-28" }, curve: { points: [], frontToNext: -0.013, frontToFar: -0.03, shape: "backwardation" } };
  const lines = readLines(def("CL"), x).join(" ");
  assert.match(lines, /top fifth of its 52-week range/);
  assert.match(lines, /net long 6,338 contracts, a net higher than 20% of the 157 weeks/);
  assert.match(lines, /backwardation/);
  assert.ok(!/\b(buy|sell|should|will rise|will fall|bullish|bearish|expect)\b/i.test(lines), lines);
});

// ---------------------------------------------------------------- loaders

const REFUSED_HOSTS = /kalshi|mesonet|gdeltproject|wikimedia|stooq|fred\.stlouisfed|sec\.gov|metaculus|reddit|binance\.com|cmegroup|betfair|realclear|cdn\.cboe|api\.bybit|theocc/i;

function routes(over: Array<[RegExp, unknown]> = []) {
  const curve = { spark: { result: [...((json("yahoo-curve-1.json") as { spark: { result: unknown[] } }).spark.result), ...((json("yahoo-curve-2.json") as { spark: { result: unknown[] } }).spark.result)] } };
  return fakeFetch([
    ...(over as Array<[RegExp, unknown]>),
    [/finance\.yahoo\.com.*range=2y/, json("yahoo-1y.json")],
    [/finance\.yahoo\.com.*range=5d/, curve],
    [/finance\.yahoo\.com.*range=10y/, json("yahoo-10y.json")],
    [/publicreporting\.cftc\.gov/, json("cftc-disagg.json")],
    [/www\.eia\.gov.*WPULEUS3/, text("eia-leaf-util.html")],
    [/www\.eia\.gov\/dnav/, text("eia-leaf-crude.html")],
    [/ir\.eia\.gov\/ngs\/wngsr\.json/, readFileSync(new URL("eia-wngsr.json", F), "utf8")],
    [/publications\/3t945q76s/, text("esmis-wasde.html")],
    [/wasde1126\.txt/, text("wasde-us.txt")],
    [/home\.treasury\.gov.*real_yield/, text("treasury-real.csv")],
    [/www\.worldbank\.org\/en\/research\/commodity-markets/, text("wb-commodity-page.html")],
    [/thedocs\.worldbank\.org.*CMO-Historical-Data-Monthly\.xlsx/, () => new Response(readFileSync(new URL("wb-pink-monthly.xlsx", F)), { status: 200 })],
    [/www\.fao\.org.*food_price_indices_data\.csv/, text("fao-ffpi.csv")],
    // USDA cash prices (mars-cash.server.ts): recorded data mart answers, trimmed (see mars-cash.test.ts)
    [/mpr\.datamart\.ams\.usda\.gov.*LM_CT150/, text("mpr-LM_CT150.xml")],
    [/mpr\.datamart\.ams\.usda\.gov.*LM_CT100/, text("mpr-LM_CT100.xml")],
    [/mpr\.datamart\.ams\.usda\.gov.*LM_HG201/, text("mpr-LM_HG201.xml")],
    [/mpr\.datamart\.ams\.usda\.gov.*LM_XB403/, text("mpr-LM_XB403.xml")],
    [/mpr\.datamart\.ams\.usda\.gov.*LM_PK602/, text("mpr-LM_PK602.xml")],
    [/mpr\.datamart\.ams\.usda\.gov\/services\/v1\.1\/reports\/2993/, text("mpr-ndpsr-2993.json")],
  ] as never);
}

test("loader: every feed read once, kept in kv, and not asked again while fresh", async () => {
  const sql = await memory();
  const f = routes();
  const v = await loadCommodities({ sql, fetch: f.fetch, now: NOW, weather: async () => null, outlooks: async () => null });
  assert.equal(v.prices.data!.rows.find((r) => r.id === "CL")!.changes.price, 83.15);
  assert.equal(v.curves.data!.CL.shape, "backwardation");
  assert.ok(v.seasons.data!.CL.length === 12);
  assert.equal(v.cot.data!.length, 25);
  assert.equal(v.petroleum.data!.crude!.value, 422194);
  assert.equal(v.petroleum.data!.refinery!.value, 97.8);
  assert.equal(v.gas.data!.total.value, 3834);
  assert.equal(v.wasde.data!.report, "November 2026");
  assert.equal(v.realYields.data!.y10, 2.95);
  assert.equal(v.cash.data!.steersWeek!.price, 218.39);
  assert.equal(f.calls.filter((c) => /mpr\.datamart/.test(c.url)).length, 6);
  for (const c of f.calls) assert.ok(!REFUSED_HOSTS.test(c.url), c.url);
  assert.equal(f.calls.filter((c) => /www\.eia\.gov/.test(c.url)).length, 5);
  const yahooUa = f.calls.filter((c) => /yahoo/.test(c.url)).map((c) => c.headers["User-Agent"]);
  assert.ok(yahooUa.every((u) => u === "Mozilla/5.0 (compatible; PulseDesk/1.0)"), "the same client the price board uses");
  const before = f.calls.length;
  await loadCommodities({ sql, fetch: f.fetch, now: NOW + 10 * 60_000, weather: async () => null, outlooks: async () => null });
  assert.equal(f.calls.length, before, "a second view inside every refresh time asks no host");
});

test("loader: a Yahoo refusal pauses the price feed and the other Yahoo feeds ask nothing that run", async () => {
  const sql = await memory();
  const f = routes([[/finance\.yahoo\.com/, status(429)]]);
  const v = await loadCommodities({ sql, fetch: f.fetch, now: NOW, weather: async () => null, outlooks: async () => null });
  assert.match(v.prices.note!, /turned a request down just now \(answer 429\)/);
  assert.ok(!f.calls.some((c) => /range=(5d|10y)/.test(c.url)), "curve and seasonality made no request");
  assert.equal(v.cot.data!.length, 25, "other hosts unaffected");
  const again = await loadCommodities({ sql, fetch: f.fetch, now: NOW + 3 * 3600_000, weather: async () => null, outlooks: async () => null });
  assert.match(again.prices.note!, /not asking it again for a day/);
});

test("loader: a bot-check page in place of data pauses that feed for a day", async () => {
  const sql = await memory();
  const f = routes([[/www\.eia\.gov/, "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body></body></html>"]]);
  const v = await loadCommodities({ sql, fetch: f.fetch, now: NOW, weather: async () => null, outlooks: async () => null });
  assert.match(v.petroleum.note!, /turned a request down/);
  assert.equal(f.calls.filter((c) => /www\.eia\.gov/.test(c.url)).length, 1, "stopped at the first page");
  const n = f.calls.length;
  await loadCommodities({ sql, fetch: f.fetch, now: NOW + 7 * 3600_000, weather: async () => null, outlooks: async () => null });
  assert.equal(f.calls.filter((c) => /www\.eia\.gov/.test(c.url)).length, 1, "not asked again within the day");
  assert.ok(f.calls.length > n, "stale feeds on other hosts were read again");
});

test("loader: a failed read keeps the last figures and says so", async () => {
  const sql = await memory();
  await loadCommodities({ sql, fetch: routes().fetch, now: NOW, weather: async () => null, outlooks: async () => null });
  const dead = fakeFetch([]);
  const v = await loadCommodities({ sql, fetch: dead.fetch, now: NOW + 13 * 3600_000, weather: async () => null, outlooks: async () => null });
  assert.equal(v.wasde.data!.report, "November 2026");
  assert.match(v.wasde.note!, /last ones read/);
});

test("collector step: a note in the run's own words, ok when every feed holds figures", async () => {
  const sql = await memory();
  const real = globalThis.fetch;
  globalThis.fetch = routes().fetch;
  try {
    const note = await collectCommodities(sql as never, { budgetMs: 20_000 });
    assert.match(note, /^commodities \d+ of 11 feeds hold figures/);
    assert.equal(noteState(note), "ok");
    assert.equal(noteState(await collectCommodities(sql as never, { budgetMs: 1000 })), "degraded");
  } finally {
    globalThis.fetch = real;
  }
});

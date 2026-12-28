// Economy, Politics, Weather and News tab upgrades (2026-12-07): the pure helpers on fixtures read live on 2026-12-06,
// and the kv-kept loaders against a fake fetch. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { buildEconCalendar, decisionLabel, econTopic, fedPath, lastPrints, moveSplit, zqSymbol, type CalendarMarket } from "./econ-calendar.ts";
import { claimsReleases, contractsFor, loadAgencySchedules, loadFedPath, upcomingMeetings } from "./econ-calendar.server.ts";
import { parseBeaDates, parseCensusCalendar } from "./outside/release-calendar.ts";
import { groupPolitics, latestPolls, parseLeads, parseSpark, raceOf } from "./politics-groups.ts";
import { loadPolls, loadPoliticsHistory } from "./politics-extra.server.ts";
import { parsePolls } from "./outside/polls-api.ts";
import { rungState } from "./weather-rungs.ts";
import { groupByTicker, moveSince, parseChartBars, quoteSymbols, HEADLINE_ONLY } from "./news-moves.ts";
import { loadNewsQuotes } from "./news-moves.server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n: string) => readFileSync(join(here, "__fixtures__/event-tabs", n), "utf8");
const fxj = (n: string): unknown => JSON.parse(fx(n));
const NOW = Date.parse("2026-12-06T18:00:00Z");

// ------------------------------------------------------------------ Economy

test("calendar: the next 14 days from the Fed table, BEA's file, Census's page and the claims rule, soonest first", () => {
  const bea = Object.fromEntries(parseBeaDates(fxj("bea-release-dates.json"))!);
  const census = [...parseCensusCalendar(fx("census-2026.html")), ...parseCensusCalendar(fx("census-next.html"))];
  const rows = buildEconCalendar({ now: NOW, fomc: upcomingMeetings(NOW, 6), bea, census, claims: claimsReleases(NOW), markets: [] });
  const names = rows.map((r) => `${r.at.slice(0, 10)} ${r.name}`);
  assert.ok(names.includes("2026-12-09 FOMC rate decision (with economic projections)"), names.join("\n"));
  // GDP and personal income come on December 23, past the 14 days.
  assert.ok(!names.some((n) => n.startsWith("2026-12-23")));
  assert.ok(names.includes("2026-12-08 U.S. International Trade in Goods and Services"));
  // The trade report is on both BEA's and Census's schedule: one line, which takes the period Census names.
  const trade = rows.filter((r) => r.name === "U.S. International Trade in Goods and Services");
  assert.equal(trade.length, 1);
  assert.equal(trade[0].period, "October 2026");
  assert.ok(rows.some((r) => r.topic === "claims" && r.basis === "rule"));
  // Regional tables are left out; nothing past 14 days or long past.
  assert.ok(!rows.some((r) => /by State|by County/.test(r.name)));
  assert.ok(rows.every((r) => Date.parse(r.at) <= NOW + 14 * 86_400_000 && Date.parse(r.at) > NOW - 3 * 3600_000));
  assert.deepEqual(rows.map((r) => r.at), [...rows.map((r) => r.at)].sort());
});

test("calendar: markets join the release of their topic within a day; a BLS market adds its own row, labelled as its close", () => {
  const m = (series: string, title: string, when: string): CalendarMarket => ({ id: `${series}-1`, series, title, when, volume: 100, readAt: "2026-12-06T17:00:00Z", pick: "x" });
  const rows = buildEconCalendar({
    now: NOW,
    fomc: upcomingMeetings(NOW, 2),
    bea: { "Gross Domestic Product": ["2026-12-18T13:30:00+00:00"], "Gross Domestic Product by State": ["2026-12-18T13:30:00+00:00"] },
    census: [],
    claims: [],
    markets: [m("KXFEDDECISION", "Fed decision in December", "2026-12-09T18:55:00Z"), m("KXGDP", "GDP Q3", "2026-12-18T13:25:00Z"), m("KXCPIYOY", "CPI year over year in November", "2026-12-10T13:25:00Z"), m("KXCPI", "CPI in November", "2026-12-10T13:25:00Z"), m("KXU3", "Unemployment in November", "2027-02-01T13:25:00Z")],
  });
  const fomc = rows.find((r) => r.topic === "fed")!;
  assert.deepEqual(fomc.markets.map((x) => x.series), ["KXFEDDECISION"]);
  assert.deepEqual(rows.filter((r) => r.topic === "gdp").map((r) => [r.name, r.markets.map((x) => x.series)]), [["Gross Domestic Product", ["KXGDP"]]]);
  const cpi = rows.filter((r) => r.topic === "cpi");
  assert.equal(cpi.length, 1, "two CPI markets closing the same day share one row");
  assert.equal(cpi[0].basis, "market");
  assert.equal(cpi[0].agency, "Bureau of Labor Statistics");
  assert.match(cpi[0].source, /refuses/);
  assert.equal(cpi[0].markets.length, 2);
  assert.ok(!rows.some((r) => r.topic === "unemployment"), "a market closing past 14 days is not listed");
});

test("econTopic and decisionLabel read titles and Kalshi's decision rows", () => {
  assert.equal(econTopic("Personal Income and Outlays"), "pce");
  assert.equal(econTopic("Gross Domestic Product by State"), "gdp");
  assert.equal(econTopic("Advance Monthly Sales for Retail and Food Services"), "retail");
  assert.equal(econTopic("New Residential Construction"), "housing");
  assert.equal(decisionLabel("Hike 25bps"), "Hike 25bps");
  assert.equal(decisionLabel("Fed maintains rate"), "Hold");
  assert.equal(decisionLabel("Cut 50bps"), "Cut 50bps");
  assert.equal(decisionLabel("Cut >25bps"), null);
  assert.equal(decisionLabel("Something else"), null);
});

const pts = (vals: number[], start = { y: 2026, m: 9 }) =>
  vals.map((value, i) => {
    const k = start.y * 12 + start.m - i;
    return { year: Math.floor(k / 12), month: k % 12, value, preliminary: i === 0 };
  });

test("last prints: payroll changes, unemployment rates and CPI from a year earlier, each with the change from the print before", () => {
  const pay = lastPrints("payrolls", pts([159_500, 159_400, 159_250, 159_300, 159_100, 159_000, 158_900, 158_850]), 6);
  assert.deepEqual(pay.map((p) => p.value), [100, 150, -50, 200, 100, 100]);
  assert.deepEqual(pay.map((p) => p.change), [-50, 200, -250, 100, 0, 50]);
  assert.equal(pay[0].month, "2026-10");
  assert.equal(pay[0].preliminary, true);
  const u = lastPrints("unemployment", pts([4.4, 4.3, 4.3, 4.2]), 6);
  assert.deepEqual(u.map((p) => [p.value, p.change]), [[4.4, 0.1], [4.3, 0], [4.3, 0.1], [4.2, null]]);
  // CPI: 20 months of an index rising 0.25% a month; a year earlier is about +3.0%.
  const idx = Array.from({ length: 20 }, (_, i) => 300 * 1.0025 ** (19 - i));
  const c = lastPrints("cpi", pts(idx), 6);
  assert.equal(c.length, 6);
  assert.ok(c.every((p) => p.value === 3), JSON.stringify(c));
  assert.equal(c[0].change, 0);
  assert.equal(c[5].change, 0);
  // Too short a history gives fewer prints, never a made-up one.
  assert.equal(lastPrints("cpi", pts(idx.slice(0, 13)), 6).length, 1);
  assert.deepEqual(lastPrints("payrolls", [], 6), []);
});

test("Fed path: the December contract with the 9th as decision day, then January and March chained", () => {
  // Live prices read 2026-12-06: Z26 95.93, F27 95.835, G27 95.69, H27 95.61, J27 95.51; EFFR 3.89.
  const prices = { "ZQZ26.CBT": 95.93, "ZQF27.CBT": 95.835, "ZQG27.CBT": 95.69, "ZQH27.CBT": 95.61, "ZQJ27.CBT": 95.51 };
  const rows = fedPath(3.89, [{ decision: "2026-12-09" }, { decision: "2027-01-27" }, { decision: "2027-03-17" }], prices);
  assert.equal(rows.length, 3);
  // (4.07 x 31 - 3.89 x 9) / 22 = 4.1436
  assert.equal(rows[0].post, 4.144);
  assert.equal(rows[0].moveBp, 25);
  assert.equal(rows[0].method, "formula");
  // January 27 leaves 4 days: February's contract is the rate after it.
  assert.equal(rows[1].contract, "ZQG27.CBT");
  assert.equal(rows[1].method, "next-month");
  assert.equal(rows[1].post, 4.31);
  assert.equal(rows[2].pre, 4.31);
  assert.equal(rows[2].fromTodayBp, Math.round((rows[2].post - 3.89) * 100));
  // The chain stops at the first meeting with no contract.
  assert.equal(fedPath(3.89, [{ decision: "2026-12-09" }, { decision: "2027-06-09" }], prices).length, 1);
  assert.deepEqual(fedPath(NaN, [{ decision: "2026-12-09" }], prices), []);
  assert.equal(zqSymbol(2027, 0), "ZQF27.CBT");
  assert.deepEqual(contractsFor([{ decision: "2026-12-09" }]), ["ZQZ26.CBT", "ZQF27.CBT"]);
});

test("moveSplit: quarter-point steps, nothing beyond 50", () => {
  assert.deepEqual(moveSplit(10).map((x) => [x.label, Math.round(x.p * 100)]), [["Hold", 60], ["Hike 25bps", 40]]);
  assert.deepEqual(moveSplit(-35).map((x) => [x.label, Math.round(x.p * 100)]), [["Cut 25bps", 60], ["Cut 50bps", 40]]);
  assert.deepEqual(moveSplit(80), []);
});

test("agency schedules feed: two Census requests and none to BEA, kept in kv; a refusal pauses it with no further request", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/listview-2026/, fx("census-2026.html")], [/listview\.html/, fx("census-next.html")]]);
  const v = await loadAgencySchedules({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 2);
  assert.equal(v.data!.bea, null, "BEA's dates are laid beside it from FRED's kept copy (src21)");
  assert.ok(v.data!.census.some((r) => r.period === "October 2026"));
  const again = await loadAgencySchedules({ sql, fetch: ff.fetch, now: NOW + 3600_000 });
  assert.equal(ff.calls.length, 2, "a fresh kept copy asks nobody");
  assert.equal(again.readAt, new Date(NOW).toISOString());
  const sql2 = await memory();
  const refuse = fakeFetch([[/./, status(403)]]);
  const r = await loadAgencySchedules({ sql: sql2, fetch: refuse.fetch, now: NOW });
  assert.equal(r.data, null);
  const n = refuse.calls.length;
  await loadAgencySchedules({ sql: sql2, fetch: refuse.fetch, now: NOW + 60_000 });
  assert.equal(refuse.calls.length, n, "paused for the day");
});

test("Fed path feed: EFFR then one Yahoo contract at a time; no rate, no path", async () => {
  const sql = await memory();
  const yahoo = (price: number) => ({ chart: { result: [{ meta: { regularMarketPrice: price, regularMarketTime: 1796421599 } }] } });
  const ff = fakeFetch([
    [/newyorkfed/, { refRates: [{ effectiveDate: "2026-12-03", percentRate: 3.89, targetRateFrom: 3.75, targetRateTo: 4 }] }],
    [/ZQZ26/, yahoo(95.93)], [/ZQF27/, yahoo(95.835)], [/ZQG27/, yahoo(95.69)], [/ZQH27/, yahoo(95.61)], [/ZQJ27/, yahoo(95.51)],
  ]);
  const v = await loadFedPath({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.data!.effr, 3.89);
  assert.equal(v.data!.upper, 4);
  assert.equal(v.data!.rows[0].decision, "2026-12-09");
  assert.ok(ff.calls.length <= 7);
  const sql2 = await memory();
  const none = await loadFedPath({ sql: sql2, fetch: fakeFetch([[/yahoo/, yahoo(95.9)]]).fetch, now: NOW });
  assert.equal(none.data, null);
});

// ------------------------------------------------------------------ Politics

test("raceOf sorts titles into races and topics", () => {
  assert.equal(raceOf("Presidential Election Winner 2028"), "president-2028");
  assert.equal(raceOf("Democratic Presidential Nominee 2028"), "president-2028");
  assert.equal(raceOf("Texas Senate race winner"), "senate");
  assert.equal(raceOf("Which party will win the House?"), "house");
  assert.equal(raceOf("Winner of NY-12 primary"), "house");
  assert.equal(raceOf("Clarity Act (H.R.3633) signed into law in 2026?"), "congress-laws");
  assert.equal(raceOf("Prime Minister of Israel after the next election?"), "world");
  assert.equal(raceOf("NYC mayoral race"), "local");
  assert.equal(raceOf("Who will be the next mayor of Chicago?"), "local");
  assert.equal(raceOf("Elon Musk # tweets December 1 - December 8, 2026?"), "other");
});

test("groupPolitics: fixed group order, busiest first, the widest venue gap from each side", () => {
  const k = { venue: "Kalshi" as const, id: "K1", title: "Presidential Election Winner 2028", volume: 10, closes: null, outcomes: [{ name: "A", p: 0.3 }] };
  const p = { venue: "Polymarket" as const, id: "p-slug", title: "Presidential Election Winner 2028", volume: 50, closes: "2028-11-08T04:59:00Z", outcomes: [{ name: "A", p: 0.25 }] };
  const w = { venue: "Polymarket" as const, id: "w", title: "Will China invade Taiwan by end of 2026?", volume: 5, closes: null, outcomes: [{ name: "Yes", p: 0.05 }] };
  const g = groupPolitics([w, k, p], [{ kalshi: { id: "K1" }, poly: { id: "p-slug" }, shared: [{ name: "A", kalshi: 0.3, poly: 0.25, gap: 0.05 }, { name: "B", kalshi: 0.1, poly: 0.2, gap: -0.1 }] }]);
  assert.deepEqual(g.map((x) => x.group), ["president-2028", "world"]);
  assert.deepEqual(g[0].fields.map((f) => f.id), ["p-slug", "K1"]);
  assert.deepEqual(g[0].fields[1].gap, { name: "B", pts: -10, other: "Polymarket" });
  assert.deepEqual(g[0].fields[0].gap, { name: "B", pts: 10, other: "Kalshi" });
  assert.equal(g[1].fields[0].gap, null);
});

test("Polymarket leads and history: the leading open name per event and a 30-day spark", () => {
  const leads = parseLeads(fxj("gamma-politics.json"));
  assert.ok(leads.length >= 2);
  for (const l of leads) {
    assert.match(l.token, /^\d{6,}$/);
    assert.ok(l.price == null || (l.price >= 0 && l.price <= 1));
  }
  const s = parseSpark(fxj("pm-history.json"), 40)!;
  assert.ok(s.points.length > 1 && s.points.length <= 41);
  assert.ok(s.low! <= s.last! && s.high! >= s.last!);
  assert.ok(Date.parse(s.from!) < Date.parse(s.to!));
  assert.equal(parseSpark({ history: [] }), null);
  assert.equal(parseSpark(null), null);
  assert.deepEqual(parseLeads({}), []);
});

test("polls: newest per pollster in 30 days, partisan left out; the loader reads two poll types", async () => {
  const polls = parsePolls(fxj("votehub-approval.json"));
  const latest = latestPolls(polls, NOW, 30, 8);
  assert.ok(latest.length >= 1);
  assert.ok(latest.every((p) => p.end >= "2026-11-06"));
  assert.equal(new Set(latest.map((p) => p.pollster)).size, latest.length);
  assert.deepEqual(latestPolls([{ ...latest[0], partisan: true }], NOW), []);
  const sql = await memory();
  const ff = fakeFetch([[/poll_type=approval/, fx("votehub-approval.json")], [/generic-ballot/, []]]);
  const v = await loadPolls({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 2);
  assert.ok(v.data!.polls.length >= 1);
});

test("politics history feed: one events read, one history per lead", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/gamma-api/, fx("gamma-politics.json")], [/prices-history/, fx("pm-history.json")]]);
  const v = await loadPoliticsHistory({ sql, fetch: ff.fetch, now: NOW });
  const leads = parseLeads(fxj("gamma-politics.json"));
  assert.equal(ff.calls.length, 1 + leads.length);
  assert.ok(v.data!.every((r) => r.spark && r.spark.points.length > 1));
});

// ------------------------------------------------------------------ Weather

test("rungState: a daily high rules out ranges below what is already recorded, with a one-degree margin", () => {
  const between = { type: "between", floor: 72, cap: 73 };
  assert.equal(rungState(between, "high", 75.3), "out");
  assert.equal(rungState(between, "high", 74.0), "open", "74 so far: the official figure could still be 73");
  assert.equal(rungState(between, "high", 70), "open");
  assert.equal(rungState({ type: "less", floor: null, cap: 70 }, "high", 71), "out");
  assert.equal(rungState({ type: "less", floor: null, cap: 70 }, "high", 70.5), "open");
  assert.equal(rungState({ type: "greater", floor: 75, cap: null }, "high", 77.1), "reached");
  assert.equal(rungState({ type: "greater", floor: 75, cap: null }, "high", 76), "open");
  // Daily low.
  assert.equal(rungState({ type: "greater", floor: 45, cap: null }, "low", 44), "out");
  assert.equal(rungState({ type: "between", floor: 40, cap: 41 }, "low", 37.5), "out");
  assert.equal(rungState({ type: "between", floor: 40, cap: 41 }, "low", 38.2), "open");
  assert.equal(rungState({ type: "less", floor: null, cap: 40 }, "low", 37.9), "reached");
  assert.equal(rungState(null, "high", 70), "unknown");
  assert.equal(rungState(between, "high", null), "unknown");
  assert.equal(rungState({ type: "odd", floor: 1, cap: 2 }, "high", 70), "unknown");
});

// ------------------------------------------------------------------ News

const item = (title: string, symbols: string[], date: string | null, url = title) => ({ title, url: `https://x.test/${encodeURIComponent(url)}`, outlet: "O", via: "V", date, symbols, topic: "other" as const });

test("groupByTicker: companies by symbol, markets by words, the rest left out; biggest group first", () => {
  const g = groupByTicker([item("Apple (AAPL) beats", ["AAPL"], null), item("Apple and Nvidia rally", ["AAPL", "NVDA"], null), item("Gold hits a record", [], null), item("Oil prices slide as OPEC meets", [], null), item("A cat show", [], null)]);
  assert.deepEqual(g.map((x) => [x.key, x.items.length]), [["AAPL", 2], ["CL=F", 1], ["GC=F", 1], ["NVDA", 1]]);
  assert.equal(g.find((x) => x.key === "GC=F")!.kind, "market");
  assert.deepEqual(quoteSymbols(g, 2), ["AAPL", "CL=F"]);
  assert.match(HEADLINE_ONLY, /not checked/);
});

test("moveSince: from the bar at or before publication to the latest; none before the bars or with no bar after", () => {
  const bars = parseChartBars(fxj("yahoo-gc-15m.json"));
  assert.ok(bars.length >= 10);
  const mid = new Date((bars[3].t + 60) * 1000).toISOString();
  const m = moveSince(bars, mid)!;
  assert.equal(m.from, bars[3].c);
  assert.equal(m.last, bars[bars.length - 1].c);
  assert.equal(m.pct, Math.round((bars[bars.length - 1].c / bars[3].c - 1) * 10000) / 100);
  assert.equal(moveSince(bars, new Date((bars[0].t - 3600) * 1000).toISOString()), null);
  assert.equal(moveSince(bars, new Date((bars[bars.length - 1].t + 60) * 1000).toISOString()), null);
  assert.equal(moveSince(bars, null), null);
  assert.deepEqual(parseChartBars({ chart: { result: [{ timestamp: [1, 2], indicators: { quote: [{ close: [null, 5] }] } }] } }), [{ t: 2, c: 5 }]);
});

test("news quotes feed: at most ten symbols, odd symbols dropped; none asked, no request", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/finance\/chart/, fx("yahoo-gc-15m.json")]]);
  const syms = ["GC=F", "aapl", "bad sym!", ...Array.from({ length: 12 }, (_, i) => `S${i}`)];
  const v = await loadNewsQuotes(syms, { sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 10);
  assert.ok(v.data!.bars["GC=F"].length >= 10);
  assert.ok(v.data!.bars.AAPL);
  const off = await loadNewsQuotes([], { sql: await memory(), fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 10);
  assert.ok(off.off);
});

test("dataaudit2 W1: an inactive placeholder market is never an event's leading name", () => {
  const ev = [{ slug: "republican-presidential-nominee-2028", title: "Republican Presidential Nominee 2028", markets: [
    { groupItemTitle: "J.D. Vance", outcomePrices: '["0.3415","0.6585"]', clobTokenIds: '["1234567"]', closed: false, active: true },
    { groupItemTitle: "Robert F. Kennedy Jr.", outcomePrices: '["0.49","0.51"]', clobTokenIds: '["7654321"]', closed: false, active: false },
  ] }];
  const leads = parseLeads(ev);
  assert.equal(leads[0]?.name, "J.D. Vance");
});

// Free-data sweep 2 (2026-12-06): parsers against fixtures trimmed from real replies (one live request per file,
// 2026-12-05), loaders against a fake fetch and an in-memory kv table.
//
//   node --experimental-strip-types --test src/lib/free-sweep-2.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import {
  loadCryptoSweep2,
  loadEconomySweep2,
  loadFuturesSweep2,
  loadLiveSweep2,
  loadMacroSweep2,
  loadNflSweep2,
  loadPoliticsSweep2,
  loadStocksSweep2,
  loadTodaySweep2,
  loadTrialsSweep2,
  loadWeatherSweep2,
} from "./free-sweep-2.server.ts";
import { avgRatesUrl, interestExpenseUrl, parseInterestCost, parseUmich } from "./outside/macro-sweep2.ts";
import { parseSnow, parseTele, teleWords } from "./outside/weather-sweep2.ts";
import { TFF_MARKETS, parseTff, tffUrl } from "./outside/futures-sweep2.ts";
import { deribitExpiry, parseBasis, parseChains, parseDexs, parseLiquidations, parseStables } from "./outside/crypto-sweep2.ts";
import { floorWeeks, houseFloorUrl, parseHouseFloor } from "./outside/politics-sweep2.ts";
import { parseFpi } from "./outside/nfl-sweep2.ts";
import { awardsBody, parseAwards, parseTrials, trialsUrl } from "./outside/stocks-sweep2.ts";

const NOW = Date.parse("2026-12-05T21:10:00Z"); // a Saturday

// ---------------------------------------------------------------- Economy and Macro

test("UMich: sentiment and both inflation expectations joined by month; year-ago and 12-month range", () => {
  const u = parseUmich(fixtureText("sweep2-umich-ics.csv"), fixtureText("sweep2-umich-px.csv"))!;
  assert.deepEqual(u.latest, { month: "2026-11", sentiment: 51.5, infl1y: 3.7, infl5y: 3.3 });
  assert.equal(u.prev!.month, "2026-10");
  assert.equal(u.yearAgo!.month, "2025-11");
  assert.ok(u.low12! <= 51.5 && u.high12! >= 51.5);
  assert.equal(u.months.length, 13);
  // Without the expectations file the sentiment still shows.
  assert.equal(parseUmich(fixtureText("sweep2-umich-ics.csv"), null)!.latest.infl1y, null);
  assert.equal(parseUmich("Month,YYYY,ICS_ALL\n", null), null);
  assert.equal(parseUmich(null, null), null);
});

test("Treasury interest cost: lines summed per month, year-ago month, 12 months, average rates by type", () => {
  const c = parseInterestCost(fixture("sweep2-fd-interest.json"), fixture("sweep2-fd-avgrates.json"))!;
  assert.equal(c.date, "2026-11-30");
  assert.ok(Math.abs(c.month - 103_785_949_153.68) < 1);
  assert.ok(c.yearAgoMonth! > 8e10 && c.yearAgoMonth! < 9e10);
  assert.ok(c.trailing12! > 1e12 && c.trailing12! < 1.3e12);
  assert.ok(c.fytd! > c.month && c.fytdYearAgo! > 0);
  assert.equal(c.avgRate!.date, "2026-11-30");
  assert.equal(c.avgRate!.total, 3.625);
  assert.ok(c.avgRate!.yearAgo != null);
  assert.ok(c.avgRate!.byType.some((x) => x.name === "Treasury Bills" && x.rate === 4.101));
  assert.ok(!c.avgRate!.byType.some((x) => x.name === "Total Marketable"));
  assert.equal(parseInterestCost({ data: [] }, null), null);
  assert.match(interestExpenseUrl("2025-11-01"), /record_date:gte:2025-11-01,expense_catg_desc:eq:INTEREST%20EXPENSE%20ON%20PUBLIC%20ISSUES/);
  assert.ok(!avgRatesUrl("2025-11-01").includes(" "));
});

// ---------------------------------------------------------------- Weather

test("AO/NAO: analysed series and the newest 15-day GFS forecast", () => {
  const ao = parseTele(fixtureText("sweep2-ao-gfs.csv"), "ao", "Arctic Oscillation")!;
  assert.equal(ao.latest.date, "2026-12-05");
  assert.ok(Math.abs(ao.latest.value - 0.33298356630711407) < 1e-12);
  assert.equal(ao.forecast.length, 15);
  assert.equal(ao.forecast[0].date, "2026-12-06");
  assert.equal(ao.forecast[14].date, "2026-12-20");
  assert.ok(ao.day7 != null && ao.day14 != null && ao.mean7 != null && ao.mean30 != null);
  const nao = parseTele(fixtureText("sweep2-nao-gfs.csv"), "nao", "North Atlantic Oscillation")!;
  assert.equal(nao.forecast.length, 15);
  assert.equal(parseTele("lead,time\n0,2026-01-01", "ao", "x"), null);
  assert.equal(teleWords(-2), "strongly negative");
  assert.equal(teleWords(0.2), "near neutral");
  assert.equal(teleWords(null), "–");
});

test("NOHRSC snow: cover, last month, depth and water content, and the analysis date", () => {
  assert.deepEqual(parseSnow(fixtureText("sweep2-nohrsc.html")), { date: "2026-12-05", coverPct: 14.1, lastMonthPct: 4.3, depthIn: 0.9, sweIn: 0.2 });
  assert.equal(parseSnow("<html>no table</html>"), null);
});

// ---------------------------------------------------------------- Futures (TFF)

test("CFTC TFF: newest week per market, week change, and place in the year's range", () => {
  const v = parseTff(fixture("sweep2-tff.json"))!;
  assert.equal(v.date, "2026-12-01");
  assert.equal(v.rows.length, TFF_MARKETS.length);
  const es = v.rows.find((r) => r.code === "13874A")!;
  assert.ok(es.levInRange != null && es.levInRange >= 0 && es.levInRange <= 1);
  assert.ok(es.levChange != null && es.assetMgrChange != null);
  const bond = v.rows.find((r) => r.code === "020601")!;
  assert.equal(bond.levNet, 258632 - 361193);
  assert.equal(bond.assetMgrNet, 1070872 - 742732);
  assert.equal(bond.levInRange, null, "two weeks are not a year's range");
  assert.equal(parseTff([]), null);
  const url = tffUrl("2025-12-01");
  assert.match(url, /gpe5-46if\.json\?/);
  for (const m of TFF_MARKETS) assert.ok(decodeURIComponent(url).includes(`'${m.code}'`), m.code);
});

test("Deribit basis: dated futures against the index, annualised from a week out", () => {
  assert.equal(deribitExpiry("BTC-29JAN27"), Date.UTC(2027, 0, 29, 8));
  assert.equal(deribitExpiry("BTC-PERPETUAL"), null);
  const b = parseBasis(fixture("sweep2-deribit-futures.json"), "BTC", NOW)!;
  assert.equal(b.index, 44140.32);
  assert.ok(b.perpPremium != null && Math.abs(b.perpPremium) < 1);
  assert.equal(b.curve.length, 12);
  assert.equal(b.curve[0].name, "BTC-6DEC26");
  assert.equal(b.curve[0].annualised, null);
  const mar = b.curve.find((c) => c.name === "BTC-26MAR27")!;
  assert.ok(mar.annualised != null && Math.abs(mar.basis - (44229.8 / 44140.32 - 1) * 100) < 0.01);
  assert.equal(parseBasis({ result: [] }, "BTC", NOW), null);
});

// ---------------------------------------------------------------- Crypto and Live

test("DefiLlama: stablecoin supply and changes; chains; DEX volume", () => {
  const s = parseStables(fixture("sweep2-llama-stables.json"))!;
  assert.ok(s.total > 2e11);
  assert.equal(s.top[0].symbol, "USDT");
  assert.ok(s.top.length <= 6 && s.change7d != null);
  const c = parseChains(fixture("sweep2-llama-chains.json"))!;
  assert.equal(c.top[0].name, "Ethereum");
  assert.ok(!c.top.some((x) => x.name === "Zero"));
  const d = parseDexs(fixture("sweep2-llama-dexs.json"))!;
  assert.ok(d.total24h > 1e10);
  assert.equal(d.change1d, 1.93);
  assert.ok(d.top.length === 5 && d.top[0].volume24h >= d.top[1].volume24h);
  // dataaudit M30: Kalshi (DefiLlama category "Prediction Market") is not a decentralised exchange of coins.
  assert.ok(!d.top.some((x) => x.name === "Kalshi"));
  assert.deepEqual(d.prediction?.names, ["Kalshi"]);
  assert.ok(d.prediction!.volume24h > 0);
  assert.equal(parseStables({}), null);
  assert.equal(parseDexs({ total24h: 0 }), null);
});

test("OKX liquidations: longs against shorts in dollars with the contract size", () => {
  const l = parseLiquidations(fixture("sweep2-okx-liq.json"), "BTC", 0.01)!;
  assert.equal(l.count, 100);
  assert.equal(l.minutes, 26);
  assert.ok(l.longUsd > 0 && l.shortUsd > 0);
  // 1050.68 long contracts × 0.01 BTC at about $44,100.
  assert.ok(Math.abs(l.longUsd - 1050.68 * 0.01 * 44100) < 6000);
  assert.ok(l.largest!.usd > 0);
  assert.equal(parseLiquidations({ code: "51001", data: [] }, "BTC", 0.01), null);
});

// ---------------------------------------------------------------- Politics, NFL, Stocks

test("House floor: week, groups, bills; removed items left out; weekend asks the coming Monday first", () => {
  const f = parseHouseFloor(fixtureText("sweep2-house-floor.xml"))!;
  assert.equal(f.week, "2026-12-07");
  assert.ok(f.count > 10 && f.groups.length >= 1);
  assert.equal(f.groups[0].items[0].bill, "H.R. 3334");
  assert.ok(f.groups.flatMap((g) => g.items).every((i) => !/&amp;|&quot;/.test(i.title)));
  assert.equal(parseHouseFloor("<floorschedule><category type='x'></category></floorschedule>"), null);
  assert.deepEqual(floorWeeks(NOW), ["2026-12-07", "2026-11-30"]);
  assert.deepEqual(floorWeeks(Date.parse("2026-12-09T12:00:00Z")), ["2026-12-07"]);
  assert.equal(houseFloorUrl("2026-12-07"), "https://docs.house.gov/floor/Download.aspx?file=/billsthisweek/20261207/20261207.xml");
});

test("ESPN FPI: values read by column name; 32 teams, best first", () => {
  const v = parseFpi(fixture("sweep2-espn-fpi.json"))!;
  assert.equal(v.teams.length, 32);
  assert.equal(v.season, 2026);
  const buf = v.teams.find((t) => t.abbr === "BUF")!;
  assert.equal(buf.fpi, 5.892);
  assert.equal(buf.w, 10);
  assert.equal(buf.playoffs, 100);
  assert.equal(buf.superBowl, 34.6);
  assert.equal(buf.champion, 16.8);
  assert.ok(v.teams[0].fpi! >= v.teams[31].fpi!);
  assert.equal(parseFpi({ categories: [], teams: [] }), null);
});

test("ClinicalTrials.gov: soonest first, sponsor and date; the URL keeps %20 and the 30-day range", () => {
  const t = parseTrials(fixture("sweep2-ctgov.json"))!;
  assert.equal(t.total, 111);
  assert.equal(t.rows.length, 15);
  assert.equal(t.rows[0].date, "2026-12-07");
  assert.ok(t.rows.every((r, i) => i === 0 || r.date >= t.rows[i - 1].date));
  assert.ok(t.rows.every((r) => /^NCT\d+$/.test(r.nct)));
  const url = trialsUrl("2026-12-05", "2027-01-04");
  assert.ok(!url.includes("+") && url.includes("%20AND%20") && url.includes("RANGE%5B2026-12-05,2027-01-04%5D"));
  assert.equal(parseTrials({}), null);
});

test("USAspending: new contracts largest first with an award link", () => {
  const a = parseAwards(fixture("sweep2-usaspending.json"))!;
  assert.equal(a.length, 15);
  assert.equal(a[0].recipient, "HENSEL PHELPS CONSTRUCTION CO");
  assert.ok(a[0].amount > a[1].amount);
  assert.match(a[0].link!, /^https:\/\/www\.usaspending\.gov\/award\/CONT_AWD_/);
  const body = JSON.parse(awardsBody("2026-11-25", "2026-12-05"));
  assert.equal(body.filters.time_period[0].date_type, "new_awards_only");
  assert.equal(parseAwards({ detail: "error" }), null);
});

// ---------------------------------------------------------------- Loaders

const routes = () =>
  fakeFetch([
    [/tbmics\.csv/, fixtureText("sweep2-umich-ics.csv")],
    [/tbmpx1px5\.csv/, fixtureText("sweep2-umich-px.csv")],
    [/interest_expense/, fixture("sweep2-fd-interest.json")],
    [/avg_interest_rates/, fixture("sweep2-fd-avgrates.json")],
    [/norm\.daily\.ao\./, fixtureText("sweep2-ao-gfs.csv")],
    [/norm\.daily\.nao\./, fixtureText("sweep2-nao-gfs.csv")],
    [/nohrsc/, fixtureText("sweep2-nohrsc.html")],
    [/gpe5-46if/, fixture("sweep2-tff.json")],
    [/deribit.*currency=BTC/, fixture("sweep2-deribit-futures.json")],
    [/stablecoins\.llama\.fi/, fixture("sweep2-llama-stables.json")],
    [/api\.llama\.fi\/v2\/chains/, fixture("sweep2-llama-chains.json")],
    [/api\.llama\.fi\/overview\/dexs/, fixture("sweep2-llama-dexs.json")],
    [/liquidation-orders.*BTC-USDT/, fixture("sweep2-okx-liq.json")],
    [/billsthisweek\/20261207/, fixtureText("sweep2-house-floor.xml")],
    [/powerindex/, fixture("sweep2-espn-fpi.json")],
    [/clinicaltrials\.gov/, fixture("sweep2-ctgov.json")],
    [/usaspending/, fixture("sweep2-usaspending.json")],
  ]);

test("every loader reads its fixture, keeps it in kv, and asks again only when stale", async () => {
  const sql = await memory();
  const ff = routes();
  const deps = { sql, fetch: ff.fetch, now: NOW };
  const [e, m, w, f, c, l, p, n, t, s] = await Promise.all([
    loadEconomySweep2(deps), loadMacroSweep2(deps), loadWeatherSweep2(deps), loadFuturesSweep2(deps), loadCryptoSweep2(deps),
    loadLiveSweep2(deps), loadPoliticsSweep2(deps), loadNflSweep2(deps), loadTrialsSweep2(deps), loadStocksSweep2(deps),
  ]);
  assert.equal(e.umich.data!.latest.sentiment, 51.5);
  assert.equal(m.interest.data!.avgRate!.total, 3.625);
  assert.equal(w.tele.data!.length, 2);
  assert.equal(w.snow.data!.coverPct, 14.1);
  assert.equal(f.tff.data!.rows.length, TFF_MARKETS.length);
  assert.deepEqual(f.basis.data!.map((b) => b.coin), ["BTC"], "ETH answered 404 and is left out");
  assert.ok(c.stables.data!.total > 0 && c.defi.data!.chains && c.defi.data!.dexs);
  assert.deepEqual(l.liquidations.data!.map((x) => x.coin), ["BTC"]);
  assert.equal(p.floor.data!.week, "2026-12-07");
  assert.equal(ff.calls.filter((x) => /billsthisweek/.test(x.url)).length, 1, "the coming week answered, so the past week was not asked");
  // ESPN refuses this site (feeds round 2, 2026-12-08): FPI is not read and says why.
  assert.equal(n.fpi.data, null);
  assert.match(n.fpi.note!, /ESPN refuses this site/);
  assert.equal(ff.calls.filter((x) => /espn/.test(x.url)).length, 0);
  assert.equal(t.trials.data!.rows.length, 15);
  assert.equal(s.awards.data![0].recipient, "HENSEL PHELPS CONSTRUCTION CO");
  const usa = ff.calls.find((x) => /usaspending/.test(x.url))!;
  assert.equal(usa.method, "POST");
  assert.equal(JSON.parse(usa.body!).filters.time_period[0].start_date, "2026-11-25");
  for (const call of ff.calls) assert.equal(call.headers["User-Agent"], "PulseDesk/1.0 (personal research)");

  // Fresh: Today reads the same kv rows and asks nothing.
  const before = ff.calls.length;
  const today = await loadTodaySweep2({ sql, fetch: ff.fetch, now: NOW + 60_000 });
  assert.equal(ff.calls.length, before);
  assert.equal(today.ao!.key, "ao");
  assert.equal(today.umich!.latest.month, "2026-11");
  assert.ok(today.stables && today.snow && today.interest);
});

test("a refusal pauses the host for a day and keeps the last figures", async () => {
  const sql = await memory();
  const ok = routes();
  await loadTrialsSweep2({ sql, fetch: ok.fetch, now: NOW });
  const refused = fakeFetch([[/clinicaltrials\.gov/, status(429)]]);
  const later = NOW + 30 * 3600_000;
  const v = await loadTrialsSweep2({ sql, fetch: refused.fetch, now: later });
  assert.equal(v.trials.data!.rows.length, 15);
  assert.match(v.trials.note!, /turned a request down.*429/);
  const again = await loadTrialsSweep2({ sql, fetch: refused.fetch, now: later + 3600_000 });
  assert.equal(refused.calls.length, 1, "not asked again inside the day");
  assert.match(again.trials.note!, /not asking it again for a day/);
});

test("a failed read with nothing kept says so and never throws", async () => {
  const sql = await memory();
  const none = fakeFetch([]);
  const c = await loadCryptoSweep2({ sql, fetch: none.fetch, now: NOW });
  assert.equal(c.stables.data, null);
  assert.match(c.stables.note!, /could not be read/);
  const p = await loadPoliticsSweep2({ sql, fetch: none.fetch, now: NOW });
  assert.equal(none.calls.filter((x) => /billsthisweek/.test(x.url)).length, 2, "both weeks tried at a weekend");
  assert.equal(p.floor.data, null);
});

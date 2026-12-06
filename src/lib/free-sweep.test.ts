// The 2026-12-06 free-data sweep: parsers against fixtures trimmed from real replies (one or two live requests per
// host, 2026-12-05), loaders against a fake fetch and an in-memory kv table.
//
//   node --experimental-strip-types --test src/lib/free-sweep.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import {
  loadCheapSweep,
  loadCryptoSweep,
  loadEconomySweep,
  loadFuturesSweep,
  loadFxSweep,
  loadGridDemand,
  loadNflSweep,
  loadOptionsSweep,
  loadPoliticsSweep,
  loadWeatherSweep,
} from "./free-sweep.server.ts";
import { BLS_EXTRAS, PD_SERIES, blsExtrasBody, dtsTaxUrl, gridDemandUrl, parseBlsExtras, parseGridDemand, parsePdList, parsePdSeries, parseTaxReceipts } from "./outside/macro-sweep.ts";
import { parseH10, parseTreasuryFx, treasuryFxUrl } from "./outside/fx-sweep.ts";
import { ninoWords, parseDrought, parseNinoWeekly, usdmUrl } from "./outside/weather-sweep.ts";
import { managedMoneyUrl, parseManagedMoney } from "./outside/futures-sweep.ts";
import { krakenOiUrl, parseKrakenOi, parseOkxOptionRatio, parsePaprikaGlobal } from "./outside/crypto-sweep.ts";
import { buildPoliticsTape, parsePoliticsEvents, politicsTradesUrl } from "./outside/politics-sweep.ts";
import { parseQbr } from "./outside/nfl-sweep.ts";
import { compareRegSho, lastWeekdays, parseRegSho } from "./outside/cheap-sweep.ts";

const NOW = Date.parse("2026-12-05T21:10:00Z");
const KEY = "TESTKEY1234567890";
type Rows = Array<{ value: unknown }>;
const kvRows = (sql: unknown) => (sql as (s: TemplateStringsArray) => Promise<Rows>)`select value from kv`;

// ---------------------------------------------------------------- Economy

test("BLS v1 extras: all seven series from the live reply, latest period, monthly and yearly change", () => {
  const xs = parseBlsExtras(fixture("sweep-bls-v1.json"))!;
  assert.deepEqual(xs.map((x) => x.id), BLS_EXTRAS.map((s) => s.id));
  const jol = xs[0];
  assert.equal(jol.period, "2026-10");
  assert.equal(jol.value, 7739);
  assert.equal(jol.preliminary, true);
  const ahe = xs.find((x) => x.id === "CES0500000003")!;
  assert.equal(ahe.period, "2026-11");
  assert.ok(ahe.yoy != null && ahe.yoy > 0 && ahe.yoy < 10);
  const prod = xs.find((x) => x.id === "PRS85006092")!;
  assert.equal(prod.period, "2026-Q3");
  assert.equal(prod.value, 3.6);
  assert.equal(parseBlsExtras({ status: "REQUEST_NOT_PROCESSED" }), null);
  assert.equal(parseBlsExtras(null), null);
  assert.deepEqual(JSON.parse(blsExtrasBody(2026)), { seriesid: BLS_EXTRAS.map((s) => s.id), startyear: "2025", endyear: "2026" });
});

test("DTS tax receipts: the newest statement, the two categories, and a year-ago match within ten days", () => {
  const live = fixture("sweep-dts-taxes.json") as { data: Array<Record<string, string>> };
  const t = parseTaxReceipts(live)!;
  assert.equal(t.date, "2026-12-03");
  assert.ok(t.withheld.fytd > t.withheld.mtd && t.withheld.mtd >= t.withheld.today);
  assert.ok(t.corporate);
  assert.equal(t.withheldFytdYearAgo, null, "the trimmed live reply holds no year-ago rows");
  // A year-ago statement on a weekday two days earlier still matches.
  const ya = { record_date: "2025-12-01", transaction_type: "Deposits", transaction_catg: "Taxes - Withheld Individual/FICA", transaction_today_amt: "10", transaction_mtd_amt: "10", transaction_fytd_amt: "500000" };
  const t2 = parseTaxReceipts({ data: [...live.data, ya] })!;
  assert.equal(t2.withheldFytdYearAgo, 500000);
  assert.equal(parseTaxReceipts({ data: [{ ...ya, transaction_catg: "Taxes - Estate and Gift" }] }), null);
  const url = dtsTaxUrl("2025-11-01");
  assert.match(url, /deposits_withdrawals_operating_cash\?/);
  assert.match(url, /transaction_catg:in:\(Taxes%20-%20Withheld%20Individual\/FICA,Taxes%20-%20Corporate%20Income\)/);
  assert.ok(!url.includes(" "));
});

test("primary dealers: the series keys read are in the API's live list; the documented row shape parses", () => {
  const list = parsePdList(fixture("sweep-nyfed-pd-list.json"))!;
  for (const s of PD_SERIES) assert.equal(list.get(s.key)?.seriesbreak, "SBN2024", s.key);
  const rows = [
    { asofdate: "2026-11-25", keyid: "PDPOSGST-TOT", value: "410000" },
    { asofdate: "2026-11-18", keyid: "PDPOSGST-TOT", value: "402500" },
    { asofdate: "2025-11-26", keyid: "PDPOSGST-TOT", value: "350000" },
    { asofdate: "2026-11-25", keyid: "PDPOSMBS-TOT", value: "1" },
    { asofdate: "2026-11-11", keyid: "PDPOSGST-TOT", value: "*" },
  ];
  const s = parsePdSeries({ pd: { timeseries: rows } }, "PDPOSGST-TOT")!;
  assert.deepEqual(s.latest, { date: "2026-11-25", value: 410000 });
  assert.equal(s.weekAgo!.value, 402500);
  assert.equal(s.yearAgo!.value, 350000);
  assert.equal(s.lowYear, 350000);
  assert.equal(parsePdSeries({ pd: { timeseries: [] } }, "PDPOSGST-TOT"), null);
});

test("EIA-930: switched off with no key (no request, no database read); with a key, parsed and the key never kept", async () => {
  const days = Array.from({ length: 380 }, (_, i) => ({ period: new Date(Date.UTC(2026, 11, 4) - i * 86400_000).toISOString().slice(0, 10), respondent: "US48", type: "D", timezone: "Eastern", value: String(10_000_000 + i), "value-units": "megawatthours" }));
  const reply = { response: { data: days } };
  const g = parseGridDemand(reply)!;
  assert.equal(g.latest.date, "2026-12-04");
  assert.equal(g.weekAvg, 10_000_003);
  assert.equal(g.prevWeekAvg, 10_000_010);
  assert.equal(g.yearAgoWeekAvg, 10_000_367);
  assert.match(gridDemandUrl(KEY), /^https:\/\/api\.eia\.gov\/v2\/electricity\/rto\/daily-region-data\/data\/\?/);
  assert.match(gridDemandUrl(KEY), /facets%5Brespondent%5D%5B%5D=US48/);
  const ff = fakeFetch([[/daily-region-data/, reply]]);
  const off = await loadGridDemand({ fetch: ff.fetch, now: NOW, env: {}, sql: (() => { throw new Error("no db read when off"); }) as never });
  assert.match(off.off!, /Set EIA_API_KEY/);
  assert.equal(ff.calls.length, 0);
  const sql = await memory();
  const on = await loadGridDemand({ sql, fetch: ff.fetch, now: NOW, env: { EIA_API_KEY: KEY } });
  assert.equal(on.data!.latest.date, "2026-12-04");
  assert.ok(!JSON.stringify(on).includes(KEY));
  assert.ok(!JSON.stringify((await kvRows(sql))[0].value).includes(KEY));
});

test("Economy card: one POST to BLS, one Treasury query, three dealer series; kept 12 hours; a refusal pauses a day", async () => {
  const sql = await memory();
  let blsCode = 200;
  const pd = { pd: { timeseries: [{ asofdate: "2026-11-25", value: "5" }, { asofdate: "2026-11-18", value: "4" }] } };
  const ff = fakeFetch([
    [/api\.bls\.gov/, () => (blsCode === 200 ? new Response(JSON.stringify(fixture("sweep-bls-v1.json")), { status: 200 }) : status(blsCode)())],
    [/deposits_withdrawals/, fixture("sweep-dts-taxes.json")],
    [/api\/pd\/get\//, pd],
  ]);
  const a = await loadEconomySweep({ sql, fetch: ff.fetch, now: NOW, env: {} });
  const bls = ff.calls.filter((c) => /bls/.test(c.url));
  assert.equal(bls.length, 1);
  assert.equal(bls[0].method, "POST");
  assert.equal(bls[0].headers["User-Agent"], "PulseDesk/1.0 (personal research)");
  assert.equal(ff.calls.filter((c) => /api\/pd\/get/.test(c.url)).length, 3);
  assert.equal(a.bls.data!.length, 7);
  assert.equal(a.taxes.data!.date, "2026-12-03");
  assert.equal(a.dealers.data!.length, 3);
  assert.ok(a.grid.off);
  await loadEconomySweep({ sql, fetch: ff.fetch, now: NOW + 11 * 3600_000, env: {} });
  assert.equal(ff.calls.filter((c) => /bls/.test(c.url)).length, 1, "kept for 12 hours");
  blsCode = 429;
  const b = await loadEconomySweep({ sql, fetch: ff.fetch, now: NOW + 13 * 3600_000, env: {} });
  assert.match(b.bls.note!, /429/);
  assert.equal(b.bls.data!.length, 7, "last figures kept");
  const before = ff.calls.length;
  await loadEconomySweep({ sql, fetch: ff.fetch, now: NOW + 20 * 3600_000, env: {} });
  assert.equal(ff.calls.filter((c, i) => i >= before && /bls/.test(c.url)).length, 0, "paused for a day");
});

// ---------------------------------------------------------------- Currencies

test("H.10: the live table's dates, rates (ND as no data) and the three dollar indexes", () => {
  const h = parseH10(fixtureText("sweep-h10.html"))!;
  assert.equal(h.release, "2026-11-30");
  assert.deepEqual(h.dates, ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
  assert.deepEqual(h.indexes.map((x) => x.name), ["BROAD", "AFE", "EME"]);
  assert.equal(h.indexes[0].latest, 123.9881);
  assert.equal(h.indexes[0].values[3], null);
  const eur = h.rates.find((r) => r.name === "EMU MEMBERS")!;
  assert.equal(eur.perUsd, false, "the euro is quoted in dollars per euro (*)");
  assert.equal(eur.latest, 1.0939);
  const jpy = h.rates.find((r) => r.name === "JAPAN")!;
  assert.equal(jpy.perUsd, true);
  assert.equal(jpy.latest, 159.52);
  assert.equal(parseH10("<html>nothing</html>"), null);
  // A January release reads December dates as last year's.
  const jan = fixtureText("sweep-h10.html").replace("November 30, 2026", "January 5, 2027").replace(/Nov\. 2(\d)/g, "Dec. 2$1");
  assert.equal(parseH10(jan)!.dates[0], "2026-12-23");
});

test("Treasury reporting rates: newest quarter and the one before, per currency", () => {
  const t = parseTreasuryFx(fixture("sweep-fiscal-fx.json"))!;
  assert.equal(t.date, "2026-09-30");
  assert.equal(t.rows.find((r) => r.currency === "Euro Zone: Euro")!.rate, 0.881);
  const cad = t.rows.find((r) => r.currency === "Canada: Dollar")!;
  assert.equal(cad.prevDate, "2026-06-30");
  assert.equal(cad.change, Math.round((1.418 / 1.424 - 1) * 10000) / 100);
  assert.match(treasuryFxUrl("2025-11-01"), /rates_of_exchange\?.*country_currency_desc:in:\(Euro%20Zone-Euro,/);
  assert.equal(parseTreasuryFx({ data: [] }), null);
});

test("Currencies card: two requests, H.10 as text", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/releases\/h10/, fixtureText("sweep-h10.html")], [/rates_of_exchange/, fixture("sweep-fiscal-fx.json")]]);
  const v = await loadFxSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 2);
  assert.match(ff.calls.find((c) => /h10/.test(c.url))!.headers.Accept, /text/);
  assert.equal(v.h10.data!.indexes.length, 3);
  assert.equal(v.treasury.data!.rows.length, 9);
});

// ---------------------------------------------------------------- Weather

test("CPC weekly Niño: newest week first, joined negative anomalies read, 4, 12 and 52 weeks back", () => {
  const n = parseNinoWeekly(fixtureText("sweep-cpc-wksst.txt"))!;
  assert.equal(n.latest.week, "2026-11-25");
  assert.equal(n.latest.n34, 3.4);
  assert.equal(n.latest.sst34, 30.1);
  assert.equal(n.fourWeeks!.week, "2026-10-28");
  assert.ok(n.yearAgo);
  const neg = parseNinoWeekly(" 02SEP1981     20.6-0.1     24.8-0.1     26.5-0.2     28.3-0.3\n")!;
  assert.deepEqual([neg.latest.n12, neg.latest.n34, neg.latest.n4], [-0.1, -0.2, -0.3]);
  assert.equal(ninoWords(3.4), "strongly warm (El Niño-like)");
  assert.equal(ninoWords(-0.6), "cool (La Niña-like)");
  assert.equal(parseNinoWeekly("nothing"), null);
});

test("Drought Monitor: the live weekly shares, newest first; URL dates as M/D/YYYY", () => {
  const d = parseDrought(fixtureText("sweep-usdm.csv"))!;
  assert.equal(d.latest.date, "2026-12-01");
  assert.equal(d.latest.d1, 37.83);
  assert.equal(d.weekAgo!.date, "2026-11-24");
  assert.equal(d.monthAgo!.date, "2026-11-03");
  assert.equal(usdmUrl("2026-08-07", "2026-12-05").includes("startdate=8/7/2026&enddate=12/5/2026"), true);
  assert.equal(parseDrought("a,b\n1,2"), null);
});

test("Weather card: two text reads", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/wksst9120/, fixtureText("sweep-cpc-wksst.txt")], [/usdmdataservices/, fixtureText("sweep-usdm.csv")]]);
  const v = await loadWeatherSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 2);
  assert.equal(v.nino.data!.latest.week, "2026-11-25");
  assert.equal(v.drought.data!.latest.date, "2026-12-01");
});

// ---------------------------------------------------------------- Futures

test("CFTC managed money: eight markets from the live reply, net, weekly change and place in range", () => {
  const m = parseManagedMoney(fixture("sweep-cftc-disagg.json"))!;
  assert.equal(m.date, "2026-12-01");
  assert.equal(m.rows.length, 8);
  const wheat = m.rows.find((r) => r.code === "001602")!;
  assert.equal(wheat.net, 90375 - 174294);
  assert.equal(wheat.netShare, Math.round(((90375 - 174294) / 483359) * 1000) / 1000);
  assert.ok(wheat.change != null && wheat.inRange != null && wheat.inRange >= 0 && wheat.inRange <= 1);
  assert.equal(wheat.weeks, 7);
  assert.equal(parseManagedMoney([]), null);
  const url = decodeURIComponent(managedMoneyUrl("2025-11-29")).replace(/\+/g, " ");
  assert.match(url, /resource\/72hh-3qpy\.json/);
  assert.match(url, /cftc_contract_market_code in\('067651','023651'/);
});

test("Futures card: one request", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/72hh-3qpy/, fixture("sweep-cftc-disagg.json")]]);
  const v = await loadFuturesSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 1);
  assert.equal(v.managedMoney.data!.rows.length, 8);
});

// ---------------------------------------------------------------- Crypto and Options

test("CoinPaprika global, Kraken open-interest history and OKX put/call ratios from the live replies", () => {
  const g = parsePaprikaGlobal(fixture("sweep-paprika-global.json"))!;
  assert.equal(g.marketCap, 1699116987376);
  assert.equal(g.btcDominance, 51.52);
  assert.equal(g.fromAth, Math.round((1699116987376 / 4823580636226 - 1) * 1000) / 10);
  assert.equal(parsePaprikaGlobal({}), null);

  const k = parseKrakenOi(fixture("sweep-kraken-oi.json"), "BTC")!;
  assert.equal(k.days, 30);
  assert.ok(k.latest.close > 0 && k.high30d >= k.latest.close && k.low30d <= k.latest.close);
  assert.ok(k.change7d != null);
  assert.equal(parseKrakenOi({ result: { timestamp: [1], data: [] } }, "BTC"), null);
  assert.match(krakenOiUrl("PF_XBTUSD", NOW), /analytics\/PF_XBTUSD\/open-interest\?since=\d+&interval=86400$/);

  const o = parseOkxOptionRatio(fixture("sweep-okx-option-ratio.json"), "BTC")!;
  assert.equal(o.oiRatio, 1.087);
  assert.equal(o.volRatio, 1.0521);
  assert.ok(o.oiRatio7d != null && o.volRatio7d != null);
  assert.equal(parseOkxOptionRatio({ code: "50011", data: [] }, "BTC"), null);
});

test("Crypto and Options cards: one CoinPaprika read, two Kraken symbols, two OKX coins", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/coinpaprika/, fixture("sweep-paprika-global.json")], [/open-interest\?since/, fixture("sweep-kraken-oi.json")], [/option\/open-interest-volume-ratio/, fixture("sweep-okx-option-ratio.json")]]);
  const c = await loadCryptoSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.filter((x) => /coinpaprika/.test(x.url)).length, 1);
  assert.deepEqual(c.krakenOi.data!.map((x) => x.coin), ["BTC", "ETH"]);
  const o = await loadOptionsSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.deepEqual(o.putCall.data!.map((x) => x.coin), ["BTC", "ETH"]);
  assert.ok(ff.calls.some((x) => /ccy=ETH/.test(x.url)));
});

// ---------------------------------------------------------------- Politics

test("Polymarket politics tape: events and condition ids from the live list; trades grouped, wallets never kept", () => {
  const events = parsePoliticsEvents(fixture("sweep-pm-politics-events.json"))!;
  assert.equal(events.length, 5);
  assert.ok(events.every((e) => e.conditions.length >= 1 && e.conditions.length <= 4));
  const conds = events.flatMap((e) => e.conditions);
  assert.ok(politicsTradesUrl(conds).includes(`condition=${conds.join(",")}`));
  const live = fixture("sweep-pm-trades.json") as { data: Array<Record<string, unknown>> };
  const newest = Math.max(...live.data.map((t) => Number(t.timestamp))) * 1000;
  const tape = buildPoliticsTape(events, { ...live, data: [...live.data, { ...live.data[0], proxy_wallet: "0xabc", pseudonym: "Someone" }] }, newest + 60_000)!;
  const total = tape.events.reduce((s, e) => s + e.count, 0);
  assert.ok(total > 0);
  for (const e of tape.events) for (const t of e.largest) assert.ok(t.usd >= 999 && t.price > 0 && t.price < 1);
  assert.ok(!JSON.stringify(tape).includes("0xabc") && !JSON.stringify(tape).includes("Someone"));
  assert.equal(buildPoliticsTape(events, null, NOW), null);
});

test("Politics card: the events list, then one trades request", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/gamma-api\.polymarket\.com\/events/, fixture("sweep-pm-politics-events.json")], [/data-api\.polymarket\.com\/v2\/trades/, fixture("sweep-pm-trades.json")]]);
  const v = await loadPoliticsSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 2);
  assert.match(ff.calls[1].url, /filter_type=CASH&filter_amount=1000/);
  assert.equal(v.tape.data!.events.length, 5);
});

// ---------------------------------------------------------------- NFL

test("QBR: the newest regular-season week and play-weighted season QBR from the live file", () => {
  const q = parseQbr(fixtureText("sweep-qbr-week.csv"))!;
  assert.equal(q.season, 2026);
  assert.equal(q.week, 13);
  assert.ok(q.latestWeek.length >= 2);
  assert.equal(q.latestWeek[0].qbr >= q.latestWeek[1].qbr, true);
  assert.ok(q.latestWeek.some((g) => g.name === "Patrick Mahomes" && g.team === "KC" && g.opp === "LAR"));
  assert.equal(parseQbr("a,b\n1,2"), null);
});

test("NFL card: one text read with a longer timeout", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/espn_data\/qbr_week_level\.csv/, fixtureText("sweep-qbr-week.csv")]]);
  const v = await loadNflSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 1);
  assert.equal(v.qbr.data!.week, 13);
});

// ---------------------------------------------------------------- Under $10

test("Reg SHO threshold list: the live file, joined and left since the day before, weekdays before the file is out", () => {
  const text = fixtureText("sweep-regsho.txt");
  const a = parseRegSho(text, "2026-12-04")!;
  assert.ok(a.rows.length > 20);
  assert.equal(a.rows[0].symbol, "AAPD");
  assert.equal(a.rows[0].tier, "Global Market");
  assert.ok(!a.rows.some((r) => /^\d+$/.test(r.symbol)), "the timestamp line is not a row");
  const prev = parseRegSho(text.replace(/^AAPD\|.*\n/m, "").replace("ZYN|", "OLDX|"), "2026-12-03")!;
  const c = compareRegSho(a, prev);
  assert.deepEqual(c.added!.sort(), ["AAPD", "ZYN"]);
  assert.deepEqual(c.dropped, ["OLDX"]);
  assert.equal(parseRegSho("<html>", "2026-12-04"), null);
  // Saturday 5 Dec, 16:10 Eastern: Friday and Thursday.
  assert.deepEqual(lastWeekdays(NOW, 2), ["20261204", "20261203"]);
});

test("Under $10 card: a missing day (holiday, 404) is skipped; two lists read", async () => {
  const sql = await memory();
  const text = fixtureText("sweep-regsho.txt");
  const ff = fakeFetch([[/nasdaqth20261204/, status(404)], [/nasdaqth20261203/, text], [/nasdaqth20261202/, text.replace(/^AAPD\|.*\n/m, "")]]);
  const v = await loadCheapSweep({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 3);
  assert.equal(v.threshold.data!.day, "2026-12-03");
  assert.deepEqual(v.threshold.data!.added, ["AAPD"]);
});

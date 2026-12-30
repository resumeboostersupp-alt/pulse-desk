// Marketstack on the paid plan (marketstack.ts, marketstack.server.ts). On made-up answers shaped as Marketstack's
// published v2 definition describes them: no Marketstack host is contacted, and the "key" below is a made-up string.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { MS_SYMBOLS } from "./sources4/parse.ts";
import { migratedDb } from "./test-pglite.ts";
import {
  msLabel,
  DAY_FLOOR, HARD_STOP, LANES, PER_MINUTE, dayCapFor, daysLeftInMonth, historyMonthFor, laneDayFor, olderBars, paceOf, requestsFor, MS_KEY_NAMES, MS_LICENCE, PLANS, accuracyTable, askForms, capsFor, compareTicker, costFromDrop, errorCodeOf, findMarketstackKey, gate, judge, keyLine, liveVerdict, mergeState, newestStamp, packBars, pagination, parseDividends, parseEod, parseExchanges, parseSplits, parseTickers, planBudget, rankQueue, refusalOf, settleCost, shapeOf, splitAdjusted, toMs, unitsFor, unpackBars, urls, usageFromHeaders, withKey,
  type Bar, type TickerCheck,
} from "./marketstack.ts";
import { PROBE_REQUESTS, ROUTE_REQUESTS, clearMarketstackRefusals, marketstackPace, todayCap, marketstackCloses, marketstackDividends, marketstackHealth, marketstackListingCounts, probeMarketstack, probeMarketstackLive, readHistoryWhy, readProbeLive, readState, resetMarketstackHistory, runMarketstack, setMarketstackCost, setMarketstackMode, setMarketstackPlan, setMarketstackStep, takeUnits, type MsDeps } from "./marketstack.server.ts";

const FAKE = "madeUpKey0123456789abcdef";
const NOW = Date.parse("2026-12-10T12:00:00Z"); // a Thursday; the last session closed six hours ago is 2026-12-09
const MONTH = "2026-12";

test("the key is found under any of its names, whatever their case; the line about it never carries it", () => {
  for (const name of ["MARKETSTACK_API_KEY", "marketstack_access_key", "MARKETSTACK_DATA", "Marketstack_Data"]) {
    assert.equal(findMarketstackKey({ [name]: ` ${FAKE} ` }), FAKE, name);
    assert.ok(!JSON.stringify(keyLine({ [name]: FAKE })).includes(FAKE));
  }
  assert.equal(findMarketstackKey({ MARKETSTACK_DATA: "short" }), null);
  assert.equal(findMarketstackKey({ OTHER: FAKE }), null);
  assert.equal(keyLine({}).text, `key found: no; looked for ${MS_KEY_NAMES.join(", ")}`);
  assert.ok(!/access_key/.test(urls.eod(["AAPL"], "2026-12-01", "2026-12-09")), "an address is built without the key");
  assert.equal(withKey(urls.tickers(0), "k"), "https://api.marketstack.com/v2/tickerslist?limit=1000&offset=0&access_key=k");
});

test("the licence reading: figures may be shown, nothing is passed on in bulk", () => {
  assert.equal(MS_LICENCE.commercialUse, true);
  assert.equal(MS_LICENCE.display, true);
  assert.equal(MS_LICENCE.redistribute, false);
});

test("caps: 97% of the plan and never above 97,000, whatever plan is set", () => {
  assert.equal(HARD_STOP, 97_000);
  assert.deepEqual(capsFor("professional"), { perMonth: 97_000, perDay: 3333, perMinute: 150 });
  assert.equal(capsFor("business").perMonth, 97_000, "a bigger plan does not raise the stop");
  assert.equal(capsFor("basic").perMonth, 9_700);
  assert.equal(capsFor("free").perMonth, 97);
  assert.deepEqual(capsFor("nonsense"), capsFor("professional"));
  for (const p of Object.keys(PLANS)) assert.ok(capsFor(p).perMonth <= HARD_STOP && capsFor(p).perMonth <= 0.97 * PLANS[p as keyof typeof PLANS].perMonth);
});

test("what a request is counted as: one a symbol until shown otherwise, 20 for fund endpoints", () => {
  assert.equal(unitsFor("eod", 100, "symbol"), 100);
  assert.equal(unitsFor("eod", 100, "request"), 1);
  assert.equal(unitsFor("eod", 0, "symbol"), 1);
  assert.equal(unitsFor("etfholdings", 1, "request"), 20);
  assert.equal(unitsFor("tickerslist", 1, "symbol"), 1);
});

test("the month's budget never adds up to more than the cap, on either count", () => {
  for (const model of ["symbol", "request"] as const) {
    for (const plan of ["basic", "professional", "business"]) {
      const b = planBudget(plan, model, { us: 13_000, world: 60 });
      const sum = LANES.reduce((a, l) => a + b.lanes[l], 0);
      assert.ok(sum <= b.cap, `${plan} ${model}: ${sum} of ${b.cap}`);
      assert.equal(sum + b.reserve, b.cap);
    }
  }
  const s = planBudget("professional", "symbol", { us: 13_000, world: 60 });
  assert.equal(s.phase, "backfill", "history not yet counted is read as still to fetch");
  // marketstack3: history first, taking everything the closes, the directory and the later tabs' stores leave.
  // stocks6: the rotation of listings no free source prices takes 20% while history is fetched (was 4%).
  // marketstack2 round 2: the realtime pass (12%) and the pages' reads (4%, was 2%) come out of history while it is fetched.
  assert.deepEqual([s.lanes.daily, s.lanes.catchup, s.lanes.history, s.lanes.directory, s.lanes.misc, s.lanes.probe], [11_640, 19_400, 46_544, 970, 2_910, 16]);
  assert.equal(s.lanes.live, 3_880, "the live lane, 4% of the stop");
  assert.equal(s.lanes.realtime, 11_640, "the realtime lane, 12% of the stop");
  assert.equal(s.reserve, 0, "the whole stop is planned for");
  assert.equal(s.dailyNames, Math.floor(11_640 / 22) - 60);
  assert.equal(s.historyTickersAMonth, 7_757);
  assert.match(s.plain, /^469 of 13,000 US listings \(the most traded\) and all 60 foreign listings get a new end-of-day price after every session; the other 12,531 US listings are updated in rotation, each about once every 15 sessions\./);
  const after = planBudget("professional", "symbol", { us: 13_000, world: 60, histTodo: 0 });
  assert.equal(after.phase, "steady");
  assert.deepEqual([after.lanes.daily, after.lanes.catchup, after.lanes.history, after.dailyNames, after.catchupEverySessions, after.reserve], [56_259, 19_385, 1_940, 2_497, 12, 0]);
  assert.match(after.plain, /^2,497 of 13,000 US listings .* the other 10,503 US listings are updated in rotation, each about once every 12 sessions\.$/);
  assert.match(planBudget("professional", "symbol", { us: 13_000, world: 60, histTodo: 9_000 }).plain, /9,000 tickers to go, about 2 months at 7,757 a month\); once it is done the daily group grows to about 2,497\.$/);
  assert.equal(s.catchupNames, 13_000 - s.dailyNames);
  assert.ok((s.catchupNames * 22) / (s.catchupEverySessions ?? 1) <= s.lanes.catchup, "the rest of the list fits its share");
  assert.match(s.text, /stops at 97,000 a month \(the plan allows 100,000/);
  const r = planBudget("professional", "request", { us: 13_000, world: 60 });
  assert.equal(r.dailyNames, 13_000, "counted per request, every US listing is asked for after every session");
  assert.equal(r.catchupNames, 0);
});

const eodRow = (symbol: string, date: string, close: number, more: Record<string, unknown> = {}) => ({ open: close, high: close, low: close, close, volume: 1000, adj_high: close, adj_low: close, adj_close: close, adj_open: close, adj_volume: 1000, split_factor: 1, dividend: 0, name: symbol, exchange_code: "NASDAQ", asset_type: "Stock", price_currency: "USD", symbol, exchange: "XNAS", date: `${date}T00:00:00+0000`, ...more });

test("parsers read the documented shapes and drop what is not a row", () => {
  const bars = parseEod({ pagination: { limit: 1000, offset: 0, count: 3, total: 3 }, data: [eodRow("aapl", "2026-12-09", 200.5, { split_factor: 4, dividend: 0.25 }), eodRow("BAD", "2026-12-09", 0), { symbol: "X", date: "nonsense", close: 5 }] });
  assert.deepEqual(bars.map((b) => [b.symbol, b.day, b.close, b.splitFactor, b.dividend]), [["AAPL", "2026-12-09", 200.5, 4, 0.25]]);
  assert.deepEqual(pagination({ pagination: { limit: 1000, offset: 0, count: 3, total: 9944 } }), { limit: 1000, offset: 0, count: 3, total: 9944 });
  assert.deepEqual(parseSplits({ data: [{ date: "2020-08-31", split_factor: 4, stock_split: "4-for-1", symbol: "AAPL" }, { date: "2020-01-01", split_factor: 1, symbol: "AAPL" }] }), [{ symbol: "AAPL", day: "2020-08-31", factor: 4, ratio: "4-for-1" }]);
  assert.deepEqual(parseDividends({ data: [{ date: "2026-11-10", dividend: 0.26, payment_date: "2026-11-14 00:00:00", record_date: "2026-11-11", declaration_date: null, distr_freq: "quarterly", symbol: "AAPL" }, { date: "2026-08-10", dividend: 0, symbol: "AAPL" }] }), [{ symbol: "AAPL", exDay: "2026-11-10", amount: 0.26, payDay: "2026-11-14", recordDay: "2026-11-11", declaredDay: null, frequency: "quarterly" }]);
  const t = parseTickers({ data: [{ name: "Apple Inc", ticker: "AAPL", has_intraday: true, has_eod: true, stock_exchange: { mic: "XNAS", country_code: "US" } }, { name: "Shell", ticker: "SHEL.XLON", has_eod: true, stock_exchange: { mic: "XLON", country_code: "GB" } }, { name: "no ticker" }] });
  assert.deepEqual(t.map((r) => [r.symbol, r.mic, r.us, r.hasEod]), [["AAPL", "XNAS", true, true], ["SHEL.XLON", "XLON", false, true]]);
  assert.deepEqual(parseExchanges({ data: [{ name: "NASDAQ", acronym: "NASDAQ", mic: "xnas", country: "USA", country_code: "us", city: "New York", website: "www.nasdaq.com", exchange_status: "active" }, { name: "no mic" }] }).map((e) => [e.mic, e.countryCode]), [["XNAS", "US"]]);
  assert.equal(toMs("brk-b"), "BRK.B");
  const use = usageFromHeaders(new Headers({ "x-ratelimit-limit-month": "100000", "x-ratelimit-remaining-month": "99990", "content-type": "application/json" }));
  assert.deepEqual([use.limit, use.remaining], [100000, 99990]);
});

test("closes on today's share basis: every later split undone, the pack keeps every field", () => {
  const bars = [eodRow("S", "2026-12-07", 400), eodRow("S", "2026-12-08", 100, { split_factor: 4 }), eodRow("S", "2026-12-09", 101)];
  const parsed = parseEod({ data: bars });
  assert.deepEqual(splitAdjusted(parsed), [{ day: "2026-12-07", close: 100 }, { day: "2026-12-08", close: 100 }, { day: "2026-12-09", close: 101 }]);
  assert.deepEqual(unpackBars(packBars("S", parsed)).map((b) => [b.day, b.close, b.splitFactor]), [["2026-12-07", 400, 1], ["2026-12-08", 100, 4], ["2026-12-09", 101, 1]]);
});

test("the queue's order: measured dollar volume first, then the site's own stocks, then by kind", () => {
  const order = rankQueue([
    { symbol: "WARR", kind: "w", etf: false, site: false, dollarVolume: null },
    { symbol: "ZZZ", kind: "s", etf: false, site: false, dollarVolume: null },
    { symbol: "SITE", kind: "s", etf: false, site: true, dollarVolume: null },
    { symbol: "BIG", kind: "s", etf: false, site: false, dollarVolume: 9e9 },
    { symbol: "MID", kind: "f", etf: true, site: true, dollarVolume: 1e6 },
  ]).map((r) => r.symbol);
  assert.deepEqual(order, ["BIG", "MID", "SITE", "ZZZ", "WARR"]);
});

// ------------------------------------------------------------------ the count
const caps = capsFor("professional");
const take = (sql: Sql, units: number, now = NOW, over: Partial<Parameters<typeof takeUnits>[1]> = {}) => takeUnits(sql, { caps, plan: "professional", lane: "history", laneMonth: 97_000, units, now, ...over });
const setUsed = (sql: Sql, used: number) => sql`insert into api_quota (id, win, period, used, cap) values ('marketstack', 'month', ${MONTH}, ${used}, 97000) on conflict (id, win, period) do update set used = excluded.used`;
const monthUsed = async (sql: Sql) => Number((await sql<{ used: number }>`select used from api_quota where id = 'marketstack' and win = 'month' and period = ${MONTH}`)[0]?.used ?? 0);

test("THE HARD STOP: nothing is taken past 97,000 in a month, whatever cap is passed in", async () => {
  const sql = await migratedDb();
  assert.deepEqual(await take(sql, 5), { ok: true, why: null });
  assert.equal(await monthUsed(sql), 5);
  await setUsed(sql, 96_999);
  assert.equal((await take(sql, 2)).ok, false, "two would pass the stop");
  assert.equal(await monthUsed(sql), 96_999, "a refused take changes nothing");
  assert.equal((await take(sql, 1, NOW + 60_000)).ok, true, "the last one");
  assert.equal(await monthUsed(sql), 97_000);
  for (let i = 0; i < 5; i++) assert.equal((await take(sql, 1, NOW + 120_000 + i)).ok, false);
  assert.equal((await take(sql, 1, NOW + 180_000, { caps: { perMonth: 10_000_000, perDay: 10_000_000, perMinute: 1000 }, laneMonth: 10_000_000 })).ok, false, "a larger cap passed in cannot raise the stop");
  assert.equal(await monthUsed(sql), 97_000);
  assert.match((await take(sql, 1, NOW + 240_000)).why ?? "", /this month's stop of 97,000 is reached/);
  // A new month starts from nothing.
  assert.equal((await take(sql, 1, Date.parse("2027-01-02T12:00:00Z"))).ok, true);
});

test("the count: a day's cap, a minute's cap, a lane's share, the provider's own report, and no database means no request", async () => {
  const sql = await migratedDb();
  assert.equal((await take(sql, 3334)).ok, false, "more than a day's cap in one take");
  for (let i = 0; i < 150; i++) assert.equal((await take(sql, 1)).ok, true);
  assert.match((await take(sql, 1)).why ?? "", /this minute's cap of 150 requests/);
  assert.match((await take(sql, 1, NOW + 60_000, { lane: "probe", laneMonth: 16 })).why ?? "ok", /^ok$/);
  assert.match((await take(sql, 16, NOW + 120_000, { lane: "probe", laneMonth: 16 })).why ?? "", /the probe share of the month \(16\) is spent/);
  await sql`insert into api_quota_provider (id, provider_used, provider_limit, provider_remaining, reported_at) values ('marketstack', 97000, 100000, 3000, ${new Date(NOW).toISOString()}::timestamptz)`;
  assert.match((await take(sql, 1, NOW + 180_000)).why ?? "", /Marketstack's own count says 97% of the plan is used/);
  const broken = (async () => { throw new Error("down"); }) as unknown as Sql;
  assert.deepEqual(await takeUnits(broken, { caps, plan: "professional", lane: "daily", laneMonth: 100, units: 1, now: NOW }), { ok: false, why: "the quota table did not answer, so nothing was asked" });
});

// ------------------------------------------------------------------ the step, on a stub
type Answer = { status: number; body?: unknown; headers?: Record<string, string> };
function stub(answer: (path: string, params: URLSearchParams) => Answer) {
  const calls: Array<{ path: string; params: URLSearchParams; keyed: boolean }> = [];
  const fetch: NonNullable<MsDeps["fetch"]> = async (url) => {
    const u = new URL(url);
    assert.equal(u.host, "api.marketstack.com");
    const keyed = u.searchParams.get("access_key") === FAKE;
    u.searchParams.delete("access_key");
    calls.push({ path: u.pathname, params: u.searchParams, keyed });
    const a = answer(u.pathname, u.searchParams);
    return new Response(a.status === 200 || a.body !== undefined ? JSON.stringify(a.body ?? {}) : null, { status: a.status, headers: a.headers });
  };
  return { calls, fetch };
}
const MASTER = [{ symbol: "AAPL", kind: "s", etf: false }, { symbol: "BRK-B", kind: "s", etf: false }, { symbol: "SPY", kind: "f", etf: true }, { symbol: "ODD$A", kind: "p", etf: false }];
const page = (data: unknown[], total = data.length, offset = 0) => ({ pagination: { limit: 1000, offset, count: data.length, total }, data });
/** A Marketstack that answers every endpoint the step uses, as documented. */
const world = (path: string, params: URLSearchParams): Answer => {
  if (path === "/v2/exchanges") return { status: 200, body: page([{ name: "NASDAQ", mic: "XNAS", country_code: "US" }, { name: "London", mic: "XLON", country_code: "GB" }]) };
  if (path === "/v2/tickerslist") return { status: 200, body: page([{ name: "Apple", ticker: "AAPL", has_eod: true, stock_exchange: { mic: "XNAS", country_code: "US" } }, { name: "Gone Co", ticker: "GONE", has_eod: true, stock_exchange: { mic: "XNYS", country_code: "US" } }, { name: "Shell", ticker: "SHEL.XLON", has_eod: true, stock_exchange: { mic: "XLON", country_code: "GB" } }]) };
  if (path === "/v2/eod") {
    const symbols = (params.get("symbols") ?? "").split(",");
    if (params.get("sort") === "ASC") return { status: 200, body: page(symbols[0] === "SPY" ? [] : [eodRow(symbols[0], "2011-12-12", 50), eodRow(symbols[0], "2020-08-31", 25, { split_factor: 2 }), eodRow(symbols[0], "2026-12-09", 30, { dividend: 0.5 })]) };
    // A foreign listing answers as its bare symbol with the exchange beside it; a class share as it was asked.
    return { status: 200, body: page(symbols.filter((s) => s !== "SPY").map((s) => (s.endsWith(".L") ? eodRow(s.split(".")[0], "2026-12-09", 30, { exchange: "XLON" }) : eodRow(s, "2026-12-09", 30)))) };
  }
  if (path === "/v2/splits") return { status: 200, body: page([{ date: "2020-08-31", split_factor: 2, stock_split: "2-for-1", symbol: params.get("symbols") }]) };
  if (path === "/v2/dividends") return { status: 200, body: page([{ date: "2026-12-09", dividend: 0.5, payment_date: "2026-12-20", symbol: params.get("symbols") }]) };
  return { status: 404 };
};
const depsOf = (s: ReturnType<typeof stub>, more: Partial<MsDeps> = {}): MsDeps => ({ fetch: s.fetch, env: { Marketstack_DATA: FAKE }, now: () => NOW, gapMs: 0, master: async () => MASTER, world: ["SHEL.XLON"], ...more });
const pass = (sql: Sql, s: ReturnType<typeof stub>, more: Partial<MsDeps> = {}, opts: { maxRequests?: number; maxHistory?: number } = {}) => runMarketstack(sql, { until: NOW + 200_000, source: "test", deps: depsOf(s, more), ...opts });
const onlyStore = async (sql: Sql) => { for (const st of ["misc", "accuracy", "fill"]) await setMarketstackStep(sql, st, false, NOW); };

test("off, or with no key, nothing is asked", async () => {
  const sql = await migratedDb();
  const s = stub(world);
  assert.match((await pass(sql, s)).note, /^marketstack off/);
  await setMarketstackMode(sql, true, NOW);
  assert.match((await pass(sql, s, { env: {} })).note, /^marketstack not run: key found: no/);
  assert.equal(s.calls.length, 0);
});

test("THE HARD STOP, end to end: with the month's stop reached no pass and no probe asks anything, however often it runs", async () => {
  const sql = await migratedDb();
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  await setUsed(sql, 97_000);
  for (let i = 0; i < 4; i++) assert.match((await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 })).note, /this month's stop of 97,000 is reached/);
  const probe = await probeMarketstack(sql, depsOf(s));
  assert.equal(probe.requests, 0);
  assert.equal(s.calls.length, 0, "not one request left this machine's stub");
  assert.equal(await monthUsed(sql), 97_000);
  // One short of the stop: exactly one single-unit request is made, then nothing more.
  await setUsed(sql, 96_999);
  for (let i = 0; i < 3; i++) await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, 1);
  assert.equal(await monthUsed(sql), 97_000);
});

test("the step: directory, work list, end-of-day rows, history with its splits and dividends; a second pass asks nothing twice", async () => {
  const sql = await migratedDb();
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  const first = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.match(first.note, /directory: 2 pages read \(2 exchanges, 3 tickers so far\)/);
  assert.match(first.note, /work list built: 3 US listings \(0 the site already scans; 1 left out as not a plain symbol\) and 1 foreign listings/);
  assert.match(first.note, /end of day 2026-12-09: 4 most-traded and foreign names asked \(3 rows\)/);
  assert.match(first.note, /history: 4 tickers read this pass \(3 stored, 1 empty\); in all 3 stored, 1 empty, 0 failed; e\.g\. SPY empty: SPY 200, 0 rows, then SPY 200, 0 rows/);
  assert.ok(s.calls.every((c) => c.keyed), "every request carried the key, in its address only");
  // Asked in version 2's spellings, the foreign listing in a request of its own; stored under the site's own names.
  const eod = s.calls.filter((c) => c.path === "/v2/eod" && c.params.get("sort") === "DESC" && c.params.get("date_from"));
  assert.deepEqual(eod.map((c) => c.params.get("symbols")), ["SHEL.L", "AAPL,BRK-B,SPY"]);
  assert.equal(eod[0].params.get("limit"), "1000");
  // What is stored.
  assert.deepEqual((await sql<{ symbol: string; in_master: boolean }>`select symbol, in_master from marketstack_tickers where us order by symbol`).map((r) => [r.symbol, r.in_master]), [["AAPL", true], ["GONE", false]]);
  assert.deepEqual((await sql<{ symbol: string; d: string }>`select symbol, day::text as d from marketstack_eod order by symbol`).map((r) => [r.symbol, r.d.slice(0, 10)]), [["AAPL", "2026-12-09"], ["BRK.B", "2026-12-09"], ["SHEL.XLON", "2026-12-09"]]);
  assert.deepEqual((await sql<{ symbol: string; hist_status: string; n: number | null }>`select q.symbol, q.hist_status, b.n from marketstack_queue q left join marketstack_bars b using (symbol) order by q.symbol`).map((r) => [r.symbol, r.hist_status, r.n]), [["AAPL", "stored", 3], ["BRK.B", "stored", 3], ["SHEL.XLON", "stored", 3], ["SPY", "empty", null]]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_splits`)[0].n, 3);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_dividends`)[0].n, 3);
  // Counted: 2 directory pages, 4 symbols in two end-of-day requests, 4 history reads (and one plainer second
  // request for the empty one) and 3 x 2 event lists.
  assert.equal(await monthUsed(sql), 2 + 4 + 5 + 6);
  assert.equal(first.requests, 2 + 2 + 5 + 6);
  // The key is nowhere in what was kept.
  const kept = JSON.stringify([await sql`select key, value from kv`, await sql`select * from api_quota`, await sql`select * from marketstack_queue`, first]);
  assert.ok(!kept.includes(FAKE));
  // Again, the same hour: nothing is due, so nothing is asked.
  const before = s.calls.length;
  const second = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, before);
  assert.match(second.note, /^marketstack: nothing due \(0 requests, counted as 0\)/);
  // Owner 2026-12-14: before the comparison has run the loaders give the figures, labelled as not yet cross-checked.
  const shown = await marketstackCloses(sql, "AAPL");
  assert.deepEqual([shown.shown, shown.rows.length, shown.source], [true, 3, "Marketstack, not yet cross-checked"]);
  assert.match(shown.why ?? "", /comparison with Yahoo and Alpaca has not been run/);
  const research = await marketstackCloses(sql, "aapl", { research: true });
  assert.deepEqual(research.rows.map((r) => [r.day, r.close, r.closeAdj]), [["2011-12-12", 50, 25], ["2020-08-31", 25, 25], ["2026-12-09", 30, 30]]);
  assert.equal((await marketstackDividends(sql, "AAPL", { research: true })).rows[0].payDay, "2026-12-20");
  const counts = await marketstackListingCounts(sql);
  assert.deepEqual([counts.master, counts.masterWithPrice, counts.masterWithHistory, counts.foreignWithPrice, counts.tickers, counts.exchanges], [3, 2, 2, 1, 3, 2]);
  const health = await marketstackHealth(sql, depsOf(s));
  assert.ok(!JSON.stringify(health).includes(FAKE));
  assert.match(String(health.used), /^17 of 97,000 used this month \(the plan allows 100,000\)/);
});

test("a pass has a ceiling of its own on requests", async () => {
  const sql = await migratedDb();
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  const run = await pass(sql, s, {}, { maxRequests: 3, maxHistory: 20 });
  assert.equal(s.calls.length, 3);
  assert.match(run.note, /this pass's request ceiling is reached/);
});

test("refusals: a 401 stops the step, a 429 pauses it for a day", async () => {
  for (const [status, expect] of [[401, /stopped: the key was not accepted/], [429, /Marketstack answered 429; no request for a day/]] as const) {
    const sql = await migratedDb();
    const s = stub(() => ({ status }));
    await setMarketstackMode(sql, true, NOW);
    await onlyStore(sql);
    assert.match((await pass(sql, s)).note, expect);
    for (let i = 0; i < 3; i++) await pass(sql, s);
    assert.equal(s.calls.length, 1, `${status}: one request, then none`);
  }
});

const NOT_ON_PLAN = { error: { code: "function_access_restricted", message: "Endpoint not available on your current plan" } };

test("a 403 that says 'not on your plan' stops that ONE endpoint: it is written down, never asked again, and everything else goes on", async () => {
  const sql = await migratedDb();
  const answer = (path: string, params: URLSearchParams): Answer => (path === "/v2/exchanges" ? { status: 403, body: NOT_ON_PLAN } : world(path, params));
  const s = stub(answer);
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  const run = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  const state = (await readState(sql))!;
  assert.deepEqual(state.restricted, { exchanges: "2026-12-10" });
  assert.equal(state.pausedUntil, null, "no pause: the host is not rested for one endpoint's plan refusal");
  assert.deepEqual(s.calls.map((c) => c.path).slice(0, 3), ["/v2/exchanges", "/v2/tickerslist", "/v2/eod"], "the same pass goes straight on");
  assert.match(run.note, /history: 4 tickers read this pass \(3 stored, 1 empty\)/);
  assert.equal(s.calls.filter((c) => c.path === "/v2/exchanges").length, 1);
  // A month later the directory is due again: the refused endpoint is still not asked.
  const later = stub(answer);
  const t1 = Date.parse("2027-01-11T12:00:00Z");
  await runMarketstack(sql, { until: t1 + 200_000, source: "test", maxRequests: 150, deps: depsOf(later, { now: () => t1 }) });
  assert.ok(later.calls.some((c) => c.path === "/v2/tickerslist"));
  assert.ok(later.calls.every((c) => c.path !== "/v2/exchanges"));
});

test("a 403 that does NOT say so (a firewall, a hold, an empty body) marks no endpoint: the step rests a day and counts nothing while it rests", async () => {
  for (const body of [undefined, { error: { code: "forbidden" } }, "<html>blocked</html>"] as const) {
    const sql = await migratedDb();
    const s = stub(() => ({ status: 403, body }));
    await setMarketstackMode(sql, true, NOW);
    await onlyStore(sql);
    assert.match((await pass(sql, s)).note, /Marketstack answered 403; no request for a day/);
    const used = await monthUsed(sql);
    for (let i = 0; i < 3; i++) await pass(sql, s);
    const state = (await readState(sql))!;
    assert.deepEqual(state.restricted, {}, "nothing is written down as not on the plan");
    assert.equal(s.calls.length, 1, "one request, then none while it rests");
    assert.equal(await monthUsed(sql), used, "a pass that asks nothing counts nothing");
    assert.equal(used, 1, "only the request that left was counted");
  }
  assert.deepEqual(refusalOf(403, JSON.stringify(NOT_ON_PLAN)), { kind: "plan", code: "function_access_restricted" });
  assert.deepEqual(refusalOf(403, JSON.stringify({ success: false, error: { code: 105, type: "function_access_restricted" } })).kind, "plan");
  assert.equal(refusalOf(403, "").kind, "refused");
  assert.equal(refusalOf(429, JSON.stringify({ error: { code: "rate_limit_reached" } })).kind, "pace");
  assert.equal(refusalOf(429, JSON.stringify({ error: { code: "too_many_requests" } })).kind, "month");
  assert.equal(refusalOf(401, "").kind, "key");
});

test("a state kept by the first build (which mis-read refusals) has its marks and pause dropped once; `clear` drops them by hand", async () => {
  const old = mergeState({ on: true, restricted: { edgar: "2026-12-12", exchanges: "2026-12-12", eod: "2026-12-12" }, pausedUntil: "2026-12-12T20:00:00.000Z", pauseWhy: "eod answered 403" } as never);
  assert.deepEqual([old.restricted, old.pausedUntil, old.v, old.on], [{}, null, 3, true]);
  const kept = mergeState({ v: 2, restricted: { etfholdings: "2026-12-13" } } as never);
  assert.deepEqual(kept.restricted, { etfholdings: "2026-12-13" }, "marks made after the fix are kept");
  const sql = await migratedDb();
  const s = stub((path, params) => (path === "/v2/tickerslist" ? { status: 403, body: NOT_ON_PLAN } : world(path, params)));
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await pass(sql, s);
  assert.deepEqual(Object.keys((await readState(sql))!.restricted), ["tickerslist"]);
  assert.deepEqual((await clearMarketstackRefusals(sql, NOW)).restricted, {});
});

test("how requests are counted is settled from the provider's own count: a drop of one a request, twice, switches to 'request'; a drop of one a symbol keeps 'symbol'", async () => {
  for (const [perSymbol, expect] of [[false, "request"], [true, "symbol"]] as const) {
    const sql = await migratedDb();
    let remaining = 99_573;
    const s = stub((path, params) => {
      remaining -= perSymbol && path === "/v2/eod" ? (params.get("symbols") ?? "").split(",").length : 1;
      const a = path === "/v2/indexlist" ? { status: 200, body: page([{ benchmark: "S&P 500" }]) } : path === "/v2/commodities" ? { status: 200, body: { data: [{ commodity_name: "gold" }] } } : world(path, params);
      return { ...a, headers: { "x-quota-limit": "100000", "x-quota-remaining": String(remaining), "x-ratelimit-limit-second": "5", "x-rate-limit": "1", "x-rate-limit-remaining": "0" } };
    });
    const probe = await probeMarketstack(sql, depsOf(s));
    const state = (await readState(sql))!;
    assert.equal(state.cost, expect);
    assert.deepEqual(state.costEvidence.map((e) => [e.symbols, e.drop, e.says]), perSymbol ? [[3, 3, "symbol"], [4, 4, "symbol"]] : [[3, 1, "request"], [4, 1, "request"]]);
    assert.match(state.costWhy ?? "", perSymbol ? /"symbol" confirmed on 2026-12-10: a request for 3 symbols took 3/ : /set to "request" on 2026-12-10: a request for 4 symbols took 1/);
    assert.deepEqual(state.usage && [state.usage.limit, state.usage.remaining], [100_000, remaining]);
    assert.match(probe.summary, new RegExp(`The provider's own count: ${remaining.toLocaleString("en-US")} left of 100,000\\. Requests are counted per ${expect}`));
    const health = (await marketstackHealth(sql, depsOf(s))) as { providerCount: { used: number }; countedPer: { now: string } };
    assert.deepEqual([health.providerCount.used, health.countedPer.now], [100_000 - remaining, expect]);
  }
  assert.equal(costFromDrop(100, 37), null, "another program used the key in between: no reading");
  assert.equal(costFromDrop(1, 1), null);
  assert.equal(settleCost([{ at: "", symbols: 3, drop: 1, says: "request" }]), null, "one cheap reading is not enough");
  assert.equal(settleCost([{ at: "", symbols: 3, drop: 1, says: "request" }, { at: "", symbols: 3, drop: 3, says: "symbol" }, { at: "", symbols: 4, drop: 1, says: "request" }]), "symbol", "any dear reading wins");
});

test("the provider's own count stops the reader at 97% of the plan, whatever the site's own count says", async () => {
  const sql = await migratedDb();
  const s = stub((path, params) => ({ ...world(path, params), headers: { "x-quota-limit": "100000", "x-quota-remaining": "2999" } }));
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  const first = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, 1, "the first answer carried the provider's count; nothing was asked after it");
  assert.match(first.note, /Marketstack's own count says 97% of the plan is used this month/);
  for (let i = 0; i < 3; i++) await pass(sql, s, {}, { maxRequests: 150 });
  assert.equal(s.calls.length, 1);
});

test("the probe: eight requests at most, facts only, nothing that is known to be refused, and the plan and count settings", async () => {
  const sql = await migratedDb();
  const s = stub((path, params) => (path === "/v2/indexlist" ? { status: 403, body: NOT_ON_PLAN } : path === "/v2/commodities" ? { status: 200, body: { data: [{ commodity_name: "gold", commodity_price: "4321.5" }] } } : world(path, params)));
  const probe = await probeMarketstack(sql, depsOf(s));
  assert.ok(s.calls.length <= PROBE_REQUESTS);
  assert.equal(probe.requests, 8);
  assert.deepEqual(probe.steps.map((x) => [x.id, x.ok]), [["depth", true], ["eod", true], ["eod-again", true], ["tickers", true], ["dividends", true], ["splits", true], ["indexes", false], ["commodities", true]]);
  assert.deepEqual(probe.notOnPlan, ["indexlist"], "a plan refusal in the probe is written down and the probe goes on");
  assert.ok(s.calls.every((c) => !/cik_code|company|submissions|stockprice/.test(c.path)), "EDGAR and the stale real-time endpoint are never asked");
  assert.equal((await readState(sql))!.pausedUntil, null, "and it leaves no pause behind: the step can run straight after");
  assert.ok(!JSON.stringify(probe).includes(FAKE));
  assert.ok(!JSON.stringify(probe).includes("4321.5"), "no price is kept by the probe");
  assert.match(probe.summary, /8 requests made, counted here as 13\. The provider sent no count of its own\. Requests are counted per symbol/);
  assert.equal(await setMarketstackPlan(sql, "platinum", NOW), null);
  assert.equal((await setMarketstackPlan(sql, "basic", NOW))?.plan, "basic");
  assert.equal((await setMarketstackCost(sql, "request", NOW))?.cost, "request");
  assert.equal(mergeState({ plan: "nonsense" as never }).plan, "professional");
});

// ------------------------------------------------------------------ the accuracy gate (pure)
test("the gate: a field is shown only after a large enough comparison at or under its bar", () => {
  const ms: Bar[] = parseEod({ data: [eodRow("T", "2026-12-07", 400), eodRow("T", "2026-12-08", 100, { split_factor: 4, dividend: 0.3 }), eodRow("T", "2026-12-09", 110)] });
  const win = { from: "2026-12-01", to: "2026-12-09" };
  const same = compareTicker("T", ms, { closes: [{ day: "2026-12-07", close: 100 }, { day: "2026-12-08", close: 100.2 }, { day: "2026-12-09", close: 110 }], splits: [{ day: "2026-12-08", factor: 4 }], dividends: [{ day: "2026-12-08", amount: 0.3 }] }, [{ day: "2026-12-09", close: 110.5 }], win);
  assert.deepEqual([same.close, same.split.disagree, same.dividend.disagree, same.alpaca.n], [{ n: 3, disagree: 0, examples: [] }, 0, 0, 1]);
  const off = compareTicker("T", ms, { closes: [{ day: "2026-12-07", close: 400 }], splits: [], dividends: [{ day: "2026-12-08", amount: 0.6 }] }, null, win);
  assert.deepEqual([off.close.disagree, off.split, off.dividend.n, off.dividend.disagree], [1, { n: 1, disagree: 1, examples: ["T split near 2026-12-08: only Marketstack"] }, 2, 2]);
  const many = (c: Partial<TickerCheck>): TickerCheck[] => Array.from({ length: 200 }, (_, i) => ({ symbol: `S${i}`, close: { n: 250, disagree: 0, examples: [] }, split: { n: 1, disagree: 0, examples: [] }, dividend: { n: 4, disagree: 0, examples: [] }, alpaca: { n: 250, disagree: 2, examples: [] }, ...c }));
  const good = judge(many({}), win, "2026-12-10T00:00:00Z");
  assert.deepEqual([good.fields.close.pass, good.fields.split.pass, good.fields.dividend.pass], [true, true, true]);
  assert.deepEqual(gate("close", "on", good), { shown: true, why: null, checked: true });
  assert.equal(gate("close", "research", good).shown, false);
  // Owner 2026-12-14: not compared yet, or compared on too little, is shown labelled "not yet cross-checked".
  assert.deepEqual([gate("close", "on", null).shown, gate("close", "on", null).checked], [true, false]);
  const thin = judge(many({}).slice(0, 140), win, "x");
  assert.deepEqual([gate("close", "on", thin).shown, gate("close", "on", thin).checked], [true, false]);
  assert.equal(msLabel(gate("close", "on", thin)), "Marketstack, not yet cross-checked");
  assert.equal(msLabel(gate("close", "on", good)), "Marketstack, end of day");
  const bad = judge(many({ close: { n: 250, disagree: 5, examples: ["x"] } }), win, "2026-12-10T00:00:00Z");
  assert.equal(bad.fields.close.pass, false);
  assert.match(gate("close", "on", bad).why ?? "", /2\.00% disagree, over the 1% bar/);
  assert.equal(gate("close", "on", bad).shown, false, "a field that failed its bar stays hidden");
  assert.equal(judge(many({}).slice(0, 20), win, "x").fields.close.pass, false, "too small a sample never passes");
  assert.match(accuracyTable(good), /Closes vs Yahoo \| 50,000 \| 0 \| 0\.00% \| passed: may be shown/);
});

// ------------------------------------------------------------------ stage B: the comparison, the fill, the third print, the later tabs
const weekdays = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) if ([1, 2, 3, 4, 5].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const DAYS = weekdays("2026-06-01", "2026-12-09");
const SPLIT_DAY = "2026-09-01";
const DIV_DAYS = ["2026-08-14", "2026-11-13"];
const idOf = (symbol: string) => Number(symbol.slice(1));
/** 200 stored tickers S1..S200: a flat close of 10 + i, two dividends each, and a 2-for-1 split for the first 20. */
async function seedSample(sql: Sql): Promise<void> {
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank, hist_status) select 'S' || i, 'S' || i, i, 'stored' from generate_series(1, 200) i`;
  await sql`
    insert into marketstack_eod (symbol, day, close, volume, split_factor, dividend)
    select 'S' || i, d::date, 10 + i, 1000, case when i <= 20 and d::date = ${SPLIT_DAY}::date then 2 else 1 end, case when d::date = any(${DIV_DAYS}::date[]) then 0.5 else 0 end
    from generate_series(1, 200) i, unnest(${DAYS}::text[]) d`;
}
/** What Yahoo would show for the same ticker: closes on today's share basis, the same events. `wrong` shifts every close by 3%. */
const yahooFor = (symbol: string, wrong = false) => {
  const i = idOf(symbol);
  return {
    closes: DAYS.map((day) => ({ day, close: ((10 + i) / (i <= 20 && day < SPLIT_DAY ? 2 : 1)) * (wrong ? 1.03 : 1) })),
    splits: i <= 20 ? [{ day: SPLIT_DAY, factor: 2 }] : [],
    dividends: DIV_DAYS.map((day) => ({ day, amount: 0.5 })),
  };
};
const noRequests = stub(() => { throw new Error("no Marketstack request is expected here"); });
async function accuracyOnly(sql: Sql): Promise<void> {
  await setMarketstackMode(sql, true, NOW);
  for (const st of ["directory", "eod", "history", "misc"]) await setMarketstackStep(sql, st, false, NOW);
}

test("the accuracy step: ten tickers a pass against Yahoo and Alpaca, no Marketstack request, then the verdict opens the loaders", async () => {
  const sql = await migratedDb();
  await seedSample(sql);
  await accuracyOnly(sql);
  assert.equal((await readState(sql))!.steps.accuracy, true, "on by default once the step is on");
  const asked: string[] = [];
  const alpacaAsked: number[] = [];
  const deps = { yahoo: async (s: string) => { asked.push(s); return yahooFor(s); }, alpaca: async (ss: readonly string[]) => { alpacaAsked.push(ss.length); return new Map(ss.map((s) => [s, [{ day: "2026-12-09", close: 10 + idOf(s) }]])); } };
  const one = await pass(sql, noRequests, deps);
  assert.match(one.note, /accuracy comparison: 10 of 200 tickers compared \(0 requests/);
  const during = await marketstackCloses(sql, "S1");
  assert.deepEqual([during.shown, during.checked, during.source], [true, false, "Marketstack, not yet cross-checked"], "shown, labelled, while the comparison runs");
  let last = one.note;
  for (let i = 0; i < 19; i++) last = (await pass(sql, noRequests, deps)).note;
  assert.match(last, /accuracy comparison done: close passed, split passed, dividend passed/);
  assert.equal(new Set(asked).size, 200);
  assert.equal(asked.length, 200, "each ticker asked of Yahoo once");
  assert.deepEqual(alpacaAsked, Array.from({ length: 20 }, () => 10));
  const health = (await marketstackHealth(sql, depsOf(noRequests))) as { accuracy: { fields: Record<string, { n: number; disagree: number; pass: boolean }>; alpaca: { n: number }; table: string }; display: Record<string, { shown: boolean }> };
  assert.deepEqual([health.accuracy.fields.close.n, health.accuracy.fields.close.disagree], [200 * DAYS.length, 0]);
  assert.deepEqual([health.accuracy.fields.split.n, health.accuracy.fields.dividend.n, health.accuracy.alpaca.n], [20, 400, 200]);
  assert.deepEqual([health.display.close.shown, health.display.split.shown, health.display.dividend.shown], [true, true, true]);
  assert.ok(health.accuracy.table.includes(`| Closes vs Yahoo | ${(200 * DAYS.length).toLocaleString("en-US")} | 0 | 0.00% | passed: may be shown |`));
  // Now a page may have the figures, labelled.
  const shown = await marketstackCloses(sql, "S1", { from: "2026-08-31" });
  // sig24: the closes stand at 11 on both sides of the 2-for-1, so they carry it already; its factor is not applied again.
  assert.deepEqual([shown.shown, shown.source, shown.rows[0]], [true, "Marketstack, end of day", { day: "2026-08-31", close: 11, closeAdj: 11, volume: 1000 }]);
  // Done once: later passes ask nothing more.
  await pass(sql, noRequests, deps);
  assert.equal(asked.length, 200);
});

test("the accuracy step: a source that disagrees keeps its field hidden; a Yahoo refusal pauses the comparison for a day", async () => {
  const sql = await migratedDb();
  await seedSample(sql);
  await accuracyOnly(sql);
  let calls = 0;
  const refused = { yahoo: async () => { calls++; return "refused" as const; }, alpaca: async () => null };
  assert.match((await pass(sql, noRequests, refused)).note, /accuracy comparison paused for a day: Yahoo refused \(0 of 200 compared\)/);
  for (let i = 0; i < 3; i++) await pass(sql, noRequests, refused);
  assert.equal(calls, 1, "one refusal, then no Yahoo request for a day");
  const later = () => NOW + 25 * 3600_000;
  const wrong = { yahoo: async (s: string) => yahooFor(s, true), alpaca: async () => null, now: later };
  let last = "";
  for (let i = 0; i < 20; i++) last = (await runMarketstack(sql, { until: later() + 200_000, source: "test", deps: depsOf(noRequests, wrong) })).note;
  assert.match(last, /accuracy comparison done: close not passed, split passed, dividend passed/);
  const closes = await marketstackCloses(sql, "S1");
  assert.equal(closes.shown, false);
  assert.match(closes.why ?? "", /not shown: 100\.00% disagree, over the 1% bar/);
  assert.equal((await marketstackDividends(sql, "S1")).shown, true, "each field has its own verdict");
});

test("the closes_daily fill: only after closes pass and the switch is on; it adds missing sessions and never changes another reader's row", async () => {
  const sql = await migratedDb();
  await seedSample(sql);
  await accuracyOnly(sql);
  await setMarketstackStep(sql, "fill", true, NOW);
  await sql`insert into closes_daily (symbol, day, close, source) values ('S1', '2026-12-09', 999, 'yahoo-spark')`;
  const deps = { yahoo: async (s: string) => yahooFor(s), alpaca: async () => null };
  await pass(sql, noRequests, deps);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n, 1, "nothing is added before the comparison has passed");
  let last = "";
  for (let i = 0; i < 19; i++) last = (await pass(sql, noRequests, deps)).note;
  assert.match(last, /closes_daily: \d+ missing sessions added for 40 stocks \(Marketstack, end of day/);
  const s1 = await sql<{ day: string; close: number; source: string }>`select day::text as day, close, source from closes_daily where symbol = 'S1' order by day`;
  assert.equal(s1.length, DAYS.length);
  assert.deepEqual([s1[s1.length - 1].close, s1[s1.length - 1].source], [999, "yahoo-spark"], "the row Yahoo wrote is untouched");
  assert.deepEqual([s1[0].close, s1[0].source], [5.5, "marketstack-eod"], "added on today's share basis");
  // With the switch off nothing more is added.
  await setMarketstackStep(sql, "fill", false, NOW);
  const before = (await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n;
  await pass(sql, noRequests, deps);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n, before);
});

test("the price check's third source: the stored close of the last session, only when closed, passed, and like for like", async () => {
  const { marketstackClosePrint } = await import("./marketstack.server.ts");
  const { readPriceCheck } = await import("./price-consensus.server.ts");
  const sql = await migratedDb();
  await seedSample(sql);
  assert.equal(await marketstackClosePrint(sql, "S7", NOW), null, "nothing before the comparison has passed");
  await accuracyOnly(sql);
  for (let i = 0; i < 20; i++) await pass(sql, noRequests, { yahoo: async (s: string) => yahooFor(s), alpaca: async () => null });
  const print = await marketstackClosePrint(sql, "S7", NOW);
  assert.deepEqual([print?.source, print?.price, print?.asOf], ["Marketstack (end of day)", 17, Date.parse("2026-12-09T21:00:00Z")]);
  assert.equal((await marketstackClosePrint(sql, "S7", Date.parse("2026-07-02T12:00:00Z")))?.asOf, Date.parse("2026-07-01T20:00:00Z"), "summer time: the close is 20:00 UTC");
  assert.equal(await marketstackClosePrint(sql, "NOPE", NOW), null);
  const close = Date.parse("2026-12-09T21:00:00Z");
  const yahoo = (async () => new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 17, regularMarketTime: close / 1000 } }] } }), { status: 200 })) as unknown as typeof fetch;
  const base = { fetch: yahoo, now: () => NOW, sql: null, marketstack: async () => print };
  const atClose = await readPriceCheck("ZZA", "equity", { ...base, open: false, alpaca: async () => ({ source: "Alpaca (IEX)", price: 17.01, asOf: close - 1000, readAt: NOW }) });
  assert.deepEqual(atClose?.prints.map((p) => p.source), ["Alpaca (IEX)", "Yahoo", "Marketstack (end of day)"]);
  const afterHours = await readPriceCheck("ZZB", "equity", { ...base, open: false, alpaca: async () => ({ source: "Alpaca (IEX)", price: 19, asOf: close + 2 * 3600_000, readAt: NOW }) });
  assert.deepEqual(afterHours?.prints.map((p) => p.source), ["Alpaca (IEX)", "Yahoo"], "an after-hours print is never judged against the close");
  const inSession = await readPriceCheck("ZZC", "equity", { ...base, open: true, alpaca: async () => ({ source: "Alpaca (IEX)", price: 17, asOf: NOW, readAt: NOW }) });
  assert.ok(!inSession?.prints.some((p) => p.source.startsWith("Marketstack")), "never while the market is open");
});

test("the later tabs' stores: indexes and bonds once a day, one commodity a pass, a fund counted as 20, an unknown name never asked twice", async () => {
  const sql = await migratedDb();
  const answer = (path: string, params: URLSearchParams): Answer => {
    if (path === "/v2/indexlist") return { status: 200, body: page([{ benchmark: "S&P 500" }, { benchmark: "Obscure Index" }]) };
    if (path === "/v2/indexinfo") return { status: 200, body: [{ benchmark: params.get("index"), price: "6000", date: "2026-12-09" }] };
    if (path === "/v2/bond") return params.get("country") === "india" ? { status: 404 } : { status: 200, body: page([{ country: params.get("country"), yield: "4.1", date: "2026-12-09" }]) };
    if (path === "/v2/commodities") return { status: 200, body: { data: [{ commodity_name: params.get("commodity_name"), commodity_price: "4000" }] } };
    if (path === "/v2/etfholdings") return { status: 200, body: { basics: { fund_name: "SPY" }, output: { attributes: { ticker: "SPY" }, holdings: [{ investment_security: { name: "Apple", pct_val: "7" } }] } } };
    return world(path, params);
  };
  const s = stub(answer);
  await setMarketstackMode(sql, true, NOW);
  for (const st of ["eod", "history", "accuracy"]) await setMarketstackStep(sql, st, false, NOW);
  const first = await pass(sql, s, {}, { maxRequests: 150 });
  assert.match(first.note, /later tabs' stores: 13 read/);
  const paths = (list: typeof s.calls) => list.map((c) => c.path.replace("/v2/", ""));
  assert.deepEqual(paths(s.calls).filter((p) => !["exchanges", "tickerslist"].includes(p)), ["indexlist", "currencies", "timezones", "bondlist", "etflist", "indexinfo", ...Array.from({ length: 10 }, () => "bond"), "commodities", "etfholdings"]);
  // 2 directory pages + 12 single requests + one commodity + one fund at 20; stocks6: currencies, time zones and the
  // bond list (one each) and the fund list (20), once a month (this stub answers them 404).
  assert.equal(await monthUsed(sql), 2 + 12 + 1 + 20 + 3 + 20);
  assert.deepEqual((await sql<{ kind: string; n: number }>`select kind, count(*)::int as n from marketstack_misc group by kind order by kind`).map((r) => [r.kind, r.n]), [["bond", 9], ["commodity", 1], ["etf-holdings", 1], ["index", 1], ["index-list", 1]]);
  const { marketstackMisc } = await import("./marketstack.server.ts");
  const held = await marketstackMisc(sql, "etf-holdings", "SPY");
  assert.deepEqual([held.shown, held.day, held.source], [true, "2026-12-10", "Marketstack, not yet cross-checked"], "kept under the day it was read, and shown labelled (owner 2026-12-14)");
  // Two minutes later, the same day: only the next commodity (one a minute at most); India's bond is not asked again.
  const second = stub(answer);
  await runMarketstack(sql, { until: NOW + 120_000 + 200_000, source: "test", maxRequests: 150, deps: depsOf(second, { now: () => NOW + 120_000 }) });
  assert.deepEqual(second.calls.map((c) => [c.path, c.params.get("commodity_name")]), [["/v2/commodities", "silver"]]);
});

// ------------------------------------------------------------------ marketstack2c (2026-12-12): spellings, empty history reads, the exchange list
test("spellings: a foreign listing is asked with its exchange's suffix, a class share with a hyphen; the old form is only the fallback", () => {
  assert.deepEqual(askForms("SHEL.XLON", "world"), ["SHEL.L", "SHEL.XLON"]);
  assert.deepEqual(askForms("sap.xetra", "world"), ["SAP.DE", "SAP.XETRA"]);
  assert.deepEqual(askForms("7203.XTKS", "world"), ["7203.T", "7203.XTKS"]);
  assert.deepEqual(askForms("NOVO-B.XCSE", "world"), ["NOVO-B.CO", "NOVO-B.XCSE"]);
  assert.deepEqual(askForms("ABC.XXXX", "world"), ["ABC.XXXX"], "an exchange with no known suffix is asked as it is");
  assert.deepEqual(askForms("BRK.B", "us"), ["BRK-B", "BRK.B"]);
  assert.deepEqual(askForms("AAPL", "us"), ["AAPL"]);
  // Every foreign listing the site asks for has a suffix form.
  for (const w of MS_SYMBOLS) assert.equal(askForms(w, "world").length, 2, w);
  assert.equal(shapeOf(withKey(urls.eod(["BRK-B"], null, null, 0, "DESC"), FAKE)), "/eod?symbols=BRK-B&limit=1000&offset=0&sort=DESC&access_key=…");
  assert.equal(errorCodeOf(JSON.stringify({ error: { code: "validation_error", message: "x" } })), "validation_error");
  assert.equal(errorCodeOf("<html>"), null);
});

const VALIDATION = { error: { code: "validation_error", message: "Request failed with validation error" } };
/** A Marketstack where: OLD answers only the plain newest-first request, BRK only in its dotted spelling, NIL never. */
const picky = (path: string, params: URLSearchParams): Answer => {
  if (path !== "/v2/eod") return world(path, params);
  const symbols = (params.get("symbols") ?? "").split(",");
  const windowed = params.get("date_from") != null;
  if (symbols.length > 1 || (windowed && params.get("sort") === "DESC")) return { status: 200, body: page([]) };
  const sym = symbols[0];
  if (sym === "OLD") return windowed ? { status: 422, body: VALIDATION } : { status: 200, body: page([eodRow("OLD", "2026-12-09", 9), eodRow("OLD", "2026-12-08", 8), eodRow("OLD", "2001-01-02", 1)]) };
  if (sym === "BRK.B" && !windowed) return { status: 200, body: page([eodRow("BRK.B", "2026-12-09", 500)]) };
  if (sym === "NIL") return windowed ? { status: 200, body: page([]) } : { status: 404, body: { error: { code: "not_found_error" } } };
  return { status: 200, body: page([]) };
};
const PICKY_MASTER = [{ symbol: "BRK-B", kind: "s", etf: false }, { symbol: "NIL", kind: "s", etf: false }, { symbol: "OLD", kind: "s", etf: false }];
async function pickyDb() {
  const sql = await migratedDb();
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await setMarketstackStep(sql, "eod", false, NOW);
  return sql;
}

test("an empty history read is tried again, plainer and then in the other spelling, before the ticker is called empty; every request is written down", async () => {
  const sql = await pickyDb();
  const s = stub(picky);
  const run = await pass(sql, s, { master: async () => PICKY_MASTER, world: [] }, { maxRequests: 150, maxHistory: 20 });
  assert.match(run.note, /history: 3 tickers read this pass \(2 stored, 1 empty\); in all 2 stored, 1 empty, 0 failed; e\.g\. NIL empty: NIL 200, 0 rows, then NIL 404 not_found_error, 0 rows/);
  const hist = s.calls.filter((c) => c.path === "/v2/eod").map((c) => `${c.params.get("symbols")} ${c.params.get("date_from") ? "window" : "newest"} ${c.params.get("sort")}`);
  assert.deepEqual(hist, ["BRK-B window ASC", "BRK-B newest DESC", "BRK.B newest DESC", "NIL window ASC", "NIL newest DESC", "OLD window ASC", "OLD newest DESC"]);
  const q = await sql<{ symbol: string; ms_symbol: string; hist_status: string; n: number | null; first: string | null }>`select q.symbol, q.ms_symbol, q.hist_status, b.n, b.first_day::text as first from marketstack_queue q left join marketstack_bars b using (symbol) order by q.symbol`;
  // The spelling that answered is kept for the daily requests; rows older than the window are not stored.
  assert.deepEqual(q.map((r) => [r.symbol, r.ms_symbol, r.hist_status, r.n, r.first?.slice(0, 10) ?? null]), [["BRK.B", "BRK.B", "stored", 1, "2026-12-09"], ["NIL", "NIL", "empty", null, null], ["OLD", "OLD", "stored", 2, "2026-12-08"]]);
  // Counted: every one of the seven history requests and the two event lists of each stored ticker; 3 directory pages.
  assert.equal(await monthUsed(sql), 2 + 7 + 4);
  const why = (await readHistoryWhy(sql))!;
  assert.deepEqual(why.reasons, { "404 not_found_error, 0 rows": 1 });
  assert.deepEqual(why.empties.map((e) => [e.symbol, e.tries.map((x) => [x.how, x.asked, x.status, x.code, x.rows, x.shape])]), [["NIL", [["window", "NIL", 200, null, 0, "/eod?symbols=NIL&date_from=2011-12-10&date_to=2026-12-11&limit=1000&offset=0&sort=ASC"], ["newest", "NIL", 404, "not_found_error", 0, "/eod?symbols=NIL&limit=1000&offset=0&sort=DESC"]]]]);
  assert.deepEqual(why.rescued.map((e) => [e.symbol, e.tries.map((x) => `${x.asked} ${x.status} ${x.code ?? ""} ${x.rows}`)]), [["OLD", ["OLD 422 validation_error 0", "OLD 200  3"]], ["BRK.B", ["BRK-B 200  0", "BRK-B 200  0", "BRK.B 200  1"]]]);
  const state = (await readState(sql))!;
  assert.deepEqual([state.history.stored, state.history.empty, state.history.retried, state.queue.histTodo], [2, 1, 2, 0]);
  const health = (await marketstackHealth(sql, depsOf(s))) as { history: { empty: number; whyEmpty: { reasons: Record<string, number>; latest: unknown[] } }; text: string; updates: string };
  assert.equal(health.history.empty, 1);
  assert.equal(health.history.whyEmpty.latest.length, 1);
  assert.match(health.text, /2 only on a second spelling or a plainer request/);
  assert.match(health.updates, /^All 3 US listings and all 0 foreign listings get a new end-of-day price after every session\.$/);
  assert.ok(!JSON.stringify([health, why, run]).includes(FAKE));
});

test("history-again puts empty and failed tickers back in the queue, and the retries can never pass the month's stop", async () => {
  const sql = await pickyDb();
  const s = stub(picky);
  const deps = { master: async () => PICKY_MASTER, world: [] as string[] };
  await pass(sql, s, deps, { maxRequests: 150, maxHistory: 20 });
  await sql`update marketstack_queue set hist_status = 'failed', hist_tries = 3 where symbol = 'OLD'`;
  const r = await resetMarketstackHistory(sql, NOW);
  assert.deepEqual([r.reset, r.state?.queue.histTodo, r.state?.history.empty, r.state?.history.failed, r.state?.history.emptyRun], [2, 2, 0, 0, 0]);
  assert.equal(await readHistoryWhy(sql), null, "the reasons kept under the old verdicts are cleared");
  assert.deepEqual((await sql<{ symbol: string; hist_status: string; hist_tries: number }>`select symbol, hist_status, hist_tries from marketstack_queue order by symbol`).map((x) => [x.symbol, x.hist_status, Number(x.hist_tries)]), [["BRK.B", "stored", 0], ["NIL", "todo", 0], ["OLD", "todo", 0]]);
  // One unit left in the month: the first request for NIL is made, its retry is not, and NIL is NOT called empty.
  await setUsed(sql, HARD_STOP - 1);
  const before = s.calls.length;
  const run = await pass(sql, s, deps, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, before + 1);
  assert.equal(await monthUsed(sql), HARD_STOP);
  assert.match(run.note, /waits: /);
  assert.equal((await sql<{ hist_status: string }>`select hist_status from marketstack_queue where symbol = 'NIL'`)[0].hist_status, "todo");
  // A history part that switched itself off over a run of empties is switched back on by the reset.
  await sql`update marketstack_queue set hist_status = 'empty' where symbol = 'NIL'`;
  await setMarketstackStep(sql, "history", false, NOW);
  await sql`update kv set value = jsonb_set(value::jsonb, '{note}', '"25 tickers in a row had no history"') where key = 'marketstack-state'`;
  assert.equal((await resetMarketstackHistory(sql, NOW)).state?.steps.history, true);
});

test("a state kept by the second build: the work list is rebuilt in the new spellings and verdicts reached under the old ones are taken back", async () => {
  const healed = mergeState({ v: 2, on: true, steps: { history: false }, note: "25 tickers in a row had no history", queue: { builtAt: "2026-12-12T10:00:00.000Z", us: 3, world: 1, rankedAt: null }, history: { stored: 1, empty: 19, failed: 0, emptyRun: 19 } } as never);
  assert.deepEqual([healed.v, healed.queue.builtAt, healed.history.emptyRun, healed.steps.history, healed.note, healed.queue.us], [3, null, 0, true, null, 3]);
  assert.equal(mergeState({ v: 2, steps: { history: false }, note: null } as never).steps.history, false, "a part switched off by hand stays off");
  assert.equal(mergeState({ v: 3, queue: { builtAt: "x" } } as never).queue.builtAt, "x");
  const sql = await migratedDb();
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  // As the second build left it: the old spellings, the foreign listing and the class share called empty, no price.
  await sql`update marketstack_queue set ms_symbol = symbol, hist_status = 'empty', eod_day = null where symbol in ('SHEL.XLON', 'BRK.B')`;
  await sql`update kv set value = (value::jsonb - 'v') || '{"v":2}'::jsonb where key = 'marketstack-state'`;
  await sql`update marketstack_queue set eod_asked = '2026-12-09'`;
  const before = s.calls.length;
  const run = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.match(run.note, /work list built: 3 US listings/);
  assert.match(run.note, /end of day 2026-12-09: 2 most-traded and foreign names asked \(2 rows\)/, "the two with no price are asked for again in the new spelling, the others are not");
  assert.deepEqual(s.calls.slice(before).filter((c) => c.path === "/v2/eod" && c.params.get("sort") === "ASC").map((c) => c.params.get("symbols")), ["SHEL.L", "BRK-B"]);
  assert.deepEqual((await sql<{ symbol: string; ms_symbol: string; hist_status: string }>`select symbol, ms_symbol, hist_status from marketstack_queue order by symbol`).map((x) => [x.symbol, x.ms_symbol, x.hist_status]), [["AAPL", "AAPL", "stored"], ["BRK.B", "BRK-B", "stored"], ["SHEL.XLON", "SHEL.L", "stored"], ["SPY", "SPY", "empty"]]);
});

test("a foreign listing's row is never read as the US listing of the same symbol", async () => {
  const sql = await migratedDb();
  const s = stub((path, params) => {
    if (path !== "/v2/eod") return world(path, params);
    const symbols = (params.get("symbols") ?? "").split(",");
    // The provider names the Frankfurt listing by its bare symbol.
    return { status: 200, body: page(symbols.map((x) => (x === "SAP.DE" ? eodRow("SAP", "2026-12-09", 200, { exchange: "XETR" }) : eodRow(x, "2026-12-09", 250)))) };
  });
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await setMarketstackStep(sql, "history", false, NOW);
  await pass(sql, s, { master: async () => [{ symbol: "SAP", kind: "s", etf: false }], world: ["SAP.XETRA"] }, { maxRequests: 150 });
  assert.deepEqual(s.calls.filter((c) => c.path === "/v2/eod").map((c) => c.params.get("symbols")), ["SAP.DE", "SAP"]);
  assert.deepEqual((await sql<{ symbol: string; close: number }>`select symbol, close from marketstack_eod order by symbol`).map((r) => [r.symbol, Number(r.close)]), [["SAP", 250], ["SAP.XETRA", 200]]);
});

test("the exchange list: a month whose pass went past it with nothing stored reads it again once, and says why when it cannot be read", async () => {
  const sql = await migratedDb();
  let shape: "ok" | "nomic" = "nomic";
  const s = stub((path, params) => (path === "/v2/exchanges" && shape === "nomic" ? { status: 200, body: page([{ name: "NASDAQ", exchange_mic: "XNAS", acronym: "NASDAQ" }]) } : world(path, params)));
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await setMarketstackStep(sql, "history", false, NOW);
  await setMarketstackStep(sql, "eod", false, NOW);
  // First pass: the list's rows cannot be read; the reason names the fields that did come.
  const first = await pass(sql, s);
  assert.match(first.note, /directory: 2 pages read \(0 exchanges, 3 tickers so far\)/);
  assert.equal((await readState(sql))!.dir.exNote, `the exchange list's rows have no "mic"; their fields: name, exchange_mic, acronym`);
  // Next pass, same month: the list is asked for again, once.
  shape = "ok";
  const second = await pass(sql, s);
  assert.match(second.note, /exchange list read again: 2 exchanges/);
  assert.deepEqual([(await readState(sql))!.dir.exchanges, (await readState(sql))!.dir.exNote, (await marketstackListingCounts(sql)).exchanges], [2, null, 2]);
  const before = s.calls.length;
  await pass(sql, s);
  assert.equal(s.calls.length, before, "nothing more is asked");
  // A list that stays unreadable is tried once a month, not every pass.
  const sql2 = await migratedDb();
  const never = stub((path, params) => (path === "/v2/exchanges" ? { status: 200, body: page([]) } : world(path, params)));
  await setMarketstackMode(sql2, true, NOW);
  for (const st of ["misc", "accuracy", "fill", "history", "eod"]) await setMarketstackStep(sql2, st, false, NOW);
  await pass(sql2, never);
  await pass(sql2, never);
  await pass(sql2, never);
  assert.equal(never.calls.filter((c) => c.path === "/v2/exchanges").length, 2);
  const health = (await marketstackHealth(sql2, depsOf(never))) as { directory: { exchanges: number; exchangeNote: string } };
  assert.deepEqual([health.directory.exchanges, health.directory.exchangeNote], [0, "the exchange list answered with no rows"]);
});

// ------------------------------------------------------------------ marketstack3: use all of the allowance (owner 2026-12-14)
test("today's cap spreads what is left of the stop over the days left: an under-spent month catches up, never under 3,333, never past the stop", () => {
  const dec14 = Date.parse("2026-12-14T03:00:00Z");
  assert.equal(daysLeftInMonth(dec14), 18);
  assert.equal(daysLeftInMonth(Date.parse("2026-12-31T23:59:00Z")), 1);
  assert.equal(daysLeftInMonth(Date.parse("2027-02-01T00:00:00Z")), 28);
  // The live figures of 2026-12-14: 5,493 used this month, 908 of them today.
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 5_493 - 908, now: dec14 }), Math.ceil((97_000 - 4_585) / 18));
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 5_493 - 908, now: dec14 }), 5_135);
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 0, now: Date.parse("2027-01-01T00:00:00Z") }), DAY_FLOOR, "a fresh 31-day month: 97,000 / 31 = 3,130, so the floor");
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 96_000, now: Date.parse("2026-12-20T00:00:00Z") }), 1_000, "never past the stop");
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 97_000, now: dec14 }), 0);
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 0, now: Date.parse("2026-12-31T00:00:00Z") }), 97_000, "the last day may spend all that is left");
  assert.equal(dayCapFor({ cap: 97_000, usedBeforeToday: 4_585, now: dec14, providerLeft: 18_000 }), 3_333, "Marketstack's own count (its billing month) can only lower the spread");
  assert.equal(dayCapFor({ cap: 970, usedBeforeToday: 0, now: dec14 }), 54, "a small plan spreads its own stop");
  // Summed over a month the caps never pass the stop, whatever was spent each day.
  for (const spendShare of [1, 0.5, 0]) {
    let used = 0;
    for (let d = 1; d <= 31; d++) {
      const cap = dayCapFor({ cap: 97_000, usedBeforeToday: used, now: Date.UTC(2026, 11, d, 12) });
      used += Math.floor(cap * spendShare);
      assert.ok(used <= 97_000, `day ${d}`);
    }
    if (spendShare === 1) assert.equal(used, 97_000, "spending each day's cap ends the month exactly at the stop");
  }
});

test("a run's requests are sized from its time, at a pace under the provider's five a second", () => {
  assert.equal(PER_MINUTE, 150);
  assert.ok(PER_MINUTE / 60 < 5);
  assert.equal(requestsFor(240_000), 600);
  assert.equal(ROUTE_REQUESTS, 600);
  assert.equal(requestsFor(0), 1);
});

test("a lane's day: history (while fetched) and the directory may take today's cap; the others a twentieth of their month", () => {
  assert.equal(laneDayFor("history", 77_584, "backfill", 5_135), 5_135);
  assert.equal(laneDayFor("history", 1_940, "steady", 5_135), 97);
  assert.equal(laneDayFor("directory", 970, "backfill", 5_135), 970);
  assert.equal(laneDayFor("daily", 11_640, "backfill", 5_135), 582, "one session's daily names (529) fit");
  assert.equal(laneDayFor("probe", 16, "backfill", 5_135), 16);
});

test("the pace line: used today and this month against the stop, the projected end of the month, history N of M with an ETA", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  const budget = planBudget("professional", "symbol", { us: 12_921, world: 60, histTodo: 12_843 });
  const p = paceOf({ now, usedMonth: 5_493, usedToday: 908, budget, history: { stored: 138, empty: 0, failed: 0, todo: 12_843 } });
  assert.equal(p.dayCap, 5_135);
  assert.equal(p.projected, 97_000, "if each day's cap is spent the month ends at the stop");
  assert.equal(p.projectedAtPace, Math.round((5_493 / 13.5) * 31));
  assert.deepEqual([p.historyDone, p.historyOf], [138, 12_981]);
  assert.equal(p.historyTickersADay, Math.floor((5_135 * budget.lanes.history) / 97_000 / 6));
  assert.equal(p.historyDays, Math.ceil(12_843 / p.historyTickersADay));
  assert.match(p.text, /^Marketstack: 908 of 5,135 used today, 5,493 of 97,000 this month \(the site's stop\)\. Today: \d+% of the cap spent with \d+% of the UTC day gone \((on course to spend it|behind: [^)]*)\)\. If each day's cap is spent the month ends at about 97,000; at the pace so far, about 12,614\. 15-year history: 138 of 12,981 listings read; at about 410 a day the rest take 32 days \(about 2027-01-15\)\.$/);
  const done = paceOf({ now, usedMonth: 0, usedToday: 0, budget: planBudget("professional", "symbol", { us: 10, world: 0, histTodo: 0 }), history: { stored: 10, empty: 0, failed: 0, todo: 0 } });
  assert.match(done.text, /15-year history: all 10 listings read\.$/);
});

test("older bars for a chart: before the other source's first day only, on today's share basis", () => {
  const bars = parseEod({ data: [eodRow("S", "2010-01-04", 400, { high: 410, low: 390, open: 395, volume: 100 }), eodRow("S", "2014-06-09", 100, { split_factor: 4 }), eodRow("S", "2016-12-12", 120)] });
  const older = olderBars(bars, "2016-12-12");
  assert.deepEqual(older.map((b) => [new Date(b.t).toISOString().slice(0, 10), b.c, b.h, b.l, b.o, b.v]), [["2010-01-04", 100, 102.5, 97.5, 98.75, 400], ["2014-06-09", 100, 100, 100, 100, 1000]]);
  assert.deepEqual(olderBars(bars, "2010-01-01"), []);
});

test("a pass spends today's caught-up cap, past the old 3,333, and history comes after the closes", async () => {
  const sql = await migratedDb();
  // 2026-12-10, 22 days left; 1,000 used before today: today's cap is (97,000 - 1,000) / 22 = 4,364.
  await setUsed(sql, 1_000);
  assert.equal(await todayCap(sql, "professional", NOW), 4_364);
  await sql`insert into api_quota (id, win, period, used, cap) values ('marketstack', 'day', '2026-12-10', 3_400, 3333)`;
  await sql`update api_quota set used = 4_400 where id = 'marketstack' and win = 'month'`;
  assert.equal(await todayCap(sql, "professional", NOW), 4_364, "the spread is of what was left when today began");
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  for (const st of ["accuracy", "fill"]) await setMarketstackStep(sql, st, false, NOW);
  const run = await pass(sql, s, {}, { maxRequests: ROUTE_REQUESTS, maxHistory: 500 });
  assert.doesNotMatch(run.note, /today's cap/);
  assert.ok(run.requests > 0);
  const firstHistory = s.calls.findIndex((c) => c.path === "/v2/eod" && c.params.get("sort") === "ASC");
  const lastClose = s.calls.map((c, i) => (c.path === "/v2/eod" && c.params.get("sort") === "DESC" && c.params.get("date_from") ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
  assert.ok(lastClose < firstHistory, "the session's closes are asked before any history");
  const pace = await marketstackPace(sql, NOW);
  assert.equal(pace.dayCap, 4_364);
  const dayUsed = Number((await sql<{ used: number }>`select used from api_quota where id = 'marketstack' and win = 'day'`)[0].used);
  assert.ok(dayUsed > 3_400, "units were taken past the old day's cap of 3,333");
  assert.equal(pace.usedToday, dayUsed);
});

test("marketstack.yml runs every 30 minutes and the route asks for a time-sized run", async () => {
  const { readFileSync } = await import("node:fs");
  const yml = readFileSync(new URL("../../.github/workflows/marketstack.yml", import.meta.url), "utf8");
  assert.match(yml, /cron: "11,41 \* \* \* \*"/);
  assert.doesNotMatch(yml, /150 requests/);
  const jobs = readFileSync(new URL("../routes/api/jobs.ts", import.meta.url), "utf8");
  assert.match(jobs, /maxRequests: m\.ROUTE_REQUESTS, maxHistory: m\.ROUTE_HISTORIES/);
});

// ------------------------------------------------------------------ the live-endpoints probe (infra-a, 2026-12-14)
test("live probe (pure): the newest time stamp in an answer, and a verdict that calls a seven-month-old trade stale", () => {
  assert.equal(newestStamp({ data: { symbol: "AAPL", trade_last: "2026-05-08 17:00:00", price: 1 } }), "2026-05-08T17:00:00.000Z");
  assert.equal(newestStamp({ data: [{ date: "2026-12-11T20:45:00+0000" }, { date: "2026-12-11T20:30:00+0000" }] }), "2026-12-11T20:45:00.000Z");
  assert.equal(newestStamp({ data: [] }), null);
  assert.equal(newestStamp(null), null);
  const now = Date.parse("2026-12-14T15:00:00Z");
  const stale = liveVerdict("2026-05-08T17:00:00.000Z", now);
  assert.equal(stale.current, false);
  assert.equal(stale.ageDays, 219);
  assert.match(stale.verdict, /^answers, but its newest is 2026-05-08 17:00 UTC, 219 days old: not usable as a live price$/);
  const fresh = liveVerdict("2026-12-11T20:45:00.000Z", now);
  assert.equal(fresh.current, true, "a Friday close read on Monday is current (weekend)");
  assert.match(fresh.verdict, /^on this plan and current \(newest 2026-12-11 20:45 UTC\)$/);
  assert.match(liveVerdict(null, now).verdict, /no time stamp/);
});

test("live probe: two requests (real-time price, latest intraday bar), facts only, kept apart from the main probe", async () => {
  const sql = await migratedDb();
  const s = stub((path) =>
    path === "/v2/stockprice" ? { status: 200, body: { data: { symbol: "AAPL", trade_last: "2026-05-08 17:00:00", price: 4321.5 } } }
    : path === "/v2/intraday/latest" ? { status: 403, body: NOT_ON_PLAN }
    : { status: 500 });
  const live = await probeMarketstackLive(sql, depsOf(s));
  assert.deepEqual(s.calls.map((c) => c.path), ["/v2/stockprice", "/v2/intraday/latest"]);
  assert.ok(s.calls.every((c) => c.keyed));
  assert.equal(live.requests, 2);
  assert.deepEqual(live.steps.map((x) => [x.id, x.ok]), [["stockprice", true], ["intraday", false]]);
  assert.match(live.steps[0].verdict, /^answers, but its newest is 2026-05-08 17:00 UTC, \d+ days old/);
  assert.match(live.steps[1].verdict, /not on this plan/);
  assert.ok(!JSON.stringify(live).includes("4321.5"), "no price is kept");
  assert.ok(!JSON.stringify(live).includes(FAKE));
  assert.match(live.summary, /^Real-time price: answers, but its newest is .*; intraday \(15 min\): not on this plan/);
  assert.equal((await readProbeLive(sql))?.at, live.at, "kept for health");
  const health = (await marketstackHealth(sql, { env: { Marketstack_DATA: FAKE }, now: () => NOW })) as { probeLive?: { summary: string } | null };
  assert.equal(health.probeLive?.summary, live.summary);
});

// stocks6 (2026-12-14): the live comparison was judged on 140 tickers, not 200. The sample was the first 200 stored
// tickers in a fixed hash order, recomputed each pass while history kept being stored, so newly stored tickers took
// places in it after 60 of its earlier members had been compared; the verdict then found checks for only 140 of them
// ("not enough compared yet: ... across 140 of 150 tickers") and the step never ran again.
test("the accuracy sample stays the tickers it started with while history keeps being stored; a verdict judged on too few tickers is judged again", async () => {
  const sql = await migratedDb();
  await seedSample(sql);
  await accuracyOnly(sql);
  const asked: string[] = [];
  const deps = { yahoo: async (s: string) => { asked.push(s); return yahooFor(s); }, alpaca: async () => null };
  for (let i = 0; i < 10; i++) await pass(sql, noRequests, deps);
  // 100 more tickers have their history stored mid-way (as the history lane goes on).
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank, hist_status) select 'S' || i, 'S' || i, i, 'stored' from generate_series(201, 400) i`;
  await sql`insert into marketstack_eod (symbol, day, close, volume, split_factor, dividend) select 'S' || i, d::date, 10 + i, 1000, 1, case when d::date = any(${DIV_DAYS}::date[]) then 0.5 else 0 end from generate_series(201, 400) i, unnest(${DAYS}::text[]) d`;
  let last = "";
  for (let i = 0; i < 12 && !/comparison done/.test(last); i++) last = (await pass(sql, noRequests, deps)).note;
  assert.match(last, /accuracy comparison done: close passed/);
  const health = (await marketstackHealth(sql, depsOf(noRequests))) as { accuracy: { tickers: number } };
  assert.equal(health.accuracy.tickers, 200, "judged on the whole sample");
  assert.equal(new Set(asked).size, asked.length, "no ticker asked twice");
  // The state the live site is in: a verdict on 140 tickers written, the step marked done. The next pass judges again
  // on the 200 already compared, with no new Yahoo request.
  await sql`update kv set value = jsonb_set(value, '{tickers}', '140') where key = 'marketstack-accuracy'`;
  const before = asked.length;
  const again = await pass(sql, noRequests, deps);
  assert.match(again.note, /accuracy comparison done/);
  assert.equal(asked.length, before);
  assert.equal(((await marketstackHealth(sql, depsOf(noRequests))) as { accuracy: { tickers: number } }).accuracy.tickers, 200);
});

test("the pace line says whether today's cap is being spent", async () => {
  const { todayCourse } = await import("./marketstack.ts");
  const at = (hhmm: string) => Date.parse(`2026-12-14T${hhmm}:00Z`);
  assert.deepEqual(todayCourse(3_813, 5_121, at("13:00")), { onCourse: true, text: "Today: 74% of the cap spent with 54% of the UTC day gone (on course to spend it)." });
  assert.equal(todayCourse(500, 5_121, at("18:00")).onCourse, false);
  assert.match(todayCourse(500, 5_121, at("18:00")).text, /behind: the passes are not running often enough to spend it/);
  assert.equal(todayCourse(5_121, 5_121, at("09:00")).text, "Today's cap is spent.");
  assert.equal(todayCourse(0, 5_121, at("01:00")).onCourse, true, "two hours' slack");
});

test("catalysts6: the weekly 'dividends ahead' read asks once a week for at most 100 payers due within 45 days, counted per symbol", async () => {
  const sql = await migratedDb();
  const s = stub(world);
  await setMarketstackMode(sql, true, NOW);
  for (const st of ["directory", "eod", "history", "accuracy", "fill"]) await setMarketstackStep(sql, st, false, NOW);
  const today = new Date(NOW).toISOString().slice(0, 10);
  const due = new Date(NOW + 10 * 86_400_000).toISOString().slice(0, 10);
  const rows = [
    { s: "AAPL", nextEst: due, freq: "quarterly", variable: false, cap: 3_000_000 },
    { s: "BRK-B", nextEst: due, freq: "quarterly", variable: false, cap: 900_000 },
    { s: "WILD", nextEst: due, freq: "irregular", variable: true, cap: 1 },
  ];
  await sql`insert into kv (key, value, at) values ('dividends-view', ${JSON.stringify({ rows })}::jsonb, now())`;
  await pass(sql, s, {}, { maxRequests: 40 });
  const asked = s.calls.filter((c) => c.path === "/v2/dividends");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].params.get("symbols"), "AAPL,BRK.B");
  assert.equal(asked[0].params.get("date_from"), today);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_dividends`)[0].n, 1);
  await pass(sql, s, {}, { maxRequests: 40 });
  assert.equal(s.calls.filter((c) => c.path === "/v2/dividends").length, 1, "not asked twice in a week");
});

test("the month's last days: history takes only what no other lane can still spend, and never past the stop", () => {
  const lanes = { directory: 970, daily: 11_640, catchup: 19_400, history: 46_544, misc: 2_910, probe: 16, live: 3_880, realtime: 11_640 } as Parameters<typeof historyMonthFor>[0]["lanes"];
  // The status read of 2026-12-30T04:00Z: 77,709 used, history's share spent to the last request.
  const used = { directory: 185, daily: 7_457, catchup: 18_284, history: 46_544, misc: 2_175, probe: 15, live: 1_730, realtime: 1_312 };
  const at = (daysLeft: number, usedMonthAll = 77_709, u: typeof used = used) => historyMonthFor({ cap: 97_000, lanes, usedMonth: u, usedMonthAll, daysLeft });
  const owed = 98 + 1_164 + 1_116 + 292 + 1 + 388 + 1_164;
  assert.equal(at(2), 46_544 + (97_000 - 77_709 - owed));
  assert.equal(at(2) - 46_544 + owed + 77_709, 97_000, "everything still owed and the extra end exactly at the stop");
  assert.equal(at(6), 46_544, "earlier in the month nothing changes");
  assert.equal(at(1, 97_000), 46_544, "at the stop there is nothing over");
  assert.equal(at(2, 95_000), 46_544, "what the other lanes are owed is not taken");
  assert.equal(at(1, 40_000, { ...used, history: 10_000 }) >= 46_544, true, "never less than its own share");
});

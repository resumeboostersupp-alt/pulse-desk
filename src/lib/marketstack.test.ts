// Marketstack on the paid plan (marketstack.ts, marketstack.server.ts). On made-up answers shaped as Marketstack's
// published v2 definition describes them: no Marketstack host is contacted, and the "key" below is a made-up string.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import {
  HARD_STOP, LANES, MS_KEY_NAMES, MS_LICENCE, PLANS, accuracyTable, capsFor, compareTicker, findMarketstackKey, gate, judge, keyLine, mergeState, packBars, pagination, parseDividends, parseEod, parseExchanges, parseSplits, parseTickers, planBudget, rankQueue, splitAdjusted, toMs, unitsFor, unpackBars, urls, usageFromHeaders, withKey,
  type Bar, type TickerCheck,
} from "./marketstack.ts";
import { PROBE_REQUESTS, marketstackCloses, marketstackDividends, marketstackHealth, marketstackListingCounts, probeMarketstack, readState, runMarketstack, setMarketstackCost, setMarketstackMode, setMarketstackPlan, setMarketstackStep, takeUnits, type MsDeps } from "./marketstack.server.ts";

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

test("caps: 80% of the plan and never above 80,000, whatever plan is set", () => {
  assert.equal(HARD_STOP, 80_000);
  assert.deepEqual(capsFor("professional"), { perMonth: 80_000, perDay: 3333, perMinute: 40 });
  assert.equal(capsFor("business").perMonth, 80_000, "a bigger plan does not raise the stop");
  assert.equal(capsFor("basic").perMonth, 8_000);
  assert.equal(capsFor("free").perMonth, 80);
  assert.deepEqual(capsFor("nonsense"), capsFor("professional"));
  for (const p of Object.keys(PLANS)) assert.ok(capsFor(p).perMonth <= HARD_STOP && capsFor(p).perMonth <= 0.8 * PLANS[p as keyof typeof PLANS].perMonth);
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
  assert.equal(s.dailyNames, Math.floor(32_800 / 22) - 60);
  assert.equal(s.catchupNames, 13_000 - s.dailyNames);
  assert.ok((s.catchupNames * 22) / (s.catchupEverySessions ?? 1) <= s.lanes.catchup, "the rest of the list fits its share");
  assert.match(s.text, /stops at 80,000 a month \(the plan allows 100,000/);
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
const take = (sql: Sql, units: number, now = NOW, over: Partial<Parameters<typeof takeUnits>[1]> = {}) => takeUnits(sql, { caps, plan: "professional", lane: "history", laneMonth: 80_000, units, now, ...over });
const setUsed = (sql: Sql, used: number) => sql`insert into api_quota (id, win, period, used, cap) values ('marketstack', 'month', ${MONTH}, ${used}, 80000) on conflict (id, win, period) do update set used = excluded.used`;
const monthUsed = async (sql: Sql) => Number((await sql<{ used: number }>`select used from api_quota where id = 'marketstack' and win = 'month' and period = ${MONTH}`)[0]?.used ?? 0);

test("THE HARD STOP: nothing is taken past 80,000 in a month, whatever cap is passed in", async () => {
  const sql = await migratedDb();
  assert.deepEqual(await take(sql, 5), { ok: true, why: null });
  assert.equal(await monthUsed(sql), 5);
  await setUsed(sql, 79_999);
  assert.equal((await take(sql, 2)).ok, false, "two would pass the stop");
  assert.equal(await monthUsed(sql), 79_999, "a refused take changes nothing");
  assert.equal((await take(sql, 1, NOW + 60_000)).ok, true, "the last one");
  assert.equal(await monthUsed(sql), 80_000);
  for (let i = 0; i < 5; i++) assert.equal((await take(sql, 1, NOW + 120_000 + i)).ok, false);
  assert.equal((await take(sql, 1, NOW + 180_000, { caps: { perMonth: 10_000_000, perDay: 10_000_000, perMinute: 1000 }, laneMonth: 10_000_000 })).ok, false, "a larger cap passed in cannot raise the stop");
  assert.equal(await monthUsed(sql), 80_000);
  assert.match((await take(sql, 1, NOW + 240_000)).why ?? "", /this month's stop of 80,000 is reached/);
  // A new month starts from nothing.
  assert.equal((await take(sql, 1, Date.parse("2027-01-02T12:00:00Z"))).ok, true);
});

test("the count: a day's cap, a minute's cap, a lane's share, the provider's own report, and no database means no request", async () => {
  const sql = await migratedDb();
  assert.equal((await take(sql, 3334)).ok, false, "more than a day's cap in one take");
  for (let i = 0; i < 40; i++) assert.equal((await take(sql, 1)).ok, true);
  assert.match((await take(sql, 1)).why ?? "", /this minute's cap of 40 requests/);
  assert.match((await take(sql, 1, NOW + 60_000, { lane: "probe", laneMonth: 16 })).why ?? "ok", /^ok$/);
  assert.match((await take(sql, 16, NOW + 120_000, { lane: "probe", laneMonth: 16 })).why ?? "", /the probe share of the month \(16\) is spent/);
  await sql`insert into api_quota_provider (id, provider_used, provider_limit, provider_remaining, reported_at) values ('marketstack', 80000, 100000, 20000, ${new Date(NOW).toISOString()}::timestamptz)`;
  assert.match((await take(sql, 1, NOW + 180_000)).why ?? "", /Marketstack's own count says 80% of the plan is used/);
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
    return new Response(a.status === 200 ? JSON.stringify(a.body ?? {}) : null, { status: a.status, headers: a.headers });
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
    return { status: 200, body: page(symbols.filter((s) => s !== "SPY").map((s) => (s.includes(".X") ? eodRow(s.split(".")[0], "2026-12-09", 30, { exchange: s.split(".")[1] }) : eodRow(s, "2026-12-09", 30)))) };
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
  await setUsed(sql, 80_000);
  for (let i = 0; i < 4; i++) assert.match((await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 })).note, /this month's stop of 80,000 is reached/);
  const probe = await probeMarketstack(sql, depsOf(s));
  assert.equal(probe.requests, 0);
  assert.equal(s.calls.length, 0, "not one request left this machine's stub");
  assert.equal(await monthUsed(sql), 80_000);
  // One short of the stop: exactly one single-unit request is made, then nothing more.
  await setUsed(sql, 79_999);
  for (let i = 0; i < 3; i++) await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, 1);
  assert.equal(await monthUsed(sql), 80_000);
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
  assert.match(first.note, /history: 4 tickers read this pass; 3 stored, 1 empty, 0 failed/);
  assert.ok(s.calls.every((c) => c.keyed), "every request carried the key, in its address only");
  const eod = s.calls.find((c) => c.path === "/v2/eod" && c.params.get("sort") === "DESC");
  assert.deepEqual(eod?.params.get("symbols")?.split(",").sort(), ["AAPL", "BRK.B", "SHEL.XLON", "SPY"]);
  assert.equal(eod?.params.get("limit"), "1000");
  // What is stored.
  assert.deepEqual((await sql<{ symbol: string; in_master: boolean }>`select symbol, in_master from marketstack_tickers where us order by symbol`).map((r) => [r.symbol, r.in_master]), [["AAPL", true], ["GONE", false]]);
  assert.deepEqual((await sql<{ symbol: string; d: string }>`select symbol, day::text as d from marketstack_eod order by symbol`).map((r) => [r.symbol, r.d.slice(0, 10)]), [["AAPL", "2026-12-09"], ["BRK.B", "2026-12-09"], ["SHEL.XLON", "2026-12-09"]]);
  assert.deepEqual((await sql<{ symbol: string; hist_status: string; n: number | null }>`select q.symbol, q.hist_status, b.n from marketstack_queue q left join marketstack_bars b using (symbol) order by q.symbol`).map((r) => [r.symbol, r.hist_status, r.n]), [["AAPL", "stored", 3], ["BRK.B", "stored", 3], ["SHEL.XLON", "stored", 3], ["SPY", "empty", null]]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_splits`)[0].n, 3);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_dividends`)[0].n, 3);
  // Counted: 2 directory pages, 4 symbols in one end-of-day request, 4 history reads and 3 x 2 event lists.
  assert.equal(await monthUsed(sql), 2 + 4 + 4 + 6);
  assert.equal(first.requests, 2 + 1 + 4 + 6);
  // The key is nowhere in what was kept.
  const kept = JSON.stringify([await sql`select key, value from kv`, await sql`select * from api_quota`, await sql`select * from marketstack_queue`, first]);
  assert.ok(!kept.includes(FAKE));
  // Again, the same hour: nothing is due, so nothing is asked.
  const before = s.calls.length;
  const second = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, before);
  assert.match(second.note, /^marketstack: nothing due \(0 requests, counted as 0\)/);
  // The loaders hold figures back until the accuracy comparison has passed.
  const shown = await marketstackCloses(sql, "AAPL");
  assert.deepEqual([shown.shown, shown.rows.length, shown.source], [false, 0, "Marketstack, end of day"]);
  assert.match(shown.why ?? "", /comparison with Yahoo and Alpaca has not been run/);
  const research = await marketstackCloses(sql, "aapl", { research: true });
  assert.deepEqual(research.rows.map((r) => [r.day, r.close, r.closeAdj]), [["2011-12-12", 50, 25], ["2020-08-31", 25, 25], ["2026-12-09", 30, 30]]);
  assert.equal((await marketstackDividends(sql, "AAPL", { research: true })).rows[0].payDay, "2026-12-20");
  const counts = await marketstackListingCounts(sql);
  assert.deepEqual([counts.master, counts.masterWithPrice, counts.masterWithHistory, counts.foreignWithPrice, counts.tickers, counts.exchanges], [3, 2, 2, 1, 3, 2]);
  const health = await marketstackHealth(sql, depsOf(s));
  assert.ok(!JSON.stringify(health).includes(FAKE));
  assert.match(String(health.used), /^16 of 80,000 used this month \(the plan allows 100,000\)/);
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

test("refusals: a 401 stops the step, a 429 pauses it for a day, a 403 writes the endpoint down and it is never asked again", async () => {
  for (const [status, expect] of [[401, /stopped: the key was not accepted/], [429, /Marketstack answered 429; no request for a day/]] as const) {
    const sql = await migratedDb();
    const s = stub(() => ({ status }));
    await setMarketstackMode(sql, true, NOW);
    await onlyStore(sql);
    assert.match((await pass(sql, s)).note, expect);
    for (let i = 0; i < 3; i++) await pass(sql, s);
    assert.equal(s.calls.length, 1, `${status}: one request, then none`);
  }
  const sql = await migratedDb();
  const s = stub((path, params) => (path === "/v2/exchanges" ? { status: 403 } : world(path, params)));
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  await pass(sql, s);
  assert.equal(s.calls.length, 1, "after a 403 the host is rested: nothing else is asked this pass");
  assert.deepEqual(Object.keys((await readState(sql))!.restricted), ["exchanges"]);
  // Two hours on: the step goes on with the tickers and never asks the refused endpoint again.
  const later = stub((path, params) => (path === "/v2/exchanges" ? { status: 403 } : world(path, params)));
  await runMarketstack(sql, { until: NOW + 2 * 3600_000 + 200_000, source: "test", maxRequests: 150, deps: depsOf(later, { now: () => NOW + 2 * 3600_000 }) });
  assert.ok(later.calls.length > 0);
  assert.ok(later.calls.every((c) => c.path !== "/v2/exchanges"));
});

test("the probe: eight requests at most, facts only, and the plan and count settings", async () => {
  const sql = await migratedDb();
  const s = stub((path, params) => (path === "/v2/cik_code" ? { status: 403 } : path === "/v2/stockprice" ? { status: 200, body: { data: [{ ticker: "AAPL", price: "201.11", trade_last: "2026-12-10 11:59:58" }] } } : world(path, params)));
  const probe = await probeMarketstack(sql, depsOf(s));
  assert.ok(s.calls.length <= PROBE_REQUESTS);
  assert.equal(probe.requests, 8);
  assert.deepEqual(probe.onPlan, ["eod", "depth", "delisted", "tickers", "dividends", "splits", "stockprice"]);
  assert.deepEqual(probe.notOnPlan, ["edgar"]);
  assert.ok(!JSON.stringify(probe).includes(FAKE));
  assert.ok(!JSON.stringify(probe).includes("201.11"), "no price is kept by the probe");
  assert.match(probe.summary, /8 requests were made here and the site counted 9/);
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
  assert.deepEqual(gate("close", "on", good), { shown: true, why: null });
  assert.equal(gate("close", "research", good).shown, false);
  assert.equal(gate("close", "on", null).shown, false);
  const bad = judge(many({ close: { n: 250, disagree: 5, examples: ["x"] } }), win, "2026-12-10T00:00:00Z");
  assert.equal(bad.fields.close.pass, false);
  assert.match(gate("close", "on", bad).why ?? "", /2\.00% disagree, over the 1% bar/);
  assert.equal(judge(many({}).slice(0, 20), win, "x").fields.close.pass, false, "too small a sample never passes");
  assert.match(accuracyTable(good), /Closes vs Yahoo \| 50,000 \| 0 \| 0\.00% \| passed: may be shown/);
});

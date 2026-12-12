// Marketstack on the paid plan (marketstack.ts, marketstack.server.ts). On made-up answers shaped as Marketstack's
// published v2 definition describes them: no Marketstack host is contacted, and the "key" below is a made-up string.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import {
  HARD_STOP, LANES, MS_KEY_NAMES, MS_LICENCE, PLANS, accuracyTable, capsFor, compareTicker, costFromDrop, findMarketstackKey, gate, judge, keyLine, mergeState, packBars, pagination, parseDividends, parseEod, parseExchanges, parseSplits, parseTickers, planBudget, rankQueue, refusalOf, settleCost, splitAdjusted, toMs, unitsFor, unpackBars, urls, usageFromHeaders, withKey,
  type Bar, type TickerCheck,
} from "./marketstack.ts";
import { PROBE_REQUESTS, clearMarketstackRefusals, marketstackCloses, marketstackDividends, marketstackHealth, marketstackListingCounts, probeMarketstack, readState, runMarketstack, setMarketstackCost, setMarketstackMode, setMarketstackPlan, setMarketstackStep, takeUnits, type MsDeps } from "./marketstack.server.ts";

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
  assert.match(run.note, /history: 4 tickers read this pass; 3 stored/);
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
  assert.deepEqual([old.restricted, old.pausedUntil, old.v, old.on], [{}, null, 2, true]);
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

test("the provider's own count stops the reader at 80% of the plan, whatever the site's own count says", async () => {
  const sql = await migratedDb();
  const s = stub((path, params) => ({ ...world(path, params), headers: { "x-quota-limit": "100000", "x-quota-remaining": "19999" } }));
  await setMarketstackMode(sql, true, NOW);
  await onlyStore(sql);
  const first = await pass(sql, s, {}, { maxRequests: 150, maxHistory: 20 });
  assert.equal(s.calls.length, 1, "the first answer carried the provider's count; nothing was asked after it");
  assert.match(first.note, /Marketstack's own count says 80% of the plan is used this month/);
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
  assert.deepEqual(gate("close", "on", good), { shown: true, why: null });
  assert.equal(gate("close", "research", good).shown, false);
  assert.equal(gate("close", "on", null).shown, false);
  const bad = judge(many({ close: { n: 250, disagree: 5, examples: ["x"] } }), win, "2026-12-10T00:00:00Z");
  assert.equal(bad.fields.close.pass, false);
  assert.match(gate("close", "on", bad).why ?? "", /2\.00% disagree, over the 1% bar/);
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
  assert.equal((await marketstackCloses(sql, "S1")).shown, false, "nothing is shown while the comparison runs");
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
  assert.deepEqual([shown.shown, shown.source, shown.rows[0]], [true, "Marketstack, end of day", { day: "2026-08-31", close: 11, closeAdj: 5.5, volume: 1000 }]);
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
  assert.deepEqual(paths(s.calls).filter((p) => !["exchanges", "tickerslist"].includes(p)), ["indexlist", "indexinfo", ...Array.from({ length: 10 }, () => "bond"), "commodities", "etfholdings"]);
  // 2 directory pages + 12 single requests + one commodity + one fund at 20.
  assert.equal(await monthUsed(sql), 2 + 12 + 1 + 20);
  assert.deepEqual((await sql<{ kind: string; n: number }>`select kind, count(*)::int as n from marketstack_misc group by kind order by kind`).map((r) => [r.kind, r.n]), [["bond", 9], ["commodity", 1], ["etf-holdings", 1], ["index", 1], ["index-list", 1]]);
  const { marketstackMisc } = await import("./marketstack.server.ts");
  const held = await marketstackMisc(sql, "etf-holdings", "SPY");
  assert.deepEqual([held.shown, held.day], [false, "2026-12-10"], "kept under the day it was read, and not shown");
  // Two minutes later, the same day: only the next commodity (one a minute at most); India's bond is not asked again.
  const second = stub(answer);
  await runMarketstack(sql, { until: NOW + 120_000 + 200_000, source: "test", maxRequests: 150, deps: depsOf(second, { now: () => NOW + 120_000 }) });
  assert.deepEqual(second.calls.map((c) => [c.path, c.params.get("commodity_name")]), [["/v2/commodities", "silver"]]);
});

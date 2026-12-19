// The plan's real-time and intraday parts on a page's request (stocks6, 2026-12-14; owner: "We have all of market stack
// correct?"). Made-up answers shaped as Marketstack's intraday feed: no outside host is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { liveText, parseIntraday, planBudget } from "./marketstack.ts";
import { marketstackDayBars, marketstackLive, setMarketstackMode } from "./marketstack.server.ts";

const NOW = Date.parse("2026-12-11T20:10:00Z");
const FAKE = "madeUpKey0123456789abcdef";
const PASSED = { at: "2026-12-14T00:00:00Z", window: { from: "2025-12-01", to: "2026-12-11" }, tickers: 200, fields: Object.fromEntries(["close", "split", "dividend"].map((f) => [f, { n: 30_000, tickers: 200, disagree: 0, rate: 0, pass: true, why: "ok", examples: [] }])), alpaca: { n: 0, disagree: 0, rate: null, note: "" } };

function stub(answer: (params: URLSearchParams, path: string) => { status: number; body?: unknown }) {
  const calls: Array<{ path: string; params: URLSearchParams }> = [];
  const fetch = async (url: string) => {
    const u = new URL(url);
    assert.equal(u.host, "api.marketstack.com");
    u.searchParams.delete("access_key");
    calls.push({ path: u.pathname, params: u.searchParams });
    const a = answer(u.searchParams, u.pathname);
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
  };
  return { calls, fetch };
}
const bar = (date: string, last: number) => ({ date, symbol: "AAPL", exchange: "IEXG", open: last, high: last, low: last, close: null, last, volume: 1000 });
async function ready(sql: Sql, passed = true) {
  await setMarketstackMode(sql, true, NOW);
  if (passed) await sql`insert into kv (key, value, at) values ('marketstack-accuracy', ${JSON.stringify(PASSED)}::jsonb, now())`;
}
const deps = (s: ReturnType<typeof stub>, now = NOW) => ({ fetch: s.fetch, env: { MARKETSTACK_DATA: FAKE }, now: () => now, gapMs: 0 });

test("the live lane is 4% of the stop, the realtime lane 12%, and the lanes still add up to the stop", () => {
  const b = planBudget("professional", "symbol", { us: 13_000, world: 60 });
  assert.equal(b.lanes.live, 3_880);
  assert.equal(b.lanes.realtime, 11_640);
  assert.equal(Object.values(b.lanes).reduce((a, x) => a + x, 0) + b.reserve, b.cap);
});

test("intraday rows: the bar's last price (close is empty on the running bar), oldest first; the line names source, interval and New York time", () => {
  const bars = parseIntraday({ data: [bar("2026-12-11T20:00:00+0000", 198.5), bar("2026-12-11T19:45:00+0000", 198.1), { date: "x", last: 1 }, { date: "2026-12-11T19:30:00+0000", last: null, close: null }] });
  assert.deepEqual(bars.map((b) => [new Date(b.t).toISOString(), b.c]), [["2026-12-11T19:45:00.000Z", 198.1], ["2026-12-11T20:00:00.000Z", 198.5]]);
  assert.equal(parseIntraday({ data: bar("2026-12-11T20:00:00+0000", 7) }).length, 1, "the latest endpoint answers one object");
  assert.equal(liveText({ at: Date.parse("2026-12-11T20:00:00Z"), interval: "1min", now: NOW }), "Marketstack, 1-minute bar of Dec 11, 3:00 PM New York time (10 min ago)");
});

test("a stock's latest price: the 1-minute bar, kept ten minutes for every viewer, one unit of the live lane; labelled until closes pass", async () => {
  const sql = await migratedDb();
  await ready(sql, false);
  const s0 = stub(() => ({ status: 200, body: { data: bar("2026-12-11T20:09:00+0000", 198.7) } }));
  const early = await marketstackLive(sql, "MSFT", deps(s0));
  assert.equal(early.shown, true);
  assert.match(early.text ?? "", /; not yet cross-checked$/);
  const s = stub(() => ({ status: 200, body: { data: bar("2026-12-11T20:09:00+0000", 198.7) } }));
  await sql`insert into kv (key, value, at) values ('marketstack-accuracy', ${JSON.stringify(PASSED)}::jsonb, now())`;
  const one = await marketstackLive(sql, "AAPL", deps(s));
  assert.deepEqual([one.shown, one.price, one.interval, one.at], [true, 198.7, "1min", "2026-12-11T20:09:00.000Z"]);
  assert.match(one.text ?? "", /^Marketstack, 1-minute bar of Dec 11, 3:09 PM New York time \(1 min ago\)$/);
  assert.equal(s.calls[0].path, "/v2/intraday/latest");
  assert.equal(s.calls[0].params.get("interval"), "1min");
  assert.equal(s.calls[1].path, "/v2/stockprice", "the real-time endpoint beside the bar");
  await marketstackLive(sql, "AAPL", deps(s, NOW + 60_000));
  assert.equal(s.calls.length, 2, "kept for every viewer");
  const [lane] = await sql<{ used: number }>`select used from api_quota where id = 'marketstack:live' and win = 'month'`;
  assert.equal(Number(lane.used), 4, "MSFT before the check, AAPL after: a bar and a real-time price each");
  assert.equal((await marketstackLive(sql, "SHEL.L", deps(s))).shown, false, "US symbols only");
  assert.equal(s.calls.length, 2);
});

test("1-minute bars not on the plan: the 15-minute bar instead, the month remembers, and the intraday endpoint is not marked off", async () => {
  const sql = await migratedDb();
  await ready(sql);
  const s = stub((p) => (p.get("interval") === "1min" ? { status: 403, body: { error: { code: "function_access_restricted", message: "not on plan" } } } : { status: 200, body: { data: bar("2026-12-11T20:00:00+0000", 198.5) } }));
  const one = await marketstackLive(sql, "AAPL", deps(s));
  assert.deepEqual([one.shown, one.interval, one.price], [true, "15min", 198.5]);
  const two = await marketstackLive(sql, "MSFT", deps(s));
  assert.equal(two.interval, "15min");
  assert.deepEqual(s.calls.filter((c) => c.path.startsWith("/v2/intraday")).map((c) => c.params.get("interval")), ["1min", "15min", "15min"], "1-minute not asked again this month");
  const [st] = await sql<{ value: { restricted?: Record<string, string> } }>`select value from kv where key = 'marketstack-state'`;
  assert.equal((typeof st.value === "string" ? JSON.parse(st.value) : st.value).restricted?.intraday, undefined);
});

test("the 1-day chart's fallback: one session's 15-minute bars, oldest first, kept for every viewer", async () => {
  const sql = await migratedDb();
  await ready(sql);
  const s = stub(() => ({ status: 200, body: { data: [bar("2026-12-11T20:00:00+0000", 198.5), bar("2026-12-11T14:30:00+0000", 196)] } }));
  const got = await marketstackDayBars(sql, "AAPL", "2026-12-11", deps(s));
  assert.deepEqual([got.shown, got.bars.length, got.bars[0].c], [true, 2, 196]);
  assert.equal(s.calls[0].path, "/v2/intraday");
  assert.deepEqual([s.calls[0].params.get("interval"), s.calls[0].params.get("date_from"), s.calls[0].params.get("date_to")], ["15min", "2026-12-11", "2026-12-11"]);
  await marketstackDayBars(sql, "AAPL", "2026-12-11", deps(s));
  assert.equal(s.calls.length, 1);
});

test("the stock page shows Marketstack's latest price line, and the 1-day chart falls back to its 15-minute bars", async () => {
  const { readFileSync } = await import("node:fs");
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /selected\.kind === "equity" && <MarketstackLiveLine symbol=\{selected\.id\} other=\{\{ price: headPrice, asOf: headPrint\?\.asOf \?\? null \}\} \/>/);
  const intra = readFileSync(new URL("./intraday.functions.ts", import.meta.url), "utf8");
  assert.match(intra, /data\.kind === "equity" && data\.span === "1D"[\s\S]{0,120}marketstackDay\(data\.id\)/);
  assert.match(intra, /source: "Marketstack"/);
});

test("the real-time endpoint's answer: its price and trade time", async () => {
  const { parseStockPrice } = await import("./marketstack.server.ts");
  assert.deepEqual(parseStockPrice({ data: { ticker: "AAPL", price: "198.70", exchange_code: "NASDAQ", trade_last: "2026-12-11 20:59:58" } }), { price: 198.7, at: "2026-12-11T20:59:58.000Z" });
  assert.equal(parseStockPrice({ data: {} }), null);
});

// ------------------------------------------------------------------ owner 2026-12-14: every Marketstack figure on the site
test("every endpoint of the plan has a row saying where it is shown, with a link", async () => {
  const { COVERAGE, flatRow } = await import("./marketstack.ts");
  const want = ["eod", "intraday", "stockprice", "splits", "dividends", "tickerslist", "tickerinfo", "exchanges", "currencies", "timezones", "indexlist", "indexinfo", "bondlist", "bond", "commodities", "commoditieshistory", "etflist", "etfholdings", "edgar"];
  assert.deepEqual(COVERAGE.map((c) => c.endpoint).sort(), [...want].sort());
  for (const c of COVERAGE) {
    assert.ok(c.shown.length > 10 && /^\/\?tab=/.test(c.href), `${c.endpoint} names its page and links to it`);
  }
  assert.deepEqual(flatRow({ name: "Gold", price: 4000, country: { code: "US", name: "United States" }, list: [1], empty: "" }), { name: "Gold", price: "4000", "country code": "US", "country name": "United States" });
});

test("a stock page's facts, the reference lists and the Sources view read the store; the ticker information is asked once and kept", async () => {
  const sql = await migratedDb();
  await ready(sql, false);
  const { marketstackFacts, marketstackCoverage, marketstackReference } = await import("./marketstack.server.ts");
  await sql`insert into marketstack_misc (kind, id, day, body) values ('commodity', 'gold', '2026-12-11', ${JSON.stringify([{ commodity_name: "gold", commodity_price: "4000" }])}::jsonb), ('currencies', 'all', '2026-12-01', ${JSON.stringify([{ code: "USD", symbol: "$", name: "US Dollar" }])}::jsonb), ('etf-holdings', 'SPY', '2026-12-10', ${JSON.stringify([{ basics: { fund_name: "SPY" }, holdings: [{ investment_security: { name: "Apple", pct_val: "7" } }] }])}::jsonb)`;
  const s = stub((_p, path) => (path === "/v2/tickerinfo" ? { status: 200, body: { data: { name: "Apple Inc", sector: "Technology", address: { city: "Cupertino" } } } } : { status: 404 }));
  const f = await marketstackFacts(sql, "AAPL", deps(s));
  assert.deepEqual([f.info.info?.name, f.info.info?.["address city"], f.source], ["Apple Inc", "Cupertino", "Marketstack, not yet cross-checked"]);
  await marketstackFacts(sql, "AAPL", deps(s, NOW + 86_400_000));
  assert.equal(s.calls.filter((c) => c.path === "/v2/tickerinfo").length, 1, "kept 30 days");
  const spy = await marketstackFacts(sql, "SPY", deps(s));
  assert.deepEqual(spy.holdings?.rows[0], { "investment security name": "Apple", "investment security pct val": "7" });
  const ref = await marketstackReference(sql);
  assert.deepEqual([ref.commodities[0].rows[0].commodity_name ?? ref.commodities[0].rows[0]["commodity name"], ref.currencies?.rows[0].code, ref.source], ["gold", "USD", "Marketstack, not yet cross-checked"]);
  const cov = await marketstackCoverage(sql);
  const row = (e: string) => cov.rows.find((r) => r.endpoint === e)!;
  assert.deepEqual([row("commodities").stored, row("currencies").stored, row("tickerinfo").stored, row("edgar").notOnPlan], [1, 1, 2, true]); // AAPL and SPY
  assert.equal(cov.gates.close, "Marketstack, not yet cross-checked");
});

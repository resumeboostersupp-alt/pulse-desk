// marketstack2 round 2 (owner 2026-12-19: "we need real time data and we should be including all data from marketstack
// api"): the realtime pass, pages' latest bars, the shown-price rule and the as-of series. Made-up answers shaped as
// Marketstack's intraday feed: no outside host is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { planBudget, rtPerPass, latestBySymbol, urls, mergeState } from "./marketstack.ts";
import { compareBar, preferIntraday } from "./ms-prefer.ts";
import { marketstackBars, marketstackHealth, marketstackLive, readMarketstackAsOf, realtimeSymbols, runMarketstack, setMarketstackMode } from "./marketstack.server.ts";

// Thursday 2026-12-17, 15:12 UTC = 10:12 New York, the market open.
const NOW = Date.parse("2026-12-17T15:12:00Z");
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
const row = (symbol: string, date: string, last: number) => ({ date, symbol, exchange: "IEXG", open: last, high: last, low: last, close: null, last, volume: 100 });
/** Answers every intraday/latest request with one bar per asked symbol at 15:11 UTC, priced by `price`. */
const latest = (price: (sym: string) => number) => (p: URLSearchParams, path: string) =>
  path === "/v2/intraday/latest" ? { status: 200, body: { data: (p.get("symbols") ?? "").split(",").filter(Boolean).map((s) => row(s, "2026-12-17T15:11:00+0000", price(s))) } } : { status: 404 };

async function ready(sql: Sql) {
  await setMarketstackMode(sql, true, NOW);
  await sql`insert into kv (key, value, at) values ('marketstack-accuracy', ${JSON.stringify(PASSED)}::jsonb, now())`;
  // Nothing else is due in this pass: the queue is built and empty, every other part off.
  const [st] = await sql<{ value: unknown }>`select value from kv where key = 'marketstack-state'`;
  const s = mergeState(typeof st.value === "string" ? JSON.parse(st.value) : (st.value as object));
  s.steps = { ...s.steps, directory: false, eod: false, history: false, misc: false, accuracy: false, fill: false, realtime: true };
  await sql`update kv set value = ${JSON.stringify(s)}::jsonb where key = 'marketstack-state'`;
}
async function seedLists(sql: Sql) {
  await sql`insert into person_watch (person, symbol) values ('pat', 'NVDA'), ('sam', 'NVDA'), ('pat', 'SHEL.L')`;
  const all = { AAPL: ["buy", 3, 1], MSFT: ["buy", 9, 2], XOM: ["sell", 5, -1], "BRK-B": ["buy", 1, 1] };
  await sql`insert into kv (key, value, at) values ('signals1-today', ${JSON.stringify({ day: "2026-12-16", all })}::jsonb, now()), ('board-today', ${JSON.stringify({ signals: [{ firings: [{ symbol: "TSLA" }, { symbol: "MSFT" }] }] })}::jsonb, now())`;
}
const deps = (s: ReturnType<typeof stub>, extra: Record<string, unknown> = {}) => ({ fetch: s.fetch, env: { MARKETSTACK_DATA: FAKE }, now: () => NOW, gapMs: 0, open: true, ...extra });

test("the realtime lane's pass size keeps 20% of the lane unspent over a month of sessions", () => {
  const b = planBudget("professional", "symbol", { us: 13_000, world: 60 });
  const per = rtPerPass(b.lanes.realtime);
  assert.equal(per, 32);
  assert.ok(per * 13 * 22 <= 0.8 * b.lanes.realtime, "13 passes a session, 22 sessions");
  assert.ok(per * 13 * 22 > 0.75 * b.lanes.realtime, "and not much less");
  assert.equal(Object.values(b.lanes).reduce((a, x) => a + x, 0) + b.reserve, b.cap, "the lanes still add up to the stop");
  for (const plan of ["basic", "professional", "business"]) for (const model of ["symbol", "request"] as const) {
    const x = planBudget(plan, model, { us: 13_000, world: 60 });
    assert.ok(Object.values(x.lanes).reduce((a, v) => a + v, 0) <= x.cap, `${plan} ${model}: never past the stop`);
  }
  assert.equal(rtPerPass(10_000_000), 100, "never more than one request holds");
  assert.match(urls.intradayLatestMany(["AAPL", "BRK.B"]), /\/intraday\/latest\?symbols=AAPL,BRK\.B&interval=1min&limit=2$/);
});

test("a many-symbol answer keeps each symbol's newest bar", () => {
  const m = latestBySymbol({ data: [row("AAPL", "2026-12-17T15:10:00+0000", 1), row("AAPL", "2026-12-17T15:11:00+0000", 2), row("msft", "2026-12-17T15:11:00+0000", 3), { symbol: "X", date: "bad", last: 1 }] });
  assert.deepEqual([...m].map(([k, b]) => [k, b.c]), [["AAPL", 2], ["MSFT", 3]]);
});

test("the shown price: the bar when newer than the close and near it; else the close, labelled, with the reason", () => {
  const eod = { close: 100, day: "2026-12-16", source: "Yahoo, nightly scan" };
  const bar = (price: number, at = "2026-12-17T15:11:00Z") => ({ price, at, interval: "1min" as const });
  const a = preferIntraday({ intraday: bar(101), eod, now: NOW })!;
  assert.deepEqual([a.basis, a.price, a.at, a.label, a.note], ["intraday", 101, "2026-12-17T15:11:00.000Z", "Marketstack 1-minute bar (IEX)", null]);
  const split = preferIntraday({ intraday: bar(50), eod, now: NOW })!;
  assert.deepEqual([split.basis, split.price, split.label], ["end of day", 100, "Yahoo, nightly scan, end of day 2026-12-16"]);
  assert.match(split.note ?? "", /-50% from the stored close: a split or a bad print/);
  assert.equal(preferIntraday({ intraday: bar(139), eod, now: NOW })!.basis, "intraday", "a 39% move is still a move");
  assert.equal(preferIntraday({ intraday: bar(101, "2026-12-16T18:00:00Z"), eod, now: NOW })!.basis, "end of day", "a bar from before the close's own end is older than it");
  assert.equal(preferIntraday({ intraday: bar(101, "2026-12-16T20:59:00Z"), eod, now: NOW })!.basis, "intraday", "the closing minute's bar may stand for the close");
  assert.match(preferIntraday({ intraday: bar(101, "2026-12-10T15:00:00Z"), eod: null, now: NOW })?.note ?? "none", /none/, "no close and a stale bar: nothing to show");
  assert.equal(preferIntraday({ intraday: null, eod, now: NOW })!.basis, "end of day");
  assert.equal(preferIntraday({ intraday: { price: 101, at: "2026-12-17T15:11:00Z", interval: "15min" }, eod: null, now: NOW })!.label, "Marketstack 15-minute bar (IEX)");
});

test("the truth route compares a bar with another price only at about the same time, inside the price check's band", () => {
  const at = "2026-12-17T15:11:00Z";
  assert.equal(compareBar({ price: 100.4, at }, { price: 100, at: Date.parse(at), source: "Yahoo" })!.agree, true, "0.4% is inside 0.5%");
  const off = compareBar({ price: 101, at }, { price: 100, at: Date.parse(at) + 60_000, source: "Yahoo" })!;
  assert.deepEqual([off.agree, off.text], [false, "differs from Yahoo ($100.00) by +1.00%"]);
  assert.equal(compareBar({ price: 4.07, at }, { price: 4, at, source: "Yahoo" })!.agree, true, "2% band under $5");
  assert.equal(compareBar({ price: 101, at }, { price: 100, at: Date.parse(at) + 30 * 60_000, source: "Yahoo" }), null, "30 minutes apart: not compared");
  assert.equal(compareBar({ price: 101, at }, { price: null, at: null, source: "Yahoo" }), null);
});

test("the stocks a pass asks for: starred first, then BUY rows strongest first, then the board; US stock symbols only", async () => {
  const sql = await migratedDb();
  await seedLists(sql);
  const got = await realtimeSymbols(sql, 10, { ALERT_SYMBOLS: "amd, NVDA" });
  assert.deepEqual(got.symbols, ["NVDA", "AMD", "MSFT", "AAPL", "BRK-B", "TSLA"]);
  assert.deepEqual([got.why.NVDA, got.why.MSFT, got.why.TSLA], ["starred", "buy", "board"]);
  assert.deepEqual((await realtimeSymbols(sql, 2)).symbols, ["NVDA", "MSFT"], "capped");
});

test("one realtime pass: one request for every wanted stock while the market is open, stored three ways, compared with the site's live price, once a window", async () => {
  const sql = await migratedDb();
  await ready(sql);
  await seedLists(sql);
  const s = stub(latest((sym) => (sym === "MSFT" ? 400 : 100)));
  const other = async (symbols: readonly string[]) => new Map(symbols.map((x) => [x, { price: x === "MSFT" ? 410 : 100.2, asOf: Date.parse("2026-12-17T15:11:30Z"), source: "Yahoo" }]));
  const run = await runMarketstack(sql, { until: NOW + 120_000, source: "test", deps: deps(s, { other }) });
  assert.match(run.note, /realtime: 5 of 5 stocks have a 1-minute bar \(5 compared with the site's live price, 1 outside the band\)/);
  assert.equal(s.calls.length, 1, "one request");
  assert.equal(s.calls[0].params.get("symbols"), "NVDA,MSFT,AAPL,BRK.B,TSLA", "Marketstack's spelling of a class share");
  assert.equal(s.calls[0].params.get("interval"), "1min");
  const [lane] = await sql<{ used: number }>`select used from api_quota where id = 'marketstack:realtime' and win = 'month'`;
  assert.equal(Number(lane.used), 5, "one unit a symbol, from the realtime lane");
  const kept = await sql<{ key: string; value: { price: number; at: string } }>`select key, value from kv where key like 'ms-bar:%' order by key`;
  assert.deepEqual(kept.map((k) => k.key), ["ms-bar:AAPL", "ms-bar:BRK-B", "ms-bar:MSFT", "ms-bar:NVDA", "ms-bar:TSLA"], "every viewer's copy, by the site's spelling");
  const asof = await sql<{ series: string; id: string; value: number; extra: { other?: { price: number } } }>`select series, id, value, extra from marketstack_asof order by id`;
  assert.deepEqual(asof.map((r) => [r.series, r.id, r.value]), [["intraday-1min", "AAPL", 100], ["intraday-1min", "BRK-B", 100], ["intraday-1min", "MSFT", 400], ["intraday-1min", "NVDA", 100], ["intraday-1min", "TSLA", 100]]);
  assert.equal(asof.find((r) => r.id === "MSFT")?.extra.other?.price, 410, "the second source's price is kept beside the bar");
  const h = (await marketstackHealth(sql, { now: () => NOW })) as { realtime?: { last: { checked: number; disagree: number; examples: string[] }; text: string } };
  assert.deepEqual([h.realtime?.last.checked, h.realtime?.last.disagree], [5, 1]);
  assert.match(h.realtime?.last.examples[0] ?? "", /^MSFT 15:11Z: Marketstack \$400\.00 differs from Yahoo \(\$410\.00\) by -2\.44%$/);
  assert.match(h.realtime?.text ?? "", /5 of 5 stocks stored a 1-minute bar/);
  // The same half hour again: nothing asked.
  await runMarketstack(sql, { until: NOW + 120_000, source: "test", deps: deps(s, { other, now: () => NOW + 5 * 60_000 }) });
  assert.equal(s.calls.length, 1);
  // The market shut: nothing asked.
  await runMarketstack(sql, { until: NOW + 120_000, source: "test", deps: deps(s, { other, open: false, now: () => NOW + 40 * 60_000 }) });
  assert.equal(s.calls.length, 1);
  // A stock's page within ten minutes of the pass reads the pass's bar: no request.
  const live = await marketstackLive(sql, "MSFT", deps(s, { now: () => NOW + 4 * 60_000 }));
  assert.deepEqual([live.shown, live.price, live.interval, live.at], [true, 400, "1min", "2026-12-17T15:11:00.000Z"]);
  assert.equal(s.calls.length, 1);
});

test("a page's list: fresh copies are reused, the rest asked in one request on the live lane, and each bar keeps its time", async () => {
  const sql = await migratedDb();
  await ready(sql);
  const s = stub(latest(() => 50));
  const one = await marketstackBars(sql, ["AAPL", "SHEL.L", "msft"], deps(s));
  assert.deepEqual(Object.keys(one.bars).sort(), ["AAPL", "MSFT"], "US stock symbols only");
  assert.equal(one.bars.AAPL.at, "2026-12-17T15:11:00.000Z");
  assert.equal(s.calls.length, 1);
  await marketstackBars(sql, ["AAPL", "MSFT", "NVDA"], deps(s, { now: () => NOW + 60_000 }));
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].params.get("symbols"), "NVDA", "only the one with no fresh copy");
  const [lane] = await sql<{ used: number }>`select used from api_quota where id = 'marketstack:live' and win = 'month'`;
  assert.equal(Number(lane.used), 3);
  // Shut market: a copy read after the last close is final until the next session.
  const shut = Date.parse("2026-12-19T15:00:00Z");
  await sql`update kv set value = jsonb_set(value, '{read}', to_jsonb('2026-12-18T21:30:00.000Z'::text)) where key like 'ms-bar:%'`;
  await marketstackBars(sql, ["AAPL", "MSFT", "NVDA"], deps(s, { now: () => shut, open: false }));
  assert.equal(s.calls.length, 2);
  // 1-minute bars not on the plan: the 15-minute bar, and the month remembers.
  const sql2 = await migratedDb();
  await ready(sql2);
  const s2 = stub((p, path) => (p.get("interval") === "1min" ? { status: 403, body: { error: { code: "function_access_restricted" } } } : latest(() => 7)(p, path)));
  const two = await marketstackBars(sql2, ["AAPL"], deps(s2));
  assert.equal(two.bars.AAPL.interval, "15min");
  const asof = await sql2<{ series: string }>`select series from marketstack_asof`;
  assert.deepEqual(asof.map((r) => r.series), ["intraday-15min"]);
});

test("models read only what was known by their cut-off", async () => {
  const sql = await migratedDb();
  await sql`insert into marketstack_asof (series, id, as_of, known_at, value) values
    ('intraday-1min', 'AAPL', '2026-12-17T15:11:00Z', '2026-12-17T15:12:00Z', 100),
    ('intraday-1min', 'AAPL', '2026-12-17T15:41:00Z', '2026-12-17T15:42:00Z', 101),
    ('index', 'S&P 500', '2026-12-16T00:00:00Z', '2026-12-17T16:00:00Z', 6000)`;
  const at = await readMarketstackAsOf(sql, { before: "2026-12-17T15:41:30Z" });
  assert.deepEqual(at.map((r) => r.value), [100], "the 15:41 bar was stored at 15:42 and the index level at 16:00");
  const later = await readMarketstackAsOf(sql, { before: "2026-12-18T00:00:00Z", series: "intraday-1min", ids: ["AAPL"] });
  assert.deepEqual(later.map((r) => r.value), [101, 100]);
});

test("the every-listing pages prefer the bar, with its time, and fall back to the labelled close", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../components/wide-directory.tsx", import.meta.url), "utf8");
  assert.match(page, /loadMarketstackBars/);
  assert.match(page, /preferIntraday\(\{ intraday:/);
  assert.match(page, /<ReadAt at=\{pick\.at\}/, "never an intraday price without its bar time");
  assert.match(page, /close \{row\.day\}/, "the close keeps its day");
  const line = readFileSync(new URL("../components/marketstack-live.tsx", import.meta.url), "utf8");
  assert.match(line, /compareBar\(/);
});

test("index levels, bond yields and commodity prices join the as-of series with their own time", async () => {
  const { miscFigure } = await import("./marketstack.ts");
  assert.deepEqual(miscFigure("commodity", { commodity_name: "gold", commodity_price: "4,012.5", price_change_day: 3, datetime: "2026-12-17 14:00:00" }, "2026-12-17"), { value: 4012.5, asOf: "2026-12-17T14:00:00.000Z", extra: { price_change_day: 3 } });
  assert.deepEqual(miscFigure("bond", { country: "japan", yield: "-0.10" }, "2026-12-17")?.value, -0.1, "a yield may be below zero");
  assert.equal(miscFigure("index", { benchmark: "x", price: 0 }, "2026-12-17"), null);
  assert.equal(miscFigure("index", { benchmark: "x", price: 6000 }, "2026-12-17")?.asOf, "2026-12-17T00:00:00.000Z", "no date in the row: the day it was read");
  assert.equal(miscFigure("currencies", { code: "USD" }, "2026-12-17"), null);
});

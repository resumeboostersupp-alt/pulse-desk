import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BACKOFF,
  LIVE_MS,
  POLL_CLOSED_MS,
  POLL_OPEN_MS,
  afterClose,
  ageText,
  changeOf,
  chunk,
  coverage,
  filterRows,
  groupSymbols,
  kindOfFeedSymbol,
  kindOfInstrumentType,
  marketOpen,
  mergePrice,
  newYorkClock,
  openByClock,
  pollTargets,
  priceStatus,
  readCoinbaseFrame,
  sortRows,
  type GridRow,
  type PriceState,
} from "./live-hub.ts";

// Fixed moments, written in UTC. New York is UTC-5 in December.
const WED_NOON_ET = Date.UTC(2026, 11, 2, 17, 0); // Wednesday 2 Dec 2026, 12:00 New York
const WED_3AM_ET = Date.UTC(2026, 11, 2, 8, 0); // 03:00 New York
const WED_9PM_ET = Date.UTC(2026, 11, 3, 2, 0); // Wednesday 21:00 New York
const WED_530PM_ET = Date.UTC(2026, 11, 2, 22, 30); // 17:30 New York
const SAT_NOON_ET = Date.UTC(2026, 11, 5, 17, 0);
const SUN_5_30PM_ET = Date.UTC(2026, 11, 6, 22, 30);
const FRI_5_30PM_ET = Date.UTC(2026, 11, 4, 22, 30);

const stream = (price: number, asOf: number | null, extra: Partial<PriceState> = {}): PriceState => ({ price, asOf, base: null, session: 1, source: "stream", receivedAt: asOf ?? 0, ...extra });
const poll = (price: number, asOf: number | null, extra: Partial<PriceState> = {}): PriceState => ({ price, asOf, base: null, session: null, source: "poll", receivedAt: asOf ?? 0, ...extra });

test("symbols split into socket-sized groups in list order, repeats dropped, the rest overflow", () => {
  const symbols = Array.from({ length: 1_450 }, (_, i) => `S${i}`);
  const { groups, overflow } = groupSymbols([...symbols, "S0", " ", ""], 200, 6);
  assert.equal(groups.length, 6);
  assert.ok(groups.every((g) => g.length === 200));
  assert.equal(groups[0][0], "S0");
  assert.equal(groups[5][199], "S1199");
  assert.equal(overflow.length, 250);
  assert.equal(overflow[0], "S1200");
  const small = groupSymbols(["A", "B", "C"], 2, 6);
  assert.deepEqual(small.groups, [["A", "B"], ["C"]]);
  assert.deepEqual(small.overflow, []);
  assert.deepEqual(groupSymbols(["A"], 200, 0), { groups: [], overflow: ["A"] });
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("an older price never overwrites a newer one, and the base survives a merge", () => {
  const held = stream(101, 2_000, { base: 100 });
  assert.equal(mergePrice(held, poll(99, 1_000)), held);
  const newer = mergePrice(held, stream(102, 3_000));
  assert.equal(newer.price, 102);
  assert.equal(newer.base, 100);
  // A price with no time fills a gap only.
  assert.equal(mergePrice(held, poll(50, null)).price, 101);
  assert.equal(mergePrice(undefined, poll(50, null)).price, 50);
  // A bad price is ignored.
  assert.equal(mergePrice(held, stream(Number.NaN, 4_000)), held);
  assert.equal(mergePrice(held, stream(-1, 4_000)), held);
  // An older poll still donates a base the held price lacked.
  assert.equal(mergePrice(stream(101, 2_000), poll(99, 1_000, { base: 98 })).base, 98);
  assert.ok(Math.abs(changeOf(newer)! - 0.02) < 1e-12);
  assert.equal(changeOf(stream(1, 1)), null);
});

test("New York clock and the clock-only session rules", () => {
  assert.deepEqual(newYorkClock(WED_NOON_ET), { day: 3, minute: 12 * 60 });
  assert.equal(openByClock("stock", WED_NOON_ET), true);
  assert.equal(openByClock("stock", WED_3AM_ET), false);
  assert.equal(openByClock("fund", WED_9PM_ET), false);
  assert.equal(openByClock("stock", SAT_NOON_ET), false);
  assert.equal(openByClock("fx", SAT_NOON_ET), false);
  assert.equal(openByClock("fx", SUN_5_30PM_ET), true);
  assert.equal(openByClock("fx", FRI_5_30PM_ET), false);
  assert.equal(openByClock("future", WED_530PM_ET), false, "daily pause");
  assert.equal(openByClock("future", WED_9PM_ET), true);
  assert.equal(openByClock("future", SUN_5_30PM_ET), false);
  assert.equal(openByClock("coin", SAT_NOON_ET), true);
});

test("the feed's own trading window wins while it is recent, then the clock takes over", () => {
  // A holiday: the clock says open, the feed's window for the day says the session was earlier.
  const windows = { list: [{ start: WED_NOON_ET - 10 * 3_600_000, end: WED_NOON_ET - 3_600_000 }], fetchedAt: WED_NOON_ET - 60_000 };
  assert.equal(marketOpen("stock", WED_NOON_ET, windows), false);
  assert.equal(marketOpen("stock", WED_NOON_ET, { ...windows, fetchedAt: WED_NOON_ET - 3 * 3_600_000 }), true);
  assert.equal(marketOpen("stock", WED_NOON_ET, { list: [{ start: WED_NOON_ET - 1, end: WED_NOON_ET + 1 }], fetchedAt: WED_NOON_ET }), true);
});

test("live, delayed, closed and waiting follow the tick's time and session", () => {
  const now = WED_NOON_ET;
  assert.equal(priceStatus(undefined, "stock", now), "waiting");
  assert.equal(priceStatus(stream(10, now - 5_000), "stock", now), "live");
  assert.equal(priceStatus(stream(10, now - LIVE_MS - 1), "stock", now), "delayed");
  assert.equal(priceStatus(poll(10, null), "stock", now), "delayed");
  // Saturday: shut, whatever the age.
  assert.equal(priceStatus(stream(10, SAT_NOON_ET - 3_600_000, { session: null }), "stock", SAT_NOON_ET), "closed");
  // After hours by the clock is open (4:00 to 20:00); at 21:00 only a tick saying it is in a session is live.
  assert.equal(priceStatus(stream(10, WED_9PM_ET - 1_000, { session: 3 }), "stock", WED_9PM_ET), "live");
  assert.equal(priceStatus(stream(10, WED_9PM_ET - 1_000, { session: null }), "stock", WED_9PM_ET), "closed");
  assert.equal(priceStatus(poll(10, WED_9PM_ET - 1_000), "stock", WED_9PM_ET), "closed");
  // Coins never close.
  assert.equal(priceStatus(stream(10, SAT_NOON_ET - 90_000, { session: null }), "coin", SAT_NOON_ET), "delayed");
  // A stamp far in the future is not treated as fresh.
  assert.equal(priceStatus(stream(10, now + 60_000), "stock", now), "delayed");
});

test("coverage counts each market once and finds the newest streamed tick", () => {
  const now = WED_NOON_ET;
  const states = new Map<string, PriceState>([
    ["A", { ...stream(1, now - 1_000), receivedAt: now - 900 }],
    ["B", poll(1, now - 10_000)],
    ["C", { ...stream(1, now - 120_000), receivedAt: now - 119_000 }],
  ]);
  const entries = [{ id: "A", kind: "stock" as const }, { id: "B", kind: "stock" as const }, { id: "C", kind: "stock" as const }, { id: "D", kind: "stock" as const }, { id: "A", kind: "stock" as const }];
  const got = coverage(entries, states, (id, kind) => priceStatus(states.get(id), kind, now));
  assert.deepEqual(got, { asked: 4, live: 2, delayed: 1, closed: 0, waiting: 1, streamedLive: 1, newestTickAt: now - 900 });
});

test("backoff doubles on refusals, resets after data, ignores our own closes, and never gives up: slow retries with jitter", () => {
  let health = { failures: 0, slow: false };
  const waits: Array<number | null> = [];
  const mid = () => 0.5;
  for (let i = 0; i < BACKOFF.fastTries + 6; i++) {
    const next = afterClose(health, { byUs: false, gotData: false }, BACKOFF, mid);
    health = next.health;
    waits.push(next.retryInMs);
  }
  assert.deepEqual(waits, [4_000, 8_000, 16_000, 32_000, 60_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
  assert.equal(health.slow, true);
  assert.ok(waits.every((w) => w != null), "always a next try");
  // Jitter spreads a slow wait by at most a fifth either way.
  const lo = afterClose({ failures: 9, slow: true }, { byUs: false, gotData: false }, BACKOFF, () => 0).retryInMs!;
  const hi = afterClose({ failures: 9, slow: true }, { byUs: false, gotData: false }, BACKOFF, () => 1).retryInMs!;
  assert.deepEqual([lo, hi], [240_000, 360_000]);
  // A slow socket that delivers data is back to the fast schedule.
  assert.deepEqual(afterClose(health, { byUs: false, gotData: true }), { health: { failures: 0, slow: false }, retryInMs: BACKOFF.baseMs });
  assert.deepEqual(afterClose({ failures: 2, slow: false }, { byUs: true, gotData: false }), { health: { failures: 2, slow: false }, retryInMs: null });
});

test("the poll asks first for missing prices, then stale open markets, then shut ones, never live ones", () => {
  const now = WED_NOON_ET;
  const states = new Map<string, PriceState>([
    ["LIVE", stream(1, now - 1_000, { base: 0.99 })],
    ["STALE", poll(1, now - 5 * 60_000)],
    ["SHUT", poll(1, now - 5 * 60_000)],
    ["RECENT", poll(1, now - 5 * 60_000)],
  ]);
  const lastPolled = new Map<string, number>([["RECENT", now - 10_000], ["SHUT", now - POLL_OPEN_MS - 1]]);
  const entries = ["SHUT", "STALE", "LIVE", "NEW", "RECENT"].map((id) => ({ id, kind: "stock" as const }));
  const isOpen = (id: string) => id !== "SHUT";
  assert.deepEqual(pollTargets(entries, states, lastPolled, isOpen, now, 10), ["NEW", "STALE"]);
  lastPolled.set("SHUT", now - POLL_CLOSED_MS - 1);
  assert.deepEqual(pollTargets(entries, states, lastPolled, isOpen, now, 10), ["NEW", "STALE", "SHUT"]);
  assert.deepEqual(pollTargets(entries, states, lastPolled, isOpen, now, 1), ["NEW"]);
});

test("a live price with no previous close (a Pyth tick) is polled once for its base, then left alone", () => {
  const now = WED_NOON_ET;
  const states = new Map<string, PriceState>([["QQQ", stream(646, now - 1_000)]]);
  const lastPolled = new Map<string, number>();
  const entries = [{ id: "QQQ", kind: "fund" as const }];
  assert.deepEqual(pollTargets(entries, states, lastPolled, () => true, now, 10), ["QQQ"]);
  lastPolled.set("QQQ", now - 1_000);
  assert.deepEqual(pollTargets(entries, states, lastPolled, () => true, now, 10), [], "not again before the open-market wait");
  states.set("QQQ", stream(646, now - 1_000, { base: 654 }));
  assert.deepEqual(pollTargets(entries, states, new Map(), () => true, now, 10), [], "with a base it is left to the stream");
});

test("kinds from feed symbols and Yahoo's instrument type", () => {
  assert.equal(kindOfFeedSymbol("EURUSD=X"), "fx");
  assert.equal(kindOfFeedSymbol("GC=F"), "future");
  assert.equal(kindOfFeedSymbol("BTC-USD"), "coin");
  assert.equal(kindOfFeedSymbol("BRK-B"), "stock");
  assert.equal(kindOfInstrumentType("ETF"), "fund");
  assert.equal(kindOfInstrumentType("EQUITY"), "stock");
  assert.equal(kindOfInstrumentType("CRYPTOCURRENCY"), "coin");
  assert.equal(kindOfInstrumentType(undefined), null);
});

test("Coinbase ticker messages decode; everything else gives null", () => {
  const frame = JSON.stringify({ type: "ticker", product_id: "BTC-USD", price: "59374.85", open_24h: "59632.45", time: "2026-12-02T17:27:12.123456Z" });
  assert.deepEqual(readCoinbaseFrame(frame), { id: "BTC-USD", price: 59374.85, time: Date.parse("2026-12-02T17:27:12.123Z"), open24h: 59632.45 });
  assert.equal(readCoinbaseFrame(JSON.stringify({ type: "subscriptions" })), null);
  assert.equal(readCoinbaseFrame(JSON.stringify({ type: "ticker", product_id: "X-USD", price: "0" })), null);
  assert.equal(readCoinbaseFrame("nope"), null);
  assert.equal(readCoinbaseFrame(JSON.stringify({ type: "ticker", product_id: "X-USD", price: "2" }))?.time, null);
});

test("search matches every word; sort keeps empty values last in both directions", () => {
  const row = (id: string, name: string, rank: number, price: number | null, change: number | null): GridRow => ({ id, symbol: id, name, kind: "stock", rank, price, change, age: null, status: "waiting" });
  const rows = [row("AAPL", "Apple Inc.", 0, 350, 0.01), row("MSFT", "Microsoft", 1, 400, null), row("APP", "AppLovin", 2, null, -0.02)];
  assert.deepEqual(filterRows(rows, "app").map((r) => r.id), ["AAPL", "APP"]);
  assert.deepEqual(filterRows(rows, "apple inc").map((r) => r.id), ["AAPL"]);
  assert.equal(filterRows(rows, "  ").length, 3);
  assert.deepEqual(sortRows(rows, "change", "desc").map((r) => r.id), ["AAPL", "APP", "MSFT"]);
  assert.deepEqual(sortRows(rows, "change", "asc").map((r) => r.id), ["APP", "AAPL", "MSFT"]);
  assert.deepEqual(sortRows(rows, "price", "asc").map((r) => r.id), ["AAPL", "MSFT", "APP"]);
  assert.deepEqual(sortRows(rows, "symbol", "asc").map((r) => r.id), ["AAPL", "APP", "MSFT"]);
});

test("ages read in plain words", () => {
  assert.equal(ageText(4_200), "4 s");
  assert.equal(ageText(3 * 60_000), "3 min");
  assert.equal(ageText(2 * 3_600_000), "2 h");
  assert.equal(ageText(5 * 86_400_000), "5 d");
  assert.equal(ageText(null), "no time");
  assert.equal(ageText(-500), "0 s");
});

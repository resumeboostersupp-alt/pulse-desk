import assert from "node:assert/strict";
import { test } from "node:test";
import { alignMarket, analyze, dropsFirst, snapAt, wilson, type Bar } from "./signals.ts";

const DAY = 86400000;

/** A repeatable wandering price series. */
function walk(n: number, seed: number, drift = 0.0003): Bar[] {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const out: Bar[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    price *= 1 + drift + (next() - 0.5) * 0.03;
    out.push({ t: Date.UTC(2020, 0, 1) + i * DAY, c: price });
  }
  return out;
}

test("no state is ever an order to enter", () => {
  for (const seed of [1, 7, 42, 99, 1234]) {
    const closes = walk(1500, seed).map((bar) => bar.c);
    for (let i = 60; i < closes.length; i++) {
      const s = snapAt(closes, i);
      if (s) assert.notEqual(s.stance, "enter");
    }
  }
});

test("without a market series nothing is claimed about the market", () => {
  const closes = walk(400, 3).map((bar) => bar.c);
  for (let i = 60; i < closes.length; i++) {
    const s = snapAt(closes, i);
    if (!s) continue;
    assert.equal(s.marketUp, null);
    assert.ok(!/is above its 50-day|is under its 50-day/.test(s.why), s.why);
  }
});

test("a market series of the wrong length is ignored, not misaligned", () => {
  const closes = walk(400, 3).map((bar) => bar.c);
  const s = snapAt(closes, closes.length - 1, closes.slice(10));
  assert.equal(s?.marketUp, null);
});

test("alignMarket gives one value per bar and never looks ahead", () => {
  const stock = walk(50, 5);
  const market = stock.filter((_, i) => i % 2 === 0).map((bar) => ({ t: bar.t, c: bar.t }));
  const aligned = alignMarket(stock, market)!;
  assert.equal(aligned.length, stock.length);
  aligned.forEach((value, i) => assert.ok(value <= stock[i].t));
});

test("dropsFirst reads the path in order", () => {
  assert.equal(dropsFirst([100, 98.9, 105], 0, 1), true);
  assert.equal(dropsFirst([100, 101.3, 90], 0, 1), false);
  assert.equal(dropsFirst([100, 100.2, 100.1], 0, 1), false);
});

test("a trend break reports its own record beside the any-day rate", () => {
  let seen = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const signal = analyze(walk(2500, seed, -0.0002));
    if (!signal || signal.stance !== "exit" || signal.exitHitRate == null) continue;
    seen += 1;
    assert.ok(signal.exitBaseRate != null);
    assert.match(signal.why, /Any day did the same \d+% of the time/);
    assert.match(signal.why, /not a sell call/);
  }
  assert.ok(seen > 0, "no trend break appeared in eight falling series");
});

test("wilson brackets the observed rate", () => {
  const [low, high] = wilson(50, 100);
  assert.ok(low < 0.5 && high > 0.5 && low > 0.39 && high < 0.61);
  assert.deepEqual(wilson(0, 0), [0, 1]);
});

test("a pullback is called market-down only when its market is under its 50-day (audit C5)", async () => {
  const { PULLBACK_MARKET_DOWN, pullbackMarketDown } = await import("./signals.ts");
  assert.equal(pullbackMarketDown({ pattern: "pullback", title: PULLBACK_MARKET_DOWN }), true);
  assert.equal(pullbackMarketDown({ pattern: "pullback", title: "Pullback pattern" }), false);
  assert.equal(pullbackMarketDown({ pattern: "none", title: PULLBACK_MARKET_DOWN }), false);
});

test("an unfinished last bar is left out: a stock's open session, a coin's running UTC day (audit M27, L16)", async () => {
  const { finishedBars } = await import("./signals.ts");
  // Yahoo stamps a stock's daily bar at the New York open; a coin's at 00:00 UTC.
  const stock = [{ t: Date.parse("2026-12-03T14:30:00Z"), c: 1 }, { t: Date.parse("2026-12-04T14:30:00Z"), c: 2 }];
  const midSession = Date.parse("2026-12-04T17:00:00Z");
  assert.deepEqual(finishedBars(stock, "equity", midSession, "2026-12-03"), { bars: stock.slice(0, 1), day: "2026-12-03", dropped: true });
  assert.deepEqual(finishedBars(stock, "equity", Date.parse("2026-12-04T21:30:00Z"), "2026-12-04"), { bars: stock, day: "2026-12-04", dropped: false });
  const coin = [{ t: Date.parse("2026-12-04T00:00:00Z"), c: 1 }, { t: Date.parse("2026-12-05T00:00:00Z"), c: 2 }];
  assert.equal(finishedBars(coin, "crypto", Date.parse("2026-12-05T10:00:00Z"), "2026-12-04").day, "2026-12-04");
  assert.equal(finishedBars(coin, "fx", Date.parse("2026-12-05T10:00:00Z"), "2026-12-04").bars.length, 2);
  assert.deepEqual(finishedBars([], "equity", 0, "2026-12-04"), { bars: [], day: null, dropped: false });
});

import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { assetSentence, fromCoins, fromExtra, futuresClass, isUnusual, moveMultiple, sortAssets, stripLean, type AssetRow } from "./explosive-assets.ts";
import type { ExtraRow } from "./tab-extras.server.ts";
import type { BoardRow } from "./outside/exchange-board.ts";

const changes = (o: Partial<ExtraRow["changes"]>): ExtraRow["changes"] => ({ price: 100, lastAt: 0, d1: 0, w1: 0, m1: 0, y1: 0, lo52: 80, hi52: 120, place52: 0.5, closes: 252, ...o });
const extra = (o: Partial<ExtraRow>): ExtraRow => ({ id: "GC", symbol: "GC", name: "Gold", feed: "GC=F", group: "Metals", cot: null, changes: changes({}), vol20: 0.16, ...o });

test("futures groups map to asset classes", () => {
  assert.equal(futuresClass("Metals"), "commodity");
  assert.equal(futuresClass("Energy"), "commodity");
  assert.equal(futuresClass("Stock indexes"), "index");
  assert.equal(futuresClass("Interest rates"), "rates");
  assert.equal(futuresClass("Currencies"), "currency");
  assert.equal(futuresClass("Crypto"), "coin");
});

test("a day's move in typical daily moves", () => {
  // 16% a year is about 1% a day; a 3% day (ln 1.03 = 2.96%) is about 2.9 typical moves (the registered log line).
  assert.ok(Math.abs((moveMultiple(0.03, 0.16) ?? 0) - 2.933) < 0.01);
  assert.equal(moveMultiple(null, 0.16), null);
  assert.equal(moveMultiple(0.03, 0), null);
});

test("futures rows carry the tested trend template from the radar by feed", () => {
  const rows = fromExtra([extra({ changes: changes({ d1: 0.03 }) }), extra({ id: "CL", symbol: "CL", name: "Crude", feed: "CL=F", group: "Energy" })], (r) => futuresClass(r.group), new Map([["GC=F", true]]));
  assert.equal(rows[0].tested, true);
  assert.equal(rows[1].tested, null);
  assert.equal(rows[0].unusualKind, "move");
  assert.equal(assetSentence(rows[0]), "Up 3.0% on the day, 2.9 times its usual daily move.");
});

const coin = (o: Partial<BoardRow>): BoardRow => ({ id: "SOL-USD", coin: "SOL", coinbase: { last: 100, open: 90, high: 101, low: 89, traded: 50_000_000, trades: null, volume30d: 3_000_000 }, binance: null, changeCoinbase: 0.111, changeBinance: null, gap: null, inRange: 0.9, traded: 50_000_000, ...o });

test("coins: volume against the 30-day average, thin coins left out, the strip read as a lean", () => {
  const rows = fromCoins([coin({}), coin({ id: "TINY-USD", coin: "TINY", traded: 10_000 })], { "SOL-USD": [{ label: "Flows", tone: "up" }, { label: "Mood", tone: "down" }, { label: "Network", tone: "up" }] });
  assert.equal(rows.length, 1);
  // 500,000 coins today against 100,000 a day over 30 days.
  assert.equal(rows[0].unusual, 5);
  assert.equal(rows[0].lean, "up");
  assert.equal(assetSentence(rows[0]), "Up 11.1% in 24 hours, on 5.0 times its usual trading volume.");
  assert.deepEqual(stripLean([{ label: "A", tone: "flat" }, { label: "B", tone: "missing" }]), { lean: null, why: null });
});

test("most unusual first; unusual means twice the usual or the edge of the year", () => {
  const base: AssetRow = { key: "a", cls: "commodity", symbol: "A", name: "A", open: { kind: "board", id: "A" }, price: 1, d1: 0.01, w1: null, m1: null, place52: 0.5, unusual: 1, unusualKind: "move", lean: null, leanWhy: null, tested: null };
  const rows = sortAssets([base, { ...base, key: "b", unusual: 3 }, { ...base, key: "c", unusual: null, d1: 0.2 }]);
  assert.deepEqual(rows.map((r) => r.key), ["b", "a", "c"]);
  assert.equal(isUnusual(base), false);
  assert.equal(isUnusual({ ...base, unusual: 2.1 }), true);
  assert.equal(isUnusual({ ...base, place52: 0.99 }), true);
  assert.equal(assetSentence({ ...base, d1: -0.02, place52: 0.01, unusual: 1 }), "Down 2.0% on the day; at or near its low for the year.");
});

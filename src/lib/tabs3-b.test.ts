import { test } from "node:test";
import assert from "node:assert/strict";
import { flatten, pageEntries, rankPalette, type PaletteEntry } from "./palette.ts";

// B1 (live, 2026-12-14): typing "nfl" then Enter opened Netflix. The NFL page's name is exactly what was typed (120), the
// ticker NFLX only starts with it (100, boost 90 from the symbol search); 20 points is under the 30-point margin, so
// Markets led by group order.
test("B1: a page whose name is exactly the query leads tickers that only start with it", () => {
  const nflx: PaletteEntry = { kind: "market", key: "market:NFLX", title: "NFLX · Netflix", sub: "Stock", words: "NFLX Netflix", tab: "markets", market: { id: "NFLX", symbol: "NFLX", name: "Netflix", kind: "equity" }, boost: 90 };
  const first = flatten(rankPalette([...pageEntries(), nflx], "nfl"))[0];
  assert.equal(first.kind, "page");
  assert.equal(first.tab, "nfl");
  // A ticker typed whole still leads (AAPL, 130).
  const aapl: PaletteEntry = { kind: "market", key: "market:AAPL", title: "AAPL · Apple Inc.", sub: "Stock", words: "AAPL Apple", tab: "markets", market: { id: "AAPL", symbol: "AAPL", name: "Apple Inc.", kind: "equity" }, boost: 130 };
  assert.equal(flatten(rankPalette([...pageEntries(), aapl], "aapl"))[0].key, "market:AAPL");
});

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

// B2 (walk 2, 2026-12-14): Screener › Unusual showed "–" for Company cash on 160 of 300 rows and Short sellers on 132:
// the figures were asked for the first 300 board symbols in A-Z order, while the table shows the 300 biggest moves.
import { EXTRAS_CAP, extrasToFetch } from "./screener-plain.ts";
test("B2: company cash and short-sale figures are asked for the rows on screen, not the first 300 A-Z", () => {
  const board = Array.from({ length: 900 }, (_, i) => `S${String(i).padStart(4, "0")}`);
  const shown = board.slice(600, 900).reverse(); // the biggest moves are late in the alphabet
  const first = extrasToFetch(board, shown, new Set());
  assert.equal(first.length, EXTRAS_CAP);
  assert.ok(shown.every((s) => first.includes(s)), "every shown row is asked for");
  // Rows already answered are not asked again; a new sort asks only for what is missing.
  const have = new Set(first);
  const next = extrasToFetch(board, board.slice(0, 300), have);
  assert.deepEqual(next, board.slice(0, 300));
  assert.deepEqual(extrasToFetch(board, shown, have), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { shapeKind, toAlpaca, toExchange, toMarketstack, toSec, toTiingo, toYahoo } from "./symbols.ts";
import { pageSymbol } from "./listed-directory.ts";
import { yahooSymbol } from "./symbol-master.ts";
import { alpacaSymbol } from "./day-listing.ts";

const CASES = ["AAPL", "BRK.B", "BF.A", "AAC.U", "AAC.WS", "AAC.W", "AAC.R", "ABR$D", "ABR$", "GOOGL", "A"];

test("each vendor's spelling", () => {
  assert.deepEqual(CASES.map(toYahoo), ["AAPL", "BRK-B", "BF-A", "AAC-UN", "AAC-WT", "AAC-WT", "AAC-RI", "ABR-PD", "ABR-P", "GOOGL", "A"]);
  assert.deepEqual(CASES.map(toSec), ["AAPL", "BRK-B", "BF-A", "AAC-U", "AAC-WS", "AAC-W", "AAC-R", null, null, "GOOGL", "A"]);
  assert.deepEqual(CASES.map(toAlpaca), ["AAPL", "BRK.B", "BF.A", null, null, null, null, null, null, "GOOGL", "A"]);
  assert.deepEqual(CASES.map(toMarketstack), ["AAPL", "BRK.B", "BF.A", "AAC.U", "AAC.WS", "AAC.W", "AAC.R", null, null, "GOOGL", "A"]);
  assert.deepEqual(CASES.map(toTiingo), ["aapl", "brk-b", "bf-a", "aac-u", "aac-ws", "aac-w", "aac-r", null, null, "googl", "a"]);
  assert.deepEqual(CASES.map(shapeKind), ["plain", "class", "class", "unit", "warrant", "warrant", "right", "preferred", "preferred", "plain", "plain"]);
});

test("a page id goes back to the exchange's spelling", () => {
  for (const s of CASES.filter((c) => c !== "AAC.W")) assert.equal(toExchange(toYahoo(s)), s, s);
});

test("the inline copies, pinned against this module: where each differs is named", () => {
  // listed-directory.ts pageSymbol is the same rule.
  assert.deepEqual(CASES.map(pageSymbol), CASES.map(toYahoo));
  // symbol-master.ts yahooSymbol: the known conflict (D7). Units, warrants and rights keep their letter (AAC-U, not
  // AAC-UN); a preferred keeps its "$". Classes agree.
  const differs = CASES.filter((s) => yahooSymbol(s) !== toYahoo(s));
  assert.deepEqual(differs, ["AAC.U", "AAC.WS", "AAC.W", "AAC.R", "ABR$D", "ABR$"]);
  // day-listing.ts alpacaSymbol, fed the page id: a preferred with no series letter (ABR-P) passes as share class P.
  assert.deepEqual(CASES.filter((s) => alpacaSymbol(toYahoo(s)) !== toAlpaca(s)), ["ABR$"]);
});

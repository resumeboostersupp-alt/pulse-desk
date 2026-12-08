import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_LISTS, addSymbols, boardIdFor, cleanSymbol, createList, deleteList, parseSymbols, readWatchlists, removeSymbol, renameList } from "./watchlists.ts";

test("symbols are made plain and typed lists split", () => {
  assert.equal(cleanSymbol(" brk.b "), "BRK.B");
  assert.equal(cleanSymbol("btc-usd"), "BTC-USD");
  assert.equal(cleanSymbol("<script>"), "SCRIPT");
  assert.deepEqual(parseSymbols("aapl, msft  nvda;aapl"), ["AAPL", "MSFT", "NVDA"]);
});

test("lists are created with unique names, renamed, filled, emptied and deleted", () => {
  let lists = createList([], "Tech", "a");
  lists = createList(lists, "tech", "b");
  assert.deepEqual(lists.map((l) => l.name), ["Tech", "tech 2"]);
  lists = renameList(lists, "b", "Energy");
  assert.equal(lists[1].name, "Energy");
  assert.equal(renameList(lists, "b", "TECH")[1].name, "Energy", "a name already used is refused");
  lists = addSymbols(lists, "a", ["aapl", "MSFT", "AAPL"]);
  assert.deepEqual(lists[0].symbols, ["AAPL", "MSFT"]);
  lists = removeSymbol(lists, "a", "AAPL");
  assert.deepEqual(lists[0].symbols, ["MSFT"]);
  lists = deleteList(lists, "a");
  assert.deepEqual(lists.map((l) => l.id), ["b"]);
  let many: ReturnType<typeof createList> = [];
  for (let i = 0; i < MAX_LISTS + 3; i++) many = createList(many, `L${i}`, `id${i}`);
  assert.equal(many.length, MAX_LISTS);
});

test("stored lists are read back safely", () => {
  assert.deepEqual(readWatchlists("x"), []);
  assert.deepEqual(readWatchlists(JSON.stringify([{ id: "a", name: " Tech ", symbols: ["aapl", "AAPL", 3] }, { id: "a", name: "dup", symbols: [] }, { name: "no id" }])), [{ id: "a", name: "Tech", symbols: ["AAPL", "3"] }]);
});

test("a symbol finds its quote on the board: stock first, then a bare coin symbol", () => {
  const board = [
    { id: "BTC-USD", symbol: "BTC", kind: "crypto" },
    { id: "AAPL", symbol: "AAPL", kind: "equity" },
  ];
  assert.equal(boardIdFor(board, "aapl")?.id, "AAPL");
  assert.equal(boardIdFor(board, "btc")?.id, "BTC-USD");
  assert.equal(boardIdFor(board, "BTC-USD")?.id, "BTC-USD");
  assert.equal(boardIdFor(board, "ZZZZ"), undefined);
});

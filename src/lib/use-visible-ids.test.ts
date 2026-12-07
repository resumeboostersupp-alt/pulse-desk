import assert from "node:assert/strict";
import { test } from "node:test";
import { boardWatchList } from "./use-visible-ids.ts";

const rows = [
  { id: "AAPL", kind: "equity", feed: "AAPL" },
  { id: "ES", kind: "futures", feed: "ES=F" },
  { id: "BTC-USD", kind: "crypto" },
  { id: "ETH-USD", kind: "crypto" },
  { id: "SPY", kind: "equity", feed: "SPY" },
  { id: "NOFEED", kind: "equity" },
  { id: "EURUSD", kind: "fx", feed: "EURUSD=X" },
];

test("the board asks only for rows on screen plus the kept ones", () => {
  const got = boardWatchList(rows, new Set(["ES", "ETH-USD", "NOFEED"]), new Set(["SPY", "BTC-USD"]));
  assert.deepEqual(got.coins, ["BTC-USD", "ETH-USD"]);
  assert.deepEqual(got.feeds, [["ES=F", "ES"], ["SPY", "SPY"]], "a row with no feed symbol is not streamed");
});

test("nothing on screen: only the kept rows stream", () => {
  const got = boardWatchList(rows, new Set(), new Set(["SPY", "BTC-USD", "EURUSD"]));
  assert.deepEqual(got, { coins: ["BTC-USD"], feeds: [["EURUSD=X", "EURUSD"], ["SPY", "SPY"]] });
  assert.deepEqual(boardWatchList([], new Set(["X"]), new Set(["Y"])), { coins: [], feeds: [] });
});

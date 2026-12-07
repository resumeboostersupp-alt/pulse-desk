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

test("the board streams every row, on screen or not; rows with no feed symbol are left to the poll", () => {
  const got = boardWatchList(rows);
  assert.deepEqual(got.coins, ["BTC-USD", "ETH-USD"]);
  assert.deepEqual(got.feeds, [["AAPL", "AAPL"], ["ES=F", "ES"], ["EURUSD=X", "EURUSD"], ["SPY", "SPY"]]);
  assert.deepEqual(boardWatchList([]), { coins: [], feeds: [] });
});

test("the list does not depend on row order, so re-sorting the table never resubscribes", () => {
  assert.deepEqual(boardWatchList([...rows].reverse()), boardWatchList(rows));
});

// node --experimental-strip-types --test src/lib/side-list-order.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isUsListing, sideListGroups, type SideQuote } from "./side-list-order.ts";

const q = (id: string, kind: SideQuote["kind"] = "equity"): SideQuote => ({ id, symbol: id, kind });

test("US listings: no exchange suffix and not an index; class shares stay US", () => {
  for (const s of ["AAPL", "BRK-B", "SPY", "F"]) assert.equal(isUsListing(s), true, s);
  for (const s of ["0002.HK", "VOD.L", "7203.T", "^GSPC", "SHOP.TO"]) assert.equal(isUsListing(s), false, s);
});

test("watched first, then US stocks, then the world; board order kept inside each part; nothing dropped", () => {
  const board = [q("0002.HK"), q("0005.HK"), q("AAPL"), q("VOD.L"), q("MSFT"), q("CL=F", "futures"), q("BTC-USD", "crypto"), q("EURUSD", "fx")];
  const groups = sideListGroups(board, ["MSFT", "BTC-USD", "NOT-ON-BOARD"]);
  assert.deepEqual(groups.map(([g]) => g), ["Watched", "Stocks", "Futures", "Crypto", "FX"]);
  const ids = Object.fromEntries(groups.map(([g, rows]) => [g, rows.map((r) => r.id)]));
  assert.deepEqual(ids.Watched, ["MSFT", "BTC-USD"], "the reader's own order; a watched id not on the board is skipped");
  assert.deepEqual(ids.Stocks, ["AAPL", "0002.HK", "0005.HK", "VOD.L"]);
  assert.deepEqual(ids.Crypto, [], "a watched coin shows once, in Watched");
  const all = groups.flatMap(([, rows]) => rows.map((r) => r.id)).sort();
  assert.deepEqual(all, board.map((r) => r.id).sort(), "every name on the board appears exactly once");
});

test("the desk's side list uses sideListGroups", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /sideListGroups\(shownQuotes,/);
});

// node --experimental-strip-types --test src/lib/side-list-order.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { capSideGroups, isUsListing, sideListGroups, SIDE_GROUP_STEP, type SideQuote } from "./side-list-order.ts";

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

// tabs9: the side list drew all 2,485 markets (about 7,300 words) on every market page.
test("capSideGroups: each group's first rows plus the open market; an opened group or a filter shows all; totals kept", () => {
  const q = (i: number): SideQuote => ({ id: `S${i}`, symbol: `S${i}`, kind: "equity" });
  const groups: Array<[string, SideQuote[]]> = [["Watched", [q(9000)]], ["Stocks", Array.from({ length: 500 }, (_, i) => q(i))]];
  const capped = capSideGroups(groups, SIDE_GROUP_STEP, { keepId: "S321" });
  assert.equal(capped[0].rows.length, 1);
  assert.equal(capped[1].total, 500);
  assert.equal(capped[1].rows.length, SIDE_GROUP_STEP + 1);
  assert.equal(capped[1].rows.at(-1)?.id, "S321", "the open market stays in the list");
  assert.equal(capSideGroups(groups, SIDE_GROUP_STEP, { keepId: "S3" })[1].rows.length, SIDE_GROUP_STEP, "already shown: not added twice");
  assert.equal(capSideGroups(groups, SIDE_GROUP_STEP, { open: new Set(["Stocks"]) })[1].rows.length, 500);
  assert.equal(capSideGroups(groups, SIDE_GROUP_STEP, { all: true })[1].rows.length, 500);
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /capSideGroups\(quoteGroupsAll, SIDE_GROUP_STEP, \{ keepId: selected\?\.id \?\? null, open: sideOpen, all: !!needle \}\)/);
});

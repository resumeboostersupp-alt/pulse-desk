// node --experimental-strip-types --test src/lib/recent-strip.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { STRIP_TABS, stripItems } from "./recent-strip.ts";

const m = (id: string, kind: "equity" | "crypto" = "equity") => ({ id, symbol: id, name: id, kind });

test("recent first (newest first), then starred not already shown, each once, capped", () => {
  const got = stripItems([m("NVDA"), m("BTC-USD", "crypto"), m("NVDA")], [m("AAPL"), m("NVDA")], 3);
  assert.deepEqual(got.map((x) => [x.id, x.recent, x.starred]), [["NVDA", true, true], ["BTC-USD", true, false], ["AAPL", false, true]]);
  assert.equal(stripItems([m("A"), m("B")], [m("C")], 2).length, 2);
  assert.deepEqual(stripItems([], []), []);
});

test("shown on Today and the market lists, not on other tabs", () => {
  for (const t of ["today", "equity", "crypto", "futures", "fx", "commodities", "cheap"]) assert.ok(STRIP_TABS.has(t), t);
  assert.ok(!STRIP_TABS.has("bets") && !STRIP_TABS.has("markets"));
});

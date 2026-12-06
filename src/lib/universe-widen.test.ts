// Wider universes (owner 2026-12-06: "let's add more stocks and assets"): every eligible common stock on the Explosive
// board's listing, and labelled sector, thematic, country and leveraged funds on the price board.
import { test } from "node:test";
import assert from "node:assert/strict";
import { listingMarkets, type ListingRow } from "./explosive-board.ts";
import { ADDED_ETFS } from "./market-lists.ts";

const row = (s: string, price: number, vol: number, name: string): [string, ListingRow] => [s, { s, price, chg: 0, vol, cap: 250e6, sec: "Technology", ind: "Software", name }];

test("listing rows outside the two lists join the board when eligible and common shares", () => {
  const listing = new Map([
    row("NEWCO", 12, 200_000, "NewCo Inc. Common Stock"),
    row("THIN", 12, 50_000, "Thin Trading Inc. Common Stock"),
    row("PENNY", 0.6, 1e8, "Penny Corp Common Stock"),
    row("ABCW", 2, 1e7, "ABC Corp Warrants"),
    row("ABCU", 10, 1e6, "ABC Acquisition Corp Units"),
    row("PFD", 25, 1e6, "Bank 6.25% Depositary Shares Preferred Series A"),
    row("HELD", 50, 1e6, "Held Inc. Common Stock"),
  ]);
  const out = listingMarkets(listing, new Map([["HELD", {}]]));
  assert.deepEqual(out.map((m) => m.s), ["NEWCO"]);
  assert.deepEqual(out[0], { s: "NEWCO", n: "NewCo Inc. Common Stock", sec: "Technology", ind: "Software", cap: 250 });
});

test("added funds are labelled by kind, leveraged ones say they reset daily, no symbol twice", () => {
  assert.ok(ADDED_ETFS.length >= 40);
  assert.equal(new Set(ADDED_ETFS.map((e) => e.symbol)).size, ADDED_ETFS.length);
  for (const e of ADDED_ETFS) {
    assert.match(e.name, /ETF/, e.symbol);
    if (e.group.startsWith("Leveraged")) assert.match(e.name, /resets daily/, e.symbol);
  }
});

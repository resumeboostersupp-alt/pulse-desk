// Paging for the Futures and Currencies "in context" panels: every market on the price list reaches the panel, a page
// at a time, and the pages read so far make one table. No network.
//
//   node --experimental-strip-types --test src/lib/extra-pages.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTRA_PAGE, mergePages, orderForPaging, pageWords, pagesOf } from "./extra-pages.ts";
import { FUTURES_GROUP_ORDER, futuresGroup } from "./tab-extras.ts";

const pair = (i: number) => ({ id: `P${i}`, symbol: `P${i}`, name: `Pair ${i}`, feed: `P${String(i).padStart(3, "0")}USD=X` });

test("all 239 currency pairs are in exactly one page, none over the server's cap of 80", () => {
  const items = Array.from({ length: 239 }, (_, i) => pair(i));
  const pages = pagesOf(orderForPaging(items, "fx"));
  assert.equal(pages.length, Math.ceil(239 / EXTRA_PAGE));
  assert.ok(pages.every((p) => p.length <= 80 && p.length > 0));
  assert.deepEqual(pages.flat().map((p) => p.feed), items.map((p) => p.feed));
});

test("the pages read so far make one table: every row, the oldest read time, every missing market", () => {
  const items = Array.from({ length: 239 }, (_, i) => pair(i));
  const parts = pagesOf(items).map((p, i) => ({ rows: p.map((x) => ({ ...x, group: "Currencies" })), pricesAt: `2026-12-07T1${i}:00:00Z`, cotAt: i === 1 ? "2026-12-05T00:00:00Z" : null, missing: i === 2 ? ["P130"] : [], rates: i === 0 ? { value: { USD: 4 }, at: "x" } : null }));
  const all = mergePages(parts)!;
  assert.equal(all.rows.length, 239);
  assert.equal(all.pricesAt, "2026-12-07T10:00:00Z");
  assert.equal(all.cotAt, "2026-12-05T00:00:00Z");
  assert.deepEqual(all.missing, ["P130"]);
  assert.deepEqual(all.rates, { value: { USD: 4 }, at: "x" }, "the rates come from the first page");
  // A page not answered yet (or failed) leaves the others shown.
  assert.equal(mergePages([parts[0], undefined, null])!.rows.length, EXTRA_PAGE);
  assert.equal(mergePages([undefined, null]), null);
});

test("futures are paged in the table's group order, board order kept inside a group", () => {
  const feeds = ["GC=F", "ES=F", "CL=F", "SI=F", "NQ=F", "ZZZ=F", "NG=F"];
  const items = feeds.map((f) => ({ id: f, symbol: f, name: f, feed: f }));
  const ordered = orderForPaging(items, "futures").map((x) => x.feed);
  const rank = (f: string) => {
    const i = FUTURES_GROUP_ORDER.indexOf(futuresGroup(f));
    return i < 0 ? FUTURES_GROUP_ORDER.length : i;
  };
  for (let i = 1; i < ordered.length; i++) assert.ok(rank(ordered[i - 1]) <= rank(ordered[i]), `${ordered[i - 1]} before ${ordered[i]}`);
  assert.deepEqual([...ordered].sort(), [...feeds].sort());
  // Inside one group the board's order stands.
  const g = futuresGroup("GC=F");
  assert.deepEqual(ordered.filter((f) => futuresGroup(f) === g), feeds.filter((f) => futuresGroup(f) === g));
});

test("the line under the table says how many are shown and what the next press adds", () => {
  assert.deepEqual(pageWords(60, 239, "pairs"), { line: "Showing 60 of 239 pairs.", next: 60 });
  assert.deepEqual(pageWords(180, 239, "pairs"), { line: "Showing 180 of 239 pairs.", next: 59 });
  assert.deepEqual(pageWords(239, 239, "pairs"), { line: "All 239 pairs shown.", next: 0 });
});

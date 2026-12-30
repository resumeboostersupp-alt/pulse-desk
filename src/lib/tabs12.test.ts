// tabs12 (2026-12-20): the most-opened tabs. Checks read from the components' source (the repository's tests run without
// a browser); the live check measures the effect on the deployed build.
//   node --experimental-strip-types --test src/lib/tabs12.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

test("a market page holds the Signals firing line before its market is picked (it was drawn after, 74 px under it moved)", () => {
  const desk = src("desk.tsx");
  assert.match(desk, /tab === "markets" && !selected && board === null && !boardError \? \(\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*<section aria-label="Signals firing" className="card mb-4" data-strip-hold>/);
});

test("a capped card holds the cap from its first paint instead of drawing in full and then shrinking", () => {
  const grid = src("ui/desk-grid.tsx");
  assert.match(grid, /const holding = cap && !tall && !all;/);
  // tabs42: the hold reads the cap the card will get (capPx: min(880 px, 75% of the screen)), not 880 px alone.
  assert.match(grid, /holding \? \{ maxHeight: capPx \+ 40, overflow: "clip", position: "relative" \}/, "clipped, not a scroll box: sticky headers inside still stick");
});

test("the first line of Crypto, Commodities and Small deals: BUYs strongest first, the rest counted, the newest close", async () => {
  const { buySummary, buySentence, buyRecordWords } = await import("./tab-buy-line.ts");
  const W = (await import("./rating-words.ts")).verdictWord("stocks-indicator", true);
  const cells = new Map([
    ["BTC-USD", { code: 1, rank: 5, day: "2026-12-18" }],
    ["ETH-USD", { code: 2, rank: 9, day: "2026-12-19" }],
    ["SOL", { code: -1, rank: -2, day: "2026-12-19" }],
    ["CL=F", { code: -3, rank: 0, day: "2026-12-19" }],
  ]);
  const s = buySummary([{ show: "BTC", keys: ["BTC-USD", "BTC"] }, { show: "ETH", keys: ["ETH-USD"] }, { show: "SOL", keys: ["SOL-USD", "SOL"] }, { show: "DOGE", keys: ["DOGE-USD"] }, { show: "BTC", keys: ["BTC-USD"] }], cells);
  assert.deepEqual(s.buys, ["ETH", "BTC"], "strongest first; a market listed twice counts once");
  assert.deepEqual([s.strong, s.notBuy, s.notRead, s.day, s.asked], [1, 1, 1, "2026-12-19", 4]);
  assert.equal(buySentence(s, "coins", 0), `2 of these coins read ${W} today, 1 of them strong; 1 NOT A BUY, 1 not read.`);
  assert.equal(buySentence(s, "coins", 1), `2 of these coins read ${W} today (ETH and 1 more), 1 of them strong; 1 NOT A BUY, 1 not read.`);
  assert.equal(buySentence(buySummary(["CL=F"], cells), "commodities"), `None of these commodities reads ${W} today; 1 NOT A BUY.`);
  assert.equal(buySentence(buySummary([], cells), "deal stocks"), "No deal stocks listed yet.");
  // tests1: a list quotes a record of its own market or says there is none; Crypto and Commodities quoted the stock record.
  // sig22 (2026-12-30): the rule's test on past prices of coins, commodities and currency pairs has finished, so those lists say how it went.
  assert.match(buyRecordWords("crypto"), /^Leans up, not a proven edge\. Tested on past prices: did not pass \(\d+ coins, .*cash [^)]+\)\. A reading, not an order\.$/);
  assert.match(buyRecordWords("futures"), /did not pass \(\d+ commodities, /);
  assert.match(buyRecordWords("fx"), /did not pass \(\d+ currency pairs, /);
  assert.equal(buyRecordWords("funds"), "Leans up, not a proven edge: no test judges this rule on funds, preferreds or warrants yet, so there is no record to show. A reading, not an order.");
  for (const b of ["crypto", "futures", "fx", "funds"] as const) assert.doesNotMatch(buyRecordWords(b), /SPY|any stock|signals1/, b);
  assert.match(buyRecordWords("stocks-indicator"), /2026-12-27-buys1-strict-buy-forward/);
});

test("Crypto, Commodities and Small deals open on that line; Crypto's figures row holds its place while the board is read", () => {
  const desk = src("desk.tsx");
  assert.match(desk, /tab === "crypto" && \(\s*<TabBuyLine\s+items=\{coinItems\}/);
  assert.match(desk, /hold=\{!board && !boardError \? 6 : 0\} holdSubs=\{3\}/);
  assert.match(src("commodities-round2.tsx"), /<TabBuyLine className="mt-2" items=\{buyItems\} what="commodities" board="futures"/);
  assert.match(src("small-deals.tsx"), /<TabBuyLine items=\{listed\} what="deal stocks" stocks \/>/);
  const line = src("tab-buy-line.tsx");
  assert.match(line, /useSignalCells\(asked\)/, "the same shared cells as every Signal column");
  assert.match(line, /min-h-\[4\.5rem\]/, "the line keeps its height while the readings are read");
  assert.match(line, /min-h-11 [^"]*sm:min-h-7/, "a BUY is a 44 px tap target on a phone");
});

test("Model, Tests: the scoreboard's 5 px dots are links only for a mouse (376 tiny tap targets on a phone)", () => {
  const charts = src("accuracy-charts.tsx");
  assert.match(charts, /matchMedia\("\(pointer: fine\)"\)/);
  assert.match(charts, /return fine \? \(\s*<a key=\{t\.id\} href=\{`#\$\{testAnchor\(t\.id\)\}`\}>/);
});

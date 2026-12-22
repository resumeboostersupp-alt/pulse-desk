// node --experimental-strip-types --test src/lib/market-layout.test.ts
// uiux7 (owner 2026-12-13: "keep upgrading every stock asset ... make it enterprise grade"): every market page, of every
// kind, draws its parts in one fixed order: header, chart, key figures, then the evidence blocks. Display only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARKET_ORDER, marketBlocks, marketKindWord, type MarketBlock } from "./market-layout.ts";

const at = (list: readonly MarketBlock[], k: MarketBlock) => list.indexOf(k);

test("one order for every kind: header, the Signal card (signals1), facts, the chart, the passed range (nextlevel; after the chart since charts1), key figures, then the evidence", () => {
  assert.deepEqual(MARKET_ORDER.slice(0, 6), ["header", "signal", "facts", "chart", "range", "figures"]);
  for (const kind of ["equity", "crypto", "fx", "futures"] as const) {
    for (const fund of [false, true]) {
      const list = marketBlocks(kind, { fund });
      assert.deepEqual(list.slice(0, 6), ["header", "signal", "facts", "chart", "range", "figures"], `${kind} fund=${fund}`);
      // Never out of the fixed order, never twice.
      const idx = list.map((k) => MARKET_ORDER.indexOf(k));
      assert.deepEqual([...idx].sort((a, b) => a - b), idx, `${kind} order`);
      assert.equal(new Set(list).size, list.length);
      // The chart always comes before any evidence block.
      for (const k of list.slice(6)) assert.ok(at(list, "chart") < at(list, k));
      assert.equal(list.at(-1), "parts", "the sub-tabs close the page");
    }
  }
});

test("stock-only blocks keep the rules they had (no block shown or hidden by this change)", () => {
  const stock = marketBlocks("equity", { fund: false });
  assert.ok(stock.includes("heading") && stock.includes("growth") && stock.includes("related"));
  const fund = marketBlocks("equity", { fund: true });
  assert.ok(!fund.includes("heading") && !fund.includes("growth"), "a fund had neither before");
  assert.ok(fund.includes("related"), "the related row was shown for any equity with peers");
  for (const kind of ["crypto", "fx", "futures"] as const) {
    const list = marketBlocks(kind, { fund: false });
    assert.ok(!list.includes("heading") && !list.includes("growth") && !list.includes("related"), kind);
    assert.ok(list.includes("lead"), "every kind keeps its up-or-down line");
  }
});

test("kind word: a reader's word, never the internal code", () => {
  assert.equal(marketKindWord("equity", { symbol: "AAPL" }), "Stock");
  assert.equal(marketKindWord("equity", { symbol: "SPY", fund: true }), "Fund");
  assert.equal(marketKindWord("equity", { symbol: "^GSPC" }), "Index");
  assert.equal(marketKindWord("crypto", { symbol: "BTC-USD" }), "Coin");
  assert.equal(marketKindWord("fx", { symbol: "EURUSD" }), "Currency pair");
  assert.equal(marketKindWord("futures", { symbol: "CL=F" }), "Future");
  for (const w of ["equity", "fx", "Fx", "Equity"]) assert.notEqual(marketKindWord("equity", { symbol: "X" }), w);
});

test("the desk draws the market page from marketBlocks, and the h1 holds only the name", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /marketBlocks\(/);
  const h1 = desk.slice(desk.indexOf('data-market-h1'), desk.indexOf("</h1>", desk.indexOf('data-market-h1')));
  assert.ok(h1.length > 0, "the market h1 is marked");
  assert.doesNotMatch(h1, /<button/, "no button inside the h1 (its accessible name was 'AAPLI hold this')");
});

test("one Simple / Detailed switch per screen: the top bar draws it only on a tab with no How-to-read strip", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const plain = readFileSync(new URL("../components/plain/plain.tsx", import.meta.url), "utf8");
  assert.match(plain, /<ReadingSwitch \/>/, "the strip carries the switch");
  const uses = desk.match(/<ReadingSwitch\b[^>]*>/g) ?? [];
  assert.equal(uses.length, 1);
  assert.match(desk, /\{!\(tab in HOW_TO_READ\) && <ReadingSwitch /);
});

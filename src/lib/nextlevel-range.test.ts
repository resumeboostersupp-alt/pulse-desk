// nextlevel bet 9 (integrator go 2026-12-14): market pages lead with the passed range forecasts. A range (conformal
// stocks or assets, both passed their registered tests) sits right under the price and its facts, before the chart;
// the up-or-down line comes after "Where prices are heading", whose direction says no tested reading exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARKET_ORDER, marketBlocks, rangeSourceFor } from "./market-layout.ts";

test("the range comes after the header, the Signal card, the facts and the chart (charts1: chart first); the up-or-down line after the heading block", () => {
  assert.deepEqual(MARKET_ORDER, ["header", "signal", "facts", "chart", "range", "figures", "heading", "lead", "growth", "related", "parts"]);
  for (const kind of ["equity", "crypto", "fx", "futures"] as const) {
    for (const fund of [false, true]) assert.deepEqual(marketBlocks(kind, { fund }).slice(0, 5), ["header", "signal", "facts", "chart", "range"], `${kind} fund=${fund}`);
  }
  const stock = marketBlocks("equity", { fund: false });
  assert.ok(stock.indexOf("heading") < stock.indexOf("lead"));
});

test("which passed range a page leads with: a stock's own conformal range; a fund, coin, pair or future's asset range where one passed; else none", () => {
  assert.equal(rangeSourceFor("equity", { fund: false, id: "AAPL" }), "stock");
  assert.equal(rangeSourceFor("equity", { fund: true, id: "SPY" }), "asset");
  assert.equal(rangeSourceFor("crypto", { fund: false, id: "BTC-USD" }), "asset");
  assert.equal(rangeSourceFor("fx", { fund: false, id: "EURUSD" }), "asset");
  assert.equal(rangeSourceFor("crypto", { fund: false, id: "DOGE-USD" }), null, "no passed range for this coin: nothing drawn");
  assert.equal(rangeSourceFor("futures", { fund: false, id: "CL=F" }), null);
  assert.equal(rangeSourceFor("equity", { fund: false, id: "^GSPC" }), null, "an index is not a stock");
});

test("the desk draws the range block and tells the heading block not to repeat it", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /block === "range"/);
  assert.match(desk, /<HeadingBlock symbol=\{selected\.symbol\} rangeAbove \/>/);
});

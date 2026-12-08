// The display audit's pure checks (scripts/display-audit.mjs), against hand-written page text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { brokenFigures, crossTabDisagreements, priceOf, signColourMismatch, signOfFigure } from "./display-audit.mjs";

test("broken figures: NaN, undefined, Infinity, Invalid Date, null%, signed zeros, $-5", () => {
  const ids = (t) => brokenFigures(t).map((f) => f.id);
  assert.deepEqual(ids("Price NaN"), ["nan"]);
  assert.deepEqual(ids("as of undefined"), ["undefined"]);
  assert.deepEqual(ids("ratio Infinity"), ["infinity"]);
  assert.deepEqual(ids("Invalid Date"), ["invalid-date"]);
  assert.deepEqual(ids("moved null% today"), ["null-figure"]);
  assert.deepEqual(ids("change −0.0% today"), ["signed-zero"]);
  assert.deepEqual(ids("change +0.00 today"), ["signed-zero"]);
  assert.deepEqual(ids("gain $-5 today"), ["dollar-minus"]);
  // Not broken: real small moves, dates, words that contain the letters.
  assert.deepEqual(ids("change −0.04% and -0.5 and 2026-01-02 and Nanotech and undefinedness"), []);
  assert.deepEqual(ids("0.0% flat"), []);
});

test("sign of a lone figure; colour mismatches", () => {
  assert.equal(signOfFigure("+1.2%"), 1);
  assert.equal(signOfFigure("▼ −3.40"), -1);
  assert.equal(signOfFigure("0.00%"), 0);
  assert.equal(signOfFigure("−0.0%"), 0);
  assert.equal(signOfFigure("12.5"), null);
  assert.equal(signOfFigure("up 3%"), null);
  assert.match(signColourMismatch("up", "−1.2%"), /negative figure/);
  assert.match(signColourMismatch("down", "+0.4%"), /positive figure/);
  assert.match(signColourMismatch("up", "0 pts"), /reads zero/);
  assert.equal(signColourMismatch("up", "+0.4%"), null);
  assert.equal(signColourMismatch("down", "Paused"), null);
});

test("prices across tabs: a stock written differently on two tabs by more than half a percent", () => {
  assert.equal(priceOf("$1,234.50"), 1234.5);
  assert.equal(priceOf("n/a"), null);
  const rows = [
    { tab: "equity", symbol: "AAPL", price: 200, header: "Price" },
    { tab: "swing", symbol: "AAPL", price: 200.5, header: "Last" },
    { tab: "equity", symbol: "NVDA", price: 130, header: "Price" },
    { tab: "exploder", symbol: "NVDA", price: 135, header: "Price" },
    { tab: "equity", symbol: "MSFT", price: 400, header: "Price" },
  ];
  const d = crossTabDisagreements(rows);
  assert.deepEqual(d.map((x) => x.symbol), ["NVDA"]);
  assert.ok(Math.abs(d[0].spread - 5 / 130) < 1e-12);
});

// The holdings card's "N other ways to buy and sell were tested" stays true: forecasts of how far prices move are
// kept out of SELL_TESTS, and their lines keep to the wording the reviewers allowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FORECAST_TESTS, SELL_TESTS } from "./sell-tests.ts";
import { swingSize } from "./swing-size-results.ts";
import { rangeCalibration } from "./range-calibration-results.ts";
import { swingWithin } from "./swing-within-results.ts";
import { flipRecal } from "./flip-recal-results.ts";

test("a forecast of size is never counted as a way to buy or sell", () => {
  const sell = new Set(SELL_TESTS.map((t) => t.id));
  for (const f of FORECAST_TESTS) assert.ok(!sell.has(f.id), `${f.id} is a forecast, not a buy or sell rule`);
  for (const f of FORECAST_TESTS) assert.match(f.asked, /^Not a way to buy or sell/);
});

test("the void foreign-index tests are listed, pass nothing and decide nothing", () => {
  for (const r of [swingWithin, flipRecal]) {
    const line = SELL_TESTS.find((t) => t.id === r.registerId);
    assert.ok(line, `${r.registerId} has no line`);
    assert.equal(line.pass, false);
    if (r.verdict === "VOID") {
      assert.match(line.found, /own check of its method failed/);
      assert.match(line.found, /registered again/);
      // VOID is not FAIL, and no swing ratio or chance is given.
      assert.doesNotMatch(line.found, /not shown to differ|times|in 100|bigger moves/);
    }
  }
});

test("the forecast lines keep to the allowed wording", () => {
  const all = FORECAST_TESTS.map((t) => t.found).join(" ");
  assert.doesNotMatch(all, /\bwill\b|most likely|60-day figure|calibrated across|discover/i);
  const swing = FORECAST_TESTS.find((t) => t.id === swingSize.registerId)!;
  assert.match(swing.found, /not which way/);
  assert.match(swing.found, /not a rule for when to buy or sell/);
  // Every class whose range held is named, and no stock-fund or crypto range is said to hold.
  const held = rangeCalibration.cells.filter((c) => c.verdict === "calibrated" && !["us-long", "foreign-long"].includes(c.cls));
  assert.ok(swing.found.includes("80-in-100 ranges held") && swing.found.includes("did not hold as often as stated"));
  const heldPart = swing.found.slice(swing.found.indexOf("80-in-100 ranges held"), swing.found.indexOf("Ranges for "));
  assert.ok(heldPart.length > 0);
  for (const c of held) assert.ok(heldPart.toLowerCase().includes(c.label.toLowerCase()), `${c.label} missing`);
  assert.doesNotMatch(heldPart, /stock funds|crypto/i);
  // The registered wording: passing swing classes carry their touchedBy; monthly fund cells their partlySeenLabel.
  for (const c of swingSize.cells.filter((x) => x.pass && x.horizon === "week" && !["us-long", "foreign-long"].includes(x.cls))) assert.ok(swing.found.includes(c.touchedBy.replace(/\.$/, "")), `${c.label} touchedBy missing`);
  for (const c of rangeCalibration.cells.filter((x) => x.verdict === "not calibrated" && x.partlySeenLabel)) assert.ok(swing.found.includes(c.partlySeenLabel!), `${c.label} partly-seen label missing`);
});

test("the portfolio line keeps the registered holdings sentence", () => {
  const line = FORECAST_TESTS.find((t) => t.id === "2026-12-02-portfolio-comovement")!;
  assert.match(line.found, /How closely funds move together was not forecastable beyond its usual level\./);
  assert.doesNotMatch(line.found, /No range is shown/);
});

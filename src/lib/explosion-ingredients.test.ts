// node --experimental-strip-types --test src/lib/explosion-ingredients.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ingredientsOf, partsPresent } from "./explosion-ingredients.ts";
import type { RadarRow } from "./breakout-forward.ts";

const base: RadarRow = {
  id: "ABC", name: "Abc", kind: "equity", barDay: "2026-12-04", close: 9.8, stage: null, flags: {}, fires: {}, setups: {},
  rvol: 1, acc: null, rsPercentile: 50, rsRaw: null, r63: null, r126: null, high252: 20, low252: 5, atrPct: null, sharp: null, extras: null,
} as unknown as RadarRow;

test("a quiet row has no ingredients", () => {
  assert.deepEqual(ingredientsOf(base), []);
  assert.equal(partsPresent(ingredientsOf(base)), 0);
});

test("fuel, spark and confirmation each read from the stored row", () => {
  const r = { ...base, close: 20, high252: 20, rvol: 3.2, rsPercentile: 91, fires: { highTightFlag: { day: "2026-12-04", pivot: 19 } }, setups: { flatBase: true, vcp: false }, extras: { growth: null, daysToCover: 7.25, shortShare: 0.22, shortDate: "2026-11-14" }, acc: { acc: 8, dist: 3, net: 5 } } as unknown as RadarRow;
  const got = ingredientsOf(r);
  assert.deepEqual(got.map((i) => i.text), ["7.3 days to cover", "22% of shares sold short", "setting up: flat base", "broke out this session", "at a 52-week high", "volume 3.2x usual", "stronger than 91% of its kind", "more buying days than selling"]);
  assert.equal(partsPresent(got), 3);
});

test("missing figures add nothing rather than guessing", () => {
  const r = { ...base, rvol: null, rsPercentile: null, high252: null, extras: { growth: null, daysToCover: null, shortShare: null, shortDate: null } } as unknown as RadarRow;
  assert.deepEqual(ingredientsOf(r), []);
});

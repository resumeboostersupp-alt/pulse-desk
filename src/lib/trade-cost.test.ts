// node --experimental-strip-types --test src/lib/trade-cost.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { centShare, costBand, costLine, inHundredRange, seRange, wilsonRange } from "./trade-cost.ts";

test("price bands follow the next-open re-test's cost table at their edges", () => {
  assert.equal(costBand(4.99)?.roundTrip, 0.02);
  assert.equal(costBand(5)?.roundTrip, 0.01);
  assert.equal(costBand(9.99)?.roundTrip, 0.01);
  assert.equal(costBand(10)?.roundTrip, 0.003);
  assert.equal(costBand(0), null);
  assert.equal(costBand(null), null);
  assert.equal(costBand(Number.NaN), null);
});

test("the one-cent floor is arithmetic, and not claimed under $1", () => {
  assert.ok(Math.abs((centShare(3.92) ?? 0) - 0.0025510204) < 1e-9);
  assert.equal(centShare(0.5), null);
});

test("the cost line says the cost is assumed and gives the cent floor", () => {
  const s = costLine(3.92)!;
  assert.match(s, /about 2\.0%/);
  assert.match(s, /assumed for stocks under \$5, not measured/);
  assert.match(s, /one cent is 0\.26% of the price/);
  assert.doesNotMatch(costLine(0.8)!, /one cent/);
  assert.equal(costLine(null), null);
});

test("Wilson range: known values, edges and bad input", () => {
  const r = wilsonRange(198, 350)!; // 56.6% of 350
  assert.ok(r.lo > 0.51 && r.lo < 0.52, String(r.lo));
  assert.ok(r.hi > 0.61 && r.hi < 0.62, String(r.hi));
  assert.equal(wilsonRange(0, 0), null);
  assert.equal(wilsonRange(5, 3), null);
  const z = wilsonRange(0, 10)!;
  assert.equal(z.lo, 0);
  assert.equal(inHundredRange(r), "51 to 62 in 100");
  assert.equal(inHundredRange(null), "–");
});

test("standard-error range is 1.96 each way and clips", () => {
  const r = seRange(0.0726, 0.00768)!;
  assert.ok(Math.abs(r.lo - (0.0726 - 1.96 * 0.00768)) < 1e-12);
  assert.deepEqual(seRange(0.01, 0.01, 0, 1), { lo: 0, hi: 0.01 + 0.0196 });
  assert.equal(seRange(Number.NaN, 0.1), null);
});

// polish1 item 1: the standing check's best-leg-fee reading (audit1/formulas.ts bestBetFigures) on the four legs it called
// wrong on 2026-12-22 (/api/collect?only=audit1&family=formulas, 93 legs, 4 bad). Three are a kept set's legs, whose fee
// is inside the set's outlay by design (best-bets.ts: a kept set is one leg at its outlay with fee 0, no listing id, never
// graded); one is an outside-view Kalshi No at 60.5¢ on KXETHY-27JAN0100-B1375 with fee 0, which is the fee at the rate
// stored for its series (bets.fee_rate from kv kalshi-series-fees; 0 when Kalshi publishes the series fee-free or at a
// zero multiplier). The check now judges a Kalshi leg at its series' stored rate when one is kept, so a fee of 0 on a
// fee-free series is right and a fee of 0 on a 7% series is still wrong.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bestBetFigures } from "../audit1/formulas.ts";

const set = (subject: string, price: number) => ({ subject, slot: "2026-12-16", detail: { cost: price, gradable: false, legs: [{ venue: "kalshi", id: "", side: "yes" as const, price, fee: 0, cost: price }] } });
const eth = (fee: number) => ({ subject: "best:outside-view:kalshi:KXETHY-27JAN0100-B1375:no", slot: "2026-12-21", detail: { cost: 0.605 + fee, gradable: true, legs: [{ venue: "kalshi", id: "KXETHY-27JAN0100-B1375", side: "no" as const, price: 0.605, fee, cost: 0.605 + fee }] } });

test("a kept set's legs are not judged against a per-contract fee: their fees are inside the set's outlay", () => {
  const [, fees] = bestBetFigures([set("best:lock-in:set:a", 0.91), set("best:lock-in:set:b", 0.94), set("best:lock-in:set:c", 0.990564)]);
  assert.equal(fees.checked, 0);
  assert.equal(fees.bad, 0);
});

test("a Kalshi leg is judged at its series' stored rate: 0 on a fee-free series is right, 0 at 7% is wrong", () => {
  const free = bestBetFigures([eth(0)], { KXETHY: { r: 0, t: "fee_free", m: null, at: "2026-12-20T00:00:00Z" } })[1];
  assert.deepEqual([free.checked, free.bad], [1, 0]);
  const standard = bestBetFigures([eth(0)], { KXETHY: { r: 0.07, t: "quadratic", m: 1, at: "2026-12-20T00:00:00Z" } })[1];
  assert.deepEqual([standard.checked, standard.bad], [1, 1]);
  // 100 contracts at 60.5¢ and 7%: 1.68¢ a contract, inside the rule.
  const right = bestBetFigures([eth(0.0168)], { KXETHY: { r: 0.07, t: "quadratic", m: 1, at: "2026-12-20T00:00:00Z" } })[1];
  assert.deepEqual([right.checked, right.bad], [1, 0]);
  // With no stored rate the rule is the old one (3.5% to 7%): a zero fee stays a disagreement, and the example says the rate was not stored.
  const unknown = bestBetFigures([eth(0)])[1];
  assert.deepEqual([unknown.checked, unknown.bad], [1, 1]);
  assert.equal((unknown.examples[0] as { storedRate: unknown }).storedRate, null);
  // The example names the stored series fee, so the next reading shows why a fee is what it is.
  const ex = bestBetFigures([eth(0)], { KXETHY: { r: 0.07, t: "quadratic", m: 1, at: "2026-12-20T00:00:00Z" } })[1].examples[0] as Record<string, unknown>;
  assert.deepEqual([ex.series, ex.storedRate, ex.feeType, ex.multiplier], ["KXETHY", 0.07, "quadratic", 1]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { TREND_RULES, curveOf, monthEnds, trendVerdict } from "./trend.ts";

test("monthEnds keeps the last close of each month", () => {
  const months = monthEnds([{ d: "2026-01-02", c: 1 }, { d: "2026-01-30", c: 2 }, { d: "2026-02-02", c: 3 }, { d: "2026-02-27", c: 4 }, { d: "2026-03-02", c: 5 }]);
  assert.deepEqual(months, [{ m: "2026-01", c: 2 }, { m: "2026-02", c: 4 }, { m: "2026-03", c: 5 }]);
});

test("a rule reads only months up to the one it is asked about", () => {
  const closes = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 5];
  for (const rule of TREND_RULES) {
    const before = rule.up(closes, 12);
    const changed = [...closes];
    changed[13] = 9999;
    assert.equal(rule.up(changed, 12), before, rule.id);
    assert.equal(before, true, rule.id);
  }
  assert.equal(TREND_RULES.find((r) => r.id === "mom12")!.up(closes, 11), null);
});

test("a rule must clear two standard errors in both halves", () => {
  const strong = { months: 60, afterUp: 0.02, afterDown: 0, gap: 0.02, t: 3 };
  const weak = { ...strong, t: 1.2 };
  assert.equal(trendVerdict(strong, strong), "holds in both halves");
  assert.equal(trendVerdict(strong, weak), "no edge");
  assert.equal(trendVerdict({ ...strong, months: 10 }, strong), "too few");
});

test("curveOf finds the worst peak-to-trough fall", () => {
  const curve = curveOf([0.1, -0.5, 0.2, 0.1]);
  assert.ok(Math.abs(curve.worstFall + 0.5) < 1e-12);
  assert.ok(Math.abs(curve.yearly - (-0.1 / 4) * 12) < 1e-12);
});

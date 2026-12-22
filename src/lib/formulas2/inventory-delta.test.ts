// formulas2 (brief item 2): the formulas added since formulas1's inventory (2026-12-21), each on a hand-worked case and
// against an independent recompute written here (not the module's own helper). research/formulas2/inventory.md lists them.
//   node --experimental-strip-types --test src/lib/formulas2/inventory-delta.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { isShareSplit, shareSpan } from "../pipeline12/share-change.ts";
import { sameRatio } from "../pipeline11/same-split.ts";
import { onLine, onLineToTheCent } from "../pipeline10/dropped.ts";
import { judgeCopies, judgeJump } from "../pipeline13/price-checks.ts";
import { newestJump } from "../ratings4/newest-jump.ts";
import { spikesOf } from "../pipeline12/bar-spikes.ts";
import { sessionsBetween } from "../nyse-calendar.ts";

test("pipeline12 share-change: a split's ratio is a whole number to 1,000 or p/q with p, q from 2 to 10, in full or to three decimals", () => {
  // Independent: brute-force every p/q with p, q in 1..1000 where one of them is 1, or both in 2..10.
  const indep = (r: number) => {
    const ok = (x: number) => Math.abs(r - x) < 1e-6 || Math.abs(r - Math.round(x * 1000) / 1000) < 1e-9;
    for (let n = 2; n <= 1000; n++) if (ok(n) || ok(1 / n)) return true;
    for (let p = 2; p <= 10; p++) for (let q = 2; q <= 10; q++) if (p !== q && ok(p / q)) return true;
    return false;
  };
  for (const r of [2, 38, 0.3333333, 0.333, 1.5, 0.167, 0.04, 1.067, 0.888, 1.037, 1.25, 0.8888889, 1.05]) assert.equal(isShareSplit(r), indep(r), `ratio ${r}`);
  // Hand-worked: CMCSA's 2-for-1 of 2017 and its 1.067 spin-off of 2026-01-05 after a count of 2016-12-31.
  const s = shareSpan([{ day: "2017-02-21", ratio: 2 }, { day: "2026-01-05", ratio: 1.067 }], "2016-12-31", "2026-12-21");
  assert.equal(s.multiple, 2);
  assert.deepEqual(s.unknown, [{ day: "2026-01-05", ratio: 1.067 }]);
});

test("pipeline11 same-split: two lists' ratios are one split within 1% or as the same three-decimal rounding", () => {
  assert.equal(sameRatio(0.3333333, 0.333), true, "Yahoo in full, Marketstack to three decimals");
  assert.equal(sameRatio(4, 4.03), true, "|ln(4.03/4)| = 0.0075 < 0.01");
  assert.equal(sameRatio(4, 4.05), false, "|ln(4.05/4)| = 0.0124");
  assert.equal(sameRatio(0.25, 0.04), false);
});

test("pipeline10 dropped-days fill: a filled close on the straight line between its neighbours, by calendar weight", () => {
  // 12-04 (Fri) 10.00, 12-07 (Mon) ?, 12-08 (Tue) 11.00: weight 3/4, so 10.75 exactly (in single precision too).
  const a = { day: "2026-12-04", close: 10 }, c = { day: "2026-12-08", close: 11 };
  assert.equal(onLine(a, { day: "2026-12-07", close: 10.75 }, c), true);
  assert.equal(onLine(a, { day: "2026-12-07", close: 10.76 }, c), false);
  // To the cent: 10.754 is within half a cent of 10.75, 10.76 is not.
  assert.equal(onLineToTheCent(a, { day: "2026-12-07", close: 10.754 }, c), true);
  assert.equal(onLineToTheCent(a, { day: "2026-12-07", close: 10.76 }, c), false);
});

test("pipeline13 price-checks: the jump and copy verdicts on hand-worked volumes", () => {
  const near = (x: string, y: string) => (x < y ? sessionsBetween(x, y) : sessionsBetween(y, x));
  // CDT-like: 0.019 -> 1.35 (71x) with shares traded at 1/100 of before: 0.01 <= 3/71 = 0.042, a share change.
  const cdt = judgeJump({ day: "2026-12-21", before: 0.019, after: 1.35, volAfter: 1000, volBefore: [1e5, 1e5, 1e5, 1e5, 1e5], splits: [], daysNear: near });
  assert.equal(cdt.verdict, "share change not listed");
  assert.equal(cdt.times, 71.05);
  // SXTC: 0.0252 -> 0.709 (28.1x) beside a listed 0.04 (1-for-25): |ln(25/28.13)| = 0.118 <= ln 1.25 = 0.223.
  assert.equal(judgeJump({ day: "2026-12-21", before: 0.0252, after: 0.709, volAfter: null, volBefore: [], splits: [{ day: "2026-12-21", ratio: 0.04 }], daysNear: near }).verdict, "listed split");
  // A real move: 4x the price with 5x the shares, money 20x.
  assert.equal(judgeJump({ day: "2026-12-21", before: 1, after: 4, volAfter: 5e5, volBefore: [1e5, 1e5, 1e5, 1e5, 1e5], splits: [], daysNear: near }).verdict, "real move");
  // GLTR: no other store; the copy verdict is uncertain.
  assert.equal(judgeCopies("GLTR", { day: "2026-12-18", row: 151.7, pack: 15.17, others: [], packJump: null }).verdict, "uncertain");
  assert.equal(judgeCopies("X", { day: "2026-12-18", row: 151.7, pack: 15.17, others: [{ store: "Marketstack", day: "2026-12-17", close: 15.3 }], packJump: null }).verdict, "pack right", "15.3 within 1.5x of the pack only");
});

test("ratings4 newest-jump and pipeline12 bar-spikes: the newest close's jump and an interior spike, by hand", () => {
  assert.equal(newestJump([0.1275, 6.66]), 6.66 / 0.1275, "RETO 52.2x");
  assert.equal(newestJump([10, 29.9]), null);
  // 0.154 between 0.005 and 0.005: an interior spike, 30.8x (0.154 / 0.005); the newest bar after it is its undoing, not a second one.
  const s = spikesOf(["a", "b", "c"], [0.005, 0.154, 0.005]);
  assert.deepEqual(s.map((x) => [x.day, x.times]), [["b", 30.8]]);
  // 0.154 between 0.11 and 0.005 is no interior spike (1.4x from 0.11); the newest 0.005 is 30.8x below the bar before, listed with no bar after.
  assert.deepEqual(spikesOf(["a", "b", "c"], [0.11, 0.154, 0.005]).map((x) => [x.day, x.times, x.after]), [["c", 30.8, null]]);
});

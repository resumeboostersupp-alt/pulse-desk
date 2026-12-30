// earn4: what the right clock moved, on made-up days and prices.
import assert from "node:assert/strict";
import { test } from "node:test";
import { leftOut, movedSessions, paired, sessionMove, waveChange } from "./earn4-moved.mjs";

const next = (n) => (n % 7 === 4 ? n + 3 : n + 1); // a week of five sessions
test("a paper's late day is its own or the next session; anything else is counted as not explained", () => {
  assert.deepEqual(paired([0, 4, 4, 8], [0, 4, 7, 9], next), { same: 2, moved: 2, onlyRight: [], onlyLate: [] });
  assert.deepEqual(paired([1, 2], [2, 2], next), { same: 1, moved: 1, onlyRight: [], onlyLate: [] });
  // two sessions late, a session early, and a paper held on one side only
  assert.deepEqual(paired([0], [2], next), { same: 0, moved: 0, onlyRight: [0], onlyLate: [2] });
  assert.deepEqual(paired([3], [2], next), { same: 0, moved: 0, onlyRight: [3], onlyLate: [2] });
  assert.deepEqual(paired([1, 8, 9], [1, 9], next), { same: 1, moved: 1, onlyRight: [9], onlyLate: [] });
});

test("a session counts as moved only when the late list holds the one after and not itself", () => {
  assert.deepEqual(movedSessions([5, 10, 20, 30], [6, 10, 21, 20, 32]), [5]);
  assert.deepEqual(movedSessions([], [4]), []);
});

// Stock 0 rises 10% on session 2 while SPY rises 1%, and falls 5% on session 4 with SPY flat; stock 1 has no price on session 2.
const m = { days: ["2020-01-30", "2020-01-31", "2020-02-03", "2020-02-04", "2020-03-02", "2020-03-03"], spy: [100, 100, 101, 101, 101, 101], C: [[50, 50, 55, 55, 52.25, 60], [10, 10, Number.NaN, 10, 10, 10]] };
test("the session left out: from the last close before the news to that session's close, over SPY, and not a day further", () => {
  assert.ok(Math.abs(sessionMove(m, 0, 2) - (1.1 / 1.01 - 1)) < 1e-12);
  const r = leftOut(m, [{ i: 0, e: 2 }, { i: 0, e: 4 }, { i: 1, e: 2 }]), a = 1.1 / 1.01 - 1, b = -0.05;
  assert.equal(r.n, 2); // the one without a price is not guessed
  assert.ok(Math.abs(r.meanOverSpy - (a + b) / 2) < 1e-12);
  assert.ok(Math.abs(r.meanSize - (a - b) / 2) < 1e-12);
  assert.equal(r.meanSizeSessionBefore, 0);
  assert.equal(r.tenPercentOrMore, 0);
  assert.ok(r.error > 0);
  // what comes after the session does not reach the figure
  assert.deepEqual(leftOut({ ...m, C: [[50, 50, 55, 1, 1, 1], m.C[1]] }, [{ i: 0, e: 2 }]).meanOverSpy, leftOut(m, [{ i: 0, e: 2 }]).meanOverSpy);
  assert.deepEqual(leftOut(m, []), { n: 0 });
});

test("waves: the same, a session earlier, new, gone; every one counted once", () => {
  const w = (z, industry, way = 1) => ({ z, industry, way });
  const late = [w(1, "a"), w(6, "b"), w(9, "c"), w(3, "d")], right = [w(1, "a"), w(5, "b"), w(8, "c"), w(9, "c"), w(3, "d", -1)], n = waveChange(right, late);
  assert.deepEqual(n, { right: 5, late: 4, same: 2, movedOneSessionEarlier: 1, new: 2, gone: 1 });
  assert.equal(n.same + n.movedOneSessionEarlier + n.new, n.right);
  assert.equal(n.same + n.movedOneSessionEarlier + n.gone, n.late);
});

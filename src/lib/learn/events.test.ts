// learn3 stage C items 2-3: the event family's and the combined score's fixed rules (src/lib/learn/events.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "./events.ts";

test("each cell fires on its own fixed threshold", () => {
  assert.equal(E.fires("EARN", { m: 1, k: 1, v: 0.05 }), true);
  assert.equal(E.fires("EARN", { m: 1, k: 1, v: 0.049 }), false);
  assert.equal(E.fires("INSIDER", { m: 1, k: 1, v: 2 }), true);
  assert.equal(E.fires("INSIDER", { m: 1, k: 1, v: 1 }), false);
  assert.equal(E.fires("SHORT", { m: 1, k: 9, v: -0.3, prev: 2 }), true);
  assert.equal(E.fires("SHORT", { m: 1, k: 9, v: -0.3, prev: 0.5 }), false);
  assert.equal(E.fires("SHORT", { m: 1, k: 9, v: -0.2, prev: 2 }), false);
});

test("an event while the stock is still held in the cell is skipped; entries are at the session the stamp was public", () => {
  const st = [{ m: 0, k: 1, v: 0.1 }, { m: 5, k: 6, v: 0.1 }, { m: 30, k: 31, v: 0.2 }];
  assert.deepEqual(E.entries("EARN", st, 20), [1, 31]);
});

test("net is the excess over SPY after the round trip; no close h sessions later gives none", () => {
  const s = { at: [0, 1, 2, 3], c: [10, 10, 11, 12], v: [1, 1, 1, 1] };
  const spy = [100, 100, 101, 102];
  const r = E.netOf(s, spy, 1, 2, 0.005, 4);
  assert.ok(r && Math.abs(r.net - (0.2 - 0.02 - 0.005)) < 1e-12);
  assert.equal(E.netOf(s, spy, 2, 2, 0.005, 4), null);
});

test("eligibility needs $1 and $1M median dollar volume over 20 sessions", () => {
  const s = { at: Array.from({ length: 25 }, (_, i) => i), c: new Array(25).fill(2), v: new Array(25).fill(600_000) };
  assert.equal(E.eligible(s, 24).ok, true);
  s.v[24] = 1;
  assert.equal(E.eligible(s, 24).ok, true); // a median, so one thin day does not decide it
  assert.equal(E.eligible({ ...s, c: new Array(25).fill(0.9) }, 24).ok, false);
});

test("BH at q passes the right p values and months with under 5 events are left out", () => {
  const b = E.bh([0.001, 0.2, 0.012, 0.5, 0.03, 0.04], 0.1);
  assert.deepEqual(b.pass, [true, false, true, false, true, true]);
  const m = E.byMonth([...Array(5).fill({ month: "2020-01", net: 0.01 }), ...Array(4).fill({ month: "2020-02", net: 1 })]);
  assert.deepEqual(m, { months: ["2020-01"], means: [0.01], thin: 1 });
  assert.ok(Math.abs(E.pOf(1.96) - 0.025) < 1e-3);
});

test("the combined score is the mean of the ranks a stock has, and needs relative strength plus one event", () => {
  const spy = Array.from({ length: 200 }, () => 100);
  const mk = (end: number) => ({ at: Array.from({ length: 200 }, (_, i) => i), c: Array.from({ length: 200 }, (_, i) => (i === 199 ? end : 10)) });
  const stocks = [
    { s: mk(12), earn: [{ m: 190, k: 190, v: 0.2 }], ins: [], si: [] },
    { s: mk(11), earn: [{ m: 190, k: 190, v: 0.1 }], ins: [], si: [] },
    { s: mk(13), earn: [], ins: [], si: [] },
  ];
  const sc = E.combinedScores(stocks, spy, 199);
  // relative strength is ranked across every stock that has it (the third, up most, ranks 1): (1 + 0.5) / 2 and (0 + 0) / 2
  assert.equal(sc[0], 0.75);
  assert.equal(sc[1], 0);
  assert.ok(Number.isNaN(sc[2]));
  // a stamp public only after the check is not read
  const late = E.combinedScores([{ ...stocks[0], earn: [{ m: 199, k: 200, v: 0.2 }] }], spy, 199);
  assert.ok(Number.isNaN(late[0]));
});

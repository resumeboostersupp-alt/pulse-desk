// Fixtures for the event building of register entry 2026-12-07-catalyst-size-history (scripts/catalyst-size-lib.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cByYear, dropRepeats, quarterOf, scoreEvents, stockEvents, volAt } from "./catalyst-size-lib.mjs";

function series(n, from = "2009-01-01") {
  const dates = [];
  const close = [];
  let d = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    dates.push(new Date(d).toISOString().slice(0, 10));
    close.push(100 * (1 + 0.01 * Math.sin(i)));
    d += 86400000;
  }
  return { dates, close };
}

test("a listing within 20 calendar days after an earlier one is dropped; only earlier listings count", () => {
  assert.deepEqual(dropRepeats(["2024-01-10", "2024-01-25", "2024-04-20", "2024-01-10"]), ["2024-01-10", "2024-04-20"]);
  assert.deepEqual(dropRepeats(["2024-01-10", "2024-02-05"]), ["2024-01-10", "2024-02-05"]);
});

test("quarters", () => {
  assert.equal(quarterOf("2024-03-31"), "2024Q1");
  assert.equal(quarterOf("2024-10-01"), "2024Q4");
});

test("V needs 21 closes before the report row and refuses a gap", () => {
  const p = series(40);
  assert.equal(volAt(p.close, 20), null);
  assert.ok(volAt(p.close, 21) > 0);
  const gap = { ...p, close: p.close.map((c, i) => (i === 10 ? null : c)) };
  assert.equal(volAt(gap.close, 21), null);
});

test("the window is close before the report row to close after it; M8 uses only earlier windows that ended before it", () => {
  const p = series(400);
  // Put big jumps around three report days.
  const days = [100, 190, 280, 370].map((k) => p.dates[k]);
  for (const k of [100, 190, 280, 370]) {
    p.close[k] = p.close[k - 1] * 1.1;
    p.close[k + 1] = p.close[k];
  }
  const { events, counts } = stockEvents("X", [...days, "1999-01-01"], p);
  assert.equal(counts.noRow, 1);
  assert.equal(events.length, 4);
  assert.ok(Math.abs(events[0].move - Math.log(1.1)) < 1e-12);
  assert.equal(events[0].m, 0);
  assert.equal(events[3].m, 3);
  assert.ok(Math.abs(events[3].m8 - Math.log(1.1)) < 1e-12);
  // The placebo window is 10 sessions later.
  assert.ok(events[0].placebo < 0.05);
});

test("c by year uses only windows that ended before 1 January; scoring filters are counted", () => {
  const ev = [
    { end: "2009-06-01", move: 0.06, vol: 0.02 },
    { end: "2009-12-31", move: 0.1, vol: 0.02 },
    { end: "2010-03-01", move: 1, vol: 0.01 },
  ];
  const c = cByYear(ev, [2009, 2010, 2011]);
  assert.equal(c[2009], null);
  assert.equal(c[2010], 4);
  assert.equal(c[2011], 5);
  const base = { symbol: "X", k: 50, end: "x", placebo: null };
  const { scored, drop } = scoreEvents(
    [
      { ...base, date: "2009-05-01", move: 0.05, vol: 0.02, m8: 0.05, m: 4, before: 20 },
      { ...base, date: "2012-05-01", move: 0.05, vol: 0.02, m8: 0.05, m: 3, before: 20 },
      { ...base, date: "2012-05-01", move: 0.05, vol: null, m8: 0.05, m: 4, before: 20 },
      { ...base, date: "2012-05-01", move: 0.05, vol: 0.02, m8: 0.05, m: 4, before: 0.5 },
      { ...base, date: "2012-05-01", move: 0.05, vol: 0.02, m8: 0.05, m: 4, before: 20 },
    ],
    { 2012: 2.5 },
  );
  assert.deepEqual(drop, { tooEarlyOrLate: 1, fewEarlier: 1, noVol: 1, under1: 1 });
  assert.equal(scored.length, 1);
  assert.equal(scored[0].group, "2012Q2");
  assert.ok(Math.abs(scored[0].score - Math.sqrt((4 * 0.05 ** 2 + 4 * 0.05 ** 2) / 8)) < 1e-12);
});

// ratings5 item 2: the survivorship measurement's pure parts (register 2026-12-22-ratings5-survivorship-measure), on
// made-up series only.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as S from "./survivor.ts";

const master = Array.from({ length: 2000 }, (_, i) => new Date(Date.UTC(2003, 0, 1) + i * 86_400_000 * 1.45).toISOString().slice(0, 10));
const bars = (f: (i: number) => number, from = 0, to = master.length) => master.slice(from, to).map((date, k) => ({ date, close: f(k + from), adj: f(k + from) }));

test("the fallen rule charges a further 30% to a weak stopped series, nothing to a strong one, and a living one needs its bar", () => {
  const weak = S.onMaster(bars((i) => 10 * Math.pow(0.99, i), 0, 400), master, false);
  const r = S.forward(weak, 390, 420) as number;
  const plain = weak.adj[399] / weak.adj[390] - 1;
  assert.ok(Math.abs(r - ((1 + plain) * 0.7 - 1)) < 1e-12);
  assert.ok(Math.abs((S.forward(weak, 390, 420, false) as number) - plain) < 1e-12);
  const strong = S.onMaster(bars(() => 20, 0, 400), master, false);
  assert.equal(S.forward(strong, 390, 420), 0);
  const living = S.onMaster(bars(() => 20, 0, 400), master, true);
  assert.equal(S.forward(living, 390, 420), null);
});

test("a bad print is dropped and a break stops any window across it", () => {
  const s = S.onMaster(bars((i) => (i === 50 ? 100 : i >= 200 ? 500 : 10)), master, true);
  assert.ok(Number.isNaN(s.adj[50]));
  assert.ok(s.breaks.has(200));
  assert.equal(S.forward(s, 190, 210), null);
  assert.equal(S.forward(s, 60, 70), 0);
});

test("month-ends and the shrink: dead names that fell make survivors look better, by the measured amount", () => {
  assert.equal(S.monthEnds(["2024-01-30", "2024-01-31", "2024-02-01"]).map((x) => x.m).join(), "1,2");
  // 30 living flat names, 30 dead names that lose 0.07% a session and stop at session 1500
  const series = [
    ...Array.from({ length: 30 }, (_, j) => S.onMaster(bars((i) => 20 + j * 0.01 + 0.001 * Math.sin(i + j)), master, true)),
    ...Array.from({ length: 30 }, (_, j) => S.onMaster(bars((i) => 40 * Math.pow(0.9993, i) + j * 0.01, 0, 1500), master, false)),
  ];
  const mp = S.monthlyPeriods(series, master);
  assert.ok(mp.length > 10);
  const b = S.benchTotals(mp);
  assert.ok((b.survivorsMinusAll ?? 0) > 0, "survivors beat the whole sample");
  const g = S.shrinkTotals(mp, "B12");
  assert.equal(g.group, "B12");
  assert.ok(g.periods > 0);
});

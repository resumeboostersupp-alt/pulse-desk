// ratings5: the edge family's pure parts (register 2026-12-22-ratings5-edge-family) and the insider-cluster formation
// (2026-12-22-ratings5-insider-cluster-forward), on made-up rows only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as R from "./edge.ts";

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; registeredAt?: string; family?: string }> };

test("every ratings5 id is registered, in the round's family, before this code", () => {
  for (const id of Object.values(R.IDS5)) {
    const e = register.entries.find((x) => x.id === id);
    assert.ok(e, `${id} is registered`);
    assert.equal(e.family, "ratings5-2026-12-22");
    assert.match(e.registeredAt ?? "", /^2026-12-22T\d\d:\d\dZ$/);
  }
});

test("six cells, as the register names them", () => {
  assert.deepEqual(R.CELLS5.map((c) => c.id), ["LAG-SHORT-20", "LAG-SHORT-60", "LAG-SHORT-120", "SPIN-120", "SPIN-250", "NOTICE-60"]);
  assert.deepEqual(R.CELLS5.filter((c) => c.idea === "LAG-SHORT").map((c) => c.lag), [3, 11, 23]);
  for (const c of R.CELLS5.filter((x) => x.idea === "LAG-SHORT")) assert.equal(c.lag, R.lagForDates(c.h));
  assert.equal(R.CELLS5.find((c) => c.id === "NOTICE-60")?.borrowYear, 0.1);
});

test("the one jump rule: a threefold step with no split cuts the window, a big fall inside it does not", () => {
  assert.equal(R.jumpFree([1, 1.1, 1.2, 1.3], 0, 3), true);
  assert.equal(R.jumpFree([0.02, 0.019, 1.35, 1.3], 0, 3), false); // CDT-like newest-bar jump
  assert.equal(R.jumpFree([10, 9, 2.9, 3], 0, 3), false); // more than a threefold fall in one session
  assert.equal(R.jumpFree([10, 6, 4, 3.4], 0, 3), true); // a collapse over sessions is a real move
  assert.equal(R.jumpFree([1, 5, 5.1, 5.2], 1, 3), true); // the jump before the window does not count
  assert.equal(R.jumpFree([1, 1, 0, 1], 0, 3), false);
});

test("spin-off ratios: odd price ratios count; splits, reverse splits and stock dividends do not", () => {
  for (const f of [1.086, 1.323, 1.0137, 1.4171, 2.6034]) assert.equal(R.spinRatio(f), true, String(f));
  for (const f of [2, 3, 1.5, 4 / 3, 1.25, 1.2, 1.1, 1.05, 1.02, 0.5, 0.1, 1, 1.004, 3.2, 10, 5 / 4, 7 / 6]) assert.equal(R.spinRatio(f), false, String(f));
});

test("short and buy nets: cost, borrow for the days held, twice the borrow", () => {
  const sell = R.CELLS5.find((c) => c.id === "LAG-SHORT-120")!;
  assert.ok(Math.abs(R.netOf5(-0.1, 0.005, sell) - (0.1 - 0.005 - (0.03 * 120) / 252)) < 1e-12);
  assert.ok(Math.abs(R.netOf5(-0.1, 0.005, sell, 2) - (0.1 - 0.005 - (0.06 * 120) / 252)) < 1e-12);
  const buy = R.CELLS5.find((c) => c.id === "SPIN-120")!;
  assert.ok(Math.abs(R.netOf5(0.05, 0.005, buy) - 0.045) < 1e-12);
});

test("periods: quarters, months, thin periods left out and counted", () => {
  assert.equal(R.quarterOf("2024-11-30"), "2024Q4");
  assert.equal(R.unitKey("2024-02-03", "month"), "2024-02");
  const g = R.groupMeans([{ key: "a", v: 1 }, { key: "a", v: 3 }, { key: "b", v: 5 }, { key: "a", v: Number.NaN }], 2);
  assert.deepEqual(g, { keys: ["a"], means: [2], thin: 1 });
});

test("stat5: halves, the newest stretch, a one-sided p", () => {
  const xs = [0.01, 0.02, -0.01, 0.03, 0.02, 0.01, 0.02, 0.04];
  const s = R.stat5(xs, 1, 2);
  assert.equal(s.n, 8);
  assert.ok(Math.abs((s.firstHalf ?? 0) - 0.0125) < 1e-12);
  assert.ok(Math.abs((s.secondHalf ?? 0) - 0.0225) < 1e-12);
  assert.ok(Math.abs((s.newest ?? 0) - 0.03) < 1e-12);
  assert.ok((s.t ?? 0) > 0 && (s.p ?? 1) < 0.5);
  assert.equal(R.stat5([0.1, 0.2], 1, 1).t, null);
});

test("verdict5 follows the register's order", () => {
  const cell = R.CELLS5.find((c) => c.id === "NOTICE-60")!;
  const good = { n: 40, mean: 0.02, t: 4.5, p: 0.000003, firstHalf: 0.02, secondHalf: 0.02, newest: 0.01 };
  const base = { cell, earlier: good, later: good, bhAdjusted: 0.01, placebo: 0.01, medianDollarVolume: 9e6 };
  assert.equal(R.verdict5(base).verdict, "survives");
  assert.equal(R.verdict5({ ...base, later: { ...good, n: 20 } }).verdict, "too few to tell");
  assert.match(R.verdict5({ ...base, later: { ...good, t: 1.5 } }).why, /not clear of chance/);
  assert.match(R.verdict5({ ...base, bhAdjusted: 0.2 }).why, /every idea in the register/);
  assert.match(R.verdict5({ ...base, later: { ...good, newest: -0.01 } }).why, /decayed/);
  assert.match(R.verdict5({ ...base, medianDollarVolume: 2e6 }).why, /thinly traded/);
  assert.equal(R.verdict5({ ...base, placebo: 0.2 }).verdict, "void");
  const lag = R.CELLS5.find((c) => c.id === "LAG-SHORT-20")!;
  assert.match(R.verdict5({ ...base, cell: lag, gap: { ...good, t: 1 } }).why, /shorting any stock/);
  assert.equal(R.verdict5({ ...base, cell: lag, gap: good }).verdict, "survives");
});

test("whole-register BH: the family replaces its own cell, counts learn8 and learn3 at six, and is monotone", () => {
  const m6 = [
    { registerId: "x", p: 0.00001 }, { registerId: R.IDS5.family, p: 1 }, { registerId: "2026-12-21-learn8-edge-scan", p: 1 },
    ...Array.from({ length: 10 }, (_, i) => ({ registerId: `e${i}`, p: 1 })),
  ];
  const f = R.wholeRegisterFamily(m6, [{ label: "A", p: 0.00002 }, { label: "B", p: null }]);
  assert.equal(f.m, 1 + 6 + 10 + 2);
  assert.ok(f.adjusted[0] <= 0.05 && f.adjusted[0] >= 0.00002);
  assert.equal(f.adjusted[1], 1);
  const adj = R.bhAdjust([0.01, 0.04, 0.03, 0.5]);
  assert.deepEqual(adj.map((x) => Math.round(x * 1e6) / 1e6), [0.04, 0.053333, 0.053333, 0.5]);
});

test("the placebo's other date is at least the gap away", () => {
  let s = 1;
  const Rn = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 100; i++) { const j = R.otherIndex(i, 100, 50, Rn); assert.ok(j != null && Math.abs(j - i) >= 50); }
  assert.equal(R.otherIndex(3, 10, 50, Rn), null);
});

test("insider clusters: three different owners within 10 sessions, known by the firing close, after registration, then 60 sessions apart", () => {
  const sessions = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2027, 0, 4) + i * 86_400_000).toISOString().slice(0, 10));
  const P = (owner: string, trade: number, known: number, extra: Partial<R.Purchase> = {}): R.Purchase => ({ symbol: "ABC", owner, code: "P", plan: false, shares: 1000, price: 30, tradeDay: sessions[trade], knownSession: sessions[known], ...extra });
  // two owners, then a third within 10 sessions: fires when the third is known
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 18, 20)], sessions, "2026-12-22"), [sessions[20]]);
  // the same owner three times is one owner
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("a ", 12, 13), P("A", 14, 15)], sessions, "2026-12-22"), []);
  // spread over more than 10 sessions: no cluster
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 16, 17), P("C", 22, 23)], sessions, "2026-12-22"), []);
  // plan trades, sales, small buys and nameless rows do not count
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 14, 15, { plan: true })], sessions, "2026-12-22"), []);
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 14, 15, { code: "S" })], sessions, "2026-12-22"), []);
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 14, 15, { shares: 100 })], sessions, "2026-12-22"), []);
  // a row stored late counts from when it was stored, not from its trade
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 14, 40)], sessions, "2026-12-22"), [sessions[40]]);
  // nothing on or before the registration day
  assert.deepEqual(R.clustersOf([P("A", 10, 11), P("B", 12, 13), P("C", 14, 15)], sessions, sessions[15]), []);
  // a second cluster inside 60 sessions is skipped, after it counts
  const two = [P("A", 10, 11), P("B", 12, 13), P("C", 14, 15), P("D", 40, 41), P("E", 41, 42), P("F", 42, 43), P("G", 100, 101), P("H", 101, 102), P("I", 102, 103)];
  assert.deepEqual(R.clustersOf(two, sessions, "2026-12-22"), [sessions[15], sessions[103]]);
});

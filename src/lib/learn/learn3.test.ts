// learn3: the second-source split screen and the laggard cells (registers 2026-12-20-learn3-second-source-rerun,
// 2026-12-20-learn3-laggard-where).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Q from "./learn2.ts";
import * as R from "./learn3.ts";

const days = (n: number) => Array.from({ length: n }, (_, i) => `2024-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`);

test("S3b: a jump the second source shows too is a real move; one it does not show is a split error", () => {
  const d = days(20);
  const c = d.map((_, i) => (i < 10 ? 10 : 20)); // doubles on day 10
  const kept = d.map((_, i) => i);
  const same = new Map(d.map((x, i) => [x, i < 10 ? 5 : 10.4] as const));
  const flat = new Map(d.map((x) => [x, 7] as const));
  const half = new Map(d.map((x, i) => [x, i < 10 ? 5 : 7] as const)); // the other source rises 1.4x: z = 1.43
  const none = new Map<string, number[]>();
  assert.deepEqual(R.classifyJumps(d, c, kept, same, none).map((j) => j.cls), ["confirmed"]);
  assert.deepEqual(R.classifyJumps(d, c, kept, flat, none).map((j) => j.cls), ["disagree"]);
  assert.deepEqual(R.classifyJumps(d, c, kept, half, none).map((j) => j.cls), ["unclear"]);
  // the second source missing one of the two days: not covered
  const gap = new Map([...same].filter(([x]) => x !== d[9]));
  assert.deepEqual(R.classifyJumps(d, c, kept, gap, none).map((j) => j.cls), ["uncovered-whole"]);
  assert.deepEqual(R.classifyJumps(d, c, kept, null, new Map([[d[11], [2]]])).map((j) => j.cls), ["split-record"]);
  assert.deepEqual(R.classifyJumps(d, c, kept, null, new Map([[d[14], [2]]])).map((j) => j.cls), ["uncovered-whole"]); // 4 sessions away
  assert.deepEqual(R.classifyJumps(d, c, kept, null, new Map([[d[10], [3]]])).map((j) => j.cls), ["uncovered-whole"]); // factor does not match
  const c2 = d.map((_, i) => (i < 10 ? 10 : 17)); // 1.7x, not whole
  assert.deepEqual(R.classifyJumps(d, c2, kept, null, none).map((j) => j.cls), ["extreme"]);
  // a covered split error that is not itself whole-number-like (1.1 real x 2 error = 2.2) is still caught
  const c3 = d.map((_, i) => (i < 10 ? 10 : 22));
  const real11 = new Map(d.map((x, i) => [x, i < 10 ? 10 : 11] as const));
  assert.deepEqual(R.classifyJumps(d, c3, kept, real11, none).map((j) => j.cls), ["disagree"]);
});

test("factorMatches: either direction, within 5%", () => {
  assert.equal(R.factorMatches(0.5, 2), true);
  assert.equal(R.factorMatches(2, 0.5), true);
  assert.equal(R.factorMatches(0.1, 10), true);
  assert.equal(R.factorMatches(0.5, 3), false);
  assert.equal(R.factorMatches(1, 1), false);
});

test("uncoveredDecision: kept only when the covered days say real at least as often, from 30 days", () => {
  const j = (cls: R.JumpClass, whole = true, storedMatch = false): R.Jump => ({ i: 1, q: 1, r: 2, cls, whole, storedMatch });
  const many = (n: number, cls: R.JumpClass) => Array.from({ length: n }, () => j(cls));
  assert.deepEqual(R.uncoveredDecision([...many(20, "confirmed"), ...many(10, "disagree")]), { a: 20, b: 10, keep: true });
  assert.deepEqual(R.uncoveredDecision([...many(14, "confirmed"), ...many(16, "disagree")]), { a: 14, b: 16, keep: false });
  assert.equal(R.uncoveredDecision(many(29, "confirmed")).keep, false); // too few to decide: learn2's rule (cut)
  // not like with like: not whole, or a stored split matches
  assert.deepEqual(R.uncoveredDecision([...many(30, "confirmed"), j("disagree", false), j("disagree", true, true)]), { a: 30, b: 0, keep: true });
});

test("screen3: cuts at errors and keeps the longest stretch; uncovered whole days follow the decision", () => {
  const kept = Array.from({ length: 30 }, (_, i) => i);
  const jumps: R.Jump[] = [
    { i: 5, q: 5, r: 2, cls: "disagree", whole: true, storedMatch: false },
    { i: 12, q: 12, r: 3, cls: "confirmed", whole: true, storedMatch: false },
    { i: 20, q: 20, r: 2, cls: "uncovered-whole", whole: true, storedMatch: false },
  ];
  const a = R.screen3(kept, [], jumps, true);
  assert.equal(a.cuts, 1);
  assert.deepEqual([a.keep[0], a.keep.at(-1)], [5, 29]);
  const b = R.screen3(kept, [], jumps, false);
  assert.equal(b.cuts, 2);
  assert.deepEqual([b.keep[0], b.keep.at(-1)], [5, 19]);
  assert.equal(R.screen3(kept, [], [jumps[1]], false).keep.length, 30);
});

test("s2 is learn2's bad-print pass", () => {
  const c = [10, 10, 10, 30, 10.1, 10, 10];
  const r = R.s2(c);
  assert.deepEqual(r.badPrints, [3]);
  assert.deepEqual(r.kept, [0, 1, 2, 4, 5, 6]);
});

test("cellPeriods: a cell holding every listed name is the monthly arm itself", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const checks: Q.Check[] = Array.from({ length: 12 }, (_, q) => ({ m: q * 20, picks: Array.from({ length: 60 }, (_, s) => ({ s, score: rnd(), cost: 0.005 + 0.005 * (s % 2) })) }));
  const ret = (s: number, m0: number) => ((s * 7 + m0) % 11) / 100 - 0.05;
  const spy = () => 0.01;
  const arm = Q.simulate(checks, "M", "SELL", ret, spy);
  const lists: R.MonthlyList[] = checks.map(({ m, picks }) => {
    const top = [...picks].sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.floor(picks.length * Q.L2.top)));
    return { m, names: top.map((p) => ({ s: p.s, cost: p.cost, cells: ["all", p.s % 2 ? "odd" : "even"] })) };
  });
  const all = R.cellPeriods(lists, "all", "SELL", ret, spy, 1);
  assert.equal(all.length, arm.length);
  all.forEach((p, i) => { assert.ok(Math.abs(p.net - arm[i].net) < 1e-12); assert.equal(p.held, arm[i].held); });
  // the odd and even cells split the names; with no minimum every period appears in each that holds names
  const odd = R.cellPeriods(lists, "odd", "SELL", ret, spy, 1);
  assert.ok(odd.length > 0 && odd.every((p) => p.held >= 1));
  assert.equal(R.cellPeriods(lists, "odd", "SELL", ret, spy, 99).length, 0);
});

test("sizeThirds: thirds by dollar volume, smallest first", () => {
  assert.deepEqual(R.sizeThirds([5, 1, 9, 3, 7, 2]), [1, 0, 2, 1, 2, 0]);
  assert.deepEqual(R.sizeThirds([1]), [0]);
});

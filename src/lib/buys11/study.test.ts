// buys11: the pure parts of the three descriptive readings (registers 2026-12-28-buys11-*).
//   node --experimental-strip-types --test src/lib/buys11/study.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { mulberry } from "../ratings6/study.ts";
import { averageCorrelation, crowdOf, scaledReturns, separateBets, topSector } from "./crowd.ts";
import * as B from "./study.ts";

/** Made-up closes: each day's move is a shared part and the stock's own part. */
function closes(R: () => number, shared: readonly number[], own: number): number[] {
  const out = [100];
  for (const s of shared) out.push(out[out.length - 1] * (1 + s + own * (R() - 0.5)));
  return out;
}

test("forty stocks that move alone count as about forty, forty copies of one trade as one", () => {
  const R = mulberry(5), none = Array.from({ length: 60 }, () => 0), trade = Array.from({ length: 60 }, () => 0.04 * (R() - 0.5));
  const alone = crowdOf(Array.from({ length: 40 }, () => scaledReturns(closes(R, none, 0.04))))!;
  const same = crowdOf(Array.from({ length: 40 }, () => scaledReturns(closes(R, trade, 0.0001))))!;
  const half = crowdOf(Array.from({ length: 40 }, () => scaledReturns(closes(R, trade, 0.04))))!;
  assert.ok(alone.bets > 25, String(alone.bets));
  assert.ok(same.bets < 1.05 && same.bets >= 1, String(same.bets));
  assert.ok(half.bets > 1.5 && half.bets < 3, String(half.bets));
});

test("the average correlation is the plain average over pairs", () => {
  const R = mulberry(9), z = Array.from({ length: 6 }, () => scaledReturns(closes(R, Array.from({ length: 60 }, () => 0.01 * (R() - 0.5)), 0.03))!);
  let s = 0, n = 0;
  for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) { s += z[i].reduce((a, x, t) => a + x * z[j][t], 0) / 60; n++; }
  assert.ok(Math.abs(averageCorrelation(z)! - s / n) < 1e-9);
  assert.equal(separateBets(30, -0.1), 30);
  assert.equal(separateBets(10, 1), 1);
});

test("taking SPY off removes the market's share of the crowding", () => {
  const R = mulberry(3), market = Array.from({ length: 60 }, () => 0.03 * (R() - 0.5)), spy = closes(R, market, 0);
  const cs = Array.from({ length: 30 }, () => closes(R, market, 0.04));
  assert.ok(crowdOf(cs.map((c) => scaledReturns(c, spy)))!.bets > 3 * crowdOf(cs.map((c) => scaledReturns(c)))!.bets);
});

test("short, broken or still prices are not read, and under five names there is no count", () => {
  assert.equal(scaledReturns(Array.from({ length: 60 }, (_, i) => 10 + i)), null);
  assert.equal(scaledReturns(Array.from({ length: 61 }, () => 10)), null);
  assert.equal(scaledReturns([...Array.from({ length: 60 }, (_, i) => 10 + i), 0]), null);
  const z = scaledReturns(Array.from({ length: 61 }, (_, i) => 10 + (i % 3)));
  assert.equal(crowdOf([z, z, z, z, null]), null);
  assert.equal(crowdOf([z, z, z, z, z])!.n, 5);
});

test("the largest sector's share is of all names, those without a label included", () => {
  assert.deepEqual(topSector(["Energy", "Energy", "Technology", null]), { sector: "Energy", n: 2, share: 0.5 });
  assert.equal(topSector([null, null]), null);
});

test("sessions up to 20 apart are one stretch", () => {
  assert.deepEqual(B.stretchesOf([1, 5, 25, 46, 47]), [[1, 5, 25], [46, 47]]);
  assert.deepEqual(B.stretchesOf([]), []);
});

test("the worst tenth is the lowest values, in calendar order", () => {
  assert.deepEqual(B.worstOf(Array.from({ length: 20 }, (_, i) => (i === 4 ? -9 : i === 15 ? -8 : i))), [4, 15]);
});

test("a circumstance that sits on the bad stretches may be named; one that is as common everywhere, or on too few, may not", () => {
  const n = 3000, m = Array.from({ length: n }, (_, i) => i), worst: number[] = [];
  for (let k = 0; k < 12; k++) for (let j = 0; j < 10; j++) worst.push(k * 250 + 40 + j);
  const set = new Set(worst), few = new Set(worst.slice(0, 50));
  const at = (is: (i: number) => boolean | null, id: string) => B.circumstance({ id, when: "after", label: id }, m.map(is), worst, m, 500);
  const on = at((i) => set.has(i) || i % 250 < 20, "on"), common = at((i) => i % 10 < 9, "common"), rare = at((i) => few.has(i), "rare");
  assert.equal(on.ofStretches, 12);
  assert.equal(on.stretches, 12);
  assert.equal(rare.stretches, 5);
  assert.deepEqual(B.mayName([common, rare, on]).map((x) => x.id), ["on"]);
  const unknown = at((i) => (set.has(i) ? null : true), "unknown");
  assert.equal(unknown.worstShare, null);
  assert.equal(B.mayName([unknown]).length, 0);
});

test("a rebound needs both the fall and the rise, and a full year before it", () => {
  const flat = Array.from({ length: 400 }, () => 100), c = [...flat, ...Array.from({ length: 10 }, (_, i) => 100 - i * 1.2), ...Array.from({ length: 10 }, (_, i) => 90 + i)];
  assert.equal(B.rebound(c, 409), false);
  assert.equal(B.rebound(c, 419), true);
  assert.equal(B.rebound(c, 350), false);
  assert.equal(B.rebound(c, 200), null);
});

test("flips, how long each spell lasted, and the running spell left out", () => {
  const up = [null, true, true, false, false, true, false, false, false, true];
  const f = B.flipsOf(up);
  assert.deepEqual(f, [{ m: 3, on: false }, { m: 5, on: true }, { m: 6, on: false }, { m: 9, on: true }]);
  assert.deepEqual(B.spells(f, false), [2, 3]);
  assert.deepEqual(B.spells(f, true), [1]);
});

test("a cell gives every stretch one vote, and a shadow follows only on eight stretches behind in both halves", () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => ({ m: i, n: 5, gap: -0.1, net: -0.1 })), { m: 100, n: 5, gap: 0.1, net: 0.1 }];
  const c = B.cellOf(rows);
  assert.equal(c.stretches, 2);
  assert.ok(Math.abs(c.gap!) < 1e-9);
  assert.equal(c.tooFew, true);
  const many = (g: (k: number) => number) => B.cellOf(Array.from({ length: 10 }, (_, k) => ({ m: k * 100, n: 5, gap: g(k), net: 0 })));
  assert.equal(B.shadowFollows(many(() => -0.02)), true);
  assert.equal(B.shadowFollows(many((k) => (k < 5 ? -0.05 : 0.01))), false);
  assert.equal(B.shadowFollows(c), false);
  assert.equal(B.cellOf(Array.from({ length: 40 }, (_, m) => ({ m, n: 5, gap: 0, net: 0 })), true).stretches, 2);
});

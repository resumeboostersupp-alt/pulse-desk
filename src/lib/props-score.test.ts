import assert from "node:assert/strict";
import { test } from "node:test";
import { afterWeek, clusteredMean, easternDay, nflWeekOf, passRule, rng, shuffledPlacebo, signTestP, simulatedNull, type ScoreUnit } from "./props-score.ts";

const close = (a: number | null, b: number, tol = 1e-9) => assert.ok(a != null && Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("clustered mean: one row per cluster gives the plain standard error", () => {
  const xs = [1, 2, 3, 4, 5];
  const r = clusteredMean(xs, ["a", "b", "c", "d", "e"]);
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - 3) ** 2, 0) / 4);
  close(r.mean, 3);
  close(r.se, sd / Math.sqrt(5), 1e-12);
});

test("clustered mean: rows that move together widen the error bar", () => {
  const xs = [1, 1, 1, -1, -1, -1, 1, 1, 1, -1, -1, -1];
  const plain = clusteredMean(xs, xs.map((_, i) => String(i)));
  const grouped = clusteredMean(xs, xs.map((_, i) => String(Math.floor(i / 3))));
  assert.ok(grouped.se! > plain.se!);
  assert.equal(clusteredMean([], []).mean, null);
});

test("sign test: exact one-sided binomial tail", () => {
  close(signTestP(0, 5), 1);
  close(signTestP(5, 5), 1 / 32);
  close(signTestP(4, 5), 6 / 32);
  assert.equal(signTestP(0, 0), 1);
  assert.ok(signTestP(60, 100) < 0.05 && signTestP(58, 100) > 0.05);
});

test("pass rule: a challenger that knows the outcome passes; the crowd against itself does not", () => {
  const r = rng(7);
  const units: ScoreUnit[] = [];
  for (let i = 0; i < 600; i++) {
    const crowd = 0.3 + 0.4 * r();
    const yes = r() < crowd;
    units.push({ game: `g${Math.floor(i / 10)}`, stat: (["rush", "recyds", "rec"] as const)[i % 3], yes, crowd, challenger: yes ? Math.min(0.95, crowd + 0.2) : Math.max(0.05, crowd - 0.2) });
  }
  const good = passRule(units);
  assert.ok(good.pass && good.gap! > 0 && good.t! >= 2 && good.statsPositive === 3 && good.signP < 0.05);
  const same = passRule(units.map((u) => ({ ...u, challenger: u.crowd })));
  assert.equal(same.pass, false);
  assert.equal(same.differ, 0);
});

test("placebos: a simulated null from the crowd's own price rarely passes for an honest copy of the crowd", () => {
  const r = rng(3);
  const units: ScoreUnit[] = [];
  for (let i = 0; i < 300; i++) {
    const crowd = 0.35 + 0.3 * r();
    units.push({ game: `g${Math.floor(i / 8)}`, stat: (["rush", "recyds", "rec"] as const)[i % 3], yes: r() < crowd, crowd, challenger: Math.min(0.99, Math.max(0.01, crowd + (r() - 0.5) * 0.1)) });
  }
  const nul = simulatedNull(units, 40);
  assert.ok(nul.ok, JSON.stringify(nul));
  const sh = shuffledPlacebo(units.map((u, i) => ({ ...u, group: `x${i % 5}` })), 20);
  assert.equal(sh.kept, 300);
  assert.ok(sh.share <= 0.1);
});

test("placebos can fail: a challenger that only corrects a group-wide lean passes when shuffled too", () => {
  const r = rng(9);
  const units = Array.from({ length: 900 }, (_, i) => ({ game: `g${Math.floor(i / 9)}`, stat: (["rush", "recyds", "rec"] as const)[i % 3], yes: r() < 0.3, crowd: 0.6, challenger: 0.4, group: `x${i % 4}` }));
  assert.equal(passRule(units).pass, true);
  const sh = shuffledPlacebo(units, 20);
  assert.equal(sh.ok, false);
  assert.equal(sh.share, 1);
});

test("NFL calendar: weeks start the Tuesday after Labor Day", () => {
  assert.deepEqual(nflWeekOf("2026-09-10"), { season: 2026, week: 1 });
  assert.deepEqual(nflWeekOf("2026-12-03"), { season: 2026, week: 13 });
  assert.deepEqual(nflWeekOf("2026-11-29"), { season: 2026, week: 12 });
  assert.deepEqual(nflWeekOf("2027-01-10"), { season: 2026, week: 18 });
  assert.deepEqual(nflWeekOf("2027-09-09"), { season: 2027, week: 1 });
  assert.equal(new Date(afterWeek(2027, 8)).toISOString(), "2027-11-02T10:00:00.000Z");
  assert.equal(easternDay("2026-12-04T01:15:00Z"), "2026-12-03");
});

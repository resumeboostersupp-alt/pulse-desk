// outside2: the registered class test's rules on made-up rows (register 2026-12-22-outside2-class-history).
import assert from "node:assert/strict";
import test from "node:test";
import { CLASS_RULE, chooseCandidate, classUnits, fieldOf, horizonOf, lastMarkDay, paired, scoreClasses, type ClassUnit, type SettledBet } from "./classes.ts";

const DAY = 86400_000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const base = Date.parse("2026-11-20T00:00:00Z");

/** n settled one-outcome bets in one Kalshi series, one closing each day, marked daily for `span` days at price p; `won(i)` decides each. */
function bets(prefix: string, n: number, p: number, won: (i: number) => boolean, span = 10, field = 1): SettledBet[] {
  return Array.from({ length: n }, (_, i) => {
    const close = base + (i + span + 1) * DAY + 15 * 3600_000;
    const marks = Array.from({ length: span }, (_, d) => ({ day: day(close - (d + 1) * DAY), price: p, field }));
    return { venue: "kalshi", id: `${prefix}-${i}-B1`, question: `${prefix}-${i}`, category: "Sports", closesAt: new Date(close).toISOString(), yes: won(i), marks };
  });
}

test("buckets: days back from the last gradeable day, and the field's size", () => {
  assert.equal(lastMarkDay("2026-12-10T15:00:00.000Z"), "2026-12-09");
  assert.equal(horizonOf(0), "h1");
  assert.equal(horizonOf(1), "h1");
  assert.equal(horizonOf(2), "h2");
  assert.equal(horizonOf(6), "h2");
  assert.equal(horizonOf(7), "h3");
  assert.equal(fieldOf(1), "f1");
  assert.equal(fieldOf(4), "f2");
  assert.equal(fieldOf(5), "f5");
});

test("units: one per bet and horizon bucket, at the latest mark in it; tables hold only bets closed before the mark day", () => {
  const xs = bets("KXA", 80, 0.25, (i) => i % 4 === 0);
  const { units, counts } = classUnits(xs);
  // Ten daily marks from the last gradeable day back: k = 0..9, so h1 (k 0-1), h2 (2-6), h3 (7-9): three units a bet.
  assert.equal(counts.units, 80 * 3);
  const first = units.filter((u) => u.question === "KXA-0");
  assert.deepEqual(first.map((u) => u.h).sort(), ["h1", "h2", "h3"]);
  // The first bets have no settled history: no figure.
  assert.equal(first.every((u) => u.base == null), true);
  // A late bet has a coarse figure from earlier bets only: the share of past Yes sides at 25¢ that won is 1 in 4.
  const late = units.find((u) => u.question === "KXA-79" && u.h === "h1")!;
  assert.ok(late.base);
  assert.ok(Math.abs(late.base!.coarse - 0.25) < 0.03);
  // Every fine class is shrunk toward the coarse figure, so with one horizon behaving like the others it stays near it.
  assert.ok(Math.abs(late.base!.horizon - late.base!.coarse) < 0.05);
  // The stale table is a week behind: it holds fewer bets, but here the same rate.
  assert.ok(late.stale && Math.abs(late.stale.coarse - 0.25) < 0.05);
});

test("the earlier half picks the candidate; the later half scores it against the coarse class and the market", () => {
  // A horizon effect: bets priced 25¢ win far more often when far from the close (h3) than near it, so the horizon
  // class is closer than the coarse one.
  const mk = (i: number, h: "h1" | "h3", y: 0 | 1, d: string): ClassUnit => ({ family: "sports", question: `q${i}`, day: d, h, market: 0.25, y, base: { coarse: 0.3, horizon: h === "h3" ? 0.5 : 0.1, field: 0.3, "horizon+field": h === "h3" ? 0.5 : 0.1 }, adj: { coarse: 0.25, horizon: 0.25, field: 0.25, "horizon+field": 0.25 }, stale: { coarse: 0.3, horizon: 0.3, field: 0.3, "horizon+field": 0.3 }, extreme: null, pooled: null });
  const units: ClassUnit[] = [];
  for (let i = 0; i < 800; i++) {
    const h = i % 2 ? "h3" : "h1";
    const y = (h === "h3" ? i % 4 === 1 : i % 20 === 0) ? 1 : 0;
    units.push(mk(i, h, y as 0 | 1, i < 400 ? "2026-12-05" : i < 600 ? "2026-12-12" : "2026-12-16"));
  }
  const c = chooseCandidate(units);
  assert.equal(c.chosen, "horizon");
  assert.equal(c.n, 400);
  const r = scoreClasses(units, []);
  assert.equal(r.chosen, "horizon");
  assert.equal(r.laterUnits, 400);
  assert.ok(r.q1.diff! > 0);
  assert.equal(r.q1.verdict, "the finer class beats the coarse one");
  assert.equal(r.q2[0].family, "all");
  assert.equal(r.pCount, 32);
  // The corrected price equals the market here: D = 0 and SE 0, so it cannot pass.
  assert.equal(r.q3[0].diff, 0);
  assert.notEqual(r.q3[0].verdict, "beats the market");
  assert.equal(r.q4.verdict, "too few to tell");
  assert.equal(r.byHorizon.find((x) => x.h === "h3")!.n, 200);
});

test("the coarse class kept by the earlier half: Q1 says so and carries p = 1", () => {
  const units: ClassUnit[] = Array.from({ length: 700 }, (_, i) => ({ family: "weather", question: `q${i}`, day: i < 350 ? "2026-12-01" : "2026-12-15", h: "h1", market: 0.4, y: (i % 5 < 2 ? 1 : 0) as 0 | 1, base: { coarse: 0.4, horizon: 0.45, field: 0.45, "horizon+field": 0.45 }, adj: { coarse: 0.4, horizon: 0.4, field: 0.4, "horizon+field": 0.4 }, stale: null, extreme: null, pooled: null }));
  const r = scoreClasses(units, [0.5, 0.5]);
  assert.equal(r.chosen, "coarse");
  assert.equal(r.q1.p, 1);
  assert.match(r.q1.verdict, /kept the coarse class/);
  assert.equal(r.q6.verdict, "too few to tell");
});

test("paired: D is Brier(a) - Brier(b), positive when b is closer, with halves split at the median day", () => {
  const xs = Array.from({ length: 10 }, (_, i) => ({ a: 0.5, b: 0.9, y: 1, question: `q${i % 3}`, day: `2026-12-${String(11 + i).padStart(2, "0")}` }));
  const p = paired(xs);
  assert.equal(p.n, 10);
  assert.equal(p.questions, 3);
  assert.ok(Math.abs(p.diff! - (0.25 - 0.01)) < 1e-9);
  assert.ok(p.halves[0]! > 0 && p.halves[1]! > 0);
  assert.equal(CLASS_RULE.k, 30);
});

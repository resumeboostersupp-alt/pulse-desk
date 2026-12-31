// audit34: the two programs on made-up marks, with mistakes planted. No stored bet is read here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { historyMarks, type CrowdRow, type RefRow } from "../bet-outside/view-history.ts";
import type { GradeResult } from "../bet-outside/view-grade.ts";
import type { LadderMark } from "../outside1/ladder.ts";
import { differences } from "./agree.ts";
import { ageGroup, countsOf, halvesOf, othersOf, scoreA, tradeOf, unitsOf, weightOf, type Inputs, type Unit } from "./combination.ts";
import { RIGHT, scoreB, type Rules } from "./combination-b.ts";

export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const H = 3600_000, day = (i: number) => new Date(Date.UTC(2030, 0, 1 + i)).toISOString().slice(0, 10);
const CATS = ["Politics", "Crypto", "Climate and Weather", "Economics"];

/** Made-up marks on twelve days. Above 0, `edge` is how far the truth is from the price, one way or the other; the outside view knows it. */
export function made(seed: number, events: number, edge = 0): Inputs {
  const u = dice(seed), refs: RefRow[] = [], crowds: CrowdRow[] = [], settled: LadderMark[] = [];
  const results = new Map<string, GradeResult>(), categories = new Map<string, string>();
  for (let i = 0; i < 2400; i++) {
    const c = i % 4, venue = u() < 0.5 ? "kalshi" : "polymarket", price = 0.03 + 0.94 * u();
    const id = venue === "kalshi" ? `KXS${c}-Q${i}-A` : `0x${i}`;
    // Closes run from ten days before the marks to their end, some at the very start of a day.
    const closes = Date.UTC(2029, 11, 22) + Math.floor(u() * 22) * 24 * H + (u() < 0.3 ? 0 : Math.floor(u() * 24) * H);
    settled.push({ venue, id, question: `q${i % 700}`, category: CATS[c]!, day: day(-12), closesAt: new Date(closes).toISOString(), price, yes: u() < price });
  }
  for (let e = 0; e < events; e++) {
    const c = Math.floor(u() * 4), venue = u() < 0.5 ? "kalshi" : "polymarket", first = Math.floor(u() * 12);
    const outcomes = 1 + Math.floor(u() * 2);
    for (let o = 0; o < outcomes; o++) {
      const id = venue === "kalshi" ? `KXS${c}-E${e}-${o}` : `0xe${e}-${o}`, p = 0.03 + 0.94 * u(), truth = Math.min(1, Math.max(0, p + (u() < 0.5 ? edge : -edge)));
      if (u() < 0.96) categories.set(`${venue}|${id}`, CATS[c]!);
      if (u() < 0.93) results.set(`${venue}|${id}`, { yes: u() < 0.03 ? null : u() < truth, at: `${day(20 + Math.floor(u() * 11))}T09:00:00.000Z` });
      for (let d = first; d < 12; d += 1 + Math.floor(u() * 4)) {
        const at = new Date(Date.parse(day(d)) + (1 + Math.floor(u() * 20)) * H).toISOString(), half = 0.005 + 0.02 * u();
        const old = [2, 6, 40, 72, 90][Math.floor(u() * 5)]!, asOf = u() < 0.05 ? "" : new Date(Date.parse(at) - old * H).toISOString();
        const q = { bid: u() < 0.05 ? null : Math.max(0.001, p - half), ask: Math.min(0.999, p + half) }, theirs = Math.min(1, Math.max(0, truth + (u() - 0.5) * 0.2));
        if (u() < 0.7) refs.push({ venue, id, family: "crypto", day: day(d), at, eventId: `E${e}`, p: theirs, sourceAsOf: asOf, ...q, feeRate: venue === "kalshi" ? 0.03 : [null, 0, 0.02, 0.07][Math.floor(u() * 4)]! });
        if (u() < 0.6) crowds.push({ venue, id, source: "predictit", day: day(d), at, eventId: `E${e}`, chance: Math.min(1, Math.max(0, truth + (u() - 0.5) * 0.3)), sourceAsOf: new Date(Date.parse(at) - 10 * H).toISOString(), ...q });
      }
    }
  }
  return { marks: historyMarks(refs, crowds), refs, crowds, results, settled, categories, marksBy: day(11), settledBy: day(29) };
}
const OTHERS = [0, 0, 0.001, 0.01, ...Array.from({ length: 400 }, () => 1)];
const run = (x: Inputs, rules: Partial<Rules> = {}, others = OTHERS) => {
  const units = unitsOf(x), a = scoreA(units, weightOf(units), others);
  return { units, a, differ: differences(units, a, scoreB(x, others, { ...RIGHT, ...rules })) };
};

test("the two programs agree on every count and figure, large and small", () => {
  for (const [seed, n, edge] of [[1, 900, 0], [2, 900, 0.08], [3, 60, 0], [4, 1, 0], [5, 0, 0]] as const) {
    const r = run(made(seed, n, edge));
    assert.deepEqual(r.differ, [], `set ${seed}`);
  }
});

test("a planted mistake in one of them is named", () => {
  const x = made(6, 900, 0.05);
  const wrong: Array<Partial<Rules>> = [{ splitDayEarlier: false }, { baseCutHours: 1 }, { weightFrom: "later" }, { atMiddle: true }, { firstAge: 5 }, { ownOnly: true }];
  for (const w of wrong) assert.notDeepEqual(run(x, w).differ, [], JSON.stringify(w));
});

test("a real gain is found, none is found where there is none, and few events say so", () => {
  const found = run(made(7, 2200, 0.3)).a, none = run(made(8, 2200, 0)).a, few = run(made(9, 200, 0.3)).a;
  assert.equal(found.cells[0]?.verdict, "beats the market");
  assert.equal(found.cells[2]?.verdict, "edge found");
  assert.ok(none.cells.every((c) => !["beats the market", "edge found"].includes(c.verdict)));
  assert.deepEqual(few.cells.map((c) => c.verdict), ["too few to tell", "too few to tell", "too few to tell"]);
});

const unit = (o: Partial<Unit>): Unit => ({ event: "kalshi|E", day: day(0), venue: "kalshi", market: 0.5, bid: 0.49, ask: 0.51, feeRate: null, a: 0.6, c: 0.4, age: "at most 6 hours", y: 1, ...o });

test("by hand: the weight, the halves, the trade and the age groups", () => {
  // Earlier half: the view misses by 0.4 (0.16), the base rate by 0.6 (0.36): w = (1/0.16)/(1/0.16 + 1/0.36) = 0.6923...
  const us = [unit({}), unit({ event: "b", day: day(1) }), unit({ event: "c", day: day(2), c: null }), unit({ event: "d", day: day(2) })];
  assert.equal(halvesOf(us).splitDay, day(1));
  const w = weightOf(us)!;
  assert.ok(Math.abs(w.w - 0.36 / 0.52) < 1e-12 && w.best === "outside view" && w.units === 2);
  assert.deepEqual([countsOf(us).earlierWithBoth, countsOf(us).laterWithBoth], [2, 1]);
  assert.equal(weightOf([unit({ c: null })]), null, "no weight without both figures");
  // Kalshi at 51c: a fee of 1.75c, so 52c is no trade and 53c is. Against at 1 - 49c the same.
  assert.equal(tradeOf(unit({}), 0.525), null);
  assert.ok(Math.abs(tradeOf(unit({}), 0.53)! - (1 - 0.51 - 0.0175)) < 1e-9);
  assert.ok(Math.abs(tradeOf(unit({ y: 0 }), 0.47)! - (1 - 0.51 - 0.0175)) < 1e-9);
  // Polymarket takes the dearer of the stored rate and 5%.
  const poly = (feeRate: number | null) => tradeOf(unit({ venue: "polymarket", feeRate }), 0.6)!;
  assert.equal(poly(0), poly(0.05));
  assert.ok(poly(0.07) < poly(null));
  assert.deepEqual([0, 6, 6.01, 72, 72.1, null].map(ageGroup), ["at most 6 hours", "at most 6 hours", "over 6 to 72 hours", "over 6 to 72 hours", "over 72 hours", "age not stored"]);
});

test("the family counts every later entry but this round's own, once, at p = 1", () => {
  const entries = [...Array.from({ length: 12 }, () => ({ family: "x" })), { family: "outside2-2026-12-22" }, { family: "outside3-2026-12-22" }, { family: "outside3-2026-12-22" }];
  const c = { pMatch: 0.5, pBeat: 0.5 }, o = othersOf({ entries, m6: { m: 5, registerEntries: 10, bhSurvivors: ["a"] }, outside1: Array.from({ length: 9 }, () => c), outside2: { q1: { p: 0.1 }, q3: Array.from({ length: 9 }, () => ({ p: 0.1 })), q4: { p: 0.1 }, q5: { match: 0.1, beat: 0.1 }, q6: { p: 0.1 }, q2: Array.from({ length: 9 }, () => c) }, scored: [0.2, null] });
  assert.equal(o.length, 5 + 3 + 18 + 32 + 2);
  assert.equal(o.filter((p) => p === 0).length, 1);
});

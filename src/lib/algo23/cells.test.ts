// algo23: the arithmetic of the seven judges on made-up figures: a pass, a fail and too few for each. No database, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishOnce, type OnceCell } from "../algo11/cells.ts";
import { stream } from "../algo11/made-up.ts";
import {
  e4Cell, ensembleCell, ensembleRead, familyWord, FEW, holds, impliedCell, LAST_DAY, LEANING, OPEN, readingCell, readOf, rules, runOf, setupCell, setupRead, sparkCell, sparkRead, topCell, topRead,
  type EnsembleDay, type Pair, type ReadingDay, type Row4, type Session, type TopDay,
} from "./cells.ts";
import { ids } from "./ids.ts";

const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
const words = (id: string) => JSON.stringify(entries.find((e) => e.id === id));
const said = (c: OnceCell) => finishOnce(c, []).verdict;
const days = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

test("the figures are the entries' own words, and the reading is registered", () => {
  assert.match(words(ids.implied), /at least 300 graded rows with an implied chance including at least 60 play rows over at least 40 sessions/); assert.match(words(ids.implied), /at least 5 points above/);
  assert.match(words(ids.explosive4), /60 counted sessions and \(stocks\) 3,000 graded rows \/ \(coins, futures\) 1,000/); assert.match(words(ids.explosive4), /<= 0\.2 x rate/);
  assert.match(words(ids.ensemble), /200 draws, seed 20261207/); assert.match(words(ids.ensemble), /at least 20 graded stocks/); assert.match(words(ids.ensemble), /Bartlett, 5 lags/);
  assert.match(words(ids.readings), /t >= 3\.0 \(Newey-West 4 lags for h=5 daily sessions, 19 for h=20\)/); assert.match(words(ids.readings), /at least 5 flagged stocks/);
  assert.match(words(ids.under10), /t > 3\.0/); assert.match(words(ids.under10), /at least 10 AVOID names/); assert.match(words(ids.under10), /placebo t of 3\.0 or more in either direction/);
  assert.match(words(ids.top10), /at least 30 scored names and for the 50s with at least 100/); assert.match(words(ids.spark), /Fewer than 30 counting sessions or fewer than 100 big moves/);
  for (const id of Object.values(ids)) assert.ok(words(id).includes(LAST_DAY), id);
  const mine = entries.find((e) => e.id === "2026-12-30-algo23-round23-rows") as unknown as { covers: string[] };
  assert.deepEqual([...mine.covers].sort(), Object.values(ids).sort());
});
test("every reading that can lean has a judge of its own", () => {
  const src = readFileSync(new URL("../drivers-live.ts", import.meta.url), "utf8"), found = new Set<string>();
  for (const m of src.matchAll(/key: "([A-Za-z0-9]+)",[\s\S]*?lean: ([^,]+)/g)) if (m[2].trim() !== "0") found.add(m[1]);
  assert.deepEqual([...found].sort(), [...LEANING].sort());
});
test("the run: date order, an open session holds the rest back, closed and late ones are left out, the last day reads all", () => {
  const s = (day: string, state: Session["state"], late = false): Session => ({ day, state, late });
  const all = [s("4", "graded"), s("1", "graded"), s("2", "closed"), s("3", "graded", true), s("5", "open"), s("6", "graded")], two = (r: readonly Session[]) => r.length >= 2, three = (r: readonly Session[]) => r.length >= 3;
  assert.deepEqual([runOf(all, two, false).run.map((x) => x.day), runOf(all, two, false).enough], [["1", "4"], true]);
  assert.deepEqual([runOf(all, three, false).run.length, runOf(all, three, false).enough, runOf(all, three, false).held], [2, false, 1]);
  assert.deepEqual([runOf(all, three, true).run.map((x) => x.day), runOf(all, three, true).enough], [["1", "4", "6"], true]);
});
test("the family's correction: clear of the worst case passes, met but close stays open, not met fails", () => {
  const read = (p: number) => ({ n: 60, mean: 1, t: 2, halves: [1, 1], p });
  assert.deepEqual([0.0124, 0.0126, 0.11].map((p) => familyWord(read(p), true, "PASSES", "NO")), ["PASSES", OPEN, "NO"]);
  assert.equal(familyWord(read(0.001), false, "PASSES", "NO"), "NO");
  assert.equal(holds(readOf([1, 2, 1, 2, -9, 1, 2, 1], 1), 0), false);
});

const row = (p: number, implied: number | null, big: boolean): Row4 => ({ p, implied, big: big ? 1 : 0 });
test("implied chance: plays that move more pass, plays that do not are no edge, one play short is too few", () => {
  const made = (n: number, playMoves: (i: number) => boolean, plays = 2) => days(n, (i) => [...days(plays, (k) => row(0.3, 0.2, playMoves(i + k))), ...days(6, (k) => row(0.2, 0.2, (i + k) % 5 === 0)), row(0.9, null, true)]);
  assert.equal(said(impliedCell(made(40, (i) => i % 5 < 3))), "verdict: PASS");
  assert.equal(said(impliedCell(made(40, (i) => i % 5 === 0))), "verdict: NO EDGE");
  assert.equal(said(impliedCell(made(39, (i) => i % 5 < 3))), `verdict: ${FEW}`); assert.equal(said(impliedCell(made(40, (i) => i % 5 < 3, 1))), `verdict: ${FEW}`); assert.equal(said(impliedCell([])), `verdict: ${FEW}`);
  assert.equal(impliedCell(made(40, () => false)).rows, 320, "a row without an implied chance is not a row of this test");
});
test("explosive4: right chances pass, a level off by more than a fifth or a chance that knows nothing does not, under half the rows is too few", () => {
  // 50 names a session: ten at `high`, forty at `low`; the ten move 5 times in 10, the forty 1 time in 10.
  const made = (n: number, high: number, low: number) => days(n, (i) => days(50, (k) => (k < 10 ? row(high, null, (k + i) % 2 === 0) : row(low, null, (k + i) % 10 === 0))));
  assert.equal(said(e4Cell("stocks", made(60, 0.5, 0.1), 0.18)), "verdict: PASS");
  assert.equal(said(e4Cell("stocks", made(60, 0.4, 0.05), 0.18)), "verdict: NO EDGE", "better than the base rate, but its level is off");
  assert.equal(said(e4Cell("stocks", made(60, 0.18, 0.18), 0.18)), "verdict: NO EDGE");
  assert.equal(said(e4Cell("stocks", made(59, 0.5, 0.1), 0.18)), "verdict: NO EDGE", "short of the counts on the last day, with half the rows or more");
  assert.equal(said(e4Cell("stocks", made(29, 0.5, 0.1), 0.18)), `verdict: ${FEW}`); assert.equal(said(e4Cell("coins", made(29, 0.5, 0.1), 0.18)), "verdict: NO EDGE"); assert.equal(said(e4Cell("coins", [], 0)), `verdict: ${FEW}`);
});
const session = (i: number, skill: number, r: () => number, n = 50): EnsembleDay => {
  const ps = days(n, () => 0.3 + r() * 0.4), ys = ps.map((p) => (r() < 0.5 + (p - 0.5) * skill ? 1 : 0)), gain = (m: number) => ys.reduce<number>((a, y, k) => a + (m - y) ** 2 - (ps[k] - y) ** 2, 0) / n;
  return { day: String(i).padStart(4, "0"), b: 0.5, gainBase: gain(0.5), gainMom: gain(0.5) + 0.001 * (i % 2), ys, ps };
};
test("drivers ensemble: chances that rank pass, chances that do not are no edge, a lift every draw has is void, 59 sessions are too few", () => {
  const made = (n: number, skill: number, seed = 3) => { const r = stream(seed); return days(n, (i) => session(i, skill, r)); };
  assert.equal(said(ensembleCell(ensembleRead(made(60, 2.4)))), "verdict: PASS"); assert.equal(said(ensembleCell(ensembleRead(made(60, 0)))), "verdict: NO EDGE");
  assert.equal(said(ensembleCell(ensembleRead(made(59, 2.4)))), `verdict: ${FEW}`); assert.equal(said(ensembleCell(ensembleRead([]))), `verdict: ${FEW}`);
  assert.equal(said(ensembleCell(ensembleRead(made(60, 2.4).map((d) => ({ ...d, gainMom: -d.gainMom }))))), "verdict: NO EDGE", "both comparisons must hold");
  const lift = made(60, 0).map((d, i) => { const ys = days(50, (k) => ((k * 7 + i) % 50 < 40 ? 1 : 0)), ps = days(50, (k) => 0.7 + (k % 5) / 100); return { ...d, ys, ps, gainBase: 0.05 + (i % 3) / 100, gainMom: 0.05 + (i % 3) / 100 }; });
  assert.equal(said(ensembleCell(ensembleRead(lift))), "verdict: VOID", "any order of the chances does as well");
  assert.equal(ensembleRead(made(60, 2.4)).placebo, ensembleRead(made(60, 2.4)).placebo, "the draws are the same each time");
});
test("a drivers reading: a gain above cost at one horizon passes, a gain the cost eats is no edge, 19 sessions are too few", () => {
  const made = (n: number, d5: number, d20: number, flagged = 6): ReadingDay[] => days(n, (i) => [{ h: 5, flagged, d: d5 + ((i % 3) - 1) / 1000 }, { h: 20, flagged, d: d20 + ((i % 3) - 1) / 1000 }]);
  assert.equal(said(readingCell(made(60, 0.02, 0))), "verdict: PASSED at 5 sessions"); assert.equal(said(readingCell(made(60, 0.004, 0.004))), "verdict: NO EDGE");
  assert.equal(said(readingCell(made(20, 0.02, 0.02))), "verdict: PASSED at 5 and 20 sessions"); assert.equal(said(readingCell(made(19, 0.02, 0.02))), `verdict: ${FEW}`); assert.equal(said(readingCell([])), `verdict: ${FEW}`);
  assert.equal(said(readingCell(made(60, 0.02, 0.02, 4))), `verdict: ${FEW}`, "four flagged stocks do not count");
  assert.equal(readingCell([...made(60, 0.02, 0), ...made(40, -0.5, -0.5)]).meanD, readingCell(made(60, 0.02, 0)).meanD, "its first 60 only");
});
const pair = (a: number, b: number, n = 40): Pair => ({ a: { n, mean: a }, b: { n: n * 4, mean: b } });
test("the Under $10 count: a steady lead passes, none is no edge, a random fifth that leads voids, too few sessions or names", () => {
  const r = stream(9), noise = days(60, () => (r() - 0.5) / 50), none = noise.map((x) => pair(x, 0)), lead = (by: number) => noise.map((x, i) => pair(by + noise[(i * 7) % 60], 0));
  assert.equal(said(setupCell(setupRead("a20", lead(0.05), none))), "verdict: PASSES"); assert.equal(said(setupCell(setupRead("a20", lead(-0.05), none))), "verdict: NO EDGE");
  assert.equal(said(setupCell(setupRead("a20", lead(0.05), lead(-0.05)))), "verdict: VOID"); assert.equal(said(setupCell(setupRead("a60", lead(0.05), lead(-0.05)))), "verdict: PASSES", "the entry checks chance at 20 sessions only");
  assert.equal(said(setupCell(setupRead("b20", lead(-0.05), none))), "verdict: NOT SHOWN");
  assert.equal(said(setupCell(setupRead("a20", lead(0.05).slice(0, 29), none))), `verdict: ${FEW}`); assert.equal(said(setupCell(setupRead("a20", days(60, () => pair(0.05, 0, 1)), none))), `verdict: ${FEW}`);
  assert.equal(said(setupCell(setupRead("b20", days(60, () => pair(0.5, 0, 9)), none))), `verdict: ${FEW}`, "nine flagged names do not count");
});
const arm = (n: number, big: number) => ({ n, big, rate: big / n });
const top = (i: number, m: number, s: number, rnd: number, scored = 150): TopDay => ({ scored, model10: arm(10, m + (i % 2)), swings10: arm(10, s), random10: arm(10, rnd), model50: arm(50, 3 * m + (i % 3)), swings50: arm(50, 3 * m + 1), all: arm(150, 20) });
test("the top lists: each has its own word, a list no better than random names is void, and thin days do not count", () => {
  assert.equal(said(topCell(topRead(days(60, (i) => top(i, 5, 3, 1))))), "top 10: PASSES; top 50: NO EDGE OVER VOLATILITY ALONE");
  assert.equal(said(topCell(topRead(days(60, (i) => top(i, 3, 4, 1))))), "top 10: NO EDGE OVER VOLATILITY ALONE; top 50: NO EDGE OVER VOLATILITY ALONE");
  assert.equal(said(topCell(topRead(days(60, (i) => top(i, 3, 2, 5))))), "top 10: VOID; top 50: VOID");
  assert.equal(said(topCell(topRead(days(60, (i) => top(i, 5, 3, 1, 60))))), `top 10: PASSES; top 50: ${FEW}`); assert.equal(said(topCell(topRead(days(29, (i) => top(i, 9, 3, 1))))), `top 10: ${FEW}; top 50: ${FEW}`);
});
test("a report inside the window: adds, already priced, and too few counting sessions or big moves", () => {
  const made = (n: number, d: number, big = 4) => days(60, (i) => ({ d: i < n ? d + ((i % 3) - 1) / 10 : null, big, names: 15 }));
  assert.equal(said(sparkCell(sparkRead(made(40, 0.2)))), "verdict: ADDS"); assert.equal(said(sparkCell(sparkRead(made(40, -0.2)))), "verdict: ALREADY PRICED");
  assert.equal(said(sparkCell(sparkRead(made(29, 0.2)))), `verdict: ${FEW}`); assert.equal(said(sparkCell(sparkRead(made(40, 0.2, 1)))), `verdict: ${FEW}`); assert.equal(said(sparkCell(sparkRead([]))), `verdict: ${FEW}`);
  assert.equal(rules.family.cells, 8);
});

// learn8's pure parts: fair ties never depend on list order, base rates are matched by date, and the edge scan's event
// rules read nothing from the future.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as N from "./learn8.ts";
import { topOf, type PoolName } from "./learn5.ts";
import { rng } from "./wl-model.ts";

const name = (sym: string, chance: number, strong: 0 | 1, ex: number): PoolName => ({ sym, chance, strong, insiders: 0, ex: { 20: ex, 60: ex } }) as PoolName;
const R0 = rng(5);
const pool: PoolName[] = Array.from({ length: 40 }, (_, i) => name(`S${i}`, i < 30 ? 0.43 : 0.5 + i / 1000, i % 5 === 0 ? 1 : 0, R0() - 0.5));

test("fair ties: the places add to ten and no list order changes the result", () => {
  const top = N.fairTop(pool, 1, 0);
  assert.ok(Math.abs(top.reduce((a, x) => a + x.w, 0) - 10) < 1e-9);
  const want = N.fairMean(top, 20) as number;
  const R = rng(9);
  for (let i = 0; i < 25; i++) assert.ok(Math.abs((N.fairMean(N.fairTop(N.shuffled(pool, R), 1, 0), 20) as number) - want) < 1e-12);
});

test("fair ties: with no ties it is the scored run's own top ten", () => {
  const flat = pool.map((x, i) => ({ ...x, chance: 0.4 + i / 500, strong: 0 as const }));
  assert.deepEqual(N.fairTop(flat, 1, 0).map((x) => [x.sym, x.w]), topOf(flat, 1, 0).map((x) => [x.sym, 1]));
});

test("fair ties: a pool of identical names gives every name the same part of the ten places", () => {
  const same = Array.from({ length: 25 }, (_, i) => name(`T${i}`, 0.43, 0, i / 100));
  const top = N.fairTop(same, 1, 0);
  assert.equal(top.length, 25);
  assert.ok(top.every((x) => Math.abs(x.w - 0.4) < 1e-12));
  assert.ok(Math.abs((N.fairMean(top, 20) as number) - 0.12) < 1e-9);
  assert.deepEqual(N.tieStats(same, top), { atCommonest: 1, placesShared: top.reduce((a, x) => a + x.w, 0) });
});

test("fair ties: a name with no close takes its weight with it, and shuffles are repeatable", () => {
  assert.equal(N.fairMean([{ w: 1, ex: { 20: 0.1 } }, { w: 0.5, ex: { 20: Number.NaN } }], 20), 0.1);
  assert.equal(N.fairMean([{ w: 1, ex: { 20: Number.NaN } }], 20), null);
  const d = [{ day: "2026-01-02", pool }, { day: "2026-01-09", pool }];
  assert.deepEqual(N.shuffleTies(d, 1, 0, [20], 5), N.shuffleTies(d, 1, 0, [20], 5));
  assert.equal(N.randomTops(d, [20], 5)[20].length, 5);
});

test("the tie verdict follows the registered bar", () => {
  const ok = { dates: 45, mean: 0.02, t: 2.1, holm: true, placeboT: 1 };
  assert.equal(N.tieVerdict(ok), "holds");
  assert.equal(N.tieVerdict({ ...ok, t: 1.9 }), "does not hold");
  assert.equal(N.tieVerdict({ ...ok, holm: false }), "does not hold");
  assert.equal(N.tieVerdict({ ...ok, dates: 39 }), "too few to tell");
  assert.equal(N.tieVerdict({ ...ok, placeboT: -3 }), "void");
});

test("base rates are matched by date and by side, costs included", () => {
  const row = (ex: number, is: boolean) => ({ ex, cost: 0.01, in: is });
  const d1 = { day: "2026-01-02", rows: [row(0.05, true), row(0.005, false), row(-0.05, false), row(-0.005, false)] };
  const d2 = { day: "2026-01-09", rows: [row(-0.02, true), row(-0.03, true), row(0.02, false), row(Number.NaN, true)] };
  const d3 = { day: "2026-01-16", rows: [row(0.9, false)] };
  const b = N.baseCell([d1, d2, d3], "buy", 1);
  assert.equal(b.n, 3); assert.equal(b.dates, 2);
  assert.ok(Math.abs((b.hit as number) - 1 / 3) < 1e-12);
  assert.ok(Math.abs((b.base as number) - (0.25 + 2 / 3) / 3) < 1e-12);
  const s = N.baseCell([d1, d2, d3], "sell", 1);
  assert.ok(Math.abs((s.hit as number) - 2 / 3) < 1e-12);
  assert.ok(Math.abs((s.base as number) - (0.25 + 4 / 3) / 3) < 1e-12);
});

test("first-in-window events need a clear look-back", () => {
  assert.deepEqual(N.firstInDays([10, 50, 141, 141, 300], 90, 0), [10, 141, 300]);
  assert.deepEqual(N.firstInDays([10, 50, 141], 90, 100), [141]);
});

test("a late report fires a week past last year's date, only when none has come, and never looks past the firing day", () => {
  const next = (d: number) => d;
  const q = [0, 91, 182, 273];
  assert.deepEqual(N.lateDays([...q, 364, 455, 546], next).filter((d) => d < 640), []);
  // the report due on day 364 comes on day 380: late on day 371
  assert.ok(N.lateDays([-91, -182, -273, 0, 91, 182, 273, 380], next).includes(371));
  // what happens after the firing day does not change it
  assert.ok(N.lateDays([-91, -182, -273, 0, 91, 182, 273], next).includes(371));
  // too little history: nothing fires
  assert.deepEqual(N.lateDays([0], next), []);
});

test("entries are a holding period apart; a sale is charged its cost and the borrow", () => {
  assert.deepEqual(N.spaced([5, 1, 30, 62], 60), [1, 62]);
  assert.ok(Math.abs(N.edgeNet(-0.05, 0.01, "sell", 252) - (0.05 - 0.01 - 0.03)) < 1e-12);
  assert.ok(Math.abs(N.edgeNet(0.05, 0.01, "buy", 60) - 0.04) < 1e-12);
});

test("month-end windows buy four sessions before the last close and skip the unfinished month", () => {
  const days = ["2026-01-29", "2026-01-30", "2026-02-02", "2026-02-20", "2026-02-23", "2026-02-24", "2026-02-25", "2026-02-26", "2026-02-27", "2026-03-02", "2026-03-31"];
  const w = N.monthWindows(days);
  assert.equal(w.length, 1);
  assert.deepEqual([w[0].month, days[w[0].prev], days[w[0].entry], days[w[0].last]], ["2026-02", "2026-01-30", "2026-02-23", "2026-02-27"]);
});

test("the edge verdict needs every registered condition", () => {
  const s = { n: 60, mean: 0.01, t: 3, p: 0.001, firstHalf: 0.01, secondHalf: 0.01 };
  assert.equal(N.edgeVerdict(s, s, true, 0, 36).verdict, "survives");
  assert.equal(N.edgeVerdict({ ...s, mean: -0.01 }, s, true, 0, 36).verdict, "did not survive");
  assert.equal(N.edgeVerdict(s, { ...s, t: 1.9 }, true, 0, 36).verdict, "did not survive");
  assert.equal(N.edgeVerdict(s, s, false, 0, 36).verdict, "did not survive");
  assert.equal(N.edgeVerdict(s, { ...s, secondHalf: -0.01 }, true, 0, 36).verdict, "did not survive");
  assert.equal(N.edgeVerdict(s, s, true, 0.1, 36).verdict, "void");
  assert.equal(N.edgeVerdict(s, { ...s, n: 35 }, true, 0, 36).verdict, "too few to tell");
});

test("every id is registered, and the scan's six ideas are the register's six", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; candidates?: Record<string, string> }>;
  for (const id of Object.values(N.IDS8)) assert.ok(reg.some((e) => e.id === id), id);
  const names = Object.keys(reg.find((e) => e.id === N.IDS8.edges)?.candidates ?? {}).map((k) => k.split(" ")[0]);
  assert.deepEqual(names, N.EDGES.map((e) => e.id));
});

test("the words follow the registered wording rule and never call a past result proven", async () => {
  const { learn8Lines, tiesNote, tiesSaid } = await import("./learn8-words.ts");
  const { bestBuysFormulaNote } = await import("./learn5-words.ts");
  assert.equal(tiesNote(null), "");
  assert.ok(learn8Lines(null, null, null).every((l) => l.verdict === "not yet run"));
  const cell = (h: number, verdict: string) => ({ h, mean: 0.01, t: 1.2, listOrder: { mean: 0.04, t: 2.4 }, poolMean: 0.003, shuffles: { atOrAboveListOrder: 0.01 }, randomTen: { atOrAboveFair: 0.2 }, verdict });
  const t = (v: string) => ({ ties: { atCommonestChance: 0.6 }, report: { dates: 45, from: "2025-07-25", to: "2026-06-10" }, leanedOnOrder: true, horizons: [cell(20, v), cell(60, "does not hold")] });
  assert.match(tiesNote(t("does not hold")), /leaned on how stocks with the same model chance were ordered.*does not clear the bar/);
  assert.match(tiesNote(t("holds")), /treated as level its gain.*against 4\.00% in the order of the stock list/);
  assert.match(tiesSaid(t("holds")), /no new evidence/);
  const f = { formula: { forwardStarts: true } };
  assert.match(bestBuysFormulaNote(f, t("does not hold")), /not yet proven.*leaned on how/);
  assert.equal(bestBuysFormulaNote(f, null), bestBuysFormulaNote(f));
  const e = { survived: [] as string[], cells: [{ id: "SPLIT", unit: "quarter", holdout: { mean: -0.01, t: -0.5, n: 20 }, verdict: "did not survive", why: "lost in the later years" }] };
  assert.match(learn8Lines(null, null, e)[0].said, /None survived/);
});

test("the model's line shows the same-date share of any stock beside its own, for buys and sells", async () => {
  const { bandLine } = await import("./wl-model.ts");
  const { baseFor } = await import("./learn8-arms.ts");
  const b = { rating: "SELL", n: 10, hit: 0.55, from: "2025-01-02", to: "2026-01-02" } as Parameters<typeof bandLine>[0];
  assert.match(bandLine(b, 20, 0.45, 0.56), /55% of the time.*\(any stock on the same dates: 56%\)/);
  assert.doesNotMatch(bandLine(b, 20, 0.45), /stock on the same dates|all stocks/);
  assert.equal(baseFor("SELL", 20, { ratings: [{ rating: "model SELL", h: 20, base: 0.5 }] }), 0.5);
  assert.equal(baseFor("SELL", 5, { ratings: [] }), null);
});

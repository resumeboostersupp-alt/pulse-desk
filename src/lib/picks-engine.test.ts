import test from "node:test";
import assert from "node:assert/strict";
import { seeded } from "./model-portfolio.ts";
import {
  addStats,
  emptyStats,
  equalSizes,
  monthReadings,
  monthRows,
  PICKS_RULE,
  rank01,
  riskSizes,
  rowStats,
  scoreMonth,
  solveRidge,
  standardise,
  stepList,
  stockReadings,
  stopHitAt,
  stopLevel,
  typicalMove,
  type Candidate,
  type FitStats,
} from "./picks-engine.ts";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** A random-walk panel: `stocks` stocks, `months` month-ends, sectors cycling over 6. */
function panel(stocks: number, months: number, seed = 7) {
  const rand = seeded(seed);
  const closes: number[][] = [];
  for (let s = 0; s < stocks; s++) {
    let p = 10 + 40 * rand();
    const c: number[] = [];
    for (let m = 0; m < months; m++) {
      p *= 1 + (rand() - 0.5) * 0.2;
      c.push(p);
    }
    closes.push(c);
  }
  const sectors = Array.from({ length: stocks }, (_, s) => `S${s % 6}`);
  const symbols = Array.from({ length: stocks }, (_, s) => `T${String(s).padStart(3, "0")}`);
  return { closes, sectors, symbols };
}

test("the nine readings follow the registered definitions", () => {
  const c = Array.from({ length: 40 }, (_, k) => 100 + k); // steady climb
  c[39] = 120; // a fall in the last month
  const r = stockReadings(c, 39) as Float64Array;
  assert.ok(close(r[0], c[38] / c[26] - 1));
  assert.ok(close(r[1], c[38] / c[32] - 1));
  assert.ok(close(r[2], 120 / c[38] - 1));
  assert.ok(close(r[4], 1 - 120 / c[38]));
  assert.ok(close(r[5], 11 / 12));
  assert.ok(close(r[6], 1 - 120 / c[38]));
  assert.ok(close(r[7], 120 / c[27] - 1));
  assert.ok(close(r[8], c[27] / c[3] - 1));
  assert.equal(stockReadings(c, 35), null, "needs 37 month-ends");
  const holed = [...c] as Array<number | null>;
  holed[10] = null;
  assert.equal(stockReadings(holed, 39), null);
});

test("reading 8 is net of the sector's average", () => {
  const { closes, sectors } = panel(12, 40);
  const mr = monthReadings(closes, sectors, 39);
  const bySector = new Map<string, number>();
  mr.index.forEach((s, k) => bySector.set(sectors[s], (bySector.get(sectors[s]) ?? 0) + mr.raw[k * 9 + 7]));
  for (const v of bySector.values()) assert.ok(Math.abs(v) < 1e-12);
});

test("ranks run 0 to 1 with ties averaged; standardised ranks are centred", () => {
  assert.deepEqual([...(rank01([3, 1, 2]) as Float64Array)], [1, 0, 0.5]);
  assert.deepEqual([...(rank01([5, 5, 1]) as Float64Array)], [0.75, 0.75, 0]);
  assert.equal(rank01([1]), null);
  assert.equal(standardise(0.5), 0);
  assert.ok(close(standardise(1), Math.sqrt(3)));
});

test("adding finished months one at a time and solving equals fitting all rows at once", () => {
  const { closes, sectors } = panel(60, 80);
  let acc: FitStats = emptyStats();
  const allZ: number[] = [];
  const allY: number[] = [];
  for (let i = 36; i < 79; i++) {
    const rows = monthRows(closes, sectors, i)!;
    acc = addStats(acc, rowStats(rows.z, rows.y, rows.n, 9, `m${i}`));
    allZ.push(...rows.z);
    allY.push(...rows.y);
  }
  const once = rowStats(allZ, allY, allY.length);
  const a = solveRidge(acc)!;
  const b = solveRidge(once)!;
  a.weights.forEach((w, j) => assert.ok(close(w, b.weights[j]), `weight ${j}`));
  assert.ok(close(a.intercept, b.intercept));

  // And both equal ridge done directly on the stacked, centred matrix.
  const n = allY.length;
  const mz = Array.from({ length: 9 }, (_, j) => allZ.filter((_, q) => q % 9 === j).reduce((x, y) => x + y, 0) / n);
  const my = allY.reduce((x, y) => x + y, 0) / n;
  const A = new Array(81).fill(0);
  const v = new Array(9).fill(0);
  for (let r = 0; r < n; r++)
    for (let p = 0; p < 9; p++) {
      const zp = allZ[r * 9 + p] - mz[p];
      v[p] += zp * (allY[r] - my);
      for (let q = 0; q < 9; q++) A[p * 9 + q] += zp * (allZ[r * 9 + q] - mz[q]);
    }
  for (let p = 0; p < 9; p++) A[p * 9 + p] += PICKS_RULE.penalty;
  // Check the normal equations hold for the solved weights.
  for (let p = 0; p < 9; p++) {
    const lhs = a.weights.reduce((s, w, q) => s + A[p * 9 + q] * w, 0);
    assert.ok(Math.abs(lhs - v[p]) < 1e-6, `normal equation ${p}`);
  }
  assert.equal(acc.through, "m78");
});

test("a planted signal gets a positive weight on its reading", () => {
  // Next month's return rank equals this month's rank on reading 3 (last month's gain), plus noise.
  const rand = seeded(3);
  const rows = 4000;
  const z = new Float64Array(rows * 9);
  const y = new Float64Array(rows);
  for (let r = 0; r < rows; r++) {
    for (let j = 0; j < 9; j++) z[r * 9 + j] = standardise(rand());
    y[r] = 0.5 * z[r * 9 + 2] + standardise(rand()) * 0.5;
  }
  const fit = solveRidge(rowStats(z, y, rows))!;
  assert.ok(fit.weights[2] > 0.4);
  for (let j = 0; j < 9; j++) if (j !== 2) assert.ok(Math.abs(fit.weights[j]) < 0.06, `weight ${j} ${fit.weights[j]}`);
});

test("no look-ahead: scrambling every close after month t changes nothing computed at t", () => {
  const { closes, sectors, symbols } = panel(80, 70, 11);
  const t = 60;
  const compute = (cl: number[][]) => {
    let s = emptyStats();
    for (let i = 36; i + 1 <= t; i++) {
      const rows = monthRows(cl, sectors, i);
      if (rows) s = addStats(s, rowStats(rows.z, rows.y, rows.n, 9));
    }
    const fit = solveRidge(s)!;
    const scored = scoreMonth(symbols.map((sym, k) => ({ symbol: sym, sector: sectors[k], closes: cl[k] })), t, fit);
    const buy = stepList([], scored, "2020-01", "buy");
    const avoid = stepList([], scored, "2020-01", "avoid");
    return { s, fit, scored, buy, avoid };
  };
  const a = compute(closes);
  const rand = seeded(99);
  const scrambled = closes.map((c) => c.map((v, k) => (k > t ? 1 + 500 * rand() : v)));
  const b = compute(scrambled);
  assert.deepEqual(b.s, a.s);
  assert.deepEqual(b.fit, a.fit);
  assert.deepEqual(b.scored, a.scored);
  assert.deepEqual(b.buy, a.buy);
  assert.deepEqual(b.avoid, a.avoid);
  // And the scramble did reach later months: the next month's rows differ.
  assert.notDeepEqual(monthRows(scrambled, sectors, t)!.y, monthRows(closes, sectors, t)!.y);
});

const cands = (n: number, sectorOf: (k: number) => string = (k) => `S${k % 10}`, priceOf: (k: number) => number | null = () => 50): Candidate[] =>
  Array.from({ length: n }, (_, k) => ({ symbol: `T${String(k + 1).padStart(3, "0")}`, sector: sectorOf(k), score: n - k, price: priceOf(k) }));

test("BUY takes the 20 highest scores, at most 5 a sector, nothing under $5", () => {
  const list = cands(200, (k) => (k < 10 ? "Hot" : `S${k % 10}`), (k) => (k === 10 ? 4.99 : 50));
  const step = stepList([], list, "2010-01", "buy");
  assert.equal(step.holdings.length, 20);
  assert.equal(step.holdings.filter((h) => h.sector === "Hot").length, 5);
  assert.ok(!step.holdings.some((h) => h.symbol === "T011"), "under $5 left out");
  assert.ok(step.holdings.every((h) => Math.abs(h.weight - 0.05) < 1e-12));
  assert.ok(close(step.cost, PICKS_RULE.cost * 1));
});

test("AVOID mirrors it from the bottom and is charged nothing", () => {
  const list = cands(200);
  const step = stepList([], list, "2010-01", "avoid");
  assert.equal(step.holdings.length, 20);
  assert.ok(step.holdings.some((h) => h.symbol === "T200"));
  assert.ok(!step.holdings.some((h) => h.symbol === "T001"));
  assert.equal(step.cost, 0);
});

test("a held stock stays while in the top fifth, and is replaced when it leaves or falls under $5", () => {
  const list = cands(200);
  const first = stepList([], list, "2010-01", "buy");
  // Move the 3rd pick to place 39 (still inside the top fifth of 200 = 40) and the 4th to place 41.
  const moved = list.map((c) => (c.symbol === "T003" ? { ...c, score: 200 - 38.5 } : c.symbol === "T004" ? { ...c, score: 200 - 40.5 } : c.symbol === "T005" ? { ...c, price: 3 } : c));
  moved.sort((a, b) => b.score - a.score);
  const second = stepList(first.holdings, moved, "2010-02", "buy");
  const held = new Set(second.holdings.map((h) => h.symbol));
  assert.ok(held.has("T003"));
  assert.ok(!held.has("T004"));
  assert.ok(!held.has("T005"));
  assert.equal(second.sells.length, 2);
  assert.match(second.sells.find((s) => s.symbol === "T005")!.reason, /under \$5/);
  assert.equal(second.holdings.find((h) => h.symbol === "T003")!.bought, "2010-01");
  const third = stepList(second.holdings, moved, "2010-03", "buy");
  assert.equal(third.changed, false);
  assert.equal(third.cost, 0);
});

test("the stop sits 2.5 typical 20-session moves below entry", () => {
  const daily = Array.from({ length: 300 }, (_, k) => 100 * Math.exp(0.01 * (k % 2 === 0 ? 1 : -1) * (k > 0 ? 1 : 0)));
  const move = typicalMove(daily)!;
  assert.ok(move > 0);
  const stop = stopLevel(50, move)!;
  assert.ok(close(stop, 50 * Math.exp(-2.5 * move)));
  assert.equal(typicalMove(daily.slice(0, 30)), null);
  assert.equal(stopHitAt([60, 55, stop, 40], stop), 2);
  assert.equal(stopHitAt([60, 55], stop), -1);
});

test("equal sizes split evenly; risk sizes favour the calmer stock and keep the total", () => {
  assert.deepEqual(equalSizes(100, 4), [25, 25, 25, 25]);
  const r = riskSizes(100, [0.1, 0.2, null]);
  assert.ok(close(r.reduce((a, b) => a + b, 0), 100));
  assert.ok(r[0] > r[1]);
  assert.ok(close(r[2], 100 / 3));
});

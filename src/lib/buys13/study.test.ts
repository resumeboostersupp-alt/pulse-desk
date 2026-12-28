import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "./study.ts";

const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const add = (xs: Iterable<number>) => [...xs].reduce((a, x) => a + x, 0);

test("the pool: one class a company, the largest first, shares add to 1, the 50 largest apart", () => {
  const xs = Array.from({ length: 620 }, (_, i) => ({ id: `S${i}`, company: `C${i}`, cap: 1000 - i, dv: 1, sector: i % 2 ? "A" : "B" }));
  const pool = B.poolOf([...xs, { id: "S0B", company: "C0", cap: 1000, dv: 9, sector: "B" }]);
  assert.equal(pool.length, 500);
  assert.equal(pool[0].id, "S0B");
  assert.ok(!pool.some((x) => x.id === "S0"));
  near(add(pool.map((x) => x.share)), 1);
  assert.equal(pool.filter((x) => x.cell.endsWith("big")).length, 50);
});

test("money shared out by risk stops at the cap and hands the rest on", () => {
  assert.deepEqual(B.shareOut(0.03, [1, 1, 1], 0.01).map((x) => Math.round(x * 1e6) / 1e6), [0.01, 0.01, 0.01]);
  const a = B.shareOut(0.012, [8, 1, 1], 0.01);
  near(a[0], 0.01 - 0.0004, 1e-9);
  const b = B.shareOut(0.015, [8, 1, 1], 0.01);
  near(b[0], 0.01); near(b[1], 0.0025); near(add(b), 0.015);
  near(add(B.shareOut(1, [1, 2], 0.01)), 0.02);
});

test("the steady list keeps every sector and size group at the pool's weight and never sells a BUY", () => {
  const xs = Array.from({ length: 500 }, (_, i) => ({ id: `S${i}`, company: `C${i}`, cap: 5e6 / (i + 1), dv: 1, sector: ["A", "B", "C"][i % 3] }));
  const pool = B.poolOf(xs).map((x, i) => ({ ...x, buy: x.sector !== "C" && i % 4 === 0, vol: 0.1 + (i % 7) / 10 })), w = B.steadyWeights(pool);
  near(add(w.values()), 1);
  for (const c of new Set(pool.map((x) => x.cell))) near(add(pool.filter((x) => x.cell === c).map((x) => w.get(x.id)!)), add(pool.filter((x) => x.cell === c).map((x) => x.share)));
  for (const x of pool) {
    const e = w.get(x.id)! - x.share;
    if (x.buy) assert.ok(e > 0 && e <= 0.01 + 1e-12); else assert.ok(e <= 1e-12 && w.get(x.id)! >= -1e-12);
    if (x.sector === "C") near(e, 0);
  }
  const a = B.activeShare(w, pool);
  assert.ok(a > 0 && a < 1);
  near(B.activeShare(new Map(pool.map((x) => [x.id, x.share])), pool), 0);
});

test("turnover lets prices run first, so an untouched list trades nothing", () => {
  const old = new Map([["A", 0.5], ["B", 0.5]]), grew = (id: string) => (id === "A" ? 2 : 1);
  near(B.turnover(old, new Map([["A", 2 / 3], ["B", 1 / 3]]), grew), 0);
  near(B.turnover(old, new Map([["C", 1]]), grew), 1);
});

test("the parts add to the list's return minus SPY's", () => {
  const sectors = new Map([["A", { ret: 0.01, share: 0.7 }], ["B", { ret: -0.02, share: 0.3 }]]);
  const held = [{ weight: 0.5, ret: 0.05, beta: 1.4, sector: "A", cell: 0.004 }, { weight: 0.3, ret: -0.03, beta: 0.8, sector: "B", cell: -0.01 }, { weight: 0.2, ret: 0.02, beta: 1, sector: "Z", cell: 0.002 }];
  const s = B.splitOf(held, 0.03, sectors);
  near(s.market + s.sector + s.size + s.single + s.rest, add(held.map((x) => x.weight * x.ret)) - 0.03);
});

test("a planted tilt is found, and taking it out leaves the other's months", () => {
  let k = 7;
  const u = () => { k = (k * 48271) % 2147483647; return k / 2147483647 - 0.5; };
  const blocks = Array.from({ length: 4000 }, () => { const p = { market: 0, sector: 4 * u(), size: 0, single: 2 * u(), rest: 0 }; return { ...p, value: p.sector + p.single + 5 }; });
  const r = B.readSplit(blocks);
  near(r.shares.sector, 0.8, 0.03); near(r.shares.single, 0.2, 0.03);
  near(add(Object.values(r.shares)), 1, 1e-9);
  assert.equal(B.shortens(r), "sector");
  near(r.without.sector.months.half / r.months.half, 0.2, 0.03);
  assert.ok(!JSON.stringify(r).includes("mean"));
});

test("months: 3.03 points a block is about 5.7 years for one point; a quarter of the noise is a sixteenth of the time", () => {
  near(B.monthsFor(0.0303, 0.01) / 12, 5.7, 0.05);
  near(B.monthsFor(0.01, 0.005), 16 * B.monthsFor(0.0025, 0.005), 1e-9);
  // the same through a stored test: 9 stretches of 120 sessions that could find 3 points a hold find half a point per 20 in that time
  near(B.monthsFromStored(0.03, 120, 9).half, (9 * 120 * 12) / 252, 1e-9);
  assert.equal(B.forwardFollows(23.9), true); assert.equal(B.forwardFollows(24), false);
});

test("beta: pulled a third of the way to 1; blocks need two readings", () => {
  const spy = [0.01, -0.02, 0.015, 0.003, -0.004];
  near(B.betaOf(spy.map((x) => 2 * x), spy)!, 1 / 3 + 4 / 3);
  assert.equal(B.betaOf([1, 2], [0, 0]), null);
  const rows = [0, 5, 10, 20, 45, 50].map((m) => ({ m, value: m }));
  assert.deepEqual(B.blocksOf(rows, 0, ["value"]), [{ value: 5 }, { value: 47.5 }]);
  assert.deepEqual([60_000, 20_000, 3000, 10, null].map(B.bandOf), [0, 1, 2, 3, 3]);
});

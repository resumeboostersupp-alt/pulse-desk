// sig21: the twenty-cell study on made-up prices only. No stored price is read here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CELLS, SET, buyState, dipState, flowState, holdFor, judge, monthEndsOf, panelOf, rng, rsiOf, scoreCell, squeezeState, weightsOf, type Fund, type Group, type Panel, type RuleId } from "./study.ts";

const days: string[] = [];
for (let t = Date.UTC(2008, 0, 1); days.length < 2200; t += 86_400_000) { const w = new Date(t).getUTCDay(); if (w && w < 6) days.push(new Date(t).toISOString().slice(0, 10)); }
function made(group: Group, n: number, seed: number, drift: (i: number, t: number, past: number[]) => number = () => 0): Panel {
  const r = rng(seed), z = () => { let s = 0; for (let k = 0; k < 6; k++) s += r(); return (s - 3) * 1.414; };
  const walk = (i: number): Fund => { const c = [100]; for (let t = 1; t < days.length; t++) c.push(c[t - 1] * (1 + 0.01 * z() + drift(i, t, c))); return { d: days, c, v: c.map(() => 1000 + 500 * r()) }; };
  return panelOf(group, Object.fromEntries(Array.from({ length: n }, (_, i) => [`F${String(i).padStart(2, "0")}`, walk(i)])), walk(-1), null);
}

test("sig21 study: twenty different cells", () => {
  assert.equal(CELLS.length, 20);
  assert.equal(new Set(CELLS.map((c) => c.join(" "))).size, 20);
});

test("sig21 study: no rule reads a later price", () => {
  const p = made("F", 12, 1), at = 1500, q: Panel = { ...p, c: p.c.map((c) => c.map((x, t) => (t > at ? x * (1 + ((t * 7) % 13) / 10) : x))), v: p.v.map((v) => v!.map((x, t) => (t > at ? x * 3 : x))), spy: p.spy.map((x, t) => (t > at ? x * 2 : x)) };
  for (const rule of ["SQ", "REV", "VM", "XM", "LV", "LEAD", "DIP", "FLOW"] as RuleId[]) {
    const a = weightsOf(rule, p), b = weightsOf(rule, q);
    for (let i = 0; i < 12; i += 5) assert.deepEqual(a.w[i].slice(0, at + 1), b.w[i].slice(0, at + 1), rule);
    assert.deepEqual(a.hedge.slice(0, at + 1), b.hedge.slice(0, at + 1), rule);
  }
  const cut = 700, end = 760, own = buyState(p.days.slice(0, end), p.c[0].slice(0, end), p.spy.slice(0, end));
  assert.deepEqual(own.slice(0, cut), buyState(p.days.slice(0, cut), p.c[0].slice(0, cut), p.spy.slice(0, cut)));
  assert.ok(own.includes(1) && own.includes(0), "the site's rule gives both answers");
});

test("sig21 study: on random walks a rule earns about nothing before costs and loses its costs after", () => {
  const ts: number[] = [];
  for (const [k, rule] of (["SQ", "REV", "VM", "XM", "LV", "LEAD", "DIP", "FLOW"] as RuleId[]).entries()) {
    const r = scoreCell(rule, made("F", 12, 50 + k), 7, 100);
    assert.ok(r.cost! > 0, `${rule} pays a cost`);
    assert.ok(Math.abs(r.beforeCosts! - r.cost! - r.whole.monthly!) < 2e-6, rule);
    ts.push(r.whole.t!);
  }
  assert.ok(Math.max(...ts) < 3.2, ts.join(" "));
});

test("sig21 study: a real edge is found, and the random controls agree", () => {
  // Every fund keeps going the way of its past year.
  const p = made("C", 12, 3, (_i, t, c) => (t > 260 ? 0.0025 * Math.sign(c[t - 1] / c[t - 253] - 1) : 0));
  const r = scoreCell("XM", p, 7, 200);
  assert.ok(r.whole.t! > 3 && r.beat! > 0.98 && r.early.monthly! > 0 && r.late.monthly! > 0, JSON.stringify(r));
  assert.equal(judge(r, 0.001).verdict, "passed");
  assert.equal(judge(r, 0.2).verdict, "did not pass");
});

test("sig21 study: a rule buys at the close after its signal, not at it", () => {
  // A fund jumps the day after each heavy-volume day: a rule entering one close later gets none of it.
  const p = made("F", 10, 4), at = 1000;
  const c = p.c.map((x) => x.map((y, t) => (t > at ? y * 1.3 : y))), v = p.v.map((x) => x!.map((y, t) => (t === at ? 1e6 : y)));
  const a = scoreCell("FLOW", { ...p, v }, 7, 1), b = scoreCell("FLOW", { ...p, v, c }, 7, 1);
  assert.ok(b.whole.monthly! < a.whole.monthly!, "the jump belongs to the control only");
});

test("sig21 study: the parts of the rules", () => {
  assert.deepEqual(holdFor([false, true, false, false, true, null, false], 2), [0, 1, 1, 0, 1, NaN, 0]);
  assert.equal(rsiOf([1, 2, 3, 4], 2).at(-1), 100);
  assert.equal(rsiOf([4, 3, 2, 1], 2).at(-1), 0);
  assert.deepEqual(monthEndsOf(["2020-01-30", "2020-01-31", "2020-02-03", "2020-02-28", "2020-03-02"]), [1, 3]);
  const quiet = Array.from({ length: 200 }, (_, t) => 100 + ((t % 2) - 0.5) * (t < 170 ? 2 : 0.2));
  const s = squeezeState([...quiet, 101, 102, 103, 104, 90]);
  assert.equal(s[199], 0);
  assert.deepEqual(s.slice(200), [1, 1, 1, 1, 0]);
  const up = Array.from({ length: 260 }, (_, t) => 100 + t), d = dipState([...up, 349, 345, 370, 380]);
  assert.deepEqual(d.slice(259), [0, 1, 1, 0, 0]);
  const f = flowState([...Array.from({ length: 60 }, (_, t) => 100 + (t % 7)), 500, 90]);
  assert.equal(f[60], 1);
});

test("sig21 study: a bad print is taken out, and too little history is not judged", () => {
  const p = panelOf("X", { A: { d: days.slice(0, 5), c: [10, 11, 40, 11, 12] } }, { d: days.slice(0, 5), c: [1, 1, 1, 1, 1] }, null);
  assert.equal(p.dropped, 2);
  assert.ok(p.c[0].every((x, i) => !i || Math.abs(x / p.c[0][i - 1] - 1) <= SET.maxMove));
  const r = scoreCell("XM", p, 1, 1);
  assert.equal(judge(r, 0).verdict, "too few to tell");
});

import test from "node:test";
import assert from "node:assert/strict";
import { halfGaps, historyCalendar, pickOutcomes, prepare, printedCloses, runPlacebo, sideBlock, verdicts, walk } from "./backtest-picks-engine.mjs";
import { clearsBar, gapStats, seeded } from "../src/lib/model-portfolio.ts";

test("the history calendar starts at the register's 2001 and drops the unfinished newest month", () => {
  const months = new Set(["1999-12", "2000-01", "2000-12", "2001-01", "2001-02", "2026-11", "2026-12"]);
  assert.deepEqual(historyCalendar(months), ["2001-01", "2001-02", "2026-11"]);
});

/** A synthetic panel. With `signal`, next month's return leans on last month's (a planted lean). */
function synth({ stocks = 240, months = 110, signal = 0, seed = 5 } = {}) {
  const rand = seeded(seed);
  const calendar = Array.from({ length: months }, (_, k) => `${2000 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`);
  const closes = [];
  for (let s = 0; s < stocks; s++) {
    let p = 20 + 80 * rand();
    let last = 0;
    const c = [];
    for (let m = 0; m < months; m++) {
      const r = signal * last + (rand() - 0.5) * 0.16;
      p *= 1 + r;
      c.push(p);
      last = r;
    }
    closes.push(c);
  }
  const symbols = closes.map((_, s) => `S${String(s).padStart(3, "0")}`);
  const sectors = symbols.map((_, s) => `Sec${s % 8}`);
  const floor = closes.map((c) => c.map(() => 50));
  return { calendar, symbols, sectors, closes, floor, symIndex: new Map(symbols.map((s, k) => [s, k])) };
}

const START = 44;

test("a planted signal is found: the BUY list clears the bar and AVOID trails", () => {
  const panel = synth({ signal: 0.5 });
  const prep = prepare(panel);
  const run = walk(panel, prep, { start: START, cost: 0.001 });
  const h = halfGaps(run.cases);
  assert.ok(clearsBar(h.buy[0], h.buy[1], 24), `buy t ${h.buy[0].t} ${h.buy[1].t}`);
  assert.ok(clearsBar(h.avoid[0], h.avoid[1], 24), `avoid t ${h.avoid[0].t} ${h.avoid[1].t}`);
  // The fit puts its weight on last month's gain (reading 3).
  const w = run.lastFit.weights.map(Math.abs);
  assert.equal(w.indexOf(Math.max(...w)), 2);
  // And it beats every shuffled run. (Some shuffled fits can still lean the right way by chance,
  // since the ranking ignores the size of the weights, so how many clear the bar is not fixed here.)
  const pl = runPlacebo(panel, prep, START, 10, 1);
  const real = gapStats(run.cases.map((c) => c.buy - c.yard)).mean;
  assert.ok(pl.buyGaps.every((g) => g < real));
  const v = verdicts(h.buy, h.avoid, { draws: 10, eitherCleared: 0, buyBeaten: 1 });
  assert.equal(v.buy[0], "PASS ON HISTORY");
  assert.equal(v.avoid[0], "PASS ON HISTORY");
});

test("with no signal, nothing is found", () => {
  const panel = synth({ signal: 0, seed: 8 });
  const prep = prepare(panel);
  const run = walk(panel, prep, { start: START, cost: 0.001 });
  const h = halfGaps(run.cases);
  assert.equal(clearsBar(h.buy[0], h.buy[1], 24), false);
  const pl = runPlacebo(panel, prep, START, 10, 2);
  const v = verdicts(h.buy, h.avoid, { draws: 10, eitherCleared: pl.eitherCleared, buyBeaten: 0.5 });
  assert.notEqual(v.buy[0], "PASS ON HISTORY");
});

test("a harness where too many shuffles clear the bar is VOID for both lists", () => {
  const g = (t) => ({ months: 30, mean: 0.01, se: 0.01 / t, t });
  const v = verdicts([g(3), g(3)], [g(3), g(3)], { draws: 100, eitherCleared: 11, buyBeaten: 1 });
  assert.equal(v.buy[0], "VOID");
  assert.equal(v.avoid[0], "VOID");
  const short = verdicts([{ ...g(3), months: 20 }, g(3)], [g(3), g(3)], { draws: 100, eitherCleared: 0, buyBeaten: 1 });
  assert.equal(short.buy[0], "VOID");
});

test("costs are charged on BUY, 0.10% of every amount traded, and never on AVOID", () => {
  const panel = synth({ signal: 0.2, seed: 9 });
  const prep = prepare(panel);
  const free = walk(panel, prep, { start: START, cost: 0 });
  const paid = walk(panel, prep, { start: START, cost: 0.001 });
  assert.equal(free.cases.length, paid.cases.length);
  let charged = 0;
  paid.cases.forEach((c, k) => {
    assert.ok(Math.abs(free.cases[k].buy - c.buy - 0.001 * c.buyTurnover) < 1e-12);
    assert.equal(free.cases[k].avoid, c.avoid);
    charged += c.buyTurnover;
  });
  assert.ok(charged > 1, "something was traded");
  assert.ok(Math.abs(paid.cases[0].buyTurnover - 1) < 1e-12, "the first fill buys the whole list");
});

test("no look-ahead: scrambling every close after month t leaves every act up to t unchanged", () => {
  const panel = synth({ signal: 0.3, seed: 12 });
  const t = 80;
  const a = walk(panel, prepare(panel), { start: START, cost: 0.001, end: t, detail: true });
  const rand = seeded(4);
  const closes = panel.closes.map((c) => c.map((v, k) => (k > t ? 5 + 400 * rand() : v)));
  const scrambled = { ...panel, closes };
  const b = walk(scrambled, prepare(scrambled), { start: START, cost: 0.001, end: t, detail: true });
  // Every case whose month ends at or before t is the same, and so are the lists chosen at t.
  const upTo = (r) => r.cases.filter((c) => c.t < t);
  assert.deepEqual(upTo(b), upTo(a));
  assert.deepEqual(b.last.b.holdings.map((h) => h.symbol), a.last.b.holdings.map((h) => h.symbol));
  assert.deepEqual(b.last.a.holdings.map((h) => h.symbol), a.last.a.holdings.map((h) => h.symbol));
  assert.deepEqual(b.lastFit, a.lastFit);
  assert.deepEqual(b.weights, a.weights);
});

test("hit rate: a pick beats the average stock when its own gain over its holding is larger", () => {
  const panel = { closes: [[10, 11, 12], [10, 9, 8]], symIndex: new Map([["UP", 0], ["DN", 1]]) };
  const prep = { yard: new Float64Array([0.05, 0.05, 0]) };
  const out = pickOutcomes([{ side: "buy", symbol: "UP", from: 0, to: 2 }, { side: "buy", symbol: "DN", from: 0, to: 2 }], panel, prep);
  assert.equal(out.n, 2);
  assert.equal(out.hitRate, 0.5);
  assert.equal(out.missRate, 0.5);
  assert.equal(out.lostMoney, 0.5);
  const avoid = pickOutcomes([{ side: "avoid", symbol: "DN", from: 0, to: 2 }], panel, prep);
  assert.equal(avoid.hitRate, 1);
});

test("a block reports AVOID's gap as the average minus the list", () => {
  const cases = Array.from({ length: 4 }, (_, k) => ({ t: k, month: `2010-0${k + 1}`, buy: 0.01, avoid: -0.01, yard: 0.005, buyTrades: 2, avoidTrades: 2 }));
  const b = sideBlock("avoid", cases, [], { closes: [], symIndex: new Map() }, { yard: new Float64Array(5) }, null);
  assert.ok(Math.abs(b.gap.mean - 0.015) < 1e-12);
  assert.equal(b.ahead, 1);
  assert.equal(b.doubleCost, null);
});

test("printed prices undo later splits only", () => {
  const ts = (m) => Date.parse(`${m}-01T05:00:00Z`) / 1000;
  const json = { chart: { result: [{ timestamp: [ts("2006-01"), ts("2006-05"), ts("2007-01")], events: { splits: { a: { date: ts("2006-04") + 86400 * 5, numerator: 2, denominator: 1 } } }, indicators: { quote: [{ close: [1, 2, 3] }] } }] } };
  const p = printedCloses(json);
  assert.equal(p.get("2006-01"), 2);
  assert.equal(p.get("2006-05"), 2);
  assert.equal(p.get("2007-01"), 3);
});

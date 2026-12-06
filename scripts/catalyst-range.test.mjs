// Fixtures for scripts/catalyst-range-lib.mjs (register 2026-12-07-catalyst-range-coverage): the date gate, the
// reaction sessions, the repair and the verdict rule.
import test from "node:test";
import assert from "node:assert/strict";
import { clusterMean, gateEvents, repairedBand, repairMove, score } from "./catalyst-range-lib.mjs";

const dates = Array.from({ length: 120 }, (_, k) => new Date(Date.UTC(2010, 0, 4) + k * 86400000).toISOString().slice(0, 10));
const prices = { X: { dates, close: dates.map((_, k) => 100 + k), volume: dates.map((_, k) => (k === 80 || k === 102 ? 400 : 100)) } };

test("gate: a pre-market date reacts that session, after-hours the next, volume 1.5x confirms", () => {
  const g = gateEvents([
    { symbol: "X", date: dates[80], time: "time-pre-market" },
    { symbol: "X", date: dates[101], time: "time-after-hours" },
  ], prices);
  assert.equal(g.counts.listed, 2);
  const [a, b] = g.events;
  assert.deepEqual(a.reaction, [dates[80]]);
  assert.equal(a.confirmed, true);
  assert.deepEqual(b.reaction, [dates[102]]);
  assert.equal(b.confirmed, true);
  assert.equal(a.shifted, dates[90]);
  assert.ok(Math.abs(a.move - Math.log(180 / 179)) < 1e-12);
});

test("gate: a repeated listing within 20 days drops both; a quiet reaction is not confirmed", () => {
  const g = gateEvents([
    { symbol: "X", date: dates[70], time: "time-pre-market" },
    { symbol: "X", date: dates[75], time: "time-pre-market" },
    { symbol: "X", date: dates[110], time: "time-pre-market" },
  ], prices);
  assert.equal(g.counts.repeated, 2);
  assert.equal(g.counts.lowVolume, 1);
  assert.equal(g.counts.confirmed, 0);
});

test("repair: own median with 4 or more earlier events, else pooled; band widens in quadrature", () => {
  const ev = (symbol, end, move) => ({ symbol, end, move, confirmed: true });
  const conf = [ev("A", "2009-02-01", 0.02), ev("A", "2009-05-01", -0.04), ev("A", "2009-08-01", 0.06), ev("A", "2009-11-01", 0.08), ev("B", "2009-03-01", 0.1), ev("A", "2010-02-01", 0.5)];
  assert.deepEqual(repairMove("A", 2010, conf), { m: 0.05, own: true });
  assert.deepEqual(repairMove("B", 2010, conf), { m: 0.06, own: false });
  const b = repairedBand({ q: [-2, -1.3, -0.7, 0.7, 1.3, 2], sd: 0.03 }, 0.05);
  assert.ok(Math.abs(b.hi - Math.sqrt((1.3 * 0.03) ** 2 + 0.05 ** 2)) < 1e-12);
  assert.ok(Math.abs(b.lo + b.hi) < 1e-12);
});

test("clustered mean: hits in one week count as one cluster", () => {
  const c = clusterMean([{ key: 1, h: 1 }, { key: 1, h: 1 }, { key: 2, h: 0 }, { key: 2, h: 0 }]);
  assert.equal(c.p, 0.5);
  assert.ok(Math.abs(c.se - Math.sqrt(1 + 1) / 4) < 1e-12);
});

test("score: an unconfirmed listing drops the week from both groups; verdict words follow the rule", () => {
  const q = [-2, -1.3, -0.7, 0.7, 1.3, 2];
  const gated = { events: [
    { symbol: "X", reaction: ["2010-01-05"], confirmed: true, move: 0.1, end: "2009-06-01", shifted: "2010-02-02" },
    { symbol: "X", reaction: ["2010-03-02"], confirmed: false, move: 0.1, end: "2010-03-02", shifted: null },
  ] };
  const weeks = [
    { symbol: "X", key: 1, origin: "2010-01-01", dates: ["2010-01-04", "2010-01-05"], R: 0.2, sd: 0.03, q },
    { symbol: "X", key: 2, origin: "2010-02-26", dates: ["2010-03-01", "2010-03-02"], R: 0, sd: 0.03, q },
    { symbol: "X", key: 3, origin: "2010-01-29", dates: ["2010-02-01", "2010-02-02"], R: 0, sd: 0.03, q },
    { symbol: "X", key: 4, origin: "2010-02-05", dates: ["2010-02-08"], R: 0, sd: 0.03, q },
  ];
  const out = score(weeks, gated);
  assert.equal(out.droppedWeeks, 1);
  assert.equal(out.groups.event.n, 1);
  assert.equal(out.groups.clean.n, 2);
  assert.equal(out.groups.event.cov80, 0);
  assert.equal(out.placebo.n, 1);
  assert.ok(["PASS", "PART", "NO EDGE", "VOID"].includes(out.verdict));
});

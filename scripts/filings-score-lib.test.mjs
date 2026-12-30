// The filings scorer's pure parts on hand-made numbers (no export, no prices).
//   node --test scripts/filings-score-lib.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cells, clusteredT, detectSplits, eventVerdict, holm, legMonth, marketValue, matchedExcess, monthlyVerdict, nwT, quintiles, readiness, tStat } from "./filings-score-lib.mjs";

test("statistics: t, Newey-West with no lag equals the plain t times sqrt((n-1)/n), clustered t, Holm", () => {
  const xs = [0.01, 0.02, -0.005, 0.015, 0.03, 0.0, 0.012];
  assert.ok(Math.abs(nwT(xs, 0) - tStat(xs) * Math.sqrt(xs.length / (xs.length - 1))) < 1e-9);
  assert.equal(tStat([1, 1]), null);
  const items = [1, 2, 3, 4, 5, 6].map((v, i) => ({ v, g: i < 3 ? "a" : "b" }));
  assert.ok(clusteredT(items, (x) => x.v, (x) => x.g) > 0);
  assert.deepEqual(holm([0.001, 0.04, 0.03]), [true, false, false]);
  assert.deepEqual(holm([0.01, 0.02, 0.03]), [true, true, true]);
});

test("size: splits found in the filed share counts restore market value before a split", () => {
  const ser = [{ at: "2024-01-31", shares: 100 }, { at: "2024-04-30", shares: 101 }, { at: "2024-07-31", shares: 1010 }, { at: "2024-10-31", shares: 1012 }];
  assert.deepEqual(detectSplits(ser), [{ at: "2024-07-31", ratio: 10 }]);
  assert.deepEqual(detectSplits([{ at: "a", shares: 900 }, { at: "b", shares: 90 }]), [{ at: "b", ratio: 0.1 }]);
  // adjusted close 12 on 2024-05-15 (raw 120) x 101 shares x 10 = 12,120
  assert.equal(marketValue(12, ser, detectSplits(ser), "2024-05-15"), 12 * 101 * 10);
  assert.equal(marketValue(12, ser, detectSplits(ser), "2024-11-15"), 12 * 1012);
  assert.equal(marketValue(12, ser, [], "2023-01-01"), null);
});

test("cells and matched excess, quintiles, one month of a long-short with turnover costs", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ key: `s${i}`, size: i, mom: i % 3 }));
  const c = cells(rows);
  assert.equal(c.size, 30);
  const ret = new Map(rows.map((r) => [r.key, 0.01]));
  assert.ok([...matchedExcess(c, ret).values()].every((x) => Math.abs(x) < 1e-12));
  assert.equal(quintiles([["a", 1]]), null);
  const q = quintiles(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));
  const ex = new Map([...q.keys()].map((k) => [k, q.get(k) === 5 ? 0.02 : q.get(k) === 1 ? -0.01 : 0]));
  const price = new Map([...q.keys()].map((k) => [k, 20]));
  const m = legMonth(q, ex, price, 5, null);
  assert.ok(Math.abs(m.gross - 0.03) < 1e-12);
  assert.ok(Math.abs(m.net - (0.03 - 0.01)) < 1e-12, "both legs new: 0.5% each");
  const again = legMonth(q, ex, price, 5, m);
  assert.ok(Math.abs(again.net - 0.03) < 1e-12, "same legs: no cost");
});

test("verdicts: too few, pass with both halves, the event rule's direction and cost", () => {
  assert.equal(monthlyVerdict([{ net: 1, gross: 1 }], 36, null).verdict, "too few to tell");
  const good = Array.from({ length: 40 }, (_, i) => ({ net: 0.01 + (i % 2 ? 0.002 : -0.002), gross: 0.012 }));
  assert.equal(monthlyVerdict(good, 36, null).verdict, "passed");
  assert.equal(eventVerdict([{ day: "2024-01-02", ex: -0.1, cost: 0.005 }]).verdict, "too few to tell");
  const evs = Array.from({ length: 120 }, (_, i) => ({ day: `20${22 + (i % 4)}-${String((i % 12) + 1).padStart(2, "0")}-10`, ex: -0.08 + (i % 5) * 0.01, cost: 0.005 }));
  const v = eventVerdict(evs);
  assert.ok(v.meanNet < 0 && v.t < -3 && v.pre);
});

test("a registered test runs only when nothing its dates name is waiting", () => {
  const w = { papers: 0, releases: 0, older: 0, listsUnread: 0, olderListsUnread: 0, factsUnread: 0, figuresBeforeOlderLists: 0 };
  const at = (x, labels = false) => readiness({ companies: { companies: 10, pass1_done: 9 }, waiting: { ...w, ...x } }, labels);
  assert.deepEqual(at({}, true), { a1: "", a2: "", b1: "", b2: "", c1: "" });
  assert.match(at({}).b2, /300 releases/);
  assert.match(at({ papers: 3 }).a1, /3 yearly/);
  assert.equal(at({ papers: 3 }).c1, "");
  assert.match(at({ olderListsUnread: 4 }).c1, /July 2011/);
  assert.match(at({ olderListsUnread: 4 }).a2, /before 2018/);
  assert.match(at({ figuresBeforeOlderLists: 2 }).c1, /before their older lists/);
  assert.match(readiness({ companies: { companies: 10 } }, true).a1, /does not say/);
});

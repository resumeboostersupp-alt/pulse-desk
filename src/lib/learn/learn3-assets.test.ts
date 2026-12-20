// learn3 item 4: the trend rule's pure parts (register 2026-12-20-learn3-asset-trend).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "./learn3-assets.ts";

/** Business-ish days from 2010-01-01, n of them, with closes from f(i). */
function series(id: string, n: number, f: (i: number) => number): A.Daily {
  const d: string[] = [], c: number[] = [];
  for (let i = 0; i < n; i++) { d.push(new Date(Date.UTC(2010, 0, 1) + i * 86400000).toISOString().slice(0, 10)); c.push(f(i)); }
  return { id, d, c };
}

test("monthEnds: the last close of each month; the last month (in progress) left out", () => {
  const s = series("X", 70, (i) => 100 + i); // 2010-01-01 .. 2010-03-11
  assert.deepEqual(A.monthEnds(s).map((x) => [x.month, s.d[x.i]]), [["2010-01", "2010-01-31"], ["2010-02", "2010-02-28"]]);
});

test("addMonths across years", () => {
  assert.equal(A.addMonths("2013-01", -12), "2012-01");
  assert.equal(A.addMonths("2013-01", -1), "2012-12");
  assert.equal(A.addMonths("2012-12", 1), "2013-01");
});

test("signal: up after a rising year, down after a falling one; none before 12 month-ends", () => {
  const up = A.marketMonths(series("U", 900, (i) => 100 * Math.exp(0.001 * i + 0.01 * Math.sin(i))));
  assert.equal(up.sig.slice(0, 12).every((x) => x === 0), true);
  assert.equal(up.sig.slice(12).every((x) => x === 1), true);
  const dn = A.marketMonths(series("D", 900, (i) => 100 * Math.exp(-0.001 * i + 0.01 * Math.sin(i))));
  assert.equal(dn.sig.slice(12).every((x) => x === -1), true);
});

test("classMonths: a steady trend earns after costs; the first position pays half a round trip, a flip a whole one", () => {
  const up = A.marketMonths(series("U", 900, (i) => 100 * Math.exp(0.001 * i + 0.01 * Math.sin(i))));
  const rows = A.classMonths([up], 0.01);
  assert.ok(rows.length > 10);
  assert.ok(Math.abs(rows[0].cost - 0.005) < 1e-12);
  assert.ok(rows.slice(1).every((r) => r.cost === 0 && r.net > 0 && r.longShare === 1));
  // a hand-made flip
  const flip: A.MarketMonths = { id: "F", months: ["2020-01", "2020-02", "2020-03"], sig: [1, -1, -1], inv: [1, 1, 1], next: [0.01, -0.02, 0.0] };
  const fr = A.classMonths([flip], 0.002);
  assert.deepEqual(fr.map((r) => r.cost), [0.001, 0.002, 0]);
  assert.ok(Math.abs(fr[1].net - (0.02 - 0.002)) < 1e-12);
});

test("classMonths: inverse-volatility weights", () => {
  const a: A.MarketMonths = { id: "a", months: ["2020-01"], sig: [1], inv: [3], next: [0.01] };
  const b: A.MarketMonths = { id: "b", months: ["2020-01"], sig: [-1], inv: [1], next: [0.01] };
  const [r] = A.classMonths([a, b], 0);
  assert.ok(Math.abs(r.gross - (0.75 * 0.01 - 0.25 * 0.01)) < 1e-12);
  assert.ok(Math.abs(r.longShare - 0.75) < 1e-12);
});

test("placebo: runs its paths deterministically", () => {
  let x = 1;
  const noise = series("N", 2500, () => (x *= Math.exp((((x * 9301 + 49297) % 233280) / 233280 - 0.5) * 0.02)));
  const ms = [A.marketMonths(noise)];
  const a = A.placebo(ms, 0.001, (m) => m >= "2013-01");
  const b = A.placebo(ms, 0.001, (m) => m >= "2013-01");
  assert.equal(a.paths, A.TREND.placeboPaths);
  assert.deepEqual(a, b);
});

// Checks of the pure arithmetic in scripts/backtest-earnings-swing.mjs (no network, no cache files).
import test from "node:test";
import assert from "node:assert/strict";
import { mondayOf, qlike, qlikeGain, median, rmsLast, blend, ewma, weeklyMeans, weeklyStat, buildForecasts, scorable, compare, parseSp100, simulateWorld } from "./backtest-earnings-swing.mjs";

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test("mondayOf gives the ISO week start", () => {
  assert.equal(mondayOf("2026-12-02"), "2026-11-30");
  assert.equal(mondayOf("2026-11-30"), "2026-11-30");
  assert.equal(mondayOf("2026-12-06"), "2026-11-30");
  assert.equal(mondayOf("2010-01-01"), "2009-12-28");
});

test("qlikeGain equals the difference of QLIKEs and allows a zero move", () => {
  close(qlikeGain(0.004, 0.002, 0.003), qlike(0.004, 0.002) - qlike(0.004, 0.003));
  close(qlikeGain(0, 0.002, 0.003), Math.log(0.002 / 0.003));
  assert.equal(qlike(0.01, 0.01), 0);
});

test("median, RMS of the last 8 needing 4, and the geometric-mean blend", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(rmsLast([1, 1, 1]), null);
  close(rmsLast([3, 4, 3, 4]), Math.sqrt(12.5));
  close(rmsLast([100, 1, 1, 1, 1, 1, 1, 1, 1]), 1); // only the last 8 count
  close(blend(4, 9), 6);
});

test("EWMA 0.94 seeds on the first 23 squared returns and skips removed returns", () => {
  const r = Array.from({ length: 30 }, (_, i) => (i % 2 ? 0.01 : -0.01));
  r[0] = null;
  r[25] = null;
  const v = ewma(r);
  assert.ok(Number.isNaN(v[22]));
  close(v[23], 1e-4);
  close(v[24], 1e-4);
  close(v[25], v[24]); // removed return leaves v unchanged
  r[26] = 0.05;
  const v2 = ewma(r);
  close(v2[26], 0.94 * 1e-4 + 0.06 * 0.0025);
});

test("weekly means average within each calendar week, in date order", () => {
  assert.deepEqual(weeklyMeans([{ week: "2020-01-13", v: 3 }, { week: "2020-01-06", v: 1 }, { week: "2020-01-13", v: 5 }]), [1, 4]);
});

test("weeklyStat takes the larger of Newey-West and block-bootstrap SEs", () => {
  const x = Array.from({ length: 200 }, (_, i) => Math.sin(i) + 0.1);
  const s = weeklyStat(x, 1, 4, 8, 300);
  assert.equal(s.se, Math.max(s.seNeweyWest, s.seBootstrap));
  close(s.t, s.mean / s.se);
});

test("k is the median of earlier years' ratios; E needs 4 earlier finished windows; 2008-2009 and early events are not scored", () => {
  const mk = (id, rows) => ({ id, sector: "X", events: rows.map(([date, w2, h], j) => ({ date, n: j + 1, o: 10 * j, end: 10 * j + 2, w2, h })) });
  const dates = ["2009-02-01", "2009-05-01", "2009-08-01", "2009-11-01", "2010-02-01", "2010-05-01"];
  const a = mk("A", dates.map((d) => [d, 0.004, 0.001]));
  const b = mk("B", dates.map((d) => [d, 0.002, 0.001]));
  const { recs, kOf } = buildForecasts([a, b]);
  close(kOf.get(2010).k, 3); // ratios 4 and 2 in 2009
  const r = recs.find((x) => x.id === "A" && x.date === "2010-02-01");
  close(r.E2, 0.004);
  close(r.P, 0.003);
  close(r.M, Math.sqrt(0.004 * 0.003));
  const half = { from: "2010-01-01", to: "2017-12-31" };
  assert.equal(scorable(r, half), true);
  assert.equal(scorable(recs.find((x) => x.id === "A" && x.date === "2009-11-01"), half), false);
  const c = compare(recs, half, (x) => x.P, (x) => x.M, 1, 50);
  assert.equal(c.events, 4);
});

test("the S&P 100 table parser reads symbol, name and sector", () => {
  const wt = '{| class="wikitable sortable" id="constituents"\n|-\n! Symbol\n! Name\n! Sector\n|-\n| AAPL\n| [[Apple Inc.]]\n| Information Technology\n|-\n| BRK.B <!-- note -->\n| [[Berkshire Hathaway]] (Class B)\n| Financials\n|}\n';
  assert.deepEqual(parseSp100(wt), [{ symbol: "AAPL", name: "Apple Inc.", sector: "Information Technology" }, { symbol: "BRK.B", name: "Berkshire Hathaway (Class B)", sector: "Financials" }]);
});

test("the power world's report windows average about 3x the normal two-session variance", () => {
  const dates = Array.from({ length: 4000 }, (_, i) => `20${10 + Math.floor(i / 400)}-0${1 + (i % 9)}-15`);
  const [s] = simulateWorld([{ id: "S", sector: "X", dates }], 7, { phiJump: 0.3, sdJump: 0.8, phiVol: 0, sdVolInnov: 0, sdFirm: 0, sdEwmaNoise: 0 });
  const ratio = s.events.reduce((a, e) => a + e.w2 / e.h, 0) / s.events.length;
  assert.ok(ratio > 2.6 && ratio < 3.4, `mean ratio ${ratio}`);
});

test("the date gate needs the larger of the two sessions' volumes to reach 2x the 60-session median; the seen set is the registered 28", async () => {
  const { gateHit, SEEN_DOW28 } = await import("./backtest-earnings-swing.mjs");
  assert.equal(gateHit(200, 100, 100), true);
  assert.equal(gateHit(100, 200, 100), true);
  assert.equal(gateHit(199, 150, 100), false);
  assert.equal(gateHit(null, null, 100), false);
  assert.equal(gateHit(500, 500, 0), false);
  assert.equal(SEEN_DOW28.length, 28);
  assert.equal(new Set(SEEN_DOW28).size, 28);
});

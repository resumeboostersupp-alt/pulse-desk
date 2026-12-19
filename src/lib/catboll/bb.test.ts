// catboll: the Bollinger rows' figures by hand, the break, the BUY rule and its verdict (signals1's verdictOf).
//   node --experimental-strip-types --test src/lib/catboll/bb.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { bollinger } from "../indicators.ts";
import { BB, bbVerdict, breakVolumeX, readingOf, ruleCheck, untestedBreak, type BbReading } from "../bb-squeeze.ts";
import { breakRecord } from "./bb-break-record.ts";
import { bbAssetRows, bbKeptOf } from "./bb-assets.ts";
import type { RuleRecord } from "../signals/asset-signal.ts";

const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} != ${b}`);

test("the 20-period SD is the POPULATION SD (divide by 20, not 19): ten 9s and ten 11s give SD 1, bands 12 and 8", () => {
  const c = [...Array(10).fill(9), ...Array(10).fill(11)];
  const b = bollinger(c, 20, 2);
  // mean 10; squared deviations all 1; population variance 20/20 = 1 (a sample SD would be sqrt(20/19) = 1.0260).
  near(b.mid[19], 10);
  near(b.upper[19], 12);
  near(b.lower[19], 8);
  near(b.width[19], 0.4, 1e-12); // bandwidth = (12 - 8) / 10
  near(b.pctB[19], 0.75, 1e-12); // %B = (11 - 8) / (12 - 8)
  assert.equal(b.mid[18], null, "no band before 20 closes");
});

test("%B and bandwidth by hand on a rising run 1..20, and a flat price (SD 0) reads %B 0.5 and width 0", () => {
  const c = Array.from({ length: 20 }, (_, i) => i + 1);
  const b = bollinger(c, 20, 2);
  const sd = Math.sqrt(399 / 12); // population variance of 1..20 = (20^2 - 1) / 12 = 33.25
  near(b.upper[19], 10.5 + 2 * sd);
  near(b.lower[19], 10.5 - 2 * sd);
  near(b.width[19], (4 * sd) / 10.5);
  near(b.pctB[19], (20 - (10.5 - 2 * sd)) / (4 * sd));
  const flat = bollinger(Array(20).fill(7), 20, 2);
  near(flat.width[19], 0);
  near(flat.pctB[19], 0.5);
});

/** Weekdays ending 2026-12-18, n of them. */
function days(n: number): string[] {
  const out: string[] = [];
  let t = Date.UTC(2026, 11, 18);
  while (out.length < n) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.unshift(d.toISOString().slice(0, 10));
    t -= 86400_000;
  }
  return out;
}

/** 330 sessions: a busy uptrend, then 30 quiet sessions (a squeeze), then a first close above the upper band `ago` sessions back. */
function squeezeBreak(ago: number, dir: 1 | -1 = 1): { d: string[]; c: number[] } {
  const n = 330;
  const d = days(n);
  const c: number[] = [];
  const at = n - 1 - ago;
  for (let i = 0; i < n; i++) {
    if (i < at - 30) c.push(40 * (1 + 0.0015 * i) * (1 + 0.03 * Math.sin(i / 2.3)));
    else if (i < at) c.push(c[at - 31] * (1 + 0.001 * Math.sin(i)));
    else if (i === at) c.push(c[at - 1] * (1 + dir * 0.05));
    else c.push(c[i - 1] * (1 + dir * 0.002));
  }
  return { d, c };
}

test("distances to the bands are shares of the close, from the last session's bands", () => {
  const d = days(300);
  const c = [...Array.from({ length: 280 }, (_, i) => 50 + 5 * Math.sin(i / 3)), ...Array(10).fill(9 * 5), ...Array(10).fill(11 * 5)];
  const got = readingOf({ d, c }, d[299], {}, 0);
  assert.ok(got.ok);
  const r = got.r;
  near(r.upper!, 60, 1e-9);
  near(r.lower!, 40, 1e-9);
  near(r.toUpper!, (60 - 55) / 55);
  near(r.toLower!, (55 - 40) / 55);
  near(r.pctB, 0.75);
});

test("the break: up after a squeeze, its date and sessions since; volume on it against the 20 sessions before", () => {
  const { d, c } = squeezeBreak(1);
  const v = c.map((_, i) => (i === c.length - 2 ? 3e6 : 1e6));
  const spy = new Map(d.map((x, i) => [x, 100 + 0.0001 * i]));
  const got = readingOf({ d, c }, d[d.length - 1], { vol: { d, v }, spy });
  assert.ok(got.ok);
  const b = got.r.brk!;
  assert.equal(b.dir, "up");
  assert.equal(b.day, d[d.length - 2]);
  assert.equal(b.ago, 1);
  near(b.volX!, 3);
  assert.equal(b.trend, true);
  assert.equal(breakVolumeX(d, d.length - 2, { d, v: v.map((x, i) => (i === d.length - 10 ? null : x)) }), null, "a missing volume among the 20 before");
  assert.deepEqual(ruleCheck(got.r), { met: true });
  const down = readingOf(squeezeBreak(0, -1), squeezeBreak(0, -1).d.at(-1)!, { spy });
  assert.ok(down.ok);
  assert.equal(down.r.brk?.dir, "down");
  assert.match((ruleCheck(down.r) as { why: string }).why, /^broke down on /);
});

test("the BUY rule's reasons, in order: stale break, light volume, no volume stored, against the trend", () => {
  const base: BbReading = { close: 50, width: 0.05, pct: 0.5, days: 0, pctB: 1.1, mid: 48, upper: 49.5, lower: 46.5, brk: { dir: "up", day: "2026-12-17", ago: 1, volX: 2, trend: true }, dv20: 50e6 };
  assert.deepEqual(ruleCheck(base), { met: true });
  const why = (r: Partial<BbReading>, k?: Parameters<typeof ruleCheck>[1]) => (ruleCheck({ ...base, ...r }, k) as { why: string }).why;
  assert.match(why({ brk: null, pct: 0.1 }), /in a squeeze, no break yet/);
  assert.match(why({ brk: null }), /no squeeze break in 20 sessions/);
  assert.match(why({ brk: { ...base.brk!, ago: 3 } }), /broke up 3 sessions ago/);
  assert.match(why({ close: 47 }), /fell back below the middle band/);
  assert.match(why({ brk: { ...base.brk!, volX: 1.2 } }), /1\.2x volume \(needs 1\.5x\)/);
  assert.match(why({ brk: { ...base.brk!, volX: null } }), /volume on the break not stored/);
  assert.match(why({ brk: { ...base.brk!, trend: false } }), /against the trend/);
  assert.match(why({}, "crypto"), /tested on US stocks only/);
  assert.match(why({ dv20: 1e6 }), /\$20M/);
  assert.equal(BB.volumeX, 1.5);
});

test("the verdict goes through signals1's verdictOf: no edge -> NOT A BUY (-4); untested -> NOT A BUY (-5); a pass -> BUY", () => {
  const r: BbReading = { close: 50, width: 0.05, pct: 0.5, days: 0, pctB: 1.1, mid: 48, brk: { dir: "up", day: "2026-12-17", ago: 0, volX: 2, trend: true }, dv20: 50e6 };
  const rec = breakRecord();
  assert.equal(rec.tested, true);
  assert.equal(rec.verdict, "no edge after costs", "the stored run (Actions 50512704260) found no edge");
  const noEdge = bbVerdict(r, rec);
  assert.equal(noEdge.v, -4);
  assert.match(noEdge.why, /^meets the breakout rule; tested rule with no edge after costs/);
  const un = bbVerdict(r, untestedBreak());
  assert.equal(un.v, -5);
  assert.equal(un.why, "meets the breakout rule; its test has not run yet");
  const pass: RuleRecord = { ...rec, verdict: "passed" };
  const buy = bbVerdict(r, pass);
  assert.ok(buy.v === 1 || buy.v === 2);
  assert.equal(buy.why, "");
  const not = bbVerdict({ ...r, brk: null }, pass);
  assert.equal(not.v, -6);
  assert.match(not.why, /no squeeze break/);
});

test("coins, futures and funds: a chart's reading is kept, then the trend is read against SPY over the same dates", () => {
  const { d, c } = squeezeBreak(0);
  const kept = bbKeptOf({ days: d, close: c, volume: c.map((_, i) => (i === c.length - 1 ? 5000 : 1000)) }, "crypto")!;
  assert.ok(kept.r.brk && kept.r.brk.trend === null, "no SPY at read time");
  assert.equal(kept.vol20, Math.round((19 * 1000 + 5000) / 20));
  const spyUp = { d, c: d.map((_, i) => 100 * (1 + 0.01 * i)) }; // SPY far stronger: the trend fails
  const spyFlat = { d, c: d.map(() => 100) };
  const [a] = bbAssetRows([{ id: "BTC-USD", name: "Bitcoin", kind: "crypto", bb: kept }], spyFlat, breakRecord(), () => false);
  assert.equal(a.k, "crypto");
  assert.equal(a.brk?.trend, true);
  assert.match(a.why!, /tested on US stocks only/);
  const [b] = bbAssetRows([{ id: "QQQ", name: "Nasdaq 100", kind: "equity", bb: bbKeptOf({ days: d, close: c, volume: null }, "equity") }], spyUp, breakRecord(), (s) => s === "QQQ");
  assert.equal(b.k, "etf");
  assert.equal(b.brk?.trend, false);
});

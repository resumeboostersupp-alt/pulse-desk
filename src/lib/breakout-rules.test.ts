import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RULE,
  RULES,
  accDist,
  ascTriangle,
  atrExpansion,
  cupHandle,
  donchian,
  fakeout,
  finishDay,
  flatBase,
  gapOnVolume,
  growthOf,
  highTightFlag,
  outcomeAfter,
  parseYahooBars,
  percentiles,
  pocketPivot,
  rankDay,
  readDay,
  ruleApplies,
  rvol,
  sharpBar,
  signedPct,
  sma,
  stage2Start,
  stageAt,
  trendTemplatePrice,
  vcp,
  type BreakoutBars,
} from "./breakout-rules.ts";
import { clearsBar, compareMonths, emptyCell, mulberry32, quantile, STOCK_BAR } from "./breakout-stats.ts";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86400_000).toISOString().slice(0, 10);

/** Bars from closes: high 1% over, low 1% under, open at the prior close, volume 1,000,000 unless given. */
function bars(closes: number[], vol?: number[], spread = 0.01): BreakoutBars {
  return {
    days: closes.map((_, i) => day(i)),
    open: closes.map((c, i) => (i ? closes[i - 1] : c)),
    high: closes.map((c) => c * (1 + spread)),
    low: closes.map((c) => c * (1 - spread)),
    close: [...closes],
    volume: vol ? [...vol] : closes.map(() => 1_000_000),
  };
}
const line = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / Math.max(1, n - 1));

test("sma and percentiles", () => {
  const x = [1, 2, 3, 4, 5];
  assert.equal(sma(x, 4, 5), 3);
  assert.equal(sma(x, 3, 5), null);
  assert.equal(sma(x, 4, 2), 4.5);
  assert.deepEqual(percentiles([3, null, 1, 2, 2]), [100, null, 0, 33.33333333333333, 33.33333333333333]);
});

test("Weinstein stage: advance is 2, decline is 4, and a fresh Stage 2 is one event", () => {
  const up = bars([...line(150, 100, 100), ...line(150, 100, 200)]);
  assert.equal(stageAt(up, 299), 2);
  const down = bars([...line(150, 200, 200), ...line(150, 200, 100)]);
  assert.equal(stageAt(down, 299), 4);
  assert.equal(stageAt(up, 100), null);
  // A long flat base, then a rise: Stage 2 starts once, after a run of non-Stage-2 days.
  const base = bars([...line(250, 100, 60), ...line(150, 60, 60), ...line(80, 60, 120)]);
  let starts = 0;
  for (let t = 300; t < base.close.length; t++) if (stage2Start(base, t)) starts++;
  assert.equal(starts, 1);
});

test("trend template price part", () => {
  const b = bars([...line(100, 50, 50), ...line(200, 50, 150)]);
  assert.equal(trendTemplatePrice(b, 299), true);
  const flat = bars(line(300, 100, 100));
  assert.equal(trendTemplatePrice(flat, 299), false);
  assert.equal(trendTemplatePrice(flat, 200), null);
});

test("flat base breakout and its pivot", () => {
  const closes = [...line(100, 50, 97), ...Array.from({ length: 25 }, (_, i) => (i % 2 ? 96 : 98)), 101];
  const b = bars(closes);
  const t = closes.length - 1;
  const r = flatBase(b, t);
  assert.ok(r);
  assert.equal(r.setup, true);
  assert.equal(r.breakout, true);
  assert.ok(Math.abs(r.pivot - 98 * 1.01) < 1e-9);
  // The same base without the advance into it is not a flat base.
  const noRise = bars([...line(100, 97, 97), ...closes.slice(100)]);
  assert.equal(flatBase(noRise, t)?.setup, false);
});

test("donchian and fakeout", () => {
  const closes = [...line(60, 100, 100), 105, 103, 99, 104, 106, 107];
  const b = bars(closes, undefined, 0);
  const r = donchian(b, 60, 20);
  assert.equal(r?.breakout, true);
  assert.equal(r?.pivot, 100);
  assert.equal(fakeout(b.close, 60, 100), true); // closed at 99 two sessions later
  assert.equal(fakeout(b.close, 61, 103), null); // fewer than 5 later sessions
  assert.equal(donchian(b, 10, 20), null);
});

test("high tight flag", () => {
  const closes = [...line(80, 10, 10), ...line(30, 10, 20), ...line(10, 20, 17), 20.5];
  const b = bars(closes, undefined, 0);
  const r = highTightFlag(b, closes.length - 1);
  assert.equal(r?.setup, true);
  assert.equal(r?.breakout, true);
  const weak = bars([...line(80, 10, 10), ...line(30, 10, 14), ...line(10, 14, 13), 14.5], undefined, 0);
  assert.equal(highTightFlag(weak, weak.close.length - 1)?.setup, false);
});

test("cup with handle (simplified)", () => {
  const closes = [
    ...line(130, 60, 80), // rise into the left lip
    100, // the lip
    ...line(30, 98, 75), // down into the cup
    ...line(30, 75, 97), // back up the right side
    ...Array.from({ length: 10 }, (_, i) => (i % 2 ? 93 : 96)), // handle
    99,
  ];
  // Prepend enough history for the 120-session lookback before the lip.
  const b = bars([...line(100, 60, 60), ...closes], undefined, 0);
  const t = b.close.length - 1;
  const r = cupHandle(b, t);
  assert.ok(r);
  assert.equal(r.setup, true, "cup setup");
  assert.equal(r.breakout, true);
});

test("volatility contraction (price only and with volume)", () => {
  const w1 = Array.from({ length: 20 }, (_, i) => (i < 10 ? 100 : 82));
  const w2 = Array.from({ length: 20 }, (_, i) => (i < 10 ? 98 : 88));
  const w3 = Array.from({ length: 20 }, (_, i) => (i < 10 ? 97 : 92));
  const closes = [...line(200, 40, 95), ...w1, ...w2, ...w3, 99];
  const vols = closes.map((_, i) => (i >= closes.length - 11 ? 400_000 : 1_000_000));
  const b = bars(closes, vols, 0);
  const t = closes.length - 1;
  assert.equal(vcp(b, t, false)?.breakout, true);
  assert.equal(vcp(b, t, true)?.breakout, true);
  const loud = bars(closes, undefined, 0);
  assert.equal(vcp(loud, t, true)?.setup, false, "no volume dry-up");
});

test("ascending triangle", () => {
  const lows = [80, 82, 84, 86, 88, 90];
  const closes: number[] = [...line(100, 70, 80)];
  for (let k = 0; k < 40; k++) closes.push(k % 8 === 0 ? 100 : lows[Math.min(5, Math.floor(k / 7))] + 1);
  closes.push(101);
  const b = bars(closes, undefined, 0);
  const r = ascTriangle(b, closes.length - 1);
  assert.equal(r?.setup, true);
  assert.equal(r?.breakout, true);
});

test("volume rules: rvol, pocket pivot, accumulation, gap on volume", () => {
  const closes = [...line(70, 50, 60)];
  const vols = closes.map(() => 1_000_000);
  closes[65] = closes[64] - 0.5; // a down day with 1.5M
  vols[65] = 1_500_000;
  closes.push(closes[69] + 1);
  vols.push(2_500_000);
  const b = bars(closes, vols);
  const t = closes.length - 1;
  assert.ok(Math.abs((rvol(b, t) ?? 0) - 2.5 / 1.01) < 1e-9);
  assert.equal(pocketPivot(b, t), true);
  const acc = accDist(b, t);
  assert.ok(acc && acc.acc >= 1);
  const g = bars([...line(60, 10, 10), 11.5], [...line(60, 1e6, 1e6), 4e6]);
  g.open[60] = 11.2;
  assert.equal(gapOnVolume(g, 60), true);
  g.open[60] = 10.5;
  assert.equal(gapOnVolume(g, 60), false);
  const noVol = { ...b, volume: null };
  assert.equal(rvol(noVol, t), null);
  assert.equal(pocketPivot(noVol, t), null);
});

test("ATR expansion needs a real range", () => {
  const closes = [...line(40, 100, 100), 104];
  const b = bars(closes, undefined, 0.005);
  b.high[40] = 104.2;
  b.low[40] = 99.5;
  assert.equal(atrExpansion(b, 40), true);
  const flat = bars(closes, undefined, 0); // no ranges at all: closes only
  assert.equal(atrExpansion(flat, 40), null);
});

test("readDay and finishDay: events look back five days, volume rules only for stocks", () => {
  const closes = [...line(300, 50, 100), 103, 103, 103, 103, 103];
  const b = bars(closes);
  const days = [];
  for (let t = 301; t <= 305; t++) days.push(readDay(b, t, "equity", () => false));
  // Rerun with the breakout on the first day of the window.
  const bb = bars([...line(300, 100, 100), 110, 109, 109, 109, 109]);
  const win = [];
  for (let t = 300; t <= 304; t++) win.push(readDay(bb, t, "equity", null));
  const ranks = rankDay(win.map((d) => d))[0];
  const read = finishDay(win, ranks, "equity", false);
  assert.equal(read.donchian20, true);
  assert.equal(read.episodicPivot, null, "no earnings calendar");
  const coin = finishDay(win, ranks, "crypto", false);
  assert.equal(coin.rvol2, null);
  assert.equal(coin.watchlist, null);
  assert.equal(ruleApplies(RULES.find((r) => r.id === "rvol2")!, "futures", false), false);
  assert.equal(ruleApplies(RULES.find((r) => r.id === "donchian20")!, "fx", false), false);
  assert.ok(days.length === 5);
});

test("outcomes: explode, collapse, the sharp bar", () => {
  const c = [...line(260, 100, 100), ...line(60, 100, 160)];
  const o = outcomeAfter(c, 259, 0.5);
  assert.ok(o);
  assert.equal(o.up, true);
  assert.equal(o.collapse, false);
  assert.equal(outcomeAfter(c, 300, 0.5), null);
  const noisy = Array.from({ length: 300 }, (_, i) => 100 * Math.exp(0.01 * Math.sin(i)));
  const bar = sharpBar(noisy, 299);
  assert.ok(bar != null && bar > 0 && bar < 1);
  assert.equal(sharpBar(noisy, 100), null);
});

test("growth: acceleration and the CAN SLIM filter", () => {
  const q = [
    { end: "2024-03-31", eps: 1, revenue: 100 },
    { end: "2024-06-30", eps: 1, revenue: 100 },
    { end: "2024-09-30", eps: 1, revenue: 100 },
    { end: "2024-12-31", eps: 1, revenue: 100 },
    { end: "2025-03-31", eps: 1.1, revenue: 105 },
    { end: "2025-06-30", eps: 1.2, revenue: 110 },
    { end: "2025-09-30", eps: 1.4, revenue: 118 },
  ];
  const g = growthOf(q);
  assert.equal(g.epsAccelerating, true);
  assert.equal(g.salesAccelerating, true);
  assert.equal(g.canslim, true);
  assert.equal(g.newestEnd, "2025-09-30");
  const neg = growthOf([{ end: "2024-09-30", eps: -1, revenue: null }, { end: "2025-09-30", eps: 1, revenue: null }]);
  assert.equal(neg.epsYoy[0], null);
  assert.equal(neg.canslim, null);
  assert.equal(growthOf([]).epsAccelerating, null);
});

test("parseYahooBars: volume for stocks only, bad highs bounded, open filled, cut-off honoured", () => {
  const json = {
    chart: {
      result: [
        {
          timestamp: [1700000000, 1700086400, 1700172800, 1700259200],
          indicators: { quote: [{ close: [10, 11, null, 12], high: [9, 11.5, 1, null], low: [9.5, 10.5, 1, 11], open: [null, 10.8, 1, 11.5], volume: [100, 200, 300, null] }] },
        },
      ],
    },
  };
  const s = parseYahooBars(json, "equity");
  assert.ok(s);
  assert.deepEqual(s.close, [10, 11]); // the last bar has no volume
  assert.equal(s.high[0], 10); // a high under the close is bounded by it
  assert.equal(s.open[0], 10);
  const f = parseYahooBars(json, "futures");
  assert.ok(f);
  assert.equal(f.volume, null);
  assert.deepEqual(f.close, [10, 11, 12]);
  assert.equal(f.high[2], 12);
  const cut = parseYahooBars(json, "futures", s.days[0]);
  assert.equal(cut?.close.length, 1);
  assert.equal(parseYahooBars({}, "equity"), null);
});

test("display words never print NaN", () => {
  assert.equal(signedPct(null), "–");
  assert.equal(signedPct(Number.NaN), "–");
  assert.equal(signedPct(0.123), "+12.3%");
});

test("every rule has words and the thresholds are the registered ones", () => {
  assert.equal(RULES.length, 16);
  for (const r of RULES) assert.ok(r.words.length > 20, r.id);
  assert.equal(RULE.rvolMin, 2);
  assert.equal(RULE.epGap, 0.1);
  assert.equal(RULE.rsMin, 70);
});

test("month-block comparison and the bar", () => {
  const rng = mulberry32(1);
  const cells = Array.from({ length: 24 }, () => ({ ...emptyCell(), n: 50, hits: 20, expected: 10, collapses: 2, excess: 1, baseN: 1000, baseHits: 100, baseCollapses: 30 }));
  const c = compareMonths(cells, rng, 200);
  assert.equal(c.rate, 0.4);
  assert.equal(c.baseRate, 0.1);
  assert.ok(Math.abs((c.lift ?? 0) - 4) < 1e-12);
  assert.equal(c.matchedLift, 2);
  assert.equal(c.n, 1200);
  // Identical months: no spread, so no standard error can be divided by.
  assert.equal(c.z, null);
  assert.equal(clearsBar(c, STOCK_BAR), false);
  const varied = cells.map((x, i) => ({ ...x, hits: 18 + (i % 5), baseHits: 95 + (i % 7) }));
  const v = compareMonths(varied, rng, 300);
  assert.ok(v.z != null && v.z > 3);
  assert.equal(quantile([1, 2, 3, null, 4], 0.5), 2);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  assignGroups,
  boardLists,
  closeBetterPasses,
  groupSeries,
  halves,
  headline,
  leaveOneOut,
  luckNotes,
  marketDays,
  mulberry32,
  neweyWestSe,
  parseBars,
  rotate,
  runPlacebo,
  stretch,
  verdictFor,
} from "./backtest-entry-open-close.mjs";

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const t = (iso) => Date.parse(`${iso}T14:30:00Z`) / 1000;

test("parseBars applies the dividend factor to open and close and drops today's bar", () => {
  const json = {
    chart: {
      result: [{
        meta: { exchangeTimezoneName: "America/New_York" },
        timestamp: [t("2026-11-27"), t("2026-11-30"), t("2026-12-01"), t("2026-12-02")],
        indicators: { quote: [{ open: [10, null, 11, 12], close: [10, 0, 12, 13] }], adjclose: [{ adjclose: [9, 0, 12, 13] }] },
      }],
    },
  };
  const bars = parseBars(json, new Date("2026-12-02T18:00:00Z"));
  // 11-30 has no positive close; 12-02 is today and unfinished.
  assert.deepEqual(bars.map((b) => b.date), ["2026-11-27", "2026-12-01"]);
  close(bars[0].open, 9);
  close(bars[0].close, 9);
  assert.equal(parseBars({ chart: { result: null } }).length, 0);
});

test("marketDays: daytime, overnight, dropped days and the placebo pair", () => {
  const bars = [
    { date: "d0", open: 100, close: 100 },
    { date: "d1", open: 102, close: 101 },
    { date: "d2", open: null, close: 103 },
    { date: "d3", open: 200, close: 200 }, // open 94% above the prior close: dropped
    { date: "d4", open: 198, close: 196 },
    { date: "d5", open: 196, close: 198 },
  ];
  const { days, dropped } = marketDays(bars);
  assert.equal(dropped, 2);
  close(days[0].day, 101 / 102 - 1);
  close(days[0].over, 102 / 100 - 1);
  assert.equal(days[0].below, true);
  assert.equal(days[0].pDay, undefined); // the first used day has no prior open
  assert.equal(days[1].dropped, true);
  assert.equal(days[2].dropped, true);
  assert.equal(days[3].pDay, undefined); // the prior day was dropped
  close(days[4].pDay, 198 / 198 - 1);
  close(days[4].pOver, 198 / 196 - 1);
});

test("groupSeries averages across markets each day and counts drops", () => {
  const a = [{ date: "d1", day: 0.01, over: 0, below: false, pDay: 0.02, pOver: 0 }, { date: "d2", dropped: true }];
  const b = [{ date: "d1", day: -0.03, over: 0.02, below: true }, { date: "d2", day: 0.004, over: 0.001, below: false }];
  const gs = groupSeries([a, b]);
  assert.equal(gs.real.length, 2);
  close(gs.real[0].day, -0.01);
  close(gs.real[0].over, 0.01);
  assert.equal(gs.real[0].below, 1);
  assert.equal(gs.real[1].dropped, 1);
  assert.equal(gs.placebo.length, 1);
  close(gs.placebo[0].day, 0.02);
});

test("halves split at floor(n/2)", () => {
  const [x, y] = halves([1, 2, 3, 4, 5]);
  assert.deepEqual(x, [1, 2]);
  assert.deepEqual(y, [3, 4, 5]);
});

test("Newey-West: zero lags is the plain standard error; positive autocorrelation widens it", () => {
  const x = [1, 2, 3, 4];
  // mean 2.5; sum of squares 5; gamma0 = 5/4; se = sqrt(1.25/4)
  close(neweyWestSe(x, 0), Math.sqrt(1.25 / 4));
  // lag 1: (1.5*0.5 + 0.5*-0.5 + -0.5*-1.5)/4 = (0.75 - 0.25 + 0.75)/4 = 0.3125; weight 1 - 1/2 = 0.5
  close(neweyWestSe(x, 1), Math.sqrt((1.25 + 2 * 0.5 * 0.3125) / 4));
  assert.equal(neweyWestSe([1]), null);
  const alt = [1, -1, 1, -1, 1, -1, 1, -1];
  assert.ok(neweyWestSe(alt, 5) < neweyWestSe(alt, 0));
});

// A half of `n` days whose daytime series has mean m and a small fixed wiggle.
const half = (n, m, over = 0) => Array.from({ length: n }, (_, i) => ({ date: String(i).padStart(6, "0"), day: m + (i % 2 ? 0.001 : -0.001), over, n: 1, below: m < 0 ? 1 : 0, dropped: 0 }));

test("the pass rule: close better, open better, no difference, too few, no clear reading", () => {
  const neg = stretch(half(1200, -0.0005, 0.0003));
  const pos = stretch(half(1200, 0.0005));
  const flat = stretch(half(1200, 0));
  assert.ok(neg.dayT < -2);
  assert.equal(closeBetterPasses(neg, neg), true);
  assert.equal(verdictFor(neg, neg), "the close is the better entry");
  assert.equal(verdictFor(pos, pos), "the open is the better entry");
  assert.equal(verdictFor(neg, flat), "no difference");
  assert.equal(verdictFor(neg, pos), "no clear reading");
  // the day falls, but the night falls more: not a pass
  const negNight = stretch(half(1200, -0.0005, -0.001));
  assert.equal(verdictFor(negNight, negNight), "no clear reading");
  assert.equal(verdictFor(stretch(half(999, -0.0005, 0.0003)), neg), "too few to tell");
});

test("stretch reports basis points and the share of closes below opens", () => {
  const s = stretch(half(10, -0.0005, 0.0003));
  close(s.dayBp, -5);
  close(s.overBp, 3);
  assert.equal(s.closeBelowOpenShare, 1);
  assert.equal(s.days, 10);
});

test("the placebo: a series that always passes is VOID, one that never passes is not; the seed fixes the shifts", () => {
  const passing = half(400, -0.0005, 0.0003);
  const p = runPlacebo(passing, mulberry32(1), 50);
  assert.equal(p.passes, 50);
  assert.equal(p.void, true);
  const flat = half(400, 0);
  const q = runPlacebo(flat, mulberry32(1), 50);
  assert.equal(q.passes, 0);
  assert.equal(q.void, false);
  assert.deepEqual(rotate([1, 2, 3, 4], 1), [2, 3, 4, 1]);
  const r1 = mulberry32(7);
  const r2 = mulberry32(7);
  assert.equal(r1(), r2());
});

test("review checks: the open-better placebo count and leave-one-out dependence", () => {
  const up = half(400, 0.0005);
  const p = runPlacebo(up, mulberry32(1), 20);
  assert.equal(p.passes, 0);
  assert.equal(p.openPasses, 20);
  // two flat markets and one that rises a lot: the rise alone carries the group
  const mk = (m) => Array.from({ length: 2400 }, (_, i) => ({ date: String(i).padStart(6, "0"), day: m + (i % 2 ? 0.001 : -0.001), over: 0, below: false }));
  const per = [mk(0), mk(0), mk(0.003)];
  const dep = leaveOneOut(per, ["A", "B", "C"], "the open is the better entry");
  assert.deepEqual(dep.map((d) => d.symbol), ["C"]);
  assert.equal(dep[0].verdictWithout, "no difference");
  assert.deepEqual(leaveOneOut(per, ["A", "B", "C"], "no difference"), []);
});

test("possibly luck: only a lone directional group under 2.7", () => {
  const g = (id, verdict, t1, t2) => ({ id, verdict, first: { dayT: t1 }, second: { dayT: t2 } });
  assert.equal(luckNotes([g("a", "the close is the better entry", -2.5, -3.1), g("b", "no difference", 0, 0)]).get("a"), true);
  assert.equal(luckNotes([g("a", "the close is the better entry", -2.8, -3.1)]).get("a"), undefined);
  assert.equal(luckNotes([g("a", "the close is the better entry", -2.1, -2.1), g("b", "the open is the better entry", 2.1, 2.2)]).size, 0);
});

test("board lists and the fixed group table", () => {
  const src = `const NAMES: Array<[string, string]> = [\n  ["SPY", "S&P 500"], ["AAPL", "Apple"], ["TLT", "Long"], ["GLD", "Gold"], ["IBIT", "Bitcoin ETF"],\n];\nconst FX = [\n  { id: "EURUSD", symbol: "EUR", name: "Euro", yahoo: "EURUSD=X" },\n];\nconst COINS = [\n  { symbol: "BTC-USD", label: "BTC", name: "Bitcoin" },\n];\nconst MORE: Array<[string, string]> = [\n];\nconst MORE2: Array<[string, string]> = [\n  ["BRK-B", "Berkshire"],\n];\nconst FUTURES: Array<[string, string]> = [\n  ["GC=F", "Gold futures"],\n];`;
  const lists = boardLists(src);
  assert.deepEqual(lists.board, ["SPY", "AAPL", "TLT", "GLD", "IBIT", "BRK-B"]);
  const { groups, leftOut } = assignGroups(lists, ["AAPL", "BRK.B", "MSFT"]);
  assert.equal(groups.get("SPY"), "stockFunds");
  assert.equal(groups.get("AAPL"), "stocks");
  assert.equal(groups.get("TLT"), "bondFunds");
  assert.equal(groups.get("GLD"), "commodityFunds");
  assert.equal(groups.get("MSFT"), "stocks");
  assert.equal(groups.get("EURUSD=X"), "currencies");
  assert.equal(groups.get("BTC-USD"), "coins");
  assert.equal(groups.get("GC=F"), "futures");
  assert.equal(groups.has("IBIT"), false);
  assert.deepEqual(leftOut, ["IBIT"]);
  assert.equal([...groups.keys()].filter((s) => s === "BRK-B").length, 1);
});

test("the headline names each reading and never says buy or sell", () => {
  const h = headline({ void: null, groups: [{ label: "Stock funds", verdict: "the close is the better entry", possiblyLuck: true }, { label: "Coins", verdict: "no difference" }] });
  assert.match(h, /close beat buying at the open for stock funds \(possibly luck\)/);
  assert.match(h, /no clear difference for coins/);
  assert.match(headline({ void: "refused" }), /^No result/);
});

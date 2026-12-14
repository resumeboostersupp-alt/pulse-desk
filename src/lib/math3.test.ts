// Math audit round 3 (2026-12-08 night; owner: "We need all of our formulas and math correct and displaying accurately").
// Hand-worked examples for every figure this round fixed or re-derived, each written to fail on the old code:
//   - swing: the live list re-checks a family's close rule on the split-adjusted chart (SITM was listed on a 3-for-1
//     split); ATR, RSI(2), ISO weeks, Newey-West and the worst fall against independent hand arithmetic;
//   - bets: Wilson intervals on cells where every side won or lost; matched-pair gaps priced with the page's own fees;
//     halves that never split one close across two halves;
//   - squeeze-v3 forward: 100 to 299 big movers on the end date read NO EDGE (the register's words), not TOO FEW;
//   - the signals strip: a void test reads "not yet testable", never "no edge";
//   - the edge ledger: no row says "before costs only" about a figure that is already after costs;
//   - the shared number formatter: no signed zero anywhere; hand-rolled signed formatters only shrink.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { atr, isoWeek, rsi2, worstFall, levels, tradeAt, type Bars } from "./swing-rules.ts";
import { candidatesFrom } from "./swing.ts";
import { neweyWest } from "./model-eval.ts";
import { halvesBy, pairAfterFees, recordCells, wilsonGrouped, type GradedMark } from "./bet-value.ts";
import { v3Tally, type V3Day, type V3Outcome } from "./squeeze-v3.ts";
import { signalVerdict } from "./signals/registry.ts";
import { edgeLedger } from "./edge-ledger-results.ts";
import { fmtCompact, fmtPct, fmtPrice, fmtSigned, toneOfText } from "../components/ui/format.ts";
import { pctText, ptsText } from "./tab-extras.ts";
import { pctText as commodityPct } from "./commodity-reads.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

// ---------------------------------------------------------------- swing

const dayList = (n: number) => {
  const out: string[] = [];
  const d = new Date("2026-08-03T00:00:00Z");
  while (out.length < n) {
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
};
const barsOf = (closes: number[]): Bars => {
  const days = dayList(closes.length);
  return { days, open: closes.slice(), high: closes.map((c) => c * 1.02), low: closes.map((c) => c * 0.98), close: closes, volume: closes.map(() => 1e6) };
};
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  do t.setUTCDate(t.getUTCDate() + 1);
  while (t.getUTCDay() === 0 || t.getUTCDay() === 6);
  return t.toISOString().slice(0, 10);
};
const spyFalling2pct = (days: string[]) => new Map(days.map((d, i) => [d, i >= days.length - 6 ? 700 * (1 - (0.02 * (i - (days.length - 6))) / 5) : 700]));

test("swing live list: a family the stored closes flagged must hold on the chart's split-adjusted closes too (SITM case)", () => {
  // The chart after a 3-for-1 split: 154.50 then down to 133.64 over 5 sessions, -13.5% against SPY -2.0%:
  // excess -11.5%, short of the -15% rule, though the unadjusted stored closes (463.50 -> 133.64) showed -71%.
  const closes = [...Array(54).fill(150), 154.5, 150, 145, 140, 137, 133.64];
  const bars = barsOf(closes);
  const args = { symbol: "SITM", name: "SiTime", sector: "Technology", fams: ["M" as const], bars, day: bars.days.at(-1)!, spy: spyFalling2pct(bars.days), earnDate: null, earnRead: true, next: nextDay };
  assert.equal(candidatesFrom(args).rows.length, 0);
  // Positive control: a real 22% fall on the chart is still listed.
  const fell = [...Array(54).fill(150), 154.5, 148, 140, 130, 125, 120.5];
  const b2 = barsOf(fell);
  const got = candidatesFrom({ ...args, bars: b2, day: b2.days.at(-1)!, spy: spyFalling2pct(b2.days) });
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0].fam, "M");
  // Without SPY on those days the close rule for M cannot be read, so the chart check is skipped (not a silent drop).
  const noSpy = candidatesFrom({ ...args, bars: b2, day: b2.days.at(-1)!, spy: new Map() });
  assert.equal(noSpy.rows.length, 1);
});

test("swing: ATR is the simple mean of 14 true ranges, RSI(2) the simple 2-day ratio (hand-worked)", () => {
  // 15 bars: high = close + 1, low = close - 1, closes rising by 0.5: each true range is max(2, |h - pc|, |l - pc|) = 2.
  const c = Array.from({ length: 15 }, (_, i) => 100 + 0.5 * i);
  close(atr({ high: c.map((x) => x + 1), low: c.map((x) => x - 1), close: c }, 14)!, 2);
  // A gap: the last bar's low 6 above the previous close makes its true range |h - pc| = 8.
  const c2 = [...c.slice(0, 14), 113];
  const h2 = c2.map((x) => x + 1);
  const l2 = c2.map((x) => x - 1);
  l2[14] = 112.5; // prev close 106.5: TR = max(1.5, 113 + 1 - 106.5 = 7.5, 6) = 7.5
  close(atr({ high: h2, low: l2, close: c2 }, 14)!, (13 * 2 + 7.5) / 14);
  // RSI(2): one gain of 1 and one loss of 3 -> 100 * 1 / 4 = 25; two down closes in a row -> 0 (the label now says so).
  close(rsi2([10, 11, 8], 2)!, 25);
  assert.equal(rsi2([100, 99.9, 99.8], 2), 0);
});

test("swing: reference levels, a trade's R after the 0.5% round trip, ISO weeks, worst fall", () => {
  const lv = levels(129.86, 13.053);
  close(lv.stop, 129.86 - 26.106, 1e-9); // NVDA on 2026-12-08: 103.754
  close(lv.target, 129.86 + 39.159, 1e-9);
  close(lv.rr, 1.5);
  // Entry 100 (t+1), ATR 2: stop 96, target 106; closes 101, 107 -> target on the second day; R = 7 / 4, net R = (7 - 0.5) / 4.
  const tr = tradeAt(["a", "b", "c", "d", "e"], [99, 100, 101, 107, 90], 0, 2, 3)!;
  assert.equal(tr.reason, "target");
  close(tr.r, 1.75);
  close(tr.netR, 1.625);
  close(tr.net, 0.07 - 0.005);
  assert.equal(isoWeek("2024-12-30"), "2025-W01");
  assert.equal(isoWeek("2021-01-03"), "2020-W53");
  assert.equal(isoWeek("2026-01-01"), "2026-W01");
  // Weekly excess +1%, -3%, +1%, -2%: the running sum peaks at 0.01 and bottoms at -0.03: worst fall -0.04.
  close(worstFall([0.01, -0.03, 0.01, -0.02]), -0.04);
});

test("Newey-West with Bartlett weights against a hand-worked series", () => {
  // x = [1, 2, 3, 4]: mean 2.5, e = [-1.5, -0.5, 0.5, 1.5], sum e^2 = 5, lag-1 sum e_i e_{i-1} = 0.75 + -0.25 + 0.75 = 1.25.
  // Lag 1: S = 5 + 2 * (1 - 1/2) * 1.25 = 6.25; var = S / (n - 1) / n = 6.25 / 3 / 4; se = sqrt(0.5208333).
  const nw = neweyWest([1, 2, 3, 4], 1);
  close(nw.mean!, 2.5);
  close(nw.se!, Math.sqrt(6.25 / 12));
  // Lag 0 is the textbook t: sd = sqrt(5/3), se = sd / 2.
  close(neweyWest([1, 2, 3, 4], 0).se!, Math.sqrt(5 / 3) / 2);
});

// ---------------------------------------------------------------- bets

const mark = (over: Partial<GradedMark>): GradedMark => ({ venue: "kalshi", id: "X", question: "Q", subject: "Sports", day: "2026-11-01", closesAt: "2026-11-02T20:00:00Z", price: 0.05, bid: 0.04, ask: 0.05, feeRate: null, yes: false, ...over });

test("record cells: 30 long shots that all lost are not 'fell short' (Wilson, not a zero-width interval)", () => {
  // 30 Yes sides at a 5¢ ask, all lost: Kalshi fee ceil(0.07 x 100 x 0.05 x 0.95 x 100) = 34¢ per 100 = 0.34¢ a side.
  // 0 wins in 30 at a 5.34% chance happens 19% of the time; Wilson 95% for 0/30 is [0, 11.35%], which covers 5.34%.
  const marks = Array.from({ length: 30 }, (_, i) => mark({ id: `X${i}`, question: `Q${i}`, price: 0.05, bid: 0.04, ask: 0.05 }));
  const cell = recordCells(marks).find((c) => c.venue === "kalshi" && c.subject === "Sports" && c.band === 0)!;
  assert.ok(cell, "the 2-10¢ band cell exists");
  close(cell.paid, 0.0534, 1e-9);
  close(cell.result, -0.0534, 1e-9);
  assert.equal(cell.wonLo, 0);
  close(cell.wonHi, 0.11352, 1e-4);
  assert.notEqual(cell.verdict, "short");
  assert.equal(cell.verdict, "even");
  const w = wilsonGrouped(0, 0, 30);
  close(w.hi, 0.113517, 1e-5);
  // A share with a real spread keeps at least the grouped normal interval.
  const w2 = wilsonGrouped(0.5, Math.sqrt(0.25 / 100), 100);
  close(w2.nEff, 100, 1e-9);
  assert.ok(w2.lo < 0.41 && w2.hi > 0.59);
});

test("matched pairs are priced with the page's own fees (100-contract Kalshi fee, Polymarket ceiling when unknown)", () => {
  // Kalshi ask 0.48 (fee ceil(0.07 x 100 x 0.48 x 0.52 x 100 = 174.72) = 175¢ / 100 = 1.75¢), Polymarket No at
  // 1 - 0.505 = 0.495 with the 5% ceiling fee 0.05 x 0.495 x 0.505 = 1.2499¢: 1 - (0.4975 + 0.50749875) = -0.50¢.
  const g = pairAfterFees({ venue: "kalshi", bid: null, ask: 0.48, feeRate: null }, { venue: "polymarket", bid: 0.505, ask: null, feeRate: null })!;
  // Polymarket rounds its fee to 5 decimals of a dollar per order (100 shares: 1.249875 -> 1.24988), dataaudit9 O1.
  close(g, 1 - (0.48 + 0.0175) - (0.495 + 1.24988 / 100), 1e-12);
  assert.ok(g < 0, "no gap after the page's own fees");
});

test("halves at the median close never split one close across both halves", () => {
  const rows = ["A", "B", "B", "B"].map((k, i) => ({ k, i }));
  const [early, late] = halvesBy(rows, (r) => r.k);
  assert.deepEqual(early.map((r) => r.k), ["A", "B", "B", "B"]);
  assert.deepEqual(late, []);
  const [e2, l2] = halvesBy(["A", "B", "C", "D"].map((k) => ({ k })), (r) => r.k);
  assert.deepEqual([e2.map((r) => r.k), l2.map((r) => r.k)], [["A", "B"], ["C", "D"]]);
});

// ---------------------------------------------------------------- squeeze-v3 forward judgement

test("squeeze-v3 forward: 100 to 299 big movers on the end date read NO EDGE, under 100 TOO FEW TO TELL (register words)", () => {
  const days: Array<{ rec: V3Day; out: V3Outcome }> = [];
  const make = (sessions: number, perDay: number) => {
    days.length = 0;
    for (let d = 0; d < sessions; d++) {
      const scored: Array<[string, number, number]> = [];
      const labels: V3Outcome["labels"] = {};
      for (let k = 0; k < perDay; k++) {
        scored.push([`S${k}`, 0.6, 10]);
        labels[`S${k}`] = [1, 0, (d + k) % 2 === 0 ? 1 : 0];
      }
      days.push({ rec: { day: `2027-01-${String(d + 1).padStart(2, "0")}`, version: "v3", writtenAt: "", fit: "2026-11", base: 0.6, scored, notScored: {} }, out: { gradedAt: "", labels, missing: 0 } });
    }
    return days;
  };
  assert.equal(v3Tally(make(20, 10), "2027-12-31").verdict, "NO EDGE"); // 200 big movers, 20 sessions
  assert.equal(v3Tally(make(10, 5), "2027-12-31").verdict, "TOO FEW TO TELL"); // 50
  assert.equal(v3Tally(make(20, 10), "2027-06-01").verdict, "COLLECTING");
});

// ---------------------------------------------------------------- signals strip and edge ledger

test("a void registered test is 'not yet testable' on the strip, a failed one 'no edge'", () => {
  const sig = { edgeRowId: null, registerIds: ["x"] };
  assert.equal(signalVerdict(sig, { rows: [] }, () => ({ state: "void", word: "void" })).verdict, "not yet testable");
  assert.equal(signalVerdict(sig, { rows: [] }, () => ({ state: "fail", word: "did not pass" })).verdict, "no edge");
});

test("edge ledger: no 'before costs only' verdict on a figure that is already after costs", () => {
  const row = edgeLedger.rows.find((r) => r.id === "commodity-direction-10")!;
  assert.ok(row, "commodity row present");
  assert.match(row.effect.unit, /after the test's 0\.10% cost/);
  assert.equal(row.verdict, "not yet testable");
  for (const r of edgeLedger.rows) if (r.verdict === "edge before costs only") assert.doesNotMatch(r.effect.unit ?? "", /\bafter\b/, `${r.id} says after costs`);
  // Percentage-point differences are named as points, not percent.
  const fund = edgeLedger.rows.find((r) => r.id === "fund-uptrend")!;
  assert.match(fund.outOfSample, /percentage points/);
  // The futures breakout row no longer claims bigger swings when its collapses match its class.
  const fut = edgeLedger.rows.find((r) => /futures/.test(r.id) && /breakout|trend/.test(r.id));
  if (fut) assert.doesNotMatch(fut.baseline, /collapses 1% against 1%: it marks bigger swings/);
});

// ---------------------------------------------------------------- the shared formatter

test("shared formatter: no signed zero, no −0, no 1.0M", () => {
  assert.equal(fmtPrice(-0.00001), "0.0000");
  assert.equal(fmtPrice(-5.5), "−5.5000");
  assert.equal(fmtCompact(-0.4), "0");
  assert.equal(fmtCompact(999_950), "1M");
  assert.equal(fmtCompact(-1500), "−1.5K");
  assert.equal(fmtSigned(-0.004, 2, "R"), "0.00R");
  assert.equal(fmtSigned(-0.04, 0, " pts"), "0 pts");
  assert.equal(fmtPct(-0.00004, 2), "0.00%");
  assert.equal(fmtPct(0.0004, 2), "+0.04%");
});

test("hand-rolled signed formatters (x >= 0 ? '+' : '−') do not grow: new code uses the shared formatter", () => {
  // Each of these writes "−0.00" for a tiny negative. Math audit 3 moved 9 helpers to fmtSigned; 24 remain (inline
  // expressions inside JSX). The cap only goes down.
  const CAP = 24;
  const dir = `${root}src/components/`;
  let n = 0;
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${d}${e.name}/`);
      else if (e.name.endsWith(".tsx") || e.name.endsWith(".ts")) n += (readFileSync(`${d}${e.name}`, "utf8").match(/>= 0 \? "\+" : "[−-]"/g) ?? []).length;
    }
  };
  walk(dir);
  assert.ok(n <= CAP, `${n} hand-rolled signed formatters in src/components (cap ${CAP}); use fmtSigned / fmtPct from components/ui/format`);
  // The audited tabs use the shared one only.
  for (const f of ["swing-tab.tsx", "nfl-injury.tsx", "edge-summary.tsx", "bet-value.tsx"]) assert.doesNotMatch(readFileSync(`${dir}${f}`, "utf8"), />= 0 \? "\+" : "[−-]"/, f);
});

test("swing tab wording matches the math: worst run is over SPY, ATR is a simple mean, trades span four years", () => {
  const src = readFileSync(`${root}src/components/swing-tab.tsx`, "utf8");
  assert.doesNotMatch(src, /five years of history|five-year history/);
  assert.match(src, /average trade return minus SPY's/);
  assert.match(src, /simple mean of the last 14 true ranges/);
  assert.doesNotMatch(src, /label: "R multiple"/);
});

test("colour follows the figure as written, and the tab helpers never write a signed zero", () => {
  assert.equal(toneOfText("+0.01%"), "text-up");
  assert.equal(toneOfText("▼ −1.2%"), "text-down");
  assert.equal(toneOfText("-3"), "text-down");
  assert.equal(toneOfText("0.00%"), "text-muted");
  assert.equal(toneOfText("0.00%", ""), "");
  assert.equal(pctText(0.000004), "0.00%"); // was "+0.00%" (FX: UAE dirham, 2026-12-08)
  assert.equal(pctText(-0.000004), "0.00%"); // was "-0.00%" (Euro futures)
  assert.equal(pctText(-0.0123), "−1.23%");
  assert.equal(ptsText(-0.001), "0.00 pts");
  assert.equal(commodityPct(-0.0002), "0.0%"); // was "−0.0%" (Commodities, gold)
});

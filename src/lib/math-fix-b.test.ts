// Math fix 2026-12-07, area B (bets and sports): each test failed on the code before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clusteredSe, sureRecord, type GradedMark } from "./bets.ts";
import { liveLadderChance, ladderFor, sessionsBetween, sigmaFromHourly } from "./pm-edge.ts";
import { bandRange, calibrationAt, poolAtlas, wilson } from "./bets-board.ts";

/** 30 questions of 10 outcomes each, every "yes" at 8 cents (bid 7, ask 9): the likelier side is "No" at 92. */
function manyOutcomes(): GradedMark[] {
  const out: GradedMark[] = [];
  for (let q = 0; q < 30; q++) {
    // In two of every three questions one listed outcome wins; in the rest the winner was not listed, so every "No" wins.
    const winner = q % 3 === 2 ? -1 : q % 10;
    for (let o = 0; o < 10; o++) out.push({ price: 0.08, bid: 0.07, ask: 0.09, yes: o === winner, question: `Q${q}` });
  }
  return out;
}

test("the sure-to-win record groups its standard error by question: many outcomes of one question are one draw", () => {
  const marks = manyOutcomes();
  const band = sureRecord(marks).find((b) => b.from === 0.9)!;
  assert.equal(band.n, 300);
  assert.equal(band.questions, 30);
  // By hand: a "No" share costs 1 - 0.07 = 0.93 and pays 0.07 when it wins.
  const r = marks.map((m) => (m.yes ? -0.93 : 0.07));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  assert.ok(Math.abs(band.result - mean) < 1e-12);
  const sums = new Map<string, number>();
  marks.forEach((m, i) => sums.set(m.question!, (sums.get(m.question!) ?? 0) + r[i] - mean));
  let ss = 0;
  for (const v of sums.values()) ss += v * v;
  const seGrouped = Math.sqrt((ss / (300 * 300)) * (30 / 29));
  assert.ok(Math.abs(band.t - mean / seGrouped) < 1e-9, `t ${band.t} vs ${mean / seGrouped}`);
  // The old independent-draw figure is a different number (here smaller: within a question one outcome's win is the
  // others' loss, so their results offset; across questions they do not).
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / 299);
  const tIid = mean / (sd / Math.sqrt(300));
  assert.ok(Math.abs(band.t - tIid) > 0.1, `grouped ${band.t} vs independent ${tIid}`);
  // Without a question every bet is its own: the ordinary standard error, exactly as before.
  const lone = sureRecord(marks.map(({ question: _q, ...m }) => m)).find((b) => b.from === 0.9)!;
  assert.equal(lone.questions, 300);
  assert.ok(Math.abs(lone.t - tIid) < 1e-9);
});

test("the grouped standard error with one row per group is the ordinary standard error", () => {
  const xs = [0.3, -0.1, 0.25, -0.4, 0.05, 0.12];
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const d = xs.map((x) => x - m);
  const plain = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / (xs.length - 1) / xs.length);
  assert.ok(Math.abs(clusteredSe(d, xs.map((_, i) => String(i))) - plain) < 1e-12);
  assert.equal(clusteredSe(d, xs.map(() => "one")), 0, "one group cannot give a standard error");
});

test("S&P sessions skip NYSE holidays and count early closes as part sessions (Thanksgiving and Christmas 2026)", () => {
  // Monday 23 November 09:30 New York to Friday 27 November 13:00: Mon, Tue, Wed whole; Thanksgiving shut; Friday closes at 1 p.m.
  const thanks = sessionsBetween(Date.parse("2026-11-23T14:30:00Z"), Date.parse("2026-11-27T18:00:00Z"));
  assert.ok(Math.abs(thanks - (3 + 210 / 390)) < 1e-9, `got ${thanks}`);
  // Wednesday 23 December 16:00 to Monday 28 December 16:00: Christmas Eve to 1 p.m., Christmas shut, the weekend, Monday whole.
  const xmas = sessionsBetween(Date.parse("2026-12-23T21:00:00Z"), Date.parse("2026-12-28T21:00:00Z"));
  assert.ok(Math.abs(xmas - (1 + 210 / 390)) < 1e-9, `got ${xmas}`);
  // Christmas Day alone holds nothing.
  assert.equal(sessionsBetween(Date.parse("2026-12-25T14:00:00Z"), Date.parse("2026-12-25T22:00:00Z")), 0);
  // An ordinary week is still five.
  assert.ok(Math.abs(sessionsBetween(Date.parse("2026-12-07T14:30:00Z"), Date.parse("2026-12-11T21:00:00Z")) - 5) < 1e-9);
});

test("the coin bell curve uses the tested swing: 720 hourly returns, and nothing without them", () => {
  // Alternating +1% / -1% hourly moves: every log return is +-ln(1.01).
  const closes: number[] = [100];
  for (let i = 1; i <= 800; i++) closes.push(i % 2 ? closes[i - 1] * 1.01 : closes[i - 1] / 1.01);
  const s = sigmaFromHourly(closes)!;
  const r = Math.log(1.01);
  // 720 returns, alternating, mean 0: sample sd = r * sqrt(720 / 719).
  assert.ok(Math.abs(s - r * Math.sqrt(720 / 719)) < 1e-12, `got ${s}`);
  assert.equal(sigmaFromHourly(closes.slice(0, 599)), null, "under 600 hours is too few, as in the test");
  const m = ladderFor({ venue: "kalshi", id: "KXBTCD-X", event: "Bitcoin", outcome: "$100,000 or above" })!;
  const now = Date.parse("2026-12-08T15:00:00Z");
  // A daily-close swing alone is not the tested curve, so no line.
  assert.equal(liveLadderChance(m, { spot: 100000, sigmaDay: 0.03, asOf: null }, "2026-12-09T15:00:00Z", now), null);
  // With the hourly swing: 24 hours ahead, at the money, P = Phi(-sigma * sqrt(24) / 2).
  const p = liveLadderChance(m, { spot: 100000, sigmaHour: 0.01, asOf: null }, "2026-12-09T15:00:00Z", now)!;
  const z = -(0.01 * Math.sqrt(24)) / 2;
  assert.ok(Math.abs(p - 0.5 * (1 + erf(z / Math.SQRT2))) < 1e-4, `got ${p}`);
});

test("the Kalshi calibration range uses the question-grouped standard error, not n markets as separate draws", () => {
  const cells = [
    { exchange: "kalshi", horizon: "1d", band: "[10,20)", markets: 1000, cameTrue: 0.12, shown: true, seEvent: 0.0125 },
    { exchange: "kalshi", horizon: "1d", band: "[10,20)", markets: 1000, cameTrue: 0.14, shown: true, seEvent: 0.0135 },
  ];
  const [band] = poolAtlas(cells, "kalshi");
  assert.equal(band.n, 2000);
  assert.ok(Math.abs(band.came - 0.13) < 1e-12);
  const se = Math.sqrt((1000 * 0.0125) ** 2 + (1000 * 0.0135) ** 2) / 2000;
  assert.ok(Math.abs(band.se! - se) < 1e-12);
  const view = calibrationAt(0.15, [band], "atlas")!;
  const plain = wilson(0.13, 2000);
  assert.ok(view.hi - view.lo > (plain.hi - plain.lo) * 1.2, `${view.hi - view.lo} vs ${plain.hi - plain.lo}`);
  const want = wilson(0.13, (0.13 * 0.87) / (se * se));
  assert.ok(Math.abs(view.lo - want.lo) < 1e-12 && Math.abs(view.hi - want.hi) < 1e-12);
  // No grouped figure: Wilson on n, as before.
  assert.deepEqual(bandRange({ from: 0.1, to: 0.2, n: 500, came: 0.2 }), wilson(0.2, 500));
});

/** Abramowitz-Stegun 7.1.26 (error under 1.5e-7). */
function erf(x: number): number {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496735) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

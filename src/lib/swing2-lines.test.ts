// The Swing tab's reference lines: a known ATR on a small fixture, and the lines at exactly 2 and 3 of it
// (model audit 2026-12-12, after the MKTX drawer read "stop 0.4% under, target 0.6% over" on a $165.87 close).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as I from "./indicators.ts";
import * as S from "./swing2.ts";
import { RULES, levels, tradeAt } from "./swing-rules.ts";
import { candidate, closesOnly, mergeBars, recordRows, rankRows } from "./swing2-live.ts";
import { NARROW_ATR_PCT, atrWords, linesOf, narrowCount, narrowNote, narrowSummary, referenceLines, rewardToRiskWords } from "./swing2-lines.ts";

const near = (got: number, want: number, eps = 1e-9, what = "") => assert.ok(Math.abs(got - want) < eps, `${what} expected ${want}, got ${got}`);

function sessions(n: number, start = "2024-01-02"): string[] {
  const out: string[] = [];
  let d = Date.parse(`${start}T00:00:00Z`);
  while (out.length < n) {
    const dow = new Date(d).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(new Date(d).toISOString().slice(0, 10));
    d += 86400_000;
  }
  return out;
}

/**
 * Closes alternate `mid` and `mid + half`; every high is `mid + half + pad` and every low `mid - pad`, so every true
 * range is exactly `half + 2 x pad` (the high-low range; the gaps to the previous close are smaller) and Wilder's
 * ATR(14) is that number on every bar from the 14th.
 */
function band(n: number, mid: number, half: number, pad: number): S.Bars2 {
  const days = sessions(n);
  const close = days.map((_, i) => (i % 2 ? mid + half : mid));
  return { days, close, open: close.map(() => mid), high: close.map(() => mid + half + pad), low: close.map(() => mid - pad), volume: close.map(() => 1_000_000) };
}

/** A hand model, as in swing2.server.test.ts: nothing but "above its 200-day average" counts. */
function model(): S.FrozenModel {
  const one = (names: string[], pick: Record<string, number>): S.Logit => ({ names, mu: names.map(() => 0), sd: names.map(() => 1), beta: [-1.5, ...names.map((nm) => pick[nm] ?? 0)] });
  return {
    trainedThrough: "2026-10-29",
    rows: 1,
    baseline: one([...S.BASELINE], { c_sma200: 5 }),
    baselineIso: null,
    engines: S.ENGINES.map((e) => ({ id: e.id, names: S.featuresOf(e.id), logit: one(S.featuresOf(e.id), e.id === "trend" ? { c_sma200: 5 } : {}), gbt: null, use: "logit" as const })),
    stack: { names: [...S.ENGINES.map((e) => `engine:${e.id}`), ...S.STACK_CONTEXT], mu: [...S.ENGINES.map(() => 0), ...S.STACK_CONTEXT.map(() => 0)], sd: [...S.ENGINES.map(() => 1), ...S.STACK_CONTEXT.map(() => 1)], beta: [0, 1, 0, 0, 0, 0, ...S.STACK_CONTEXT.map(() => 0)] },
    iso: null,
    horizons: S.HORIZON_TARGETS.map((h) => ({ id: h.id, label: h.label, logit: one([...S.HORIZON_FEATURES], {}), iso: null, baseRate: 0.2 })),
    ret: { mu: S.HORIZON_FEATURES.map(() => 0), sd: S.HORIZON_FEATURES.map(() => 1), w: [0.01, ...S.HORIZON_FEATURES.map(() => 0)], q10: -1, q90: 1 },
    har: [0, 0, 0, 1],
  };
}

function rowOf(bars: S.Bars2, symbol = "TEST") {
  const got = candidate({
    model: model(), symbol, name: symbol, sector: "Technology", bars,
    ext: { spy: new Map(bars.days.map((d) => [d, 400])), sector: null, market: () => null, earnings: [] },
    baseP: 0.2, xs: null, earnDate: null, earnRead: false, barsTo: bars.days[bars.days.length - 1],
  });
  assert.ok(got.row, `the fixture qualifies (${got.why})`);
  return got.row;
}

test("a pinned ATR: every true range is $2, so ATR(14, Wilder) is $2 and the lines sit $4 under and $6 over the close", () => {
  const bars = band(260, 100, 1, 0.5);
  const t = bars.close.length - 1;
  const tr = I.trueRange(bars.high, bars.low, bars.close);
  for (let i = 0; i <= t; i++) near(tr[i] as number, 2, 1e-12, `true range ${i}`);
  const p = S.prepare(bars);
  near(p.atr[t] as number, 2, 1e-12, "ATR");
  const q = S.qualifies2(p, t);
  assert.equal(q.ok, true);
  near(q.atr!, 2, 1e-12, "the universe rule's ATR");

  const row = rowOf(bars);
  near(row.atr, 2, 1e-12, "the row's ATR is in dollars a share");
  near((row.close - row.stop) / row.atr, RULES.stopAtr, 1e-12, "stop distance in ATRs");
  near((row.target - row.close) / row.atr, RULES.targetAtr, 1e-12, "target distance in ATRs");
  near(row.close - row.stop, 4, 1e-12, "stop distance in dollars");
  near(row.target - row.close, 6, 1e-12, "target distance in dollars");

  // The page's lines are the row's own, and the registered trade's (swing-rules.ts levels).
  const l = linesOf(row)!;
  near(l.stop, row.stop, 1e-12, "stop");
  near(l.target, row.target, 1e-12, "target");
  assert.deepEqual({ stop: l.stop, target: l.target, rr: l.rr }, levels(row.close, row.atr));
  near(l.atrPct, 2 / row.close, 1e-12, "ATR as a share of the price");
  near(l.stopPct, 4 / row.close, 1e-12);
  near(l.targetPct, 6 / row.close, 1e-12);
  assert.equal(l.narrow, false, "an ATR near 2% of the price is an ordinary stock");
});

test("the ATR written to the forward record is the one the lines used (dollars, to six places)", () => {
  const row = rowOf(band(260, 100, 1, 0.5));
  const rec = recordRows(rankRows([row]));
  assert.equal(rec[0][3], row.close);
  near(rec[0][4], row.atr, 1e-6, "record ATR");
  // The grader's trade from that record: entry at the next close, lines 2 and 3 of the recorded ATR from the entry.
  const days = ["d0", ...Array.from({ length: 21 }, (_, i) => `d${i + 1}`)];
  const closes = [row.close, 100, ...Array.from({ length: 20 }, () => 100 + 3 * rec[0][4])];
  const tr = tradeAt(days, closes, 0, rec[0][4], 20)!;
  assert.equal(tr.reason, "target");
  near(tr.exit - tr.entry, 3 * rec[0][4], 1e-9, "the trade's target is 3 recorded ATRs over its entry");
});

test("stored closes with no highs or lows before the chart do not shrink the ATR: it is taken from the chart's bars only", () => {
  const full = band(260, 100, 1, 0.5);
  const from = 260 - 126;
  const chart = { days: full.days.slice(from), open: full.open.slice(from) as number[], high: full.high.slice(from) as number[], low: full.low.slice(from) as number[], close: full.close.slice(from), volume: full.volume.slice(from) as number[] };
  const merged = mergeBars({ d: full.days, c: full.close }, chart);
  assert.equal(merged.high[from - 1], null, "no high is invented for a day the chart does not cover");
  const p = S.prepare(merged);
  near(p.atr[259] as number, 2, 1e-12, "ATR over the chart's bars");
  // Closes alone carry no range at all: the stock has no ATR and does not qualify, rather than getting a small one.
  const only = S.prepare(closesOnly({ d: full.days, c: full.close }));
  assert.equal(only.atr[259], null);
  assert.equal(S.qualifies2(only, 259).why, "under $20M a day");
});

test("a stock pinned near a deal price: the ATR is truly small, the lines are still 2 and 3 of it, and the page says so", () => {
  // MKTX's last 14 sessions to 2026-12-11 looked like this: a 20-to-30-cent daily range on a $165 stock.
  const bars = band(260, 165.6, 0.1, 0.1);
  const row = rowOf(bars, "PIN");
  near(row.atr, 0.3, 1e-9, "ATR");
  near((row.close - row.stop) / row.atr, 2, 1e-9);
  near((row.target - row.close) / row.atr, 3, 1e-9);
  const l = linesOf(row)!;
  assert.ok(l.atrPct < 0.002, "ATR under 0.2% of the price");
  assert.equal(l.narrow, true);
  // After the 0.5% round trip the target keeps about +0.04% and the stop loses about -0.86%.
  near(l.netAtTarget, (3 * 0.3) / row.close - 0.005, 1e-12);
  near(l.netAtStop, -(2 * 0.3) / row.close - 0.005, 1e-12);
  assert.ok(l.rrNet < 0.1);
  const note = narrowNote(l, true)!;
  assert.match(note, /very narrow range/);
  assert.match(note, /\$0\.300 \(0\.18% of the price\)/);
  assert.match(note, /0\.5% round trip/);
  assert.match(note, /about \+0\.04%, ending on the stop line about −0\.86%/);
  assert.match(note, /a quiet stock/);
  assert.doesNotMatch(narrowNote(l, false)!, /a quiet stock/);
  assert.doesNotMatch(note, /\bbuy\b|\bsell\b|should (buy|sell|hold)/i, "a description, never advice");
  assert.match(rewardToRiskWords(l), /^1\.5 to 1 before costs; 0\.1 to 1 after the 0\.5% round trip$/);
  assert.match(rewardToRiskWords(referenceLines(100, 0.17)!), /; under 0\.1 to 1 after/);
  assert.equal(atrWords(l), "$0.300 a share (0.18% of the price)");
});

test("the narrow-range rule comes from the registered trade: ATR under 1% of the price is where reward after costs falls under risk after costs", () => {
  near(NARROW_ATR_PCT, 0.01, 1e-15);
  const at = referenceLines(100, 1)!;
  near(at.netAtTarget, 0.025, 1e-12);
  near(at.netAtStop, -0.025, 1e-12);
  near(at.rrNet, 1, 1e-12);
  assert.equal(at.narrow, false, "exactly at the line is not narrow");
  assert.equal(referenceLines(100, 0.99)!.narrow, true);
  assert.equal(referenceLines(100, 3)!.narrow, false);
  assert.match(rewardToRiskWords(referenceLines(100, 3)!), /^1\.5 to 1 before costs; 1\.3 to 1 after the 0\.5% round trip$/);
  // The target can be smaller than the cost itself.
  const tiny = referenceLines(100, 0.1)!;
  assert.ok(tiny.netAtTarget < 0);
  assert.match(rewardToRiskWords(tiny), /nothing left after/);
  for (const bad of [[0, 1], [100, 0], [100, -1], [NaN, 1], [100, Infinity]] as const) assert.equal(referenceLines(bad[0], bad[1]), null);
});

test("the line above the table counts and names the narrow rows, and is absent when there are none", () => {
  const rows = [{ s: "MKTX", close: 165.87, atr: 0.327 }, { s: "PNR", close: 68.68, atr: 1.932 }, { s: "CCC", close: 7.71, atr: 0.044 }];
  assert.equal(narrowCount(rows), 2);
  const s = narrowSummary(rows, "the top 20")!;
  assert.match(s, /^2 of the top 20 trade in a very narrow range \(ATR under 1% of the price\): MKTX, CCC\./);
  assert.equal(narrowSummary([rows[1]], "the top 20"), null);
  assert.match(narrowSummary([rows[0]], "the top 20")!, /^1 of the top 20 trades /);
});

test("the live figure that prompted this: MKTX at the close of 2026-12-11", () => {
  // Read from the site's stored list on 2026-12-12: close 165.87, ATR 0.3275, stop 165.215, target 166.852.
  const l = referenceLines(165.8699951171875, 0.32746514942212496)!;
  near(l.stop, 165.21506481834325, 1e-9);
  near(l.target, 166.85239056545387, 1e-9);
  assert.equal((l.stopPct * 100).toFixed(1), "0.4");
  assert.equal((l.targetPct * 100).toFixed(1), "0.6");
  assert.equal(l.narrow, true);
  assert.equal((l.netAtTarget * 100).toFixed(2), "0.09");
  assert.equal((l.netAtStop * 100).toFixed(2), "-0.89");
});

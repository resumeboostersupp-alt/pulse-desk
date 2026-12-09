// Swing round 2's definitions (src/lib/swing2.ts) against hand-worked cases: features, family rules, the checklist,
// the logistic fit (the same answer as model-eval's logisticModel), scoring with reasons, labels and the live window.
import { test } from "node:test";
import assert from "node:assert/strict";
import { logisticModel, type EvalRow } from "./model-eval.ts";
import { mulberry32 } from "./harness.ts";
import * as S from "./swing2.ts";

const near = (got: number, want: number, eps = 1e-9, what = "") => assert.ok(Math.abs(got - want) < eps, `${what} expected ${want}, got ${got}`);

/** Sessions from a Monday on, skipping weekends (no holidays needed for these fixtures). */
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

/** A steady climb: close 100 + i, open = previous close, high = close + 1, low = close - 2, volume 1,000,000. */
function climb(n: number): S.Bars2 {
  const days = sessions(n);
  const close = days.map((_, i) => 100 + i);
  return { days, close, open: close.map((c) => c - 1), high: close.map((c) => c + 1), low: close.map((c) => c - 2), volume: close.map(() => 1_000_000) };
}
const flatSpy = (days: string[]) => new Map(days.map((d) => [d, 400]));
const extOf = (days: string[], over: Partial<S.Ext> = {}): S.Ext => ({ spy: flatSpy(days), sector: null, market: () => null, earnings: [], ...over });
const get = (f: Float64Array, id: string) => f[S.FI[id]];

test("the feature list: 58 readings, every engine and list names real features", () => {
  assert.equal(S.NF, 58);
  assert.equal(new Set(S.FEATURES.map((f) => f.id)).size, 58);
  for (const e of S.ENGINES) assert.ok(S.featuresOf(e.id).length >= 8, e.id);
  for (const nm of [...S.BASELINE, ...S.STACK_CONTEXT, ...S.HORIZON_FEATURES]) assert.ok(nm in S.FI, nm);
  // The baseline is close-only: it must be readable before any chart is read.
  for (const nm of S.BASELINE) assert.equal(S.FEATURES[S.FI[nm]].src, "C", nm);
});

test("features on a steady climb, by hand", () => {
  const b = climb(300);
  const p = S.prepare(b);
  const t = 299;
  const f = S.featuresAt(p, t, extOf(b.days));
  const c = 399;
  // SMA(20) of 380..399 = 389.5; SMA(50) = 374.5; SMA(200) = 299.5.
  near(get(f, "c_sma20"), c / 389.5 - 1);
  near(get(f, "sma20_50"), 389.5 / 374.5 - 1);
  near(get(f, "c_sma200"), c / 299.5 - 1);
  near(get(f, "sma50_200"), 374.5 / 299.5 - 1);
  // 20 sessions ago the close was 379; SPY is flat, so the 63-session excess is the stock's own return from 336.
  near(get(f, "roc20"), c / 379 - 1);
  near(get(f, "rs63"), c / 336 - 1);
  near(get(f, "rs126"), c / 273 - 1);
  near(get(f, "ret5_x"), c / 394 - 1);
  // A new closing high every day; only gains, so RSI is 100; higher highs and lows.
  near(get(f, "hi250"), 0);
  near(get(f, "rsi14"), 1);
  assert.equal(get(f, "hh_hl"), 1);
  // True range is 3 every bar (high - low), so ATR(14) = 3; the high of the 20 bars before is 399, so don20 = 0.
  near(get(f, "atr_pct"), 3 / c);
  near(get(f, "atr_ratio"), 0);
  near(get(f, "don20"), 0);
  // 55-bar range: low 343 (345 - 2), high 400: (399 - 343) / 57. 60-bar range for the Fibonacci depth: low 338, high 400.
  near(get(f, "don55_pos"), (399 - 343) / 57);
  near(get(f, "fib_depth"), (400 - 399) / (400 - 338));
  // Flat volume: ratios are 1 and trends 0; every day is an up day, so no selling volume.
  near(get(f, "vol_ratio"), 1);
  near(get(f, "vol_trend"), 0);
  near(get(f, "dn_vol"), 0);
  // Money-flow multiplier ((c - l) - (h - c)) / (h - l) = (2 - 1) / 3 on every bar, so CMF = 1/3 and the 50-bar A/D slope too.
  near(get(f, "cmf20"), 1 / 3);
  near(get(f, "ad_slope"), 1 / 3);
  // OBV adds the volume every day: 20 x volume over 20 x volume.
  near(get(f, "obv_slope"), 1);
  near(get(f, "gap"), 398 / 398 - 1);
  near(get(f, "ln_dv"), Math.log((380 + 399) / 2 * 1e6), 1e-9);
  // Nothing outside the bars was supplied.
  assert.ok(Number.isNaN(get(f, "sec_rs63")) && Number.isNaN(get(f, "sv_ratio")) && Number.isNaN(get(f, "dtc")) && Number.isNaN(get(f, "vix_ln")));
  assert.equal(get(f, "earn_next"), 0);
  near(get(f, "earn_since"), 1);
});

test("earnings, short interest, short volume and market readings come from what the caller knows on the day", () => {
  const b = climb(300);
  const p = S.prepare(b);
  const t = 299;
  const day = b.days[t];
  const d = 290; // the report's bar
  // The report bar and the one after trade 3x the usual volume.
  b.volume[d] = 3_000_000;
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 10 * 86400_000).toISOString().slice(0, 10);
  const far = new Date(Date.parse(`${day}T00:00:00Z`) + 15 * 86400_000).toISOString().slice(0, 10);
  const sv = b.days.map(() => 400_000);
  const svT = b.days.map(() => 1_000_000);
  for (let k = t - 5; k <= t - 1; k++) sv[k] = 600_000;
  const ext = extOf(b.days, {
    earnings: [b.days[d], next],
    svShort: sv,
    svTotal: svT,
    si: (x) => (x >= day ? { dtc: Math.E - 1, chg: 0.1 } : null),
    market: (x) => (x === day ? { spy200: 0.04, spy20: 0.01, vixLn: Math.log(18), vix5: -0.05, credit20: 0.002, rates20: -0.1, breadth50: 0.55 } : null),
  });
  const f = S.featuresAt(S.prepare(b), t, ext);
  assert.equal(get(f, "earn_next"), 1);
  near(get(f, "earn_since"), 9 / 63);
  // Close after the report (391 at bar 291) over the close before it (389 at bar 289).
  near(get(f, "earn_react"), 391 / 389 - 1);
  near(get(f, "earn_vol"), 3);
  near(get(f, "sv_ratio"), 0.6);
  near(get(f, "sv_chg"), 0.2);
  near(get(f, "dtc"), 1);
  near(get(f, "si_chg"), 0.1);
  near(get(f, "vix_ln"), Math.log(18));
  near(get(f, "breadth50"), 0.55);
  // A report 15 days out is not "within 14 days"; a report more than 20 sessions back has no reaction reading.
  assert.equal(get(S.featuresAt(p, t, extOf(b.days, { earnings: [far] })), "earn_next"), 0);
  near(get(S.featuresAt(p, t, extOf(b.days, { earnings: [b.days[250]] })), "earn_react"), 0);
  // The short-volume share never reads the day's own file.
  sv[t] = 1_000_000;
  near(get(S.featuresAt(p, t, ext), "sv_ratio"), 0.6);
  // Live, past report dates are not stored: the three readings stay missing instead of saying "no recent report".
  const live = S.featuresAt(p, t, extOf(b.days, { earnings: [next], earningsPastUnknown: true }));
  assert.equal(get(live, "earn_next"), 1);
  assert.ok(Number.isNaN(get(live, "earn_since")) && Number.isNaN(get(live, "earn_react")) && Number.isNaN(get(live, "earn_vol")));
});

test("reversal bar, ceiling touches and narrowing ranges", () => {
  const b = climb(120);
  const t = 119;
  // Yesterday closed down, today closes up in the top of its range above its open.
  b.close[t - 1] = b.close[t - 2] - 3;
  b.open[t] = b.close[t - 1];
  b.low[t] = b.close[t - 1] - 1;
  b.high[t] = b.close[t] + 0.5;
  assert.equal(S.reversalBar(b, t), true);
  b.open[t] = b.close[t] + 0.2; // a down bar (close under its open) is not one
  assert.equal(S.reversalBar(b, t), false);
  // Ceiling: highs of 150 at three separate places in t-50..t-4, everything else lower.
  const c = climb(120);
  for (let k = 0; k < 120; k++) {
    c.high[k] = 140;
    c.low[k] = 130;
    c.close[k] = 135;
  }
  for (const k of [75, 76, 90, 110]) c.high[k] = 150; // 75-76 is one run
  assert.equal(S.touches(c, t), 3);
  c.high[118] = 150; // inside the last 3 bars: sets the ceiling but is not counted as a touch
  assert.equal(S.touches(c, t), 3);
  // Narrowing ranges: 10-bar ranges of 4, 6, 8, 10 (newest first) give 3.
  const n = climb(120);
  for (let k = 0; k < 120; k++) {
    const block = Math.floor((t - k) / 10);
    const half = block === 0 ? 2 : block === 1 ? 3 : block === 2 ? 4 : 5;
    n.close[k] = 100;
    n.high[k] = 100 + half;
    n.low[k] = 100 - half;
  }
  assert.equal(get(S.featuresAt(S.prepare(n), t, extOf(n.days)), "nr_seq"), 3);
});

test("turn of the month: the last session and the first three", () => {
  const days = sessions(60, "2024-01-02");
  const flag = (d: string) => S.turnOfMonth(days, days.indexOf(d));
  assert.equal(flag("2024-01-31"), 1); // last session of January
  assert.equal(flag("2024-02-01"), 1);
  assert.equal(flag("2024-02-05"), 1); // third session of February
  assert.equal(flag("2024-02-06"), 0);
  assert.equal(flag("2024-01-30"), 0);
});

test("the universe rule: price, dollar volume, history and ATR", () => {
  const b = climb(300);
  const p = S.prepare(b);
  // 399 x 1,000,000 shares is about $390M a day.
  assert.equal(S.qualifies2(p, 299).ok, true);
  assert.equal(S.qualifies2(p, 200).why, "too little history");
  const thin = climb(300);
  thin.volume = thin.volume.map(() => 10_000);
  assert.equal(S.qualifies2(S.prepare(thin), 299).why, "under $20M a day");
  const cheap = climb(300);
  cheap.close = cheap.close.map((c) => c / 100);
  cheap.high = cheap.high.map((c) => (c as number) / 100);
  cheap.low = cheap.low.map((c) => (c as number) / 100);
  assert.equal(S.qualifies2(S.prepare(cheap), 299).why, "under $5");
});

test("family rules read the features: quiet accumulation and the owner's combination", () => {
  const b = climb(300);
  const p = S.prepare(b);
  const t = 299;
  const base = S.featuresAt(p, t, extOf(b.days));
  const withF = (over: Record<string, number>) => {
    const f = Float64Array.from(base);
    for (const [k, v] of Object.entries(over)) f[S.FI[k]] = v;
    return f;
  };
  // F6: money flowing in on every count and a flat month.
  const acc = { cmf20: 0.1, obv_slope: 0.2, ad_slope: 0.05, updown_vol: 0.3, roc20: 0.02 };
  assert.equal(S.fires("F6", p, t, withF(acc), null, null), true);
  assert.equal(S.fires("F6", p, t, withF({ ...acc, roc20: 0.08 }), null, null), false);
  assert.equal(S.fires("F6", p, t, withF({ ...acc, cmf20: -0.01 }), null, null), false);
  assert.equal(S.fires("F6", p, t, withF({ ...acc, cmf20: Number.NaN }), null, null), false);
  // The combination needs every part, including a report within 14 days (the climb is above its 50-day average).
  const flag = { bbw_pct: 0.1, atr_ratio: -0.1, cmf20: 0.1, obv_slope: 0.2, rs63: 0.05, earn_next: 1 };
  assert.equal(S.fires("FLAG", p, t, withF(flag), null, null), true);
  assert.equal(S.fires("FLAG", p, t, withF({ ...flag, earn_next: 0 }), null, null), false);
  assert.equal(S.fires("FLAG", p, t, withF({ ...flag, bbw_pct: 0.5 }), null, null), false);
  // F5 needs the cross-section a caller supplies.
  const rot = { sec_rs63: 0.03 };
  assert.equal(S.fires("F5", p, t, withF(rot), null, { sectorRank: 2, stockPct: 0.95 }), true);
  assert.equal(S.fires("F5", p, t, withF(rot), null, { sectorRank: 4, stockPct: 0.95 }), false);
  assert.equal(S.fires("F5", p, t, withF(rot), null, null), false);
  // The confirmation chip is not a family.
  assert.equal(S.confirmation(withF({ down_day_hold: 0.01, updown_vol: 0.2 })), true);
  assert.equal(S.confirmation(withF({ down_day_hold: -0.01, updown_vol: 0.2 })), false);
});

test("the checklist: fixed 5-point items, 95 at most, derivatives not scored", () => {
  const f = new Float64Array(S.NF).fill(Number.NaN);
  assert.equal(S.checklist(f).score, 0);
  const all: Record<string, number> = { c_sma20: 0.01, sma20_50: 0.01, sma50_200: 0.01, c_sma200: 0.1, rsi14: 0.6, macd_hist: 0.001, roc20: 0.03, cmf20: 0.1, obv_slope: 0.1, updown_vol: 0.2, bbw_pct: 0.1, don20: -0.5, atr_ratio: -0.1, rs63: 0.05, stk_sec63: 0.02, sec_rs63: 0.01, earn_next: 1, earn_react: 0.04, spy_200: 0.03, vix_ln: Math.log(15) };
  for (const [k, v] of Object.entries(all)) f[S.FI[k]] = v;
  const full = S.checklist(f);
  assert.equal(full.score, 95);
  assert.deepEqual(full.parts.map((p) => [p.id, p.max, p.got]), [["trend", 20, 20], ["momentum", 15, 15], ["volume", 15, 15], ["breakout", 15, 15], ["rs", 10, 10], ["catalyst", 10, 10], ["market", 10, 10], ["derivatives", 5, 0]]);
  assert.equal(full.parts.reduce((s, p) => s + p.max, 0), 100);
  f[S.FI.rsi14] = 0.75; // overbought loses the RSI item
  assert.equal(S.checklist(f).score, 90);
  assert.equal(S.checklistBand(90), "80 or more");
  assert.equal(S.checklistBand(70), "65 to 79");
  assert.equal(S.checklistBand(64), "under 65");
});

test("fitLogit gives the same model as model-eval's logisticModel", () => {
  const rnd = mulberry32(7);
  const n = 400;
  const k = 3;
  const X = new Float64Array(n * k);
  const y = new Float64Array(n);
  const rows: EvalRow[] = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * 2 - 1, b = rnd() * 2 - 1, c = rnd() * 2 - 1;
    X.set([a, b, i % 17 === 0 ? Number.NaN : c], i * k);
    y[i] = rnd() < 1 / (1 + Math.exp(-(0.8 * a - 0.5 * b))) ? 1 : 0;
    rows.push({ day: "2024-01-02", symbol: `S${i}`, exitDay: "2024-01-03", features: { a, b, c: i % 17 === 0 ? null : c }, y: y[i] as 0 | 1 });
  }
  const idx = Array.from({ length: n }, (_, i) => i);
  const mine = S.fitLogit(["a", "b", "c"], X, k, y, idx, { clip: 1e9 })!;
  const theirs = logisticModel(["a", "b", "c"], { l2: 1 }).fit(rows, idx)! as unknown as ((r: EvalRow, i: number) => number) & { beta: number[] };
  for (let j = 0; j <= k; j++) near(mine.beta[j], theirs.beta[j], 1e-6, `beta ${j}`);
  for (const i of [0, 17, 123]) near(S.logitP(mine, X, i * k), theirs(rows[i], i), 1e-7);
  // A missing value enters as the training mean (no contribution).
  near(S.logitScore(mine, [mine.mu[0], mine.mu[1], Number.NaN]), mine.beta[0], 1e-9);
});

test("score: the ensemble's chance, each engine's chance and reasons in plain words", () => {
  const one = (names: string[], beta: number[]): S.Logit => ({ names, mu: names.map(() => 0), sd: names.map(() => 1), beta });
  const model: S.FrozenModel = {
    trainedThrough: "2026-10-29",
    rows: 1,
    baseline: one([...S.BASELINE], [0, ...S.BASELINE.map(() => 0)]),
    baselineIso: null,
    engines: S.ENGINES.map((e) => {
      const names = S.featuresOf(e.id);
      // Trend leans on c_sma200 (+), reversal on rsi2 (-); the rest carry no weight.
      const beta = [0, ...names.map((nm) => (nm === "c_sma200" ? 1 : nm === "rsi2" ? -1 : 0))];
      return { id: e.id, names, logit: one(names, beta), gbt: null, use: "logit" as const };
    }),
    stack: one([...S.ENGINES.map((e) => `engine:${e.id}`), ...S.STACK_CONTEXT], [0, 1, 0, 1, 0, 0, ...S.STACK_CONTEXT.map((nm) => (nm === "vix_ln" ? -0.5 : nm === "atr_pct" ? -0.25 : 0))]),
    iso: { knots: [0.5, 1], values: [0.2, 0.4] },
    horizons: [],
    ret: null,
    har: null,
  };
  const f = new Float64Array(S.NF).fill(Number.NaN);
  f[S.FI.c_sma200] = 2; // trend log-odds 2
  f[S.FI.rsi2] = -1; // reversal log-odds 1
  f[S.FI.vix_ln] = 1; // market context -0.5
  f[S.FI.atr_pct] = 2; // the stock's own context -0.5
  const s = S.score(model, f);
  near(s.raw, 1 / (1 + Math.exp(-(2 + 1 - 0.5 - 0.5))));
  near(s.p, 0.4); // the isotonic step above 0.5
  near(s.engines[0].p, 1 / (1 + Math.exp(-2)));
  near(s.engines[2].p, 1 / (1 + Math.exp(-1)));
  near(s.engines[1].p, 0.5);
  assert.deepEqual(s.reasons, ["above its 200-day average", "a sharp 2-day dip"]);
  // The VIX moves every stock's chance alike that day, so it is never named as one stock's reason; its own swing size is.
  assert.deepEqual(s.against, ["a volatile stock"]);
  assert.equal(S.isoApply(model.iso, 0.3), 0.2);
  assert.equal(S.isoApply(null, 0.3), 0.3);
});

test("labels: horizons from the entry close and the reference-line trade", () => {
  // Decision at t = 0; entry at close(1) = 100.
  const close = [99, 100, 101, 99, 104, 100, 96, 100, 100, 100, 100, 111, 100, 100, 100, 100, 100, 100, 100, 100, 100, 102];
  const h = S.horizonLabels(close, 0)!;
  assert.deepEqual(h.y, { up1: 1, up3: 1, up5: 0, up10: 1, up20: 1, hit3: 1, hit5: 1, hit10: 1, dd3: 1, dd5: 0, dd10: 0 });
  // up5 reads close(6) = 96; up10 reads close(11) = 111, which is also the first close 5% and 10% above the entry;
  // the low of 96 is 4% under it, so dd3 but not dd5. The first close at 103 or more is 104, three sessions in.
  assert.equal(h.toTarget.hit3, 3);
  assert.equal(h.toTarget.hit5, 10);
  assert.equal(h.toTarget.hit10, 10);
  near(h.r20, 0.02);
  assert.equal(S.horizonLabels(close.slice(0, 21), 0), null);
  // The trade: ATR 2 -> stop 96, target 106: the close of 96 at session 6 ends it at the stop.
  const days = sessions(close.length);
  const tr = S.trade2(days, close, 0, 2)!;
  assert.equal(tr.reason, "stop");
  assert.equal(tr.exitDay, days[6]);
  near(tr.net, 96 / 100 - 1 - 0.005);
  // ln RV: the mean squared log return of the last n sessions.
  near(S.lnRv([100, 110], 1, 1)!, Math.log(Math.log(1.1) ** 2 + 1e-10));
});

test("the live window (290 closes, 126 bars of open/high/low/volume) reads the same features as the full history", () => {
  const rnd = mulberry32(42);
  const n = 700;
  const days = sessions(n, "2022-01-03");
  const close: number[] = [];
  const open: number[] = [], high: number[] = [], low: number[] = [], volume: number[] = [];
  let c = 50;
  for (let i = 0; i < n; i++) {
    const o = c * (1 + (rnd() - 0.5) * 0.01);
    c = c * (1 + (rnd() - 0.48) * 0.04);
    open.push(o);
    close.push(c);
    high.push(Math.max(o, c) * (1 + rnd() * 0.01));
    low.push(Math.min(o, c) * (1 - rnd() * 0.01));
    volume.push(1e6 * (0.5 + rnd()));
  }
  const spy = new Map(days.map((d, i) => [d, 400 + i * 0.1]));
  const ext: S.Ext = { spy, sector: null, market: () => null, earnings: [] };
  const t = n - 1;
  const full = S.featuresAt(S.prepare({ days, open, high, low, close, volume }), t, ext);
  const cut = <T,>(a: T[]) => a.slice(n - 290);
  const blank = (a: number[]) => cut(a).map((x, i) => (i < 290 - 126 ? null : x));
  const live = S.featuresAt(S.prepare({ days: cut(days), close: cut(close), open: blank(open), high: blank(high), low: blank(low), volume: blank(volume) }), 289, ext);
  for (const [j, spec] of S.FEATURES.entries()) {
    if (Number.isNaN(full[j]) && Number.isNaN(live[j])) continue;
    assert.ok(Math.abs(full[j] - live[j]) <= 0.01 * Math.max(Math.abs(full[j]), 0.05), `${spec.id}: ${full[j]} vs ${live[j]}`);
  }
});

test("sector funds and the market context", () => {
  assert.equal(S.sectorFund("Technology"), "XLK");
  assert.equal(S.sectorFund("Finance"), "XLF");
  assert.equal(S.sectorFund("Miscellaneous"), null);
  assert.equal(S.sectorFund(undefined), null);
  const days = sessions(230);
  const spy = days.map((d, i) => [d, 100 + i] as const);
  const m = (f: (i: number) => number) => new Map(days.map((d, i) => [d, f(i)]));
  const out = S.marketDays({ spy, vix: m(() => 20), hyg: m((i) => 80 + i * 0.1), ief: m(() => 90), tnx: m((i) => 4 + i * 0.01), breadth: new Map([[days[229], 0.6]]) });
  const last = out.get(days[229])!;
  // SPY 329 over the mean of 130..329 = 229.5.
  near(last.spy200!, 329 / 229.5 - 1);
  near(last.spy20!, 329 / 309 - 1);
  near(last.vixLn!, Math.log(20));
  near(last.vix5!, 0);
  near(last.credit20!, 102.9 / 100.9 - 1, 1e-9);
  near(last.rates20!, 0.2, 1e-9);
  assert.equal(last.breadth50, 0.6);
  assert.equal(out.get(days[100])!.spy200, null);
});

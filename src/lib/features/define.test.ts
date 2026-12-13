import assert from "node:assert/strict";
import { test } from "node:test";
import { F1, featuresAt, rsiSimple, rsiWilder, atrSimple, atrWilder, rv, bbWidth20, type Bar } from "./define.ts";
import * as ind from "../indicators.ts";
import { rvol as breakoutRvol } from "../breakout-rules.ts";
import { atr as swingAtr, rsi2 as swingRsi2, bandWidth as swingBand, dollarVolume as swingDollar } from "../swing-rules.ts";

// A reproducible series: a seeded walk with highs, lows, opens and volumes (no flat days).
function bars(n: number, seed = 7): Bar[] {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out: Bar[] = [];
  let c = 50;
  for (let i = 0; i < n; i++) {
    const open = c * (1 + (rnd() - 0.5) * 0.02);
    c = Math.max(1, c * (1 + (rnd() - 0.5) * 0.06));
    const high = Math.max(open, c) * (1 + rnd() * 0.02);
    const low = Math.min(open, c) * (1 - rnd() * 0.02);
    const d = new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day: d, open, high, low, close: c, volume: Math.round(1e5 + rnd() * 1e6) });
  }
  return out;
}
const B = bars(400);
const C = B.map((b) => b.close);
const near = (a: number | null, b: number | null | undefined, what: string) => {
  assert.ok(a != null && b != null, `${what}: ${a} vs ${b}`);
  assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
};

test("every published name is computed, and a short series gives null, never zero", () => {
  const all = featuresAt(B, 399);
  assert.deepEqual(Object.keys(all).sort(), [...F1].sort());
  for (const f of F1) assert.ok(all[f].value != null, f);
  const short = featuresAt(B.slice(0, 10), 9);
  assert.equal(short.ret_20.value, null);
  assert.equal(short.sma_200.value, null);
  assert.equal(short.atr_14_wilder.value, null);
  assert.equal(short.sessions_stored.value, 10);
});

test("parity: Wilder RSI and ATR, realised vol, Bollinger width against indicators.ts", () => {
  const r = ind.rsi(C, 14);
  const a = ind.atr(B.map((b) => b.high!), B.map((b) => b.low!), C, 14);
  const v = ind.realisedVol(C, 20);
  const w = ind.bollinger(C, 20, 2).width;
  for (const t of [30, 120, 399]) {
    near(rsiWilder(C, t, 14).value, r[t], `rsi14 @${t}`);
    near(rv(C, t, 20).value, v[t], `rv20 @${t}`);
    near(bbWidth20(C, t).value, w[t], `bb width @${t}`);
  }
  // indicators.ts seeds ATR with the first true range as high - low (no close before it); f1 starts one bar later, so
  // the Wilder averages converge: after 200 bars the two agree to 1e-9 of the price.
  const diff = Math.abs((atrWilder(B, 399, 14).value as number) - (a[399] as number));
  assert.ok(diff < 1e-9 * C[399], `atr14 converged: ${diff}`);
});

test("parity: simple ATR, two-day RSI, band width, dollar volume against swing-rules.ts; the flat-day RSI differs and is named", () => {
  const sb = { high: B.map((b) => b.high!), low: B.map((b) => b.low!), close: C, volume: B.map((b) => b.volume!) };
  for (const t of [30, 399]) {
    near(atrSimple(B, t, 14).value, swingAtr(sb, t, 14), `atr simple @${t}`);
    near(rsiSimple(C, t, 2).value, swingRsi2(C, t), `rsi2 simple @${t}`);
    near(bbWidth20(C, t).value, swingBand(C, t), `band width @${t}`);
    near(featuresAt(B, t).dollar_vol_20.value, swingDollar(sb, t), `dollar vol @${t}`);
  }
  // Two flat days: swing-rules says 50; f1 says 100 (no loss), the common convention. Documented, not hidden.
  const flat = [10, 10, 10];
  assert.equal(swingRsi2(flat, 2), 50);
  assert.equal(rsiSimple(flat, 2, 2).value, 100);
});

test("parity: 50-session relative volume against breakout-rules.ts", () => {
  const bb = { days: B.map((b) => b.day), open: B.map((b) => b.open!), high: B.map((b) => b.high!), low: B.map((b) => b.low!), close: C, volume: B.map((b) => b.volume!) };
  for (const t of [60, 399]) near(featuresAt(B, t).relvol_50.value, breakoutRvol(bb as never, t), `relvol50 @${t}`);
});

test("OHLC features are null when a bar has only a close (closes_daily rows)", () => {
  const closeOnly = B.map((b) => ({ day: b.day, close: b.close }));
  const f = featuresAt(closeOnly, 399);
  for (const k of ["true_range", "atr_14_wilder", "atr_14_simple", "atr_14_pct", "relvol_20", "relvol_50", "dollar_vol_20", "gap_open", "hi_252_high", "off_hi_252_high", "range_pos_252"] as const) assert.equal(f[k].value, null, k);
  assert.ok(f.rsi_14_wilder.value != null && f.hi_252_close.value != null);
});

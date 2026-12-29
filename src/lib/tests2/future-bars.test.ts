// tests2: does any reading made at a day's close change when the days AFTER it change? Made-up prices; every bar after the
// day is replaced by a wild one, and the reading must come out the same to the last digit. This is the plainest proof that
// a study's reading, and the live one made by the same code, saw nothing of the future.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDay, isTradingDay } from "./known.ts";
import * as B from "../breakout-rules.ts";
import * as D from "../explosive-direction.ts";
import * as E4 from "../explosive4.ts";
import * as V2 from "../squeeze-v2.ts";
import { rvol2Within5 } from "../squeeze.ts";
import * as S2 from "../swing2.ts";
import { barFeatures } from "../drivers.ts";
import { featuresAt as f1At } from "../features/define.ts";
import { verdictPointAt } from "../signals/verdict-history.ts";
import { ewmaVariance } from "../conformal.ts";
// @ts-expect-error the study's own script has no types
import { companyValues } from "../../../scripts/exploder-lib.mjs";

type Raw = { days: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[]; m: number[] };
function rnd(seed: number) {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
}
const N = 620;
function made(seed: number): Raw {
  const r = rnd(seed), out: Raw = { days: [], o: [], h: [], l: [], c: [], v: [], m: [] };
  let d = "2024-01-02", p = 8 + 40 * r(), m = 400;
  while (out.days.length < N) {
    if (isTradingDay(d)) {
      const open = p * (1 + 0.02 * (r() - 0.5)), close = open * (1 + (r() < 0.04 ? 0.25 : 0.05) * (r() - 0.48));
      m *= 1 + 0.015 * (r() - 0.48);
      out.days.push(d); out.o.push(open); out.c.push(close); out.h.push(Math.max(open, close) * (1 + 0.02 * r())); out.l.push(Math.min(open, close) * (1 - 0.02 * r()));
      out.v.push(Math.round(2e5 * (0.5 + r()) * (r() < 0.05 ? 6 : 1))); out.m.push(m);
      p = close;
    }
    d = addDay(d);
  }
  return out;
}
/** The same history with every bar after t made wild. */
function wildAfter(b: Raw, t: number): Raw {
  const f = (xs: number[], k: number) => xs.map((x, i) => (i > t ? x * (k + (i % 7)) : x));
  return { days: b.days, o: f(b.o, 3), h: f(b.h, 9), l: f(b.l, 0.1), c: f(b.c, 3), v: f(b.v, 20), m: f(b.m, 0.3) };
}
const bars = (b: Raw) => ({ days: b.days, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
const day = (b: Raw, c = b.c) => b.days.map((d, i) => ({ day: d, d, open: b.o[i], high: b.h[i], low: b.l[i], close: c[i], volume: b.v[i] }));

/** Every reading by name, made at bar t. */
const READINGS: Record<string, (b: Raw, t: number) => unknown> = {
  "big-move chance, stocks (explosive4)": (b, t) => E4.stockBarFeatures({ o: b.o, h: b.h, l: b.l, c: b.c, v: b.v } as never, t),
  "big-move chance, coins": (b, t) => E4.assetVector({ o: b.o, h: b.h, l: b.l, c: b.c, v: b.v } as never, t, "coin" as never),
  "squeeze parts": (b, t) => [V2.brk20At(b.c, b.v, t), V2.gap10At(b.o, b.c, t), V2.up3At(b.c, t), rvol2Within5(b.v, t)],
  "direction after a sharp move, commodities": (b, t) => [D.eventAt("commodity" as never, b.c, b.v, b.days, t), D.inputsAt("commodity" as never, { o: b.o, h: b.h, l: b.l, c: b.c, v: b.v } as never, b.days, t, D.vixPctAt(b.m, t))],
  "breakout rules": (b, t) => B.readDay(bars(b) as never, t, "equity", () => false),
  "swing readings": (b, t) => [...S2.featuresAt(S2.prepare(bars(b) as never), t, { spy: new Map(b.days.map((d, i) => [d, b.m[i]])), sector: null, market: () => null, earnings: [] } as never)],
  "drivers": (b, t) => barFeatures(bars(b) as never, t),
  "daily readings store": (b, t) => f1At(day(b) as never, t),
  "sharp-rise conditions (exploder)": (b, t) => companyValues(b.c, b.v, t, b.m, b.m),
  "the indicator BUY, stocks": (b, t) => verdictPointAt(day(b), day(b, b.m), "equity", t),
  "swing size (EWMA)": (b, t) => ewmaVariance(b.c.slice(1).map((x, i) => Math.log(x / b.c[i])))[t - 1],
};
const text = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : ArrayBuffer.isView(v) ? [...(v as unknown as number[])] : v));

for (const [name, read] of Object.entries(READINGS)) {
  test(`${name}: nothing after the day is read`, () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 6; s++) {
      const b = made(s * 7919);
      for (let t = 420; t < N - 25; t += 37) {
        const was = text(read(b, t));
        assert.equal(text(read(wildAfter(b, t), t)), was, `${name} at bar ${t} of made-up stock ${s}`);
        seen.add(was);
      }
    }
    // A reading that never varies would pass without reading anything.
    assert.ok(seen.size > 3, `${name} gave only ${seen.size} different answers`);
  });
}

test("the proof can fail: a reading that looks one day ahead, or at the whole history's average, is caught", () => {
  const b = made(1), t = 500, w = wildAfter(b, t);
  assert.notEqual(b.c[t + 1] / b.c[t], w.c[t + 1] / w.c[t]);
  const mean = (x: number[]) => x.reduce((a, c) => a + c, 0) / x.length;
  assert.notEqual(b.c[t] / mean(b.c), w.c[t] / mean(w.c));
  // And a change on the day itself is seen, so the day is really read.
  const today = { ...b, c: b.c.map((x, i) => (i === t ? x * 1.4 : x)), v: b.v.map((x, i) => (i === t ? x * 9 : x)) };
  for (const [name, read] of Object.entries(READINGS)) assert.notEqual(text(read(today, t)), text(read(b, t)), `${name} does not read its own day`);
});

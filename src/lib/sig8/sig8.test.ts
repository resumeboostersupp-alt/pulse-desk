// sig8 (buy signals and indicators round 8 of 40, 2026-12-24): each indicator figure a page shows is the convention its
// words name and the one its cited test read (src/lib/sig8/conventions.ts). No network (nothing here calls fetch) and no
// clock: the fixture is a seeded walk, so the clock-ahead runner changes nothing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as I from "../indicators.ts";
import { snapAt } from "../signals.ts";
import { RSI_LABEL, factsOf, chipsOf } from "../signals/asset-signal.ts";
import { RSI_TAIL, wilderRsiOf, FIELDS } from "../screen-all.ts";
import { atr as simpleAtr } from "../swing-rules.ts";
import { macdHist } from "../explosive-v3.ts";
import { SURFACES, simpleRsiRef, trueRangeRef, wilderRsiRef } from "./conventions.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (f: string) => readFileSync(`${root}${f}`, "utf8");

// A seeded walk with highs and lows: 400 sessions, drifts and pullbacks, never flat.
function walk(n = 400, seed = 20261224) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const c: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  let p = 50;
  for (let i = 0; i < n; i++) {
    p *= 1 + (rnd() - 0.48) * 0.04 + (i % 60 < 20 ? 0.002 : -0.001);
    c.push(p);
    h.push(p * (1 + rnd() * 0.02));
    l.push(p * (1 - rnd() * 0.02));
  }
  return { c, h, l };
}
const W = walk();
const T = W.c.length - 1;
const days = W.c.map((_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10));

test("every surface names a known convention, cites a test, and its words are on its page or the reason they are not", () => {
  const register = read("research/register.json");
  for (const s of SURFACES) {
    if (s.names) assert.ok(read(s.shownIn).includes(s.names) || (s.id === "signal-card-rsi" && RSI_LABEL === s.names), `${s.id}: "${s.names}" not in ${s.shownIn}`);
    else assert.ok(s.why && s.why.length > 40, `${s.id}: a surface that does not name its convention says why`);
    if (/^\d{4}-\d{2}-\d{2}-/.test(s.cites)) assert.ok(register.includes(`"id": "${s.cites}"`), `${s.id}: ${s.cites} is in the register`);
    assert.match(read(s.testRuns.file), s.testRuns.reads, `${s.id}: ${s.testRuns.file} runs the function the page shows`);
  }
  // Two figures that read differently never share the same words.
  const words = SURFACES.filter((s) => s.names).map((s) => `${s.convention}:${s.names}`);
  assert.equal(new Set(words).size, words.length);
});

test("the Signal card's RSI (and the BUY rule's) is Wilder's, not the simple one, and its chip says so", () => {
  const f = factsOf(W.c.map((close, i) => ({ day: days[i], close })), "equity");
  assert.ok(f && f.rsi != null);
  const ref = wilderRsiRef(W.c)[T]!;
  assert.ok(Math.abs(f.rsi - ref) < 1e-9, `${f.rsi} vs Wilder ${ref}`);
  assert.ok(Math.abs(f.rsi - simpleRsiRef(W.c, T)!) > 0.5, "the fixture tells the two apart");
  assert.equal(chipsOf(f).find((c) => c.id === "rsi")?.label, RSI_LABEL);
  assert.match(RSI_LABEL, /Wilder/);
});

test("the Screener's RSI over its newest closes is the full-history Wilder figure the test read, within 0.2 points", () => {
  const full = I.rsi(W.c, 14);
  for (const t of [T - 50, T - 10, T]) {
    const tail = W.c.slice(Math.max(0, t + 1 - RSI_TAIL), t + 1);
    const v = wilderRsiOf(tail)!;
    assert.ok(Math.abs(v - full[t]!) < 0.2, `${v} vs ${full[t]}`);
  }
  assert.match(FIELDS.find((x) => x.id === "rsi14")!.hover, /Wilder's/);
});

test("the Swing setups RSI is the simple one its pullback test read, and its words say so", () => {
  let checked = 0;
  for (const t of [120, 250, T]) {
    const s = snapAt(W.c, t);
    if (!s || s.rsi == null) continue;
    checked++;
    assert.ok(Math.abs(s.rsi - simpleRsiRef(W.c, t)!) < 1e-9, `t ${t}: ${s.rsi}`);
    assert.ok(Math.abs(s.rsi - wilderRsiRef(W.c)[t]!) > 1e-6, "not Wilder's");
  }
  assert.ok(checked >= 2, `${checked} setups read`);
  const src = read("src/lib/signals.ts");
  // Every reading the setup shows in words that leans on RSI names the simple averages.
  const lines = src.split("\n").filter((x) => /why = .*\bRSI\b|\? "Price is far above/.test(x));
  assert.equal(lines.length, 2, "the pullback and stretched readings");
  for (const line of lines) assert.match(line, /RSI \(14, simple averages\)/, line.trim().slice(0, 120));
});

test("ATR: the Swing tab's is the simple mean of 14 true ranges, Swing round 2's is Wilder's, each as its page says", () => {
  const t = T;
  let s = 0;
  for (let i = t - 13; i <= t; i++) s += trueRangeRef(W.h, W.l, W.c, i);
  assert.ok(Math.abs(simpleAtr({ high: W.h, low: W.l, close: W.c }, t, 14)! - s / 14) < 1e-9);
  // Wilder: seeded with the mean of the first 14 true ranges (bar 0's is its high minus low), then a = (13a + tr) / 14.
  const tr = W.c.map((_, i) => (i === 0 ? W.h[0] - W.l[0] : trueRangeRef(W.h, W.l, W.c, i)));
  let a = tr.slice(0, 14).reduce((x, y) => x + y, 0) / 14;
  for (let i = 14; i <= t; i++) a = (a * 13 + tr[i]) / 14;
  assert.ok(Math.abs(I.atr(W.h, W.l, W.c, 14)[t]! - a) < 1e-9);
  assert.match(read("src/components/swing-tab.tsx"), /not Wilder's smoothing/);
});

test("MACD: the two seeds give the same histogram sign once a stock has 60 sessions, so neither page needs to name it", () => {
  const a = I.macd(W.c).hist;
  const b = macdHist(W.c);
  for (let t = 60; t <= T; t++) assert.equal(Math.sign(a[t]!), Math.sign(b[t]), `t ${t}`);
});

test("the SEC ticker list's age: past 30 days a page's company lookup refreshes it; unknown when the stamp is missing", async () => {
  const { secListAge } = await import("./sec-list.ts");
  const at = Date.UTC(2026, 11, 5, 19, 25, 42);
  const now = at + 19.1 * 86_400_000;
  assert.deepEqual(secListAge(at, now), { ageDays: 19.1, refreshableFrom: "2027-01-04T19:25:42.000Z", pastRefreshAge: false });
  assert.equal(secListAge(at, at + 30 * 86_400_000).pastRefreshAge, true);
  assert.deepEqual(secListAge(null, now), { ageDays: null, refreshableFrom: null, pastRefreshAge: null });
  // The refresh age is the one company-fundamentals.server.ts uses.
  assert.match(read("src/lib/company-fundamentals.server.ts"), /now - at < 30 \* DAY/);
});

test("the price chart's maths line names the conventions indicators.ts follows", () => {
  const chart = read("src/components/price-chart.tsx");
  assert.match(chart, /RSI, ATR and ADX use Wilder's smoothing/);
  assert.match(chart, /EMA seeded with the SMA of its first n days/);
  assert.match(chart, /Bollinger uses the population standard deviation/);
  // EMA seeded with the SMA: the first value is the mean of the first n, then e = e + 2/(n+1) (x - e).
  const e = I.ema(W.c, 12);
  let ref = W.c.slice(0, 12).reduce((x, y) => x + y, 0) / 12;
  assert.ok(Math.abs(e[11]! - ref) < 1e-9);
  for (let i = 12; i <= T; i++) ref += (2 / 13) * (W.c[i] - ref);
  assert.ok(Math.abs(e[T]! - ref) < 1e-9);
  const b = I.bollinger(W.c, 20, 2);
  const win = W.c.slice(T - 19, T + 1);
  const m = win.reduce((x, y) => x + y, 0) / 20;
  const sd = Math.sqrt(win.reduce((x, y) => x + (y - m) ** 2, 0) / 20);
  assert.ok(Math.abs(b.upper[T]! - (m + 2 * sd)) < 1e-9);
});

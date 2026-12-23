// node --experimental-strip-types --test src/lib/price-view.test.ts
// charts3 (owner 2026-12-22, a photo of CCL's 1D chart: "These charts have to look better upgrade them"): the photo's
// problems, each on fixture bars shaped like it (a sparse pre-market and after-hours read, an opening spike, a closing
// auction), with what the chart now does, and the figures that must not change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXT_MS, WARM_MAX, extendedMs, hasExtended, intradayRows, regularOnly, sessionRuns, volumeAverage, volumeCap, warmBars } from "./price-view.ts";
import { aggregateBars, sessionAxis, withBreaks, type AxisBar } from "./session-axis.ts";
import { chartRows } from "./chart-rows.ts";
import { sma } from "./indicators.ts";
import { pricePlot, VOLUME_SHARE } from "./price-plot.ts";
import { PAL } from "./price-plot.fixture.ts";

const MIN = 60_000;
const TZ = "America/New_York";
// Dates are fixed trading days in the past (a chart of a past day); nothing here reads the clock.
const DAY0 = "2026-12-21";
const DAY1 = "2026-12-22";
/** New York in December is UTC-5. */
const et = (day: string, h: number, m: number) => Date.parse(`${day}T00:00:00Z`) + (h + 5) * 3_600_000 + m * MIN;

/** One day's 1-minute read: sparse pre-market (every 7th minute), every regular minute, sparse after hours (every 11th). */
function dayRead(day: string): AxisBar[] {
  const out: AxisBar[] = [];
  let k = 0;
  const bar = (t: number, s: AxisBar["s"], v: number): AxisBar => {
    const c = 30 + Math.sin(k++ / 13) * 0.3;
    return { t, o: c - 0.01, h: c + 0.02, l: c - 0.02, c, v, s };
  };
  for (let m = 4 * 60; m < 9 * 60 + 30; m += 7) out.push(bar(et(day, 0, m), "pre", 500));
  for (let m = 9 * 60 + 30; m < 16 * 60; m++) out.push(bar(et(day, 0, m), "regular", m === 9 * 60 + 30 ? 400_000 : m === 15 * 60 + 59 ? 1_600_000 : 20_000));
  for (let m = 16 * 60; m < 20 * 60; m += 11) out.push(bar(et(day, 0, m), "post", 300));
  return out;
}
/** The day before as the 5D read gives it: 5-minute regular bars. */
function prior5m(day: string): AxisBar[] {
  const out: AxisBar[] = [];
  for (let m = 9 * 60 + 30; m < 16 * 60; m += 5) {
    const c = 31 + Math.cos(out.length / 7) * 0.2;
    out.push({ t: et(day, 0, m), o: c, h: c + 0.03, l: c - 0.03, c, v: 50_000 });
  }
  return out;
}

test("item 1: 1D opens on the regular session (78 five-minute bars), and pre-market and after hours come only on asking", () => {
  const read = dayRead(DAY1);
  assert.ok(hasExtended(read));
  const reg = aggregateBars(regularOnly(read), 5 * MIN, MIN, TZ, extendedMs("1D", true));
  assert.equal(reg.length, 78);
  assert.ok(reg.every((b) => b.s === "regular"));
  // Extended hours: the sparse prints add up into 30-minute bars (11 before the open, 8 after the close), not 66 + 48
  // five-minute slivers with holes between them.
  const all = aggregateBars(read, 5 * MIN, MIN, TZ, EXT_MS);
  const pre = all.filter((b) => b.s === "pre");
  const post = all.filter((b) => b.s === "post");
  assert.equal(pre.length, 11);
  assert.equal(post.length, 8);
  // On half hours (the first starts at the first print, never before it), each the read's bars added up.
  for (const b of [...pre.slice(1), ...post]) assert.equal(new Date(b.t).getUTCMinutes() % 30, 0);
  assert.equal(pre[0].t, read[0].t);
  const sum = (xs: ReadonlyArray<{ v?: number }>) => xs.reduce((n, b) => n + (b.v ?? 0), 0);
  assert.equal(sum(all), sum(read), "no volume made up or lost");
  assert.equal(Math.max(...all.map((b) => b.h ?? 0)), Math.max(...read.map((b) => b.h ?? 0)));
  // On the time axis each 30-minute bar is one slot: the session takes 11 + 78 + 8 slots, no holes.
  const axis = sessionAxis(all, { barMs: 5 * MIN, tz: TZ, weekdays: true, extMs: EXT_MS });
  assert.equal(axis.holes.length, 0);
  assert.equal(axis.xs.at(-1), all.length - 1);
  // Without extMs the same bars would leave five empty slots after each 30-minute bar (charts2's step).
  assert.ok(sessionAxis(all, { barMs: 5 * MIN, tz: TZ, weekdays: true }).holes.length > 50);
  // Only a stock's 1D has extended hours to show.
  assert.equal(extendedMs("5D", true), undefined);
  assert.equal(extendedMs("1D", false), undefined);
});

test("item 2: pre-market and after hours shade as one stretch each, whatever holes the read has", () => {
  const read = dayRead(DAY1).filter((_, i) => i % 3 !== 1); // more holes
  const bars = aggregateBars(read, 5 * MIN, MIN, TZ, EXT_MS);
  const axis = sessionAxis(bars, { barMs: 5 * MIN, tz: TZ, weekdays: true, extMs: EXT_MS });
  const data = withBreaks(bars.map((b) => ({ ...b })), axis) as Array<{ x: number; t: number; gap?: boolean; s?: unknown }>;
  const runs = sessionRuns(data, TZ);
  assert.deepEqual(runs.map((r) => r.s), ["pre", "post"]);
  const preBars = data.filter((r) => !r.gap && r.s === "pre");
  assert.equal(runs[0].x1, preBars[0].x - 0.5);
  assert.equal(runs[0].x2, preBars[preBars.length - 1].x + 0.5);
  // Two days: a run never crosses into the next day.
  const two = aggregateBars([...dayRead(DAY0), ...dayRead(DAY1)], 5 * MIN, MIN, TZ, EXT_MS);
  const ax2 = sessionAxis(two, { barMs: 5 * MIN, tz: TZ, weekdays: true, extMs: EXT_MS });
  const runs2 = sessionRuns(withBreaks(two.map((b) => ({ ...b })), ax2) as Array<{ x: number; t: number; s?: unknown }>, TZ);
  assert.deepEqual(runs2.map((r) => r.s), ["pre", "post", "pre", "post"]);
});

test("item 3: the averages are warmed up on the sessions before, so SMA 20 is drawn from the first bar, on the regular session only", () => {
  const read = dayRead(DAY1);
  const shown = aggregateBars(regularOnly(read), 5 * MIN, MIN, TZ);
  const warmRead = [...prior5m(DAY0), ...prior5m(DAY1)]; // the 5D read also has today's bars: they are left out
  const warm = warmBars(warmRead, { firstT: shown[0].t, ms: 5 * MIN, readMs: 5 * MIN, tz: TZ });
  assert.equal(warm.length, 78, "only the day before");
  assert.ok(warm.every((b) => b.t < shown[0].t));
  const rows = intradayRows(shown, warm);
  assert.equal(rows.length, 78);
  assert.equal(typeof rows[0].sma20, "number", "drawn from the first bar");
  // The maths unchanged: the same SMA over the warm-up and the shown closes.
  const closes = [...warm, ...shown].map((b) => b.c);
  const want = sma(closes, 20).slice(-78);
  rows.forEach((r, i) => assert.equal(r.sma20, want[i]));
  // The bar figures are the shown bars' own.
  rows.forEach((r, i) => {
    assert.equal(r.c, shown[i].c);
    assert.equal(r.v, shown[i].v ?? null);
  });
  // Without a warm-up (no read), charts2's rows: the first value at the 20th bar.
  const cold = intradayRows(shown, []);
  assert.equal(cold[18].sma20, null);
  assert.deepEqual(cold, chartRows(shown, shown.length));
  // VWAP still starts at the window's first bar.
  assert.deepEqual(rows.map((r) => r.vwap), cold.map((r) => r.vwap));

  // Extended hours shown: the averages are the regular session's (pre-market and after hours not in them), blank on
  // the extended bars, and every bar keeps its own figures.
  const all = aggregateBars(read, 5 * MIN, MIN, TZ, EXT_MS);
  const ext = intradayRows(all, warm);
  assert.equal(ext.length, all.length);
  const byT = new Map(rows.map((r) => [r.t, r]));
  for (const [i, r] of ext.entries()) {
    assert.equal(r.c, all[i].c);
    if (all[i].s === "regular") assert.equal(r.sma20, byT.get(r.t)!.sma20);
    else {
      assert.equal(r.sma20, null);
      assert.equal(r.rsi, null);
    }
  }
});

test("item 3: the warm-up is added up into the drawn bar, refuses a longer read, and keeps at most WARM_MAX bars", () => {
  const firstT = et(DAY1, 9, 30);
  // A coin's 5D read (5-minute) before its 1D (15-minute bars): three read bars a drawn bar.
  const read: AxisBar[] = Array.from({ length: 3000 }, (_, i) => ({ t: firstT - (3000 - i) * 5 * MIN, c: 100 + i / 100, v: 1 }));
  const w = warmBars(read, { firstT, ms: 15 * MIN, readMs: 5 * MIN, tz: "UTC" });
  assert.equal(w.length, WARM_MAX);
  assert.ok(w.every((b) => b.n === 3 && b.v === 3));
  assert.deepEqual(warmBars(read, { firstT, ms: 15 * MIN, readMs: 30 * MIN, tz: "UTC" }), [], "a 30-minute read cannot warm up 15-minute bars");
  assert.deepEqual(warmBars(null, { firstT, ms: 15 * MIN, readMs: 5 * MIN, tz: "UTC" }), []);
  // Pre-market bars in a read are not warm-up (the averages run on the regular session).
  assert.deepEqual(warmBars([{ t: firstT - 3_600_000, c: 1, s: "pre" }], { firstT, ms: 5 * MIN, readMs: 5 * MIN, tz: TZ }), []);
});

test("item 4: the volume pane's top is under the closing auction and the opening bars, which are drawn cut", () => {
  const shown = aggregateBars(regularOnly(dayRead(DAY1)), 5 * MIN, MIN, TZ);
  const vols = shown.map((b) => b.v ?? null);
  const avg = volumeAverage(shown, shown.length);
  const cap = volumeCap(vols, avg)!;
  const sorted = (vols.filter((v) => v != null) as number[]).sort((a, b) => a - b);
  assert.ok(cap < sorted[sorted.length - 1], "the closing auction is cut");
  // Most bars use at least a fifth of the pane (charts2's cap put an ordinary 5-minute bar at 6% of it).
  const median = sorted[Math.floor(sorted.length / 2)];
  assert.ok(median / cap > 0.2, `median ${median} cap ${cap}`);
  assert.ok(vols.filter((v) => v != null && v > cap).length <= 4);
  assert.equal(volumeCap([]), null);
  // The average is the 20 bars before each bar, as the read-out's relative volume: v / avg = relVol.
  const rows = chartRows(shown, shown.length);
  rows.forEach((r, i) => {
    if (typeof r.relVol === "number") assert.ok(Math.abs((r.v as number) / (avg[i] as number) - r.relVol) < 1e-9);
  });
});

test("items 1, 4, 6, 7: the plot draws extended bars faint and outside the price scale, keeps volume a fifth, and has a legend", () => {
  const read = dayRead(DAY1);
  const bars = aggregateBars(read, 5 * MIN, MIN, TZ, EXT_MS);
  const rows = intradayRows(bars, []);
  const axis = sessionAxis(bars, { barMs: 5 * MIN, tz: TZ, weekdays: true, extMs: EXT_MS });
  const data = withBreaks(rows.map((r, i) => ({ ...r, s: bars[i].s })), axis);
  const spec = pricePlot(
    {
      key: "CCL|1D", data, barMs: 5 * MIN, tz: TZ, weekdays: true, span: "1D", zoneLabel: "ET", until: null, candles: true, log: false, yd: 2,
      lines: [{ id: "sma20", key: "sma20", color: "series-amber", width: 2, label: "SMA 20" }],
      bollinger: false, donchian: false, ichimoku: false, squeezeRuns: [], breakMarks: [], cmp: false, rel: false, fan: null, windowZone: null, hl52: null, pivots: null, fibs: [],
      prevClose: { price: 31.09, words: "previous close 31.09" }, last: { price: rows[rows.length - 1].c, ref: 31.09, digits: 2 }, profile: [], verdict: null, ahead: null,
      sessionBands: sessionRuns(data, TZ), sessionNames: { pre: "Pre-market", post: "After hours", overnight: "Overnight" }, separators: [],
      vol: { cap: 100_000, barWord: "bar" }, panes: [], onlyDays: null, dayOf: (t) => new Date(t).toISOString().slice(0, 10), liq: null, rings: [],
      watermark: "CCL", legendTitle: "CCL · 5-minute",
    },
    PAL,
    { pan: true },
  );
  const price = spec.series.find((s) => s.id === "price")!;
  const ext = spec.series.find((s) => s.id === "ext")!;
  assert.equal(ext.type, "candles");
  assert.equal(ext.type === "candles" && ext.noScale, true, "pre-market and after hours never set the range");
  // Every bar is drawn once: regular in the price series, extended in the faint one.
  const has = (p: object) => "close" in p;
  const priceN = price.data.filter(has).length;
  const extN = ext.data.filter(has).length;
  assert.equal(priceN, 78);
  assert.equal(priceN + extN, bars.length);
  assert.notEqual(ext.type === "candles" && ext.up, PAL.up, "drawn faint");
  // The averages never stretch the scale; the newest price is kept in view.
  const sma20 = spec.series.find((s) => s.id === "sma20")!;
  assert.equal(sma20.type === "line" && sma20.noScale, true);
  assert.ok(spec.extend.includes(rows[rows.length - 1].c));
  // The newest-price line is dotted in the down colour (below the previous close).
  const tag = spec.levels.find((l) => l.axis)!;
  assert.equal(tag.dash, "dot");
  assert.equal(tag.axisColor, PAL.down);
  // One shaded stretch for each part, named once.
  assert.equal(spec.panes[0].decor?.vbands?.length, 2);
  assert.equal(spec.panes[0].decor?.watermark?.text, "CCL");
  assert.equal(spec.panes[1].share, VOLUME_SHARE);
  assert.equal(spec.legend?.title, "CCL · 5-minute");
  assert.deepEqual(spec.legend?.items.map((i) => i.label), ["SMA 20"]);
  assert.equal(spec.legend?.price(30.456), "30.46");
});

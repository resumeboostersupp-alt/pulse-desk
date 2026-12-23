// node --experimental-strip-types --test src/lib/lwc-adapter.test.ts
// charts2 item 8: the pure adapters from charts1's rows to the chart engine's data, on fixture bars (no browser, no
// library): session times, slots (closed time takes none, a hole keeps its own), lines that stop at a hole, candles that
// keep each bar's figures, markers and levels in their places, the time axis's words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HIDDEN, aheadSlots, candleData, chartTime, crosshairTime, histData, lineData, placePx, plotLabel, rowAtLogical, rowSlots, slotsOf, tickLabel, withAlpha, zoneOffsetMs, type LinePoint } from "./lwc-adapter.ts";
import { aggregateBars, sessionAxis, withBreaks, type AxisBar } from "./session-axis.ts";
import { chartRows } from "./chart-rows.ts";

const MIN = 60_000;
const TZ = "America/New_York";
/** A New York session of 30-minute bars from 9:30 (13 of them), leaving out the bars at `skip`. */
function session(d: string, skip: readonly number[] = [], winter = true): AxisBar[] {
  const out: AxisBar[] = [];
  for (let i = 0; i < 13; i++) {
    if (skip.includes(i)) continue;
    const c = 100 + Math.sin(i) + i * 0.1;
    out.push({ t: Date.parse(`${d}T${winter ? "14" : "13"}:30:00Z`) + i * 30 * MIN, o: c - 0.2, h: c + 0.3, l: c - 0.3, c, v: 1000 + i });
  }
  return out;
}
function plotted(bars: AxisBar[], barMs: number | null, tz = TZ) {
  const rows = chartRows(bars as never, bars.length);
  const axis = sessionAxis(rows, { barMs, tz, weekdays: true });
  return { rows, axis, data: withBreaks(rows, axis) as Array<{ t: number; x: number; gap?: boolean; [k: string]: unknown }> };
}

test("item 1: a bar's time is its New York wall clock, so the axis marks New York's days and hours (winter and summer)", () => {
  assert.equal(zoneOffsetMs(Date.parse("2026-12-18T14:30:00Z"), TZ), -5 * 3600_000);
  assert.equal(zoneOffsetMs(Date.parse("2026-07-17T13:30:00Z"), TZ), -4 * 3600_000);
  // 9:30 in New York reads 9:30 on the axis, winter and summer.
  assert.equal(new Date(chartTime(Date.parse("2026-12-18T14:30:00Z"), TZ) * 1000).toISOString(), "2026-12-18T09:30:00.000Z");
  assert.equal(new Date(chartTime(Date.parse("2026-07-17T13:30:00Z"), TZ) * 1000).toISOString(), "2026-07-17T09:30:00.000Z");
  // A daily bar is its UTC day; a coin's intraday bar in UTC is unshifted.
  assert.equal(chartTime(Date.parse("2026-12-18T21:00:00Z"), null), Date.parse("2026-12-18T00:00:00Z") / 1000);
  assert.equal(chartTime(Date.parse("2026-12-18T21:00:00Z"), "UTC"), Date.parse("2026-12-18T21:00:00Z") / 1000);
});

test("item 1: five sessions on 30-minute bars take 65 slots: no slot for a night or the weekend", () => {
  const bars = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"].flatMap((d) => session(d));
  const { data } = plotted(bars, 30 * MIN);
  const slots = slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  assert.equal(slots.length, 65);
  assert.ok(slots.every((s) => s.row != null));
  // Strictly increasing times (the engine refuses anything else), and Friday's last bar is followed by nothing.
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i].time > slots[i - 1].time);
  // Over a weekend the next slot is Monday's first bar: the 2-day gap takes one slot step, not 130 empty ones.
  const fri = session("2026-12-11");
  const mon = session("2026-12-14");
  const w = plotted([...fri, ...mon], 30 * MIN);
  const ws = slotsOf(w.data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  assert.equal(ws.length, 26);
  assert.equal(new Date(ws[13].time * 1000).toISOString(), "2026-12-14T09:30:00.000Z");
});

test("item 1: a hole inside a session keeps its empty slots (three missing bars, three empty slots), timed a bar apart", () => {
  const { data, rows } = plotted(session("2026-12-18", [5, 6, 7]), 30 * MIN);
  const slots = slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  assert.equal(slots.length, 13);
  assert.deepEqual(slots.map((s) => s.row), [0, 1, 2, 3, 4, null, null, null, 5, 6, 7, 8, 9]);
  assert.equal(slots[5].time - slots[4].time, 1800);
  assert.equal(slots[8].time - slots[7].time, 1800);
  assert.equal(rows.length, 10);
  assert.deepEqual(rowSlots(slots), [0, 1, 2, 3, 4, 8, 9, 10, 11, 12]);
  // The crosshair over an empty slot reads no bar; over a bar, that bar.
  assert.equal(rowAtLogical(slots, 6), -1);
  assert.equal(rowAtLogical(slots, 8.2), 5);
  assert.equal(rowAtLogical(slots, null), -1);
});

test("item 1: a daily stock bar missing its session keeps one empty slot on the next weekday; days ahead skip weekends", () => {
  const t = (d: string) => Date.parse(`${d}T21:00:00Z`);
  const data = [
    { t: t("2026-12-15"), x: 0, c: 1 },
    { t: t("2026-12-16") + 1, x: 1, gap: true as const },
    { t: t("2026-12-17"), x: 2, c: 2 },
    { t: t("2026-12-18"), x: 3, c: 3 },
  ];
  const slots = slotsOf(data, { barMs: null, tz: null, weekdays: true, ahead: 3 });
  const day = (s: { time: number }) => new Date(s.time * 1000).toISOString().slice(0, 10);
  assert.deepEqual(slots.map(day), ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual(slots.map((s) => s.row), [0, null, 1, 2, null, null, null]);
  assert.ok(slots.slice(4).every((s) => s.ahead));
  // A coin's days ahead include the weekend.
  const coin = slotsOf(data.filter((r) => !r.gap).map((r, i) => ({ ...r, x: i })), { barMs: null, tz: null, weekdays: false, ahead: 2 });
  assert.deepEqual(coin.slice(-2).map(day), ["2026-12-19", "2026-12-20"]);
  assert.equal(aheadSlots(3, 7.4), 5);
  assert.equal(aheadSlots(3, 2), 0);
  assert.equal(aheadSlots(3, null), 0);
});

test("item 2: an average's line stops before a hole and starts after it; it is never drawn across", () => {
  const { data, rows } = plotted(session("2026-12-18", [6]), 30 * MIN);
  const slots = slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const pts = lineData(slots, rows, (r) => r.c);
  // 13 slots: 12 points and one whitespace at the hole.
  assert.equal(pts.length, 13);
  assert.ok(!("value" in pts[6]));
  // The engine draws the stretch from a point to the next in that point's colour: the point before the hole is hidden.
  assert.equal((pts[5] as LinePoint).color, HIDDEN);
  assert.equal((pts[4] as LinePoint).color, undefined);
  assert.equal((pts[7] as LinePoint).color, undefined);
  // A value missing in the middle of a line (an average across a missing day shows –) breaks it the same way.
  const mid = lineData(slots, rows, (r) => ((r.t as number) === rows[2].t ? null : r.c));
  assert.equal((mid[1] as LinePoint).color, HIDDEN);
  // The newest point is never hidden (the newest-price tag reads its colour), and a joined line is never broken.
  assert.equal((pts[12] as LinePoint).color, undefined);
  assert.ok(lineData(slots, rows, (r) => r.c, { join: true }).every((p) => !("color" in p) || (p as LinePoint).color !== HIDDEN));
});

test("item 2: a line's values are the rows' own values, slot for slot (no figure is changed)", () => {
  const { data, rows } = plotted(session("2026-12-18", [3]), 30 * MIN);
  const slots = slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const pts = lineData(slots, rows, (r) => r.c);
  const values = pts.filter((p): p is LinePoint => "value" in p).map((p) => p.value);
  assert.deepEqual(values, rows.map((r) => r.c));
});

test("item 3: candles carry each drawn bar's open, high, low and close; a 30-minute bar added up from the read is unchanged", () => {
  const five: AxisBar[] = [];
  for (let i = 0; i < 6; i++) five.push({ t: Date.parse("2026-12-18T14:30:00Z") + i * 5 * MIN, o: 10 + i, h: 11 + i, l: 9 + i, c: 10.5 + i, v: 100 });
  const agg = aggregateBars(five, 30 * MIN, 5 * MIN, TZ);
  assert.equal(agg.length, 1);
  const { data, rows } = plotted(agg, 30 * MIN);
  const slots = slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const c = candleData(slots, rows);
  assert.deepEqual(c, [{ time: chartTime(agg[0].t, TZ), open: 10, high: 16, low: 9, close: 15.5 }]);
  // A bar with only a close is drawn flat at its close; a hole is whitespace.
  const flat = candleData([{ time: 1, row: 0 }, { time: 2, row: null }], [{ c: 5 }]);
  assert.deepEqual(flat, [{ time: 1, open: 5, high: 5, low: 5, close: 5 }, { time: 2 }]);
  // Dimmed bars keep their figures; an up candle stays hollow.
  const dim = candleData([{ time: 1, row: 0 }], [{ o: 1, h: 3, l: 0.5, c: 2 }], { dim: () => ({ color: "a", wick: "b" }) });
  assert.deepEqual(dim, [{ time: 1, open: 1, high: 3, low: 0.5, close: 2, color: HIDDEN, borderColor: "a", wickColor: "b" }]);
});

test("item 3: histogram points (volume) keep each bar's volume and colour; a slot with none is whitespace", () => {
  const h = histData([{ time: 1, row: 0 }, { time: 2, row: 1 }, { time: 3, row: null }], [{ v: 10, up: true }, { v: null }], (r) => (typeof r.v === "number" ? { value: r.v, color: r.up ? "u" : "d" } : null));
  assert.deepEqual(h, [{ time: 1, value: 10, color: "u" }, { time: 2 }, { time: 3 }]);
});

test("item 1: the time axis's words for each mark the engine picks, as charts1's axis wrote them", () => {
  const nine30 = chartTime(Date.parse("2026-12-17T14:30:00Z"), TZ);
  const ten = chartTime(Date.parse("2026-12-17T15:00:00Z"), TZ);
  assert.equal(tickLabel(nine30, 2, "5D"), "Thu 17");
  assert.equal(tickLabel(nine30, 2, "1D"), "Dec 17");
  assert.equal(tickLabel(ten, 3, "1D"), "10 AM");
  assert.equal(tickLabel(nine30, 3, "1D"), "9:30 AM");
  const d = chartTime(Date.parse("2026-10-06T21:00:00Z"), null);
  assert.equal(tickLabel(d, 2, "daily"), "Oct 6");
  assert.equal(tickLabel(d, 1, "daily"), "Oct");
  assert.equal(tickLabel(chartTime(Date.parse("2027-01-04T21:00:00Z"), null), 1, "daily"), "2027");
  assert.equal(tickLabel(d, 0, "daily"), "2026");
  assert.equal(crosshairTime(nine30, true, "ET"), "Thu, Dec 17, 9:30 AM ET");
  assert.equal(crosshairTime(d, false, "ET"), "Oct 6, 2026");
});

test("item 5: the canvas's spoken summary names the symbol, the sessions and the bar, then charts1's summary unchanged", () => {
  assert.equal(plotLabel("CAL", { bars: 65, barWord: "30-minute", sessions: 5, summary: "Up 3.1% over 5 sessions." }), "CAL price chart, 5 sessions on 30-minute bars: Up 3.1% over 5 sessions.");
  assert.equal(plotLabel("SPY", { bars: 250, barWord: "daily", summary: null }), "SPY price chart, 250 daily bars.");
});

test("item 4: a token colour at an alpha; a place between two slots in px", () => {
  assert.equal(withAlpha("#3ee0b0", 0.5), "rgba(62, 224, 176, 0.5)");
  assert.equal(withAlpha("#fff", 1), "rgba(255, 255, 255, 1)");
  assert.equal(withAlpha("rgb(1 2 3)", 0.5), "rgb(1 2 3)");
  assert.equal(placePx(2.5, (s) => s * 10), 25);
  assert.equal(placePx(3, (s) => s * 10), 30);
  assert.equal(placePx(1, () => null), null);
});

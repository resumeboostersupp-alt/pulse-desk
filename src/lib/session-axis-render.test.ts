// node --experimental-strip-types --test src/lib/session-axis-render.test.ts
// charts1 item 2, drawn: the chart engine breaks an average's line at a hole inside a session and draws no stretch of
// line across a night or a weekend. charts2 moved the price chart from Recharts to TradingView's lightweight-charts, so
// this now draws with that engine (on fake-dom.ts's stand-in page and recording canvas, fixture bars only) and reads the
// line's stretches from the canvas calls, where charts1 read them from Recharts' SVG path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionAxis, withBreaks, type AxisBar } from "./session-axis.ts";
import { chartRows } from "./chart-rows.ts";
import { installFakeDom, type CanvasLog, type FakeElement } from "./fake-dom.ts";
import { lineData, slotsOf, type PlotRow } from "./lwc-adapter.ts";

const MIN = 60_000;
const TZ = "America/New_York";
const LINE = "#ffaa00";
const WIDTH = 600;
function session(d: string, skip: readonly number[] = []): AxisBar[] {
  const out: AxisBar[] = [];
  for (let i = 0; i < 13; i++) {
    if (skip.includes(i)) continue;
    const c = 100 + Math.sin(i) + i * 0.1;
    out.push({ t: Date.parse(`${d}T14:30:00Z`) + i * 30 * MIN, o: c, h: c + 0.3, l: c - 0.3, c, v: 1000 });
  }
  return out;
}

/**
 * The line's visible stretches, from the canvas calls: the engine strokes one path per run of points of one colour
 * (a stretch hidden at a hole is stroked "transparent"), so runs in the line's colour that meet end to start are one
 * stretch. Each frame draws the line again; the same stretch drawn twice is counted once. x in css px.
 */
function strokes(log: CanvasLog, ratio: number): number[][][] {
  const segs: number[][][] = [];
  let style = "";
  let path: number[][] = [];
  let subs: number[][][] = [];
  for (const [m, ...a] of log) {
    if (m === "strokeStyle") style = String(a[0]).toLowerCase();
    else if (m === "beginPath") (path = []), (subs = []);
    else if (m === "moveTo") (path = [[Number(a[0]) / ratio, Number(a[1])]]), subs.push(path);
    else if (m === "lineTo") path.push([Number(a[0]) / ratio, Number(a[1])]);
    else if (m === "stroke" && style === LINE) segs.push(...subs.filter((q) => q.length > 1));
  }
  const runs: number[][][] = [];
  for (const q of segs) {
    const last = runs[runs.length - 1];
    const end = last?.[last.length - 1];
    if (end && end[0] === q[0][0] && end[1] === q[0][1]) last.push(...q.slice(1));
    else runs.push([...q]);
  }
  const seen = new Set<string>();
  return runs.filter((r) => {
    const k = JSON.stringify(r);
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** The SMA 5 line drawn by the engine: its visible stretches and the widest step between two of its points. */
async function drawn(data: readonly PlotRow[], o: { sessions: boolean; join?: boolean }) {
  const dom = installFakeDom({ width: WIDTH, height: 200 });
  try {
    const { createChart, LineSeries } = await import("lightweight-charts");
    const box = dom.doc.createElement("div") as unknown as FakeElement;
    box.box = { width: WIDTH, height: 200 };
    dom.doc.body.appendChild(box);
    const chart = createChart(box as unknown as HTMLElement, { autoSize: true, layout: { attributionLogo: false }, rightPriceScale: { visible: false }, timeScale: { visible: false, fixLeftEdge: true, fixRightEdge: true } });
    const series = chart.addSeries(LineSeries, { color: LINE, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    const slots = o.sessions ? slotsOf(data, { barMs: 30 * MIN, tz: TZ, weekdays: true }) : timeSlots(data);
    const rows = data.filter((r) => !r.gap);
    series.setData(lineData(slots, rows, (r) => r.sma5, { join: o.join }) as never);
    chart.timeScale().fitContent();
    await dom.pump(8);
    const log = box.all().filter((e) => e.tagName === "CANVAS").flatMap((c) => c.log);
    const lines = strokes(log, 2);
    chart.remove();
    await dom.pump(2);
    let widest = 0;
    for (const s of lines) for (let i = 1; i < s.length; i++) widest = Math.max(widest, s[i][0] - s[i - 1][0]);
    return { moves: lines.length, widest, slot: WIDTH / slots.length };
  } finally {
    dom.undo();
  }
}

/** The old way (before charts1): one place per minute of clock time, so a weekend is hundreds of empty places wide. */
function timeSlots(data: readonly PlotRow[]) {
  const rows = data.filter((r) => !r.gap);
  const out: Array<{ time: number; row: number | null }> = [];
  const first = rows[0].t;
  rows.forEach((r, i) => {
    const want = Math.round((r.t - first) / (30 * MIN));
    while (out.length < want) out.push({ time: Math.floor((first + out.length * 30 * MIN) / 1000), row: null });
    out.push({ time: Math.floor(r.t / 1000), row: i });
  });
  return out;
}

const withSma5 = (bars: AxisBar[]) => chartRows(bars, bars.length).map((r, i, all) => ({ ...r, sma5: i >= 4 ? all.slice(i - 4, i + 1).reduce((s, x) => s + x.c, 0) / 5 : null }));

test("a hole inside a session: the line stops at it and starts again after it", async () => {
  const bars = [...session("2026-12-17", [7, 8]), ...session("2026-12-18")];
  const rows = withSma5(bars);
  const ax = sessionAxis(rows, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const { moves } = await drawn(withBreaks(rows, ax) as PlotRow[], { sessions: true });
  assert.equal(moves, 2, "two drawn stretches, none across the hole");
  // Joined (the line not hidden before the hole), the engine draws across it: the bridge item 2 is about.
  const bridged = await drawn(withBreaks(rows, ax) as PlotRow[], { sessions: true, join: true });
  assert.equal(bridged.moves, 1);
});

test("a weekend: no stretch of the line is wider than one slot (the photo's flat lines across closed time are gone)", async () => {
  const bars = [...session("2026-12-18"), ...session("2026-12-21")];
  const rows = withSma5(bars);
  const ax = sessionAxis(rows, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const { moves, widest, slot } = await drawn(withBreaks(rows, ax) as PlotRow[], { sessions: true });
  assert.equal(moves, 1);
  assert.ok(widest <= slot * 1.05, `widest step ${widest.toFixed(1)} px against a ${slot.toFixed(1)} px slot`);
  // On a clock-time axis, joined as the old chart drew it, the Friday-to-Monday step takes most of the width.
  const old = await drawn(rows.map((r, i) => ({ ...r, x: i })) as PlotRow[], { sessions: false, join: true });
  assert.equal(old.moves, 1);
  assert.ok(old.widest > WIDTH * 0.5, `the old weekend step was ${old.widest.toFixed(0)} of ${WIDTH} px`);
});

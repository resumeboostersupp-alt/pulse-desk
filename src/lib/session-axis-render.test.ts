// node --experimental-strip-types --test src/lib/session-axis-render.test.ts
// charts1 item 2, drawn: the chart library (Recharts, rendered to markup on the server here, fixture bars only) breaks an
// average's line at a hole inside a session and draws no stretch of line across a night or a weekend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComposedChart, Line as RLine, XAxis as RXAxis, YAxis as RYAxis } from "recharts";
import { sessionAxis, withBreaks, type AxisBar } from "./session-axis.ts";
import { chartRows } from "./chart-rows.ts";

// Recharts' class components carry default props TypeScript will not match to createElement's overloads; plain props here.
type Any = ComponentType<Record<string, unknown>>;
const XAxis = RXAxis as unknown as Any;
const YAxis = RYAxis as unknown as Any;
const Line = RLine as unknown as Any;

const MIN = 60_000;
const TZ = "America/New_York";
function session(d: string, skip: readonly number[] = []): AxisBar[] {
  const out: AxisBar[] = [];
  for (let i = 0; i < 13; i++) {
    if (skip.includes(i)) continue;
    const c = 100 + Math.sin(i) + i * 0.1;
    out.push({ t: Date.parse(`${d}T14:30:00Z`) + i * 30 * MIN, o: c, h: c + 0.3, l: c - 0.3, c, v: 1000 });
  }
  return out;
}

/** The SMA 5 line's drawn segments: one "M" (move) per unbroken stretch, and the widest step between two of its points. */
function drawn(data: ReadonlyArray<Record<string, unknown>>, width = 600) {
  const xs = data.map((r) => r.x as number);
  const svg = renderToStaticMarkup(
    h(ComposedChart, { width, height: 200, data: data as Array<Record<string, unknown>>, margin: { top: 0, right: 0, left: 0, bottom: 0 } },
      h(XAxis, { dataKey: "x", type: "number", scale: "linear", domain: [Math.min(...xs) - 0.5, Math.max(...xs) + 0.5], hide: true }),
      h(YAxis, { hide: true, domain: ["auto", "auto"] }),
      h(Line, { dataKey: "sma5", isAnimationActive: false, dot: false })),
  );
  const d = /recharts-line-curve" d="([^"]+)"/.exec(svg);
  assert.ok(d, "the line is drawn");
  const path = d[1];
  const moves = (path.match(/M/g) ?? []).length;
  const pts = [...path.matchAll(/[ML]\s*([\d.]+)[ ,]([\d.]+)/g)].map((m) => Number(m[1]));
  let widest = 0;
  for (let i = 1; i < pts.length; i++) widest = Math.max(widest, pts[i] - pts[i - 1]);
  return { moves, widest, slot: width / (Math.max(...xs) - Math.min(...xs) + 1) };
}

const withSma5 = (bars: AxisBar[]) => chartRows(bars, bars.length).map((r, i, all) => ({ ...r, sma5: i >= 4 ? all.slice(i - 4, i + 1).reduce((s, x) => s + x.c, 0) / 5 : null }));

test("a hole inside a session: the line stops at it and starts again after it", () => {
  const bars = [...session("2026-12-17", [7, 8]), ...session("2026-12-18")];
  const rows = withSma5(bars);
  const ax = sessionAxis(rows, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const { moves } = drawn(withBreaks(rows, ax) as Array<Record<string, unknown>>);
  assert.equal(moves, 2, "two drawn stretches, none across the hole");
  // Without the empty row the library joins the two bars either side of the hole: the bridge item 2 is about.
  const bridged = drawn(rows.map((r, i) => ({ ...r, x: ax.xs[i] })));
  assert.equal(bridged.moves, 1);
});

test("a weekend: no stretch of the line is wider than one slot (the photo's flat lines across closed time are gone)", () => {
  const bars = [...session("2026-12-18"), ...session("2026-12-21")];
  const rows = withSma5(bars);
  const ax = sessionAxis(rows, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const { moves, widest, slot } = drawn(withBreaks(rows, ax) as Array<Record<string, unknown>>);
  assert.equal(moves, 1);
  assert.ok(widest <= slot * 1.01, `widest step ${widest.toFixed(1)} px against a ${slot.toFixed(1)} px slot`);
  // On the old time axis the Friday-to-Monday step took most of the width.
  const byTime = rows.map((r) => ({ ...r, x: r.t / (30 * MIN) }));
  const old = drawn(byTime);
  assert.ok(old.widest > 600 * 0.5, `the old weekend step was ${old.widest.toFixed(0)} of 600 px`);
});

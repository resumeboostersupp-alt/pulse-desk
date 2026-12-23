// node --experimental-strip-types --test src/lib/price-plot.test.ts
// charts2 items 1, 2, 4 and 8: the price chart's drawing as engine data, on fixture bars: every charts1 layer in its
// place (candles hollow up and filled down, the volume pane cut at its 98th percentile with its average, the previous
// close and the newest-price tag as levels, the squeeze breaks and catalyst rings as markers, the verdict band, session
// shading and day lines), each figure the row's own, every colour a site token, and the panes' sizes and scales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BAND, PANE_PX, big, num, plotHeight, pricePlot, type PricePlotInput } from "./price-plot.ts";
import { CHART_TOKENS, CHART_VARS, tokenOf } from "./chart-palette.ts";
import { HIDDEN, chartTime, type LinePoint } from "./lwc-adapter.ts";
import { sessionAxis, withBreaks } from "./session-axis.ts";
import { PAL, TZ, fixtureInput as input, tokenAt } from "./price-plot.fixture.ts";
import { chartRows } from "./chart-rows.ts";
import { themesOf, contrast } from "./theme-contrast.ts";

test("item 1: CAL's 5D draws 65 thirty-minute candles in 65 slots, each with its bar's own figures, the price last over the lines", () => {
  const inp = input();
  const spec = pricePlot(inp, PAL, { pan: false });
  assert.equal(spec.slots.length, 65);
  const price = spec.series.find((s) => s.id === "price");
  assert.ok(price && price.type === "candles");
  assert.equal(spec.series[spec.series.length - 3].id, "price", "the price is drawn after its overlays, before the volume pane");
  const rows = inp.data.filter((r) => !r.gap);
  price.data.forEach((p, i) => {
    const r = rows[i];
    assert.deepEqual(p, { time: chartTime(r.t, TZ), open: r.o, high: r.h, low: r.l, close: r.c });
  });
  // Up candles hollow, down candles filled: the up colour is the border, the down colour the body.
  assert.equal(tokenAt(price.up), "up");
  assert.equal(tokenAt(price.down), "down");
  assert.equal(spec.intraday, true);
  assert.equal(spec.span, "5D");
  // A line where candles do not fit: the close over its fill, the fill the price colour fading to nothing.
  const line = pricePlot(input({ candles: false }), PAL, { pan: false }).series.find((s) => s.id === "price");
  assert.ok(line && line.type === "area");
  assert.equal(tokenAt(line.color), "chart-price");
  assert.match(line.top, /, 0\.28\)$/);
  assert.match(line.bottom, /, 0\)$/);
});

test("item 1: the separators between sessions sit between the last bar of one day and the first of the next", () => {
  const spec = pricePlot(input(), PAL, { pan: false });
  const v = spec.panes[0].decor?.vlines ?? [];
  assert.equal(v.length, 4);
  for (const l of v) {
    const before = spec.slots[Math.floor(l.at)];
    const after = spec.slots[Math.ceil(l.at)];
    assert.notEqual(new Date(before.time * 1000).getUTCDate(), new Date(after.time * 1000).getUTCDate());
    assert.equal(tokenAt(l.color), "border");
  }
});

test("item 2: the SMA 20 line is the rows' own average and stops at its first value (no stub, nothing invented)", () => {
  const inp = input();
  const spec = pricePlot(inp, PAL, { pan: false });
  const sma = spec.series.find((s) => s.id === "sma20");
  assert.ok(sma && sma.type === "line");
  assert.equal(tokenAt(sma.color), "series-amber");
  const rows = inp.data.filter((r) => !r.gap);
  const pts = sma.data.filter((p): p is LinePoint => "value" in p);
  assert.equal(pts.length, rows.filter((r) => typeof r.sma20 === "number").length);
  assert.equal(pts.length, 65 - 19);
  assert.ok(pts.every((p) => p.color !== HIDDEN), "no hole on five full sessions");
});

test("item 2: the volume pane: bars coloured by bar, the scale's top at its cut, a taller bar marked, its 20-bar average a line", () => {
  const inp = input();
  const spec = pricePlot(inp, PAL, { pan: false });
  assert.equal(spec.panes.length, 2);
  assert.equal(spec.panes[1].height, PANE_PX.volume);
  assert.deepEqual(spec.panes[1].range, [0, 200_000]);
  assert.equal(spec.panes[1].format(1_234_567), "1.23M");
  const vol = spec.series.find((s) => s.id === "volume");
  assert.ok(vol && vol.type === "hist" && vol.pane === 1);
  const rows = inp.data.filter((r) => !r.gap);
  const tall = rows.filter((r) => (r.v as number) > 200_000).length;
  assert.equal(tall, 5, "each day's closing bar is cut");
  assert.equal(spec.panes[1].decor?.cuts?.length, 5);
  assert.ok(spec.series.some((s) => s.id === "vAvg" && s.pane === 1));
  // No volume pane for a currency: the price pane and the time axis only.
  assert.equal(pricePlot(input({ vol: null }), PAL, { pan: false }).panes.length, 1);
});

test("item 1: the previous close and the newest-price tag are levels; the tag is green at or above the previous close", () => {
  const inp = input();
  const spec = pricePlot(inp, PAL, { pan: false });
  const prev = spec.levels.find((l) => l.price === 10.1);
  assert.ok(prev && prev.dash === "dash" && tokenAt(prev.color) === "muted");
  const words = spec.panes[0].decor?.texts?.[0];
  assert.ok(words);
  assert.equal(words.price, 10.1);
  assert.equal(words.text, "previous session close 10.10");
  assert.equal(tokenAt(words.color), "muted");
  assert.match(words.bg, /, 0\.85\)$/);
  assert.ok(spec.extend.includes(10.1), "the previous close stays in view");
  const tag = spec.levels.find((l) => l.axis);
  assert.ok(tag);
  assert.equal(tag.price, inp.last!.price);
  assert.equal(tokenAt(tag.axisColor!), inp.last!.price >= 10.1 ? "up" : "down");
  assert.equal(tokenAt(tag.axisText!), "bg");
  const below = pricePlot(input({ last: { price: 9, ref: 10.1, digits: 2 } }), PAL, { pan: false }).levels.find((l) => l.axis);
  assert.equal(tokenAt(below!.axisColor!), "down");
});

test("items 1 and 2: squeeze breaks and catalyst rings are markers on their own bars; forced closes sit on the newest bar", () => {
  const inp = input();
  const rows = inp.data.filter((r) => !r.gap);
  const spec = pricePlot(input({ bollinger: true, breakMarks: [{ t: rows[30].t, up: true }, { t: rows[40].t, up: false }], rings: [{ t: rows[10].t, tone: "primary", id: `cat:${rows[10].t}` }], liq: { longs: true } }), PAL, { pan: false });
  const slotTime = (slot: number) => spec.slots[slot].time;
  const m = spec.markers;
  assert.deepEqual(m.map((x) => [slotTime(x.slot), x.shape, x.position]), [
    [chartTime(rows[10].t, TZ), "circle", "inBar"],
    [chartTime(rows[30].t, TZ), "arrowUp", "belowBar"],
    [chartTime(rows[40].t, TZ), "arrowDown", "aboveBar"],
    [chartTime(rows[64].t, TZ), "arrowDown", "belowBar"],
  ]);
  assert.equal(m[0].id, `cat:${rows[10].t}`);
  assert.equal(m[3].id, "liq");
  assert.equal(tokenAt(m[3].color), "down");
});

test("item 2: lower panes: RSI 0 to 100 with its 70 and 30 lines, MACD's histogram by sign, each pane its own scale and height", () => {
  const spec = pricePlot(input({ panes: ["rsi", "macd"] }), PAL, { pan: false });
  assert.equal(spec.panes.length, 4);
  assert.deepEqual(spec.panes[2].range, [0, 100]);
  assert.equal(spec.panes[2].height, PANE_PX.lower);
  assert.deepEqual(spec.levels.filter((l) => l.pane === 2).map((l) => l.price), [70, 30]);
  const hist = spec.series.find((s) => s.id === "macd:hist");
  assert.ok(hist && hist.type === "hist" && hist.pane === 3);
  assert.equal(spec.panes[3].format(0.1234), "0.12");
  assert.equal(plotHeight({ vol: true, panes: 2 }), 344 + 2 * PANE_PX.lower);
  // The Bollinger pane keeps its bandwidth on its own left scale.
  const bb = pricePlot(input({ panes: ["bbands"] }), PAL, { pan: false });
  assert.ok(bb.series.some((s) => s.type === "line" && s.scale === "left" && s.pane === 2));
  assert.equal(bb.panes[2].left?.format(0.05), "5%");
});

test("item 2: the plot holds charts1's heights: 21.5rem with volume (the loading holder's), 18rem (h-72) without", () => {
  assert.equal(plotHeight({ vol: true, panes: 0 }), 21.5 * 16);
  assert.equal(plotHeight({ vol: false, panes: 0 }), 18 * 16);
});

test("item 2: daily spans: the tested range fans out to its end place past the last bar, which the time axis runs to", () => {
  const t = (i: number) => Date.parse("2026-10-01T21:00:00Z") + i * 86_400_000;
  const bars = Array.from({ length: 60 }, (_, i) => ({ t: t(i), c: 50 + i * 0.1 })).filter((b) => ![0, 6].includes(new Date(b.t).getUTCDay()));
  const rows = chartRows(bars as never, bars.length);
  const axis = sessionAxis(rows, { barMs: null, tz: "UTC", weekdays: true });
  const endX = axis.xOf(Date.parse("2026-12-31T12:00:00Z"));
  const spec = pricePlot(input({ data: withBreaks(rows, axis) as PricePlotInput["data"], barMs: null, tz: null, span: "daily", until: endX, vol: null, prevClose: null, separators: [], fan: { startT: rows[10].t, endX, setClose: 51, r80: [40, 60], r50: [45, 56] } }), PAL, { pan: false });
  assert.equal(spec.intraday, false);
  const ahead = spec.slots.filter((s) => s.ahead);
  assert.ok(ahead.length >= endX - axis.xs[axis.xs.length - 1] - 1);
  assert.ok(ahead.every((s) => ![0, 6].includes(new Date(s.time * 1000).getUTCDay())), "the days ahead are weekdays");
  const fan = spec.panes[0].decor?.fills ?? [];
  assert.equal(fan.length, 2);
  assert.deepEqual(fan[0].pts[1], { at: endX - axis.xs[0], lo: 40, hi: 60 });
  assert.ok(spec.extend.includes(40) && spec.extend.includes(60));
});

test("item 2: the verdict band's runs and change marks land on their days, in BUY, sell and NOT A BUY colours", () => {
  const inp = input({ span: "daily" });
  const rows = inp.data.filter((r) => !r.gap);
  const day = (i: number) => new Date(rows[i].t).toISOString().slice(0, 10);
  const spec = pricePlot({ ...inp, verdict: { runs: [{ from: day(0), to: day(12), state: "buy" }, { from: day(13), to: day(20), state: "sell" }, { from: day(21), to: day(22), state: "none" }], changes: [{ day: day(13), to: "not" }] } }, PAL, { pan: false });
  const foot = spec.panes[0].decor?.foot;
  assert.ok(foot);
  assert.equal(foot.runs.length, 2);
  assert.match(foot.runs[0].color, new RegExp(`, ${BAND.buy.alpha}\\)$`));
  assert.equal(foot.marks.length, 1);
  assert.equal(tokenAt(foot.marks[0].color), "muted");
});

test("item 4: every colour the chart draws is a site token (CSS written out, so Tailwind keeps it), legible on the card in both themes", () => {
  for (const k of CHART_TOKENS) assert.equal(tokenOf(CHART_VARS[k]), k);
  assert.equal(tokenOf("var(--color-series-amber)"), "series-amber");
  assert.equal(tokenOf("#123456"), null);
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const themes = themesOf(css);
  for (const [name, t] of Object.entries(themes)) {
    for (const k of CHART_TOKENS) assert.ok(t[k], `${name}: ${k} is a token`);
    // Marks, lines and candles: 3:1 on the card (WCAG's graphics contrast); the axis words: 4.5:1.
    for (const k of CHART_TOKENS.filter((x) => x.startsWith("series-") || ["up", "down", "fg", "primary", "chart-price", "info", "warn"].includes(x))) assert.ok(contrast(t[k], t.surface) >= 3, `${name}: ${k} ${contrast(t[k], t.surface).toFixed(2)}`);
    assert.ok(contrast(t.muted, t.surface) >= 4.5, `${name}: axis words`);
  }
  // No colour is written in the drawing code: the drawing modules carry no hex or rgb literal of their own.
  for (const f of ["price-plot.ts", "lwc-adapter.ts", "lwc-apply.ts", "chart-palette.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /["'`]#[0-9a-f]{3,8}["'`]/i, f);
    assert.doesNotMatch(src, /["'`]rgba?\(\d/i, f);
  }
});

test("the drawn figures' words: prices and volumes as the chart's read-out writes them", () => {
  assert.equal(num(1234.5, 2), "1,234.50");
  assert.equal(num(null), "–");
  assert.equal(big(12_345), "12.3K");
  assert.equal(big(2_500_000_000), "2.50B");
});

test("charts2-b item 7: the live page's SPY chart on the same builder: VWAP dashed, the previous close, a release mark ahead", async () => {
  const { basicPlotInput } = await import("./price-plot.ts");
  const FIVE = 5 * 60_000;
  const open = Date.parse("2026-12-18T14:30:00Z");
  const rows = Array.from({ length: 30 }, (_, i) => ({ t: open + i * FIVE, x: i, c: 600 + i * 0.1, vwap: 600 + i * 0.05 }));
  const end = open + 77 * FIVE;
  const spec = pricePlot(basicPlotInput({ key: "SPY", data: rows, barMs: FIVE, tz: TZ, span: "1D", zoneLabel: "ET", until: 29 + 47, lines: [{ id: "vwap", key: "vwap", color: "primary", width: 1, dash: "dash" }], prevClose: { price: 599, words: "previous close 599.00" }, events: [{ t: open - 60 * 60_000, text: "CPI" }, { t: open + 40 * FIVE, text: "Fed minutes" }, { t: end + 10 * FIVE, text: "Later" }] }), PAL, { pan: true });
  assert.equal(spec.slots.length, 30 + 47, "the axis runs to the session's end");
  assert.equal(spec.pan, true);
  const vwap = spec.series.find((s) => s.id === "vwap");
  assert.ok(vwap && vwap.type === "line" && vwap.dash === "dash" && tokenAt(vwap.color) === "primary");
  assert.ok(spec.levels.some((l) => l.price === 599));
  const v = spec.panes[0].decor?.vlines ?? [];
  assert.deepEqual(v.map((l) => [l.at, l.label]), [[0, "CPI"], [40, "Fed minutes"]], "a release before the open marks the first bar; one past the end is not drawn");
  assert.equal(spec.series.find((s) => s.id === "price")?.type, "area", "a line, not candles");
});

test("charts2-b item 7: a stored close history: one place per point, log scale when asked, no volume pane", async () => {
  const { basicPlotInput } = await import("./price-plot.ts");
  const day = 86_400_000;
  const pts = Array.from({ length: 50 }, (_, i) => ({ t: Date.parse("2020-01-01T00:00:00Z") + i * 7 * day, x: i, c: 10 * 1.02 ** i }));
  const spec = pricePlot(basicPlotInput({ key: "0", data: pts, barMs: null, tz: null, span: "daily", zoneLabel: "UTC", log: true }), PAL, { pan: true });
  assert.equal(spec.slots.length, 50);
  assert.equal(spec.log, true);
  assert.equal(spec.panes.length, 1);
  assert.equal(spec.levels.length, 0);
});

test("charts2-b item 7: every price-over-time chart on the market pages draws with the one engine", () => {
  for (const f of ["components/ms-explorer.tsx", "components/live-now.tsx"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /from "recharts"/, f);
    assert.match(src, /<PriceLineChart/, f);
  }
  const line = readFileSync(new URL("../components/price-line-chart.tsx", import.meta.url), "utf8");
  assert.match(line, /pricePlot\(input, palette, \{ pan: true \}\)/);
  assert.match(line, /const LwcPlot = lazy\(\(\) => import\("@\/components\/lwc-plot"\)\);/);
  // Only the engine module imports the library, only the lazily loaded plot imports the engine (never on a page without
  // a chart, never on the server).
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const root = fileURLToPath(new URL("..", import.meta.url));
  const code = walk(root).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  assert.deepEqual(code.filter((f) => /from "lightweight-charts"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length)), ["lib/lwc-apply.ts"]);
  assert.deepEqual(code.filter((f) => /from "@\/lib\/lwc-apply"|from "\.\/lwc-apply(\.ts)?"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length)), ["components/lwc-plot.tsx"]);
  assert.deepEqual(code.filter((f) => /from "@\/components\/lwc-plot"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length)), []);
  const pc = readFileSync(new URL("../components/price-chart.tsx", import.meta.url), "utf8");
  assert.match(pc, /const LwcPlot = lazy\(\(\) => import\("@\/components\/lwc-plot"\)\);/);
});

// node --experimental-strip-types --test src/lib/lwc-smoke.test.ts
// charts2 item 8: the chart engine itself, run on a stand-in page (fake-dom.ts: elements, events and a canvas that
// records its calls, no browser): a fixture plot makes a chart, lays out its panes, paints candles, levels and the
// attribution link, answers the crosshair with the drawn bar under it, and is removed cleanly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, type FakeElement } from "./fake-dom.ts";

test("item 8: a fixture plot draws on the engine's canvases: panes, candles, the previous close, the TradingView link", async () => {
  const dom = installFakeDom({ width: 720, height: 344 });
  let made: { remove(): void } | null = null;
  try {
    const { PlotEngine } = await import("./lwc-apply.ts");
    const { pricePlot } = await import("./price-plot.ts");
    const { PAL, fixtureInput } = await import("./price-plot.fixture.ts");
    const box = dom.doc.createElement("div") as unknown as FakeElement;
    box.box = { width: 720, height: 344 };
    dom.doc.body.appendChild(box);
    const hovers: unknown[] = [];
    const geos: Array<{ width: number; height: number; barPx: number }> = [];
    const engine = new PlotEngine(box as unknown as HTMLElement, { onHover: (h) => hovers.push(h), onGeo: (g) => geos.push(g) });
    made = engine;
    const spec = pricePlot(fixtureInput(), PAL, { pan: false });
    engine.apply(spec);
    await dom.pump(8);
    assert.equal(engine.chart.panes().length, 2, "price and volume panes");
    const canvases = box.all().filter((e) => e.tagName === "CANVAS");
    assert.ok(canvases.length >= 4, `canvases: ${canvases.length}`);
    const calls = canvases.flatMap((c) => c.log);
    assert.ok(calls.some(([m]) => m === "fillRect"), "something is painted");
    // The candles in the site's colours (filled down bodies; up and down wicks), the grid and the newest-price tag.
    const fills = new Set(calls.filter(([m]) => m === "fillStyle").map(([, v]) => String(v).toLowerCase()));
    const strokes = new Set(calls.filter(([m]) => m === "strokeStyle").map(([, v]) => String(v).toLowerCase()));
    const seen = new Set([...fills, ...strokes]);
    for (const k of ["up", "down"] as const) assert.ok(seen.has(PAL[k].toLowerCase()), `${k} candles drawn (${[...seen].join(" ")})`);
    // The page's own layer (DecorLayer): the dotted line between sessions, in the border token.
    assert.ok(seen.has(PAL.border.toLowerCase()), "the session separators are drawn");
    assert.ok(calls.some(([m, d]) => m === "setLineDash" && Array.isArray(d) && d.length === 2), "dotted");
    // The attribution link the licence asks for: an anchor to tradingview.com inside the chart.
    const link = box.all().find((e) => e.tagName === "A");
    assert.ok(link, "the TradingView attribution link is drawn");
    assert.match(String((link as unknown as { href: string }).href), /^https:\/\/www\.tradingview\.com\//);
    // The geometry the page's overlays use: the price pane's size and a bar's width.
    assert.ok(geos.length >= 1);
    const g = geos[geos.length - 1];
    assert.ok(g.width > 0 && g.height > 0, JSON.stringify(g));
    // The keyboard crosshair on the newest bar, then cleared.
    engine.crosshairAt(spec.slots.filter((s) => s.row != null).length - 1);
    engine.crosshairAt(null);
    // A second spec of the same view keeps the series (new data in place), a new shape rebuilds them.
    engine.apply(pricePlot(fixtureInput({ candles: false }), PAL, { pan: false }));
    await dom.pump(2);
    engine.remove();
    made = null;
    await dom.pump(2);
    assert.equal(box.children.length, 0, "the chart's elements are removed with it");
  } finally {
    if (made) made.remove();
    await dom.pump(2);
    dom.undo();
  }
});

test("charts2-b item 1: pan and zoom: drag, wheel and pinch on; a zoom shows the reset; a finger reading the crosshair stops the drag", async () => {
  const dom = installFakeDom({ width: 720, height: 344 });
  let made: { remove(): void } | null = null;
  try {
    const { PlotEngine } = await import("./lwc-apply.ts");
    const { pricePlot } = await import("./price-plot.ts");
    const { PAL, fixtureInput } = await import("./price-plot.fixture.ts");
    const box = dom.doc.createElement("div") as unknown as FakeElement;
    box.box = { width: 720, height: 344 };
    dom.doc.body.appendChild(box);
    const geos: Array<{ zoomed: boolean; barPx: number }> = [];
    const engine = new PlotEngine(box as unknown as HTMLElement, { onHover: () => {}, onGeo: (g) => geos.push(g) });
    made = engine;
    engine.apply(pricePlot(fixtureInput(), PAL, { pan: true }));
    await dom.pump(6);
    // The engine's options as it keeps them (each a set of switches once given as one).
    type Opts = { handleScroll: Record<string, unknown>; handleScale: Record<string, unknown>; kineticScroll: Record<string, unknown> };
    const opts = () => engine.chart.options() as unknown as Opts;
    const o = opts();
    assert.equal(o.handleScroll.pressedMouseMove, true);
    assert.equal(o.handleScroll.horzTouchDrag, true);
    assert.equal(o.handleScroll.vertTouchDrag, false, "an up-and-down drag scrolls the page");
    assert.equal(o.handleScale.pinch, true);
    assert.equal(o.handleScale.mouseWheel, true);
    assert.equal(o.kineticScroll.touch, true);
    assert.equal(geos.at(-1)?.zoomed, false, "the whole window at first");
    const wide = geos.at(-1)!.barPx;
    engine.chart.timeScale().setVisibleLogicalRange({ from: 40, to: 64 });
    await dom.pump(4);
    assert.equal(geos.at(-1)?.zoomed, true, "zoomed: the reset button shows");
    assert.ok(geos.at(-1)!.barPx > wide * 2, "each bar has more room");
    engine.setReading(true);
    assert.equal(opts().handleScroll.horzTouchDrag, false, "reading: a sideways drag moves the crosshair");
    engine.setReading(false);
    assert.equal(opts().handleScroll.horzTouchDrag, true);
    engine.reset();
    await dom.pump(4);
    assert.equal(geos.at(-1)?.zoomed, false, "reset: the whole window again");
    // Without pan (the price chart's part-a behaviour), nothing moves the plot.
    engine.apply(pricePlot(fixtureInput(), PAL, { pan: false }));
    assert.equal(opts().handleScroll.pressedMouseMove, false);
    engine.remove();
    made = null;
    await dom.pump(2);
  } finally {
    if (made) made.remove();
    await dom.pump(2);
    dom.undo();
  }
});

test("charts3 item 6: the legend draws the newest bar's figures and each line's value, then the hovered bar's", async () => {
  const dom = installFakeDom({ width: 720, height: 344 });
  let made: { remove(): void } | null = null;
  try {
    const { PlotEngine } = await import("./lwc-apply.ts");
    const { pricePlot, num } = await import("./price-plot.ts");
    const { PAL, fixtureInput } = await import("./price-plot.fixture.ts");
    const box = dom.doc.createElement("div") as unknown as FakeElement;
    box.box = { width: 720, height: 344 };
    dom.doc.body.appendChild(box);
    const engine = new PlotEngine(box as unknown as HTMLElement, { onHover: () => {} });
    made = engine;
    const inp = fixtureInput({ legendTitle: "CAL · 30-minute", watermark: "CAL", lines: [{ id: "sma20", key: "sma20", color: "series-amber", width: 2, label: "SMA 20" }] });
    const spec = pricePlot(inp, PAL, { pan: false });
    engine.apply(spec);
    await dom.pump(8);
    const rows = inp.data.filter((r) => !r.gap) as Array<Record<string, number>>;
    const lastRow = rows[rows.length - 1];
    const words = (lg: ReturnType<typeof engine.legendRows>) => (lg?.rows ?? []).map((r) => r.map((x) => x.text).join(" "));
    const now = words(engine.legendRows());
    assert.equal(now[0], `CAL · 30-minute O ${num(lastRow.o, 3)} H ${num(lastRow.h, 3)} L ${num(lastRow.l, 3)} C ${num(lastRow.c, 3)} Vol ${(lastRow.v / 1e3).toFixed(1)}K`);
    assert.equal(now[1], `SMA 20 ${num(lastRow.sma20, 3)}`);
    // Each line's words are in its own colour.
    assert.equal(engine.legendRows()?.rows[1][0].color, PAL["series-amber"]);
    // Drawn on the canvas, with the watermark.
    const texts = box.all().filter((e) => e.tagName === "CANVAS").flatMap((c) => c.log).filter(([m]) => m === "fillText").map(([, t]) => String(t));
    assert.ok(texts.includes("CAL · 30-minute"), texts.join("|"));
    assert.ok(texts.includes("CAL"), "the watermark");
    // The keyboard crosshair on bar 10: the legend follows it.
    engine.crosshairAt(10);
    assert.match(words(engine.legendRows())[0], new RegExp(`C ${num(rows[10].c, 3).replace(".", "\\.")} `));
    engine.crosshairAt(null);
    assert.equal(words(engine.legendRows())[0], now[0]);
    engine.remove();
    made = null;
  } finally {
    if (made) made.remove();
    await dom.pump(2);
    dom.undo();
  }
});

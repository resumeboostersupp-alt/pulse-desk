// charts2 (owner 2026-12-22: "Please make the charts really good"): the price chart drawn by TradingView's
// lightweight-charts, a canvas engine built for financial candles. This file and src/components/lwc-plot.tsx are the
// only ones that import the library; the price chart loads them lazily (React.lazy), so a page with no chart never
// downloads it and the server never runs it (it needs a window and a canvas). What it draws comes in a PlotSpec
// (lwc-spec.ts), built from charts1's rows on its session axis (price-plot.ts, lwc-adapter.ts): this file places nothing
// and works out no figure. The engine draws at the screen's own pixel ratio, so candles and lines stay sharp on retina.
//
// Third-party notice (Apache License 2.0, section 4(d)), reproduced from the library's NOTICE file:
//   TradingView Lightweight Charts™
//   Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/
// The chart keeps the library's attribution link to https://www.tradingview.com/ (layout.attributionLogo, on), and the
// method fold under every price chart names the library and its licence.
import {
  AreaSeries,
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TrackingModeExitMode,
  createChart,
  createSeriesMarkers,
  type AutoscaleInfo,
  type IChartApi,
  type IPriceLine,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type Logical,
  type MouseEventParams,
  type SeriesAttachedParameter,
  type SeriesMarker,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { crosshairTime, placePx, rowAtLogical, tickLabel, type MarkKind } from "./lwc-adapter.ts";
import type { DecorSpec, Dash, PlotGeo, PlotHover, PlotSpec, SeriesSpec } from "./lwc-spec.ts";

const DASH: Record<Dash, LineStyle> = { solid: LineStyle.Solid, dot: LineStyle.Dotted, dash: LineStyle.Dashed, wide: LineStyle.LargeDashed, sparse: LineStyle.SparseDotted };
/** The series the crosshair, the markers and the price pane's layer belong to. */
export const PRICE = "price";

type Draw = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Entry = { spec: SeriesSpec; api: ISeriesApi<SeriesType> };

/** One canvas layer per pane: shaded stretches, bands, the levels' words, the verdict band, volume by price, cut marks. */
export class DecorLayer implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time> | null = null;
  private readonly views: readonly IPrimitivePaneView[];
  private decor: DecorSpec;
  private font: string;
  constructor(decor: DecorSpec, font: string) {
    this.decor = decor;
    this.font = font;
    this.views = [
      { zOrder: () => "bottom", renderer: () => ({ draw: (t) => this.draw(t, "back") }) },
      { zOrder: () => "top", renderer: () => ({ draw: (t) => this.draw(t, "front") }) },
    ];
  }
  set(decor: DecorSpec, font: string) {
    this.decor = decor;
    this.font = font;
    this.param?.requestUpdate();
  }
  attached(p: SeriesAttachedParameter<Time>) {
    this.param = p;
  }
  detached() {
    this.param = null;
  }
  paneViews() {
    return this.views;
  }
  private draw(target: Draw, layer: "back" | "front") {
    const p = this.param;
    if (!p) return;
    const ts = p.chart.timeScale();
    const xAt = (place: number) => placePx(place, (s) => ts.logicalToCoordinate(s as Logical));
    const yAt = (v: number) => p.series.priceToCoordinate(v);
    const d = this.decor;
    target.useBitmapCoordinateSpace(({ context: c, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const W = bitmapSize.width;
      const H = bitmapSize.height;
      const font = (px: number) => `${Math.round(px * vr)}px ${this.font}`;
      const slotPx = Math.max(1, Math.abs((xAt(1) ?? 1) - (xAt(0) ?? 0)));
      c.save();
      if (layer === "back") {
        for (const b of d.vbands ?? []) {
          const a = xAt(b.from);
          const z = xAt(b.to);
          if (a == null || z == null) continue;
          const x0 = Math.round(Math.min(a, z) * hr);
          const x1 = Math.round(Math.max(a, z) * hr);
          c.fillStyle = b.color;
          c.fillRect(x0, 0, Math.max(1, x1 - x0), H);
          if (b.label && x1 - x0 > 40 * hr) {
            c.fillStyle = b.labelColor ?? b.color;
            c.font = font(9);
            c.textBaseline = "top";
            c.fillText(b.label, x0 + 3 * hr, 3 * vr);
          }
        }
        for (const b of d.ybands ?? []) {
          const a = yAt(b.hi);
          const z = yAt(b.lo);
          if (a == null || z == null) continue;
          const y0 = Math.round(Math.min(a, z) * vr);
          const y1 = Math.round(Math.max(a, z) * vr);
          c.fillStyle = b.color;
          c.fillRect(0, y0, W, Math.max(1, y1 - y0));
          if (b.label) {
            c.fillStyle = b.labelColor ?? b.color;
            c.font = font(10);
            c.textAlign = "right";
            c.textBaseline = "top";
            c.fillText(b.label, W - 4 * hr, y0 + 2 * vr);
            c.textAlign = "left";
          }
        }
        for (const f of d.fills ?? []) {
          // One shape per unbroken stretch: along the upper edge and back along the lower.
          let run: Array<{ x: number; hi: number; lo: number }> = [];
          const edge = (k: "hi" | "lo") => {
            c.beginPath();
            run.forEach((q, i) => (i ? c.lineTo(q.x, q[k]) : c.moveTo(q.x, q[k])));
            c.stroke();
          };
          const flush = () => {
            if (run.length > 1) {
              c.beginPath();
              run.forEach((q, i) => (i ? c.lineTo(q.x, q.hi) : c.moveTo(q.x, q.hi)));
              for (let i = run.length - 1; i >= 0; i--) c.lineTo(run[i].x, run[i].lo);
              c.closePath();
              c.fillStyle = f.color;
              c.fill();
              if (f.edge) {
                c.strokeStyle = f.edge;
                c.lineWidth = Math.max(1, Math.round(hr));
                c.setLineDash(f.edgeDash ? [4 * hr, 3 * hr] : []);
                edge("hi");
                edge("lo");
                c.setLineDash([]);
              }
            }
            run = [];
          };
          for (const q of f.pts) {
            const x = q ? xAt(q.at) : null;
            const hi = q ? yAt(q.hi) : null;
            const lo = q ? yAt(q.lo) : null;
            if (x == null || hi == null || lo == null) {
              flush();
              continue;
            }
            run.push({ x: x * hr, hi: hi * vr, lo: lo * vr });
          }
          flush();
        }
        for (const l of d.vlines ?? []) {
          const x = xAt(l.at);
          if (x == null) continue;
          const px = Math.round(x * hr) + 0.5;
          c.strokeStyle = l.color;
          c.lineWidth = 1;
          c.setLineDash([2 * vr, 3 * vr]);
          c.beginPath();
          c.moveTo(px, 0);
          c.lineTo(px, H);
          c.stroke();
          c.setLineDash([]);
          if (l.label) {
            c.fillStyle = l.labelColor ?? l.color;
            c.font = font(9);
            c.textBaseline = "top";
            c.fillText(l.label, px + 3 * hr, 3 * vr);
          }
        }
        if (d.profile) {
          const room = W * 0.22;
          c.fillStyle = d.profile.color;
          for (const r of d.profile.rows) {
            const a = yAt(r.hi);
            const z = yAt(r.lo);
            if (a == null || z == null) continue;
            const len = r.share * room;
            c.fillRect(W - len, Math.min(a, z) * vr, len, Math.max(vr, Math.abs(z - a) * vr - vr));
          }
        }
        if (d.corner) {
          const x = xAt(d.corner.from);
          if (x != null && W - x * hr > 60 * hr) {
            c.fillStyle = d.corner.color;
            c.font = font(9);
            c.textAlign = "right";
            c.textBaseline = "top";
            c.fillText(d.corner.text, W - 4 * hr, 3 * vr);
          }
        }
      } else {
        for (const t of d.texts ?? []) {
          const y = yAt(t.price);
          if (y == null) continue;
          c.font = font(9);
          const w = c.measureText(t.text).width;
          const top = t.below ? y * vr + 2 * vr : y * vr - 14 * vr;
          c.fillStyle = t.bg;
          c.fillRect(2 * hr, top, w + 8 * hr, 12 * vr);
          c.fillStyle = t.color;
          c.textBaseline = "middle";
          c.fillText(t.text, 6 * hr, top + 6 * vr);
        }
        if (d.foot) {
          const y = H - 6 * vr;
          const half = Math.max(0.5, slotPx / 2);
          for (const r of d.foot.runs) {
            const a = xAt(r.from);
            const z = xAt(r.to);
            if (a == null || z == null) continue;
            c.fillStyle = r.color;
            c.fillRect((a - half) * hr, y, Math.max(1, (z - a + 2 * half) * hr), 6 * vr);
          }
          for (const m of d.foot.marks) {
            const x = xAt(m.at);
            if (x == null) continue;
            c.fillStyle = m.color;
            c.beginPath();
            const tip = m.up ? y - 9 * vr : y - 2 * vr;
            const base = m.up ? y - 2 * vr : y - 9 * vr;
            c.moveTo((x - 4) * hr, base);
            c.lineTo((x + 4) * hr, base);
            c.lineTo(x * hr, tip);
            c.closePath();
            c.fill();
          }
        }
        for (const m of d.cuts ?? []) {
          const x = xAt(m.at);
          if (x == null) continue;
          const w = Math.max(3, Math.min(15, slotPx * 0.72));
          c.fillStyle = m.color;
          c.fillRect(Math.round((x - w / 2 - 1) * hr), 0, Math.round((w + 2) * hr), Math.max(1, Math.round(vr)));
        }
      }
      c.restore();
    });
  }
}

function addSeries(chart: IChartApi, s: SeriesSpec, fmt: (v: number) => string): ISeriesApi<SeriesType> {
  const common = { lastValueVisible: false, priceLineVisible: false, priceFormat: { type: "custom" as const, formatter: fmt, minMove: 1e-9 } };
  if (s.type === "candles")
    return chart.addSeries(CandlestickSeries, { ...common, upColor: "transparent", downColor: s.down, borderUpColor: s.up, borderDownColor: s.down, wickUpColor: s.up, wickDownColor: s.down, borderVisible: true }, s.pane) as ISeriesApi<SeriesType>;
  if (s.type === "area") return chart.addSeries(AreaSeries, { ...common, lineColor: s.color, topColor: s.top, bottomColor: s.bottom, lineWidth: s.width as 1 | 2, crosshairMarkerRadius: 3 }, s.pane) as ISeriesApi<SeriesType>;
  if (s.type === "hist") return chart.addSeries(HistogramSeries, { ...common, color: s.color, base: 0 }, s.pane) as ISeriesApi<SeriesType>;
  return chart.addSeries(LineSeries, { ...common, color: s.color, lineWidth: s.width as 1 | 2, lineStyle: DASH[s.dash ?? "solid"], crosshairMarkerVisible: !!s.marker, priceScaleId: s.scale ?? "right" }, s.pane) as ISeriesApi<SeriesType>;
}

/** The series' shape: a change in any of these rebuilds the series; anything else is new data and colours in place. */
export const shapeOf = (spec: Pick<PlotSpec, "series" | "panes">): string => spec.series.map((s) => `${s.id}:${s.type}:${s.pane}:${s.type === "line" ? (s.scale ?? "right") : ""}`).join("|") + `#${spec.panes.length}`;

/** The left price scale's width (only the Bollinger pane has one, but it moves every pane's plot right). */
function leftOf(c: IChartApi): number {
  const w = c.chartElement().clientWidth - c.timeScale().width() - c.priceScale("right", 0).width();
  return Math.max(0, Math.round(w));
}

export type PlotEvents = {
  onHover: (h: PlotHover) => void;
  onGeo?: (g: PlotGeo) => void;
  /** A click or tap on a marker with an id (a catalyst's ring on the price). */
  onClickObject?: (id: string) => void;
};

/** The chart in a box: made once, given each new spec, removed with its component. */
export class PlotEngine {
  readonly chart: IChartApi;
  private readonly box: HTMLElement;
  private events: PlotEvents;
  private spec: PlotSpec | null = null;
  private readonly entries = new Map<string, Entry>();
  private lines: Array<{ api: ISeriesApi<SeriesType>; line: IPriceLine }> = [];
  private markers: { api: ISeriesApi<SeriesType>; plugin: ISeriesMarkersPluginApi<Time> } | null = null;
  private readonly layers = new Map<number, { api: ISeriesApi<SeriesType>; layer: DecorLayer }>();
  private shape = "";
  private viewKey = "";
  private frame = 0;
  private version = 0;

  constructor(box: HTMLElement, events: PlotEvents) {
    this.box = box;
    this.events = events;
    this.chart = createChart(box, {
      autoSize: true,
      layout: { attributionLogo: true, background: { color: "transparent" }, fontSize: 10, panes: { enableResize: false } },
      grid: { vertLines: { visible: false } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { style: LineStyle.Dashed, width: 1 }, horzLine: { style: LineStyle.Dashed, width: 1 } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.12 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, minBarSpacing: 0.05, lockVisibleTimeRangeOnResize: true },
      trackingMode: { exitMode: TrackingModeExitMode.OnNextTap },
      handleScroll: false,
      handleScale: false,
    });
    this.chart.subscribeCrosshairMove(this.move);
    this.chart.subscribeClick(this.click);
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(this.geo);
    this.chart.timeScale().subscribeSizeChange(this.resized);
    // The box's height changes too (a pane switched on, a phone turned): the price pane takes the difference.
    if (typeof ResizeObserver !== "undefined") {
      this.boxWatch = new ResizeObserver(this.resized);
      this.boxWatch.observe(box);
    }
  }

  private boxWatch: ResizeObserver | null = null;

  setEvents(events: PlotEvents) {
    this.events = events;
  }

  private readonly move = (p: MouseEventParams<Time>) => {
    if (!this.spec) return;
    const i = rowAtLogical(this.spec.slots, p.logical ?? null);
    const id = p.hoveredInfo?.objectId;
    this.events.onHover(i < 0 || !p.point ? null : { i, y: p.paneIndex === 0 ? p.point.y : null, x: p.point.x, touch: false, objectId: typeof id === "string" ? id : null });
  };

  private readonly click = (p: MouseEventParams<Time>) => {
    const id = p.hoveredInfo?.objectId;
    if (typeof id === "string") this.events.onClickObject?.(id);
  };

  /** The geometry for the page's overlays, at most once a frame. */
  private readonly geo = () => {
    if (this.frame || typeof requestAnimationFrame === "undefined") return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const price = this.entries.get(PRICE)?.api;
      if (!price || !this.events.onGeo) return;
      const ts = this.chart.timeScale();
      const size = this.chart.paneSize(0);
      const xAt = (place: number) => placePx(place, (s) => ts.logicalToCoordinate(s as Logical));
      const r = ts.getVisibleLogicalRange();
      const n = this.spec?.slots.length ?? 0;
      // The whole window shows slots 0 to n - 1 (half a slot either side); a pan or zoom leaves part of it out.
      const zoomed = !!r && n > 1 && (r.from > 0.5 || r.to < n - 1.5);
      this.events.onGeo({ left: leftOf(this.chart), xAt, yAt: (v) => price.priceToCoordinate(v), height: size.height, width: size.width, barPx: Math.abs((xAt(1) ?? 0) - (xAt(0) ?? 0)), version: ++this.version, zoomed });
    });
  };

  private readonly resized = () => {
    this.sizePanes();
    this.geo();
  };

  /** Each pane's share of the height: the lower panes their own px, the price pane the rest. */
  private sizePanes() {
    const s = this.spec;
    if (!s) return;
    const panes = this.chart.panes();
    const plot = Math.max(1, this.box.clientHeight - this.chart.timeScale().height());
    const fixed = s.panes.slice(1).reduce((n, p) => n + p.height, 0);
    s.panes.forEach((p, k) => panes[k]?.setStretchFactor(k === 0 ? Math.max(120, plot - fixed) : p.height));
  }

  /** Draws a spec: options and colours, then series, scales, levels, markers and layers (in place while the shape holds). */
  apply(spec: PlotSpec) {
    const c = this.chart;
    this.spec = spec;
    const col = spec.colors;
    c.applyOptions({
      layout: { textColor: col.text, fontFamily: col.font, panes: { separatorColor: col.border, separatorHoverColor: col.border } },
      grid: { horzLines: { color: col.grid } },
      crosshair: { vertLine: { color: col.cross, labelBackgroundColor: col.crossLabel }, horzLine: { color: col.cross, labelBackgroundColor: col.crossLabel } },
      rightPriceScale: { mode: spec.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal },
      timeScale: { timeVisible: spec.intraday, secondsVisible: false, rightOffset: spec.intraday ? 1 : 0, tickMarkFormatter: (t: Time, k: number) => tickLabel(t as number, k as MarkKind, spec.span) },
      // No priceFormatter here: it would override every pane's own (volume in K and M, RSI in whole numbers).
      localization: { timeFormatter: (t: Time) => crosshairTime(t as number, spec.intraday, spec.zoneLabel) },
    });
    this.setPan(spec.pan);
    const keep = this.viewKey === spec.key ? c.timeScale().getVisibleLogicalRange() : null;
    const nextShape = shapeOf(spec);
    if (nextShape !== this.shape) {
      for (const e of this.entries.values()) c.removeSeries(e.api);
      this.entries.clear();
      this.layers.clear();
      this.lines = [];
      this.markers = null;
      for (const s of spec.series) {
        const fmt = (s.type === "line" && s.scale === "left" ? spec.panes[s.pane]?.left?.format : spec.panes[s.pane]?.format) ?? String;
        this.entries.set(s.id, { spec: s, api: addSeries(c, s, fmt) });
      }
      this.shape = nextShape;
    }
    for (const s of spec.series) {
      const e = this.entries.get(s.id);
      if (!e) continue;
      e.spec = s;
      if (s.type === "candles") e.api.applyOptions({ downColor: s.down, borderUpColor: s.up, borderDownColor: s.down, wickUpColor: s.up, wickDownColor: s.down });
      else if (s.type === "area") e.api.applyOptions({ lineColor: s.color, topColor: s.top, bottomColor: s.bottom });
      else if (s.type === "hist") e.api.applyOptions({ color: s.color });
      else e.api.applyOptions({ color: s.color, lineStyle: DASH[s.dash ?? "solid"] });
      e.api.setData(s.data as never);
    }
    // Each pane's own series for its layer and levels: the price in the price pane, the first one elsewhere.
    const lead = new Map<number, ISeriesApi<SeriesType>>();
    const price = this.entries.get(PRICE)?.api;
    if (price) lead.set(0, price);
    for (const s of spec.series) if (!lead.has(s.pane)) lead.set(s.pane, this.entries.get(s.id)!.api);
    // Scales: fixed ends where the pane asks (RSI 0 to 100, volume 0 to its cut); the price pane keeps its levels in view.
    spec.panes.forEach((p, k) => {
      for (const s of spec.series) {
        if (s.pane !== k) continue;
        const ends = s.type === "line" && s.scale === "left" ? p.left?.range : p.range;
        const extra = k === 0 ? spec.extend : [];
        this.entries.get(s.id)!.api.applyOptions({ autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => widen(base(), ends ?? null, extra) });
      }
      if (k > 0) c.priceScale("right", k).applyOptions({ borderVisible: false, scaleMargins: { top: 0.12, bottom: p.range?.[0] === 0 && p.height < 80 ? 0 : 0.08 } });
      if (p.left) c.priceScale("left", k).applyOptions({ visible: true, borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } });
    });
    this.sizePanes();
    for (const l of this.lines) l.api.removePriceLine(l.line);
    this.lines = [];
    for (const l of spec.levels) {
      const api = lead.get(l.pane);
      if (!api) continue;
      this.lines.push({ api, line: api.createPriceLine({ price: l.price, color: l.color, lineStyle: DASH[l.dash], lineWidth: l.width ?? 1, axisLabelVisible: !!l.axis, axisLabelColor: l.axisColor ?? l.color, axisLabelTextColor: l.axisText ?? "", title: l.title ?? "" }) });
    }
    if (price) {
      const list: SeriesMarker<Time>[] = spec.markers.flatMap((m) => {
        const slot = spec.slots[m.slot];
        return slot ? [{ time: slot.time as Time, position: m.position, shape: m.shape, color: m.color, id: m.id, text: m.text, size: m.size ?? 1 }] : [];
      });
      if (!this.markers || this.markers.api !== price) this.markers = { api: price, plugin: createSeriesMarkers(price, list) };
      else this.markers.plugin.setMarkers(list);
    }
    spec.panes.forEach((p, k) => {
      const api = lead.get(k);
      if (!api) return;
      const cur = this.layers.get(k);
      if (cur && cur.api === api) cur.layer.set(p.decor ?? {}, col.font);
      else {
        const layer = new DecorLayer(p.decor ?? {}, col.font);
        api.attachPrimitive(layer);
        this.layers.set(k, { api, layer });
      }
    });
    // A new symbol, span or bar size shows the whole window; new bars of the same view keep it where it is.
    if (keep) c.timeScale().setVisibleLogicalRange(keep);
    else c.timeScale().fitContent();
    this.viewKey = spec.key;
    this.geo();
  }

  private pan = false;
  private reading = false;

  /**
   * charts2-b: pan and zoom. A mouse drags the plot sideways and zooms with the wheel (the page's own wheel filter, in
   * lwc-plot.tsx, lets an up-and-down wheel scroll the page and passes a pinch or a sideways swipe); a finger drags it
   * sideways with kinetic scroll and pinches to zoom; an up-and-down drag always scrolls the page. While a finger reads
   * the crosshair (after a tap) a sideways drag moves the crosshair instead.
   */
  setPan(on: boolean) {
    this.pan = on;
    const drag = on && !this.reading;
    this.chart.applyOptions({
      handleScroll: { mouseWheel: on, pressedMouseMove: on, horzTouchDrag: drag, vertTouchDrag: false },
      handleScale: { mouseWheel: on, pinch: on, axisPressedMouseMove: { time: on, price: false }, axisDoubleClickReset: { time: on, price: false } },
      kineticScroll: { touch: on, mouse: false },
    });
  }

  /** A finger reading the crosshair: sideways drags move it rather than the plot. */
  setReading(on: boolean) {
    if (this.reading === on) return;
    this.reading = on;
    this.setPan(this.pan);
  }

  get isReading() {
    return this.reading;
  }

  get canPan() {
    return this.pan;
  }

  /** Back to the whole window. */
  reset() {
    this.chart.timeScale().fitContent();
  }

  /** The crosshair on drawn bar i's close (the keyboard, a finger), or cleared. */
  crosshairAt(i: number | null) {
    const price = this.entries.get(PRICE);
    const s = this.spec;
    if (!price || !s) return;
    if (i == null) {
      this.chart.clearCrosshairPosition();
      return;
    }
    const slot = s.slots.findIndex((x) => x.row === i);
    const point = price.spec.data[slot] as { close?: number; value?: number } | undefined;
    const v = point?.close ?? point?.value;
    if (slot >= 0 && v != null) this.chart.setCrosshairPosition(v, s.slots[slot].time as Time, price.api);
  }

  /** The drawn bar under a point `x` px from the box's left edge, or -1. */
  rowAtX(x: number): number {
    if (!this.spec) return -1;
    return rowAtLogical(this.spec.slots, this.chart.timeScale().coordinateToLogical(x - leftOf(this.chart)));
  }

  remove() {
    if (this.frame && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(this.frame);
    this.chart.unsubscribeCrosshairMove(this.move);
    this.chart.unsubscribeClick(this.click);
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.geo);
    this.chart.timeScale().unsubscribeSizeChange(this.resized);
    this.boxWatch?.disconnect();
    this.chart.remove();
  }
}

/** A scale's range with fixed ends where given and widened to `extra` prices (the base range when neither applies). */
export function widen(a: AutoscaleInfo | null, ends: readonly [number | null, number | null] | null, extra: readonly number[]): AutoscaleInfo | null {
  if (!ends && !extra.length) return a;
  let lo = a?.priceRange?.minValue ?? Infinity;
  let hi = a?.priceRange?.maxValue ?? -Infinity;
  for (const v of extra) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (ends?.[0] != null) lo = ends[0];
  if (ends?.[1] != null) hi = ends[1];
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return a;
  return { priceRange: { minValue: lo, maxValue: hi }, margins: a?.margins };
}

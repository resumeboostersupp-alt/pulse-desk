// charts2: the price chart's drawing, as data for the chart engine (lwc-spec.ts PlotSpec). price-chart.tsx works out
// every figure (chart-rows.ts on the drawn bars, the summary, the levels, the bands) and decides what is switched on;
// this file only says how each is drawn and in which colour, so it can be checked on fixture bars without a browser
// (price-plot.test.ts). charts1's drawing, carried over one for one: candles (every up candle hollow, every down one
// filled) or the close line over its fill, the averages and bands, the volume pane scaled to its 98th percentile with
// cut bars marked and its 20-bar average, up to two lower panes, the previous close, the newest-price tag, the
// 52-week lines, pivots, Fibonacci levels, the buying window's zone, the tested range, the squeeze and its breaks, the
// verdict band, session shading, a dotted line at each new trading day, and the shaded days ahead.
import { aheadSlots, candleData, histData, lineData, rowSlots, slotsOf, withAlpha, HIDDEN, type PlotRow, type Slot } from "./lwc-adapter.ts";
import type { DecorSpec, LegendSpec, LevelSpec, MarkerSpec, PaneSpec, PlotColors, PlotSpec, SeriesSpec } from "./lwc-spec.ts";
import type { ChartToken, Palette } from "./chart-palette.ts";

const DASH = "–";
/** A price with `d` decimals ("1,234.50"), a dash for no number. */
export const num = (x: unknown, d = 2): string => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);
/** A volume or a dollar sum in K, M or B. */
export const big = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? DASH : Math.abs(x) >= 1e9 ? `${(x / 1e9).toFixed(2)}B` : Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : x.toFixed(0));
export const signedBig = (x: unknown): string => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "−" : "+"}${big(Math.abs(x))}` : DASH);

export type LineOn = { id: string; key: string; color: ChartToken; width: 1 | 2; dash?: "dash" | "dot"; /** charts3: its name in the legend ("SMA 20"). */ label?: string };
export type PaneOn = "rsi" | "stochRsi" | "macd" | "atr" | "adx" | "obv" | "bbands" | "cvd" | "funding" | "oi" | "etf";
export type SessionBand = { x1: number; x2: number; s: "pre" | "post" | "overnight" };

/** Everything the price chart has decided to draw, in its own terms (axis places are session-axis x values). */
export type PricePlotInput = {
  key: string;
  /** The plotted rows: drawn bars (with `c`) and the gap rows withBreaks put at holes, each with its axis place `x`. */
  data: readonly PlotRow[];
  barMs: number | null;
  tz: string | null;
  weekdays: boolean;
  span: "1D" | "5D" | "1M" | "daily";
  zoneLabel: string;
  /** The axis place the time axis runs to (the days ahead, the tested range's end), when past the last bar. */
  until: number | null;
  candles: boolean;
  log: boolean;
  /** Price-axis decimals. */
  yd: number;
  lines: readonly LineOn[];
  bollinger: boolean;
  donchian: boolean;
  ichimoku: boolean;
  squeezeRuns: ReadonlyArray<{ from: number; to: number }>;
  breakMarks: ReadonlyArray<{ t: number; up: boolean }>;
  cmp: boolean;
  rel: boolean;
  /** The tested 12-month range: its start row's time, its end's place and edges. */
  fan: { startT: number; endX: number; setClose: number; r80: readonly [number, number]; r50: readonly [number, number] } | null;
  windowZone: { low: number; past: number; anchor: number; label: string } | null;
  hl52: { high: number; low: number; tag: string } | null;
  pivots: Readonly<Record<"r2" | "r1" | "p" | "s1" | "s2", number>> | null;
  fibs: ReadonlyArray<{ level: number; price: number }>;
  prevClose: { price: number; words: string } | null;
  /** The newest price and what its tag's colour is judged against (the previous close or bar), or null for the plain price colour. */
  last: { price: number; ref: number | null; digits: number } | null;
  profile: ReadonlyArray<{ lo: number; hi: number; volume: number }>;
  verdict: { runs: ReadonlyArray<{ from: string; to: string; state: "buy" | "sell" | "not" | "none" }>; changes: ReadonlyArray<{ day: string; to: string }> } | null;
  /** Shaded "next 30 days" from the last bar, when there are flags ahead. */
  ahead: { text: string } | null;
  sessionBands: readonly SessionBand[];
  sessionNames: Readonly<Record<"pre" | "post" | "overnight", string>>;
  separators: readonly number[];
  vol: { cap: number | null; barWord: "bar" | "day" } | null;
  panes: readonly PaneOn[];
  /** Days (YYYY-MM-DD) kept bright with "only days with a catalyst"; null when the filter is off. */
  onlyDays: ReadonlySet<string> | null;
  dayOf: (t: number) => string;
  /** Forced closes on the newest bar (a coin): longs closed more (a red mark under the bar) or shorts. */
  liq: { longs: boolean } | null;
  /** Past catalysts' rings on the price: their bar's time and colour token. */
  rings: ReadonlyArray<{ t: number; tone: ChartToken; id: string }>;
  /** Events on the time axis (the day's economic releases on the live page): a dotted line at the bar with its words. */
  events?: ReadonlyArray<{ t: number; text: string }>;
  /** charts3: the symbol drawn faintly in the middle of the price pane. */
  watermark?: string;
  /** charts3: the legend's title ("CCL · 5-minute"); no legend without it. */
  legendTitle?: string;
};

/**
 * A plain price-over-time plot's input (the live page's SPY and QQQ, a stored close history): the price chart's own
 * drawing with only what is given switched on, so every price chart on the site has one engine and one look.
 */
export function basicPlotInput(o: Pick<PricePlotInput, "key" | "data" | "barMs" | "tz" | "span" | "zoneLabel"> & Partial<PricePlotInput>): PricePlotInput {
  return {
    weekdays: true,
    until: null,
    candles: false,
    log: false,
    yd: 2,
    lines: [],
    bollinger: false,
    donchian: false,
    ichimoku: false,
    squeezeRuns: [],
    breakMarks: [],
    cmp: false,
    rel: false,
    fan: null,
    windowZone: null,
    hl52: null,
    pivots: null,
    fibs: [],
    prevClose: null,
    last: null,
    profile: [],
    verdict: null,
    ahead: null,
    sessionBands: [],
    sessionNames: { pre: "Pre-market", post: "After hours", overnight: "Overnight" },
    separators: [],
    vol: null,
    panes: [],
    onlyDays: null,
    dayOf: (t) => new Date(t).toISOString().slice(0, 10),
    liq: null,
    rings: [],
    ...o,
  };
}

export const BAND: Readonly<Record<"buy" | "sell" | "not", { token: ChartToken; alpha: number }>> = { buy: { token: "up", alpha: 0.85 }, sell: { token: "down", alpha: 0.75 }, not: { token: "muted", alpha: 0.3 } };
/** The heights (px) of the volume pane and of each lower pane, and the price pane's own. */
export const PANE_PX = { price: 264, volume: 56, lower: 112, axis: 24 } as const;
/** charts3: the volume pane keeps at least a fifth of the plot's height (it was 56 px of a 472 px desktop plot). */
export const VOLUME_SHARE = 0.2;
/** charts3: how faint pre-market and after-hours bars are drawn, against the regular session's. */
export const EXT_ALPHA = 0.42;

const paneFormat = (p: PaneOn): ((v: number) => string) =>
  p === "obv" || p === "cvd" || p === "oi" || p === "etf" ? (v) => signedBig(v).replace(/^\+/, "") : p === "funding" ? (v) => `${(v * 100).toFixed(3)}%` : p === "bbands" ? (v) => `${Math.round(v * 100)}%` : (v) => num(v, p === "macd" || p === "atr" ? 2 : 0);

const PANE_LABEL: Readonly<Record<PaneOn, string>> = { rsi: "RSI 14", stochRsi: "Stoch RSI", macd: "MACD 12, 26, 9", atr: "ATR 14", adx: "ADX 14", obv: "OBV", bbands: "Bollinger %B and bandwidth", cvd: "Volume delta (OKX spot)", funding: "Funding (OKX perp)", oi: "Open interest (OKX)", etf: "ETF flows (US spot)" };

export function plotColors(pal: Palette): PlotColors {
  return { text: pal.muted, grid: pal["chart-grid"], border: pal.border, cross: withAlpha(pal.fg, 0.45), crossLabel: pal.fg, bg: pal.bg, surface: pal.surface, font: pal.font };
}

/** The PlotSpec for the price chart. */
export function pricePlot(inp: PricePlotInput, pal: Palette, o: { pan: boolean }): PlotSpec {
  const tok = (k: ChartToken, a = 1) => (a >= 1 ? pal[k] : withAlpha(pal[k], a));
  const plotRows = inp.data.filter((r) => r.gap || typeof r.c === "number");
  const rows = plotRows.filter((r) => !r.gap) as Array<PlotRow & Record<string, unknown>>;
  const x0 = plotRows.length ? plotRows[0].x : 0;
  const lastX = rows.length ? rows[rows.length - 1].x : 0;
  const slots: Slot[] = slotsOf(plotRows, { barMs: inp.barMs, tz: inp.tz, weekdays: inp.weekdays, ahead: aheadSlots(lastX, inp.until) });
  const at = (x: number) => x - x0;
  const slotOf = rowSlots(slots);
  const rowAtT = new Map(rows.map((r, i) => [r.t, i]));
  const placeOfT = (t: number): number | null => {
    const i = rowAtT.get(t);
    return i == null ? null : slotOf[i];
  };
  // charts3: the axis keeps at least the newest price's decimals (up to 2), so the newest-price tag never rounds ("31.5" for 31.46).
  const priceFmt = (v: number) => num(v, Math.max(inp.yd, Math.min(inp.last?.digits ?? 2, 2)));
  const series: SeriesSpec[] = [];
  const levels: LevelSpec[] = [];
  const markers: MarkerSpec[] = [];
  const decor: DecorSpec = {};
  const extend: number[] = [];

  // Pane 0: the overlays first, the price drawn over them.
  const value = (key: string) => (r: Record<string, unknown>) => r[key];
  const pair = (key: string, k: 0 | 1) => (r: Record<string, unknown>) => (Array.isArray(r[key]) ? (r[key] as number[])[k] : null);
  const edges: Array<{ key: string; fill: ChartToken; alpha: number; edge?: number }> = [];
  if (inp.ichimoku) edges.push({ key: "cloud", fill: "series-periwinkle", alpha: 0.15 });
  if (inp.bollinger) edges.push({ key: "bbBand", fill: "series-gold", alpha: 0.08, edge: 0.5 });
  const fills: NonNullable<DecorSpec["fills"]>[number][] = [];
  for (const e of edges) {
    fills.push({ pts: slots.map((s, i) => (s.row == null ? null : Array.isArray(rows[s.row][e.key]) ? { at: i, lo: (rows[s.row][e.key] as number[])[0], hi: (rows[s.row][e.key] as number[])[1] } : null)), color: tok(e.fill, e.alpha) });
    if (e.edge != null) {
      series.push({ id: `${e.key}-hi`, type: "line", pane: 0, data: lineData(slots, rows, pair(e.key, 1)), color: tok(e.fill, e.edge), width: 1 });
      series.push({ id: `${e.key}-lo`, type: "line", pane: 0, data: lineData(slots, rows, pair(e.key, 0)), color: tok(e.fill, e.edge), width: 1 });
    }
  }
  if (inp.fan) {
    const start = rows.findIndex((r) => r.t >= inp.fan!.startT);
    if (start >= 0) {
      const a = slotOf[start];
      const z = at(inp.fan.endX);
      const f = inp.fan;
      fills.push({ pts: [{ at: a, lo: f.setClose, hi: f.setClose }, { at: z, lo: f.r80[0], hi: f.r80[1] }], color: tok("primary", 0.08), edge: tok("primary", 0.5), edgeDash: true });
      fills.push({ pts: [{ at: a, lo: f.setClose, hi: f.setClose }, { at: z, lo: f.r50[0], hi: f.r50[1] }], color: tok("primary", 0.16), edge: tok("primary", 0.7) });
      extend.push(f.r80[0], f.r80[1]);
    }
  }
  if (fills.length) decor.fills = fills;
  if (inp.donchian) for (const k of ["dcUpper", "dcLower"]) series.push({ id: k, type: "line", pane: 0, data: lineData(slots, rows, value(k)), color: tok("series-teal"), width: 1 });
  if (inp.ichimoku) {
    series.push({ id: "tenkan", type: "line", pane: 0, data: lineData(slots, rows, value("tenkan")), color: tok("series-coral"), width: 1 });
    series.push({ id: "kijun", type: "line", pane: 0, data: lineData(slots, rows, value("kijun")), color: tok("series-periwinkle"), width: 1 });
  }
  // charts3: the averages and VWAP never stretch the price scale (an average far from the bars after a gap would squash them).
  for (const l of inp.lines) series.push({ id: l.id, type: "line", pane: 0, data: lineData(slots, rows, value(l.key)), color: tok(l.color), width: l.width, noScale: true, ...(l.dash ? { dash: l.dash } : {}) });
  if (inp.cmp) series.push({ id: "cmp", type: "line", pane: 0, data: lineData(slots, rows, value("cmp"), { join: true }), color: tok("series-orange"), width: 2 });
  if (inp.rel) series.push({ id: "rel", type: "line", pane: 0, data: lineData(slots, rows, value("rel"), { join: true }), color: tok("series-purple"), width: 1, dash: "dash" });

  // charts3: pre-market and after-hours bars (shown with "Extended hours") are their own faint series, left out of the
  // price scale's range, so the regular session sets the range and its candles keep their full colour.
  const isExt = (r: Record<string, unknown>) => typeof r.s === "string" && r.s !== "regular";
  const anyExt = rows.some(isExt);
  const regRows = anyExt ? rows.map((r) => (isExt(r) ? { ...r, c: null } : r)) : rows;
  const extRows = anyExt ? rows.map((r) => (isExt(r) ? r : { ...r, c: null })) : [];
  if (anyExt && inp.candles) series.push({ id: "ext", type: "candles", pane: 0, data: candleData(slots, extRows), up: tok("up", EXT_ALPHA), down: tok("down", EXT_ALPHA), noScale: true });
  else if (anyExt) series.push({ id: "ext", type: "line", pane: 0, data: lineData(slots, extRows, value("c")), color: tok("chart-price", EXT_ALPHA), width: 1, noScale: true });
  const only = inp.onlyDays;
  const dimmed = (r: Record<string, unknown>) => !!only && !only.has(inp.dayOf(r.t as number));
  if (inp.candles) {
    series.push({
      id: "price",
      type: "candles",
      pane: 0,
      data: candleData(slots, regRows, { dim: only ? (r) => (dimmed(r) ? { color: tok((r.c as number) >= ((r.o as number | null) ?? (r.c as number)) ? "up" : "down", 0.22), wick: tok((r.c as number) >= ((r.o as number | null) ?? (r.c as number)) ? "up" : "down", 0.22) } : null) : undefined }),
      up: tok("up"),
      down: tok("down"),
    });
  } else {
    series.push({ id: "price", type: "area", pane: 0, data: lineData(slots, regRows, value("c")), color: tok("chart-price", only ? 0.25 : 1), top: tok("chart-price", only ? 0.08 : 0.28), bottom: tok("chart-price", 0), width: 2 });
    // "Only days with a catalyst": each of those days' stretch of the line again at full strength.
    if (only)
      series.push({ id: "bright", type: "line", pane: 0, data: lineData(slots, rows, value("c"), { color: (_r, i) => (rows[i + 1] && only.has(inp.dayOf(rows[i + 1].t)) ? undefined : HIDDEN) }), color: tok("chart-price"), width: 2 });
  }

  // Levels and their words.
  const texts: NonNullable<DecorSpec["texts"]>[number][] = [];
  if (inp.prevClose) {
    levels.push({ pane: 0, price: inp.prevClose.price, color: tok("muted"), dash: "dash" });
    texts.push({ price: inp.prevClose.price, text: inp.prevClose.words, color: tok("muted"), bg: tok("surface", 0.85) });
    extend.push(inp.prevClose.price);
  }
  if (inp.hl52) {
    levels.push({ pane: 0, price: inp.hl52.high, color: tok("up"), dash: "dot" });
    levels.push({ pane: 0, price: inp.hl52.low, color: tok("down"), dash: "dot" });
    texts.push({ price: inp.hl52.high, text: `${inp.hl52.tag} high ${num(inp.hl52.high, inp.last?.digits ?? 2)}`, color: tok("muted"), bg: tok("surface", 0.85), below: true });
    texts.push({ price: inp.hl52.low, text: `${inp.hl52.tag} low ${num(inp.hl52.low, inp.last?.digits ?? 2)}`, color: tok("muted"), bg: tok("surface", 0.85) });
  }
  if (inp.pivots) for (const k of ["r2", "r1", "p", "s1", "s2"] as const) levels.push({ pane: 0, price: inp.pivots[k], color: tok("series-copper", k === "p" ? 0.9 : 0.5), dash: "dot", title: `${k.toUpperCase()} ${num(inp.pivots[k], inp.last?.digits ?? 2)}` });
  for (const f of inp.fibs) {
    levels.push({ pane: 0, price: f.price, color: tok("series-khaki", 0.6), dash: "dash" });
    texts.push({ price: f.price, text: `${(f.level * 100).toFixed(1)}%`, color: tok("muted"), bg: tok("surface", 0.85) });
  }
  if (inp.windowZone) {
    const z = inp.windowZone;
    decor.ybands = [{ lo: z.low, hi: z.past, color: tok("up", 0.1), label: `${z.label}: ${num(z.low, inp.last?.digits ?? 2)}–${num(z.past, inp.last?.digits ?? 2)}`, labelColor: tok("muted") }];
    levels.push({ pane: 0, price: z.anchor, color: tok("up", 0.6), dash: "dash" });
    extend.push(z.low, z.past);
  }
  // The newest price: a tag on the price axis, green at or above what it is judged against, red below.
  if (inp.last) {
    const color = inp.last.ref == null ? tok("chart-price") : inp.last.price >= inp.last.ref ? tok("up") : tok("down");
    levels.push({ pane: 0, price: inp.last.price, color: withAlpha(color, 0.8), dash: "dot", axis: true, axisColor: color, axisText: tok("bg") });
    // charts3: the scale keeps the newest price in view (a faint after-hours bar may set it outside the regular range).
    extend.push(inp.last.price);
  }
  if (texts.length) decor.texts = texts;

  // Shaded stretches and the day lines.
  const vbands: NonNullable<DecorSpec["vbands"]>[number][] = [];
  // charts3: one low-contrast stretch per run (price-view.ts sessionRuns), its name once at its top left.
  for (const b of inp.sessionBands) vbands.push({ from: at(b.x1), to: at(b.x2), color: tok(b.s === "overnight" ? "series-slate" : "muted", b.s === "overnight" ? 0.1 : 0.07), label: inp.sessionNames[b.s], labelColor: tok("muted") });
  if (inp.bollinger) for (const q of inp.squeezeRuns) {
    const a = placeOfT(q.from);
    const z = placeOfT(q.to);
    if (a != null && z != null) vbands.push({ from: a - 0.5, to: z + 0.5, color: tok("series-gold", 0.14) });
  }
  if (inp.ahead && rows.length) {
    vbands.push({ from: at(lastX), to: slots.length - 1 + 0.5, color: tok("primary", 0.04) });
    decor.corner = { text: inp.ahead.text, color: tok("muted"), from: at(lastX) };
  }
  if (vbands.length) decor.vbands = vbands;
  const vlines: NonNullable<DecorSpec["vlines"]>[number][] = inp.separators.map((x) => ({ at: at(x), color: tok("border") }));
  for (const e of inp.events ?? []) {
    // An event between bars sits at the next bar's place (a release at 8:30 before a 9:30 open: the first bar).
    // One after the newest bar sits in the slots ahead, a bar apart (the rest of today's session on the live page).
    const i = rows.findIndex((r) => r.t >= e.t);
    const ahead = i < 0 && inp.barMs && rows.length ? slotOf[rows.length - 1] + (e.t - rows[rows.length - 1].t) / inp.barMs : null;
    const place = i >= 0 ? slotOf[i] : ahead != null && ahead <= slots.length - 1 ? ahead : null;
    if (place != null) vlines.push({ at: place, color: tok("primary", 0.7), label: e.text, labelColor: tok("muted") });
  }
  if (vlines.length) decor.vlines = vlines;
  if (inp.verdict && inp.verdict.runs.length) {
    const byDay = new Map(rows.map((r, i) => [inp.dayOf(r.t), slotOf[i]]));
    decor.foot = {
      runs: inp.verdict.runs.flatMap((r) => {
        if (r.state === "none") return [];
        const a = byDay.get(r.from);
        const z = byDay.get(r.to);
        return a == null || z == null ? [] : [{ from: a, to: z, color: tok(BAND[r.state].token, BAND[r.state].alpha) }];
      }),
      marks: (inp.verdict.changes.length <= 40 ? inp.verdict.changes : []).flatMap((c) => {
        const a = byDay.get(c.day);
        return a == null ? [] : [{ at: a, up: c.to === "buy", color: tok(c.to === "buy" ? "up" : "muted") }];
      }),
    };
  }
  if (inp.profile.length) {
    const maxV = Math.max(...inp.profile.map((p) => p.volume));
    if (maxV > 0) decor.profile = { rows: inp.profile.map((p) => ({ lo: p.lo, hi: p.hi, share: p.volume / maxV })), color: tok("muted", 0.18) };
  }

  // Markers on the price: the squeeze breaks, forced closes on the newest bar, past catalysts' rings.
  if (inp.bollinger) for (const m of inp.breakMarks) {
    const s = placeOfT(m.t);
    if (s != null) markers.push({ slot: s, position: m.up ? "belowBar" : "aboveBar", shape: m.up ? "arrowUp" : "arrowDown", color: tok(m.up ? "up" : "down") });
  }
  if (inp.liq && rows.length) markers.push({ slot: slotOf[rows.length - 1], position: inp.liq.longs ? "belowBar" : "aboveBar", shape: inp.liq.longs ? "arrowDown" : "arrowUp", color: tok(inp.liq.longs ? "down" : "up"), id: "liq" });
  for (const r of inp.rings) {
    const s = placeOfT(r.t);
    if (s != null) markers.push({ slot: s, position: "inBar", shape: "circle", color: tok(r.tone), id: r.id, size: 0.7 });
  }
  markers.sort((a, b) => a.slot - b.slot);

  const panes: PaneSpec[] = [{ height: 0, format: priceFmt, label: "Price", decor }];
  // The volume pane: bars coloured by an up or down bar (darker at twice the 20-bar average), its average as a line,
  // the scale's top at the 98th-percentile bar, and a taller bar cut there and marked.
  if (inp.vol) {
    const k = panes.length;
    const cap = inp.vol.cap;
    panes.push({ height: PANE_PX.volume, share: VOLUME_SHARE, format: (v) => big(v), range: [0, cap], label: "Volume", decor: { cuts: cap == null ? [] : rows.flatMap((r, i) => (typeof r.v === "number" && r.v > cap ? [{ at: slotOf[i], color: tok("fg") }] : [])) } });
    series.push({ id: "volume", type: "hist", pane: k, data: histData(slots, rows, (r) => (typeof r.v === "number" && r.v > 0 ? { value: r.v, color: tok(r.up ? "up" : "down", isExt(r) ? 0.28 : typeof r.relVol === "number" && r.relVol >= 2 ? 0.95 : 0.5) } : null)), color: tok("muted") });
    series.push({ id: "vAvg", type: "line", pane: k, data: lineData(slots, rows, value("vAvg")), color: tok("fg", 0.55), width: 1 });
  }
  for (const p of inp.panes) {
    const k = panes.length;
    const pane: PaneSpec = { height: PANE_PX.lower, format: paneFormat(p), label: `${PANE_LABEL[p]} pane` };
    const line = (id: string, key: string, color: ChartToken, width: 1 | 2 = 1, scale?: "left" | "right") => series.push({ id: `${p}:${id}`, type: "line", pane: k, data: lineData(slots, rows, value(key)), color: tok(color), width, scale });
    const lvl = (price: number, color: ChartToken, dash: "dash" | "solid" = "dash", title?: string) => levels.push({ pane: k, price, color: tok(color), dash, title });
    if (p === "rsi") {
      pane.range = [0, 100];
      line("rsi", "rsi", "primary");
      lvl(70, "down");
      lvl(30, "up");
    } else if (p === "stochRsi") {
      pane.range = [0, 100];
      line("k", "stochK", "primary");
      line("d", "stochD", "series-purple");
      lvl(80, "down");
      lvl(20, "up");
    } else if (p === "macd") {
      series.push({ id: "macd:hist", type: "hist", pane: k, data: histData(slots, rows, (r) => (typeof r.macdHist === "number" ? { value: r.macdHist, color: tok(r.macdHist >= 0 ? "up" : "down", 0.6) } : null)), color: tok("muted") });
      line("macd", "macd", "primary");
      line("signal", "macdSignal", "series-purple");
      lvl(0, "border", "solid");
    } else if (p === "atr") line("atr", "atr", "primary");
    else if (p === "adx") {
      pane.range = [0, null];
      line("adx", "adx", "fg");
      line("plus", "plusDI", "up");
      line("minus", "minusDI", "down");
      lvl(25, "border", "dash");
    } else if (p === "obv") line("obv", "obv", "primary");
    else if (p === "bbands") {
      line("pctB", "bbPctB", "primary");
      line("width", "bbWidth", "series-gold", 1, "left");
      pane.left = { format: (v) => `${(v * 100).toFixed(0)}%`, range: [0, null] };
      lvl(1, "up");
      lvl(0, "down");
      const sq: NonNullable<DecorSpec["vbands"]>[number][] = [];
      for (const q of inp.squeezeRuns) {
        const a = placeOfT(q.from);
        const z = placeOfT(q.to);
        if (a != null && z != null) sq.push({ from: a - 0.5, to: z + 0.5, color: tok("series-gold", 0.14) });
      }
      pane.decor = { vbands: sq };
    } else if (p === "cvd") {
      line("cvd", "cvdD", "primary");
      lvl(0, "border", "solid");
    } else if (p === "funding") {
      line("funding", "fundingD", "primary");
      lvl(0.0001, "down", "dash", "H8 line 0.01%");
      lvl(0, "border", "solid");
    } else if (p === "oi") line("oi", "oiD", "primary");
    else if (p === "etf") {
      series.push({ id: "etf:hist", type: "hist", pane: k, data: histData(slots, rows, (r) => (typeof r.etfD === "number" ? { value: r.etfD, color: tok(r.etfD < 0 ? "down" : "up") } : null)), color: tok("up") });
      lvl(0, "border", "solid");
    }
    panes.push(pane);
  }
  if (inp.watermark) decor.watermark = { text: inp.watermark, color: tok("fg", pal.scheme === "light" ? 0.05 : 0.04) };
  const legend: LegendSpec | undefined = inp.legendTitle
    ? {
        title: inp.legendTitle,
        ohlc: inp.candles,
        volume: inp.vol ? "volume" : null,
        items: [
          ...inp.lines.map((l) => ({ series: l.id, label: l.label ?? l.id, color: tok(l.color) })),
          ...(inp.cmp ? [{ series: "cmp", label: "Compare", color: tok("series-orange") }] : []),
        ],
        text: tok("fg"),
        muted: tok("muted"),
        up: tok("up"),
        down: tok("down"),
        price: (v) => num(v, inp.last?.digits ?? inp.yd),
      }
    : undefined;
  return { key: inp.key, slots, span: inp.span, intraday: inp.barMs != null, zoneLabel: inp.zoneLabel, log: inp.log, panes, series, levels, markers, extend, colors: plotColors(pal), pan: o.pan, ...(legend ? { legend } : {}) };
}

/** The plot's height in px: the price pane, the volume pane when there is one, each lower pane, and the time axis. */
export function plotHeight(o: { vol: boolean; panes: number }): number {
  return PANE_PX.price + PANE_PX.axis + (o.vol ? PANE_PX.volume : 0) + o.panes * PANE_PX.lower;
}

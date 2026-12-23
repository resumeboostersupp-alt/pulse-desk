// charts2: what the price chart asks the chart engine to draw (src/components/lwc-plot.tsx draws it). Plain data with
// concrete colours (chart-palette.ts reads them from the site's tokens), so the page builds it without the library and
// lwc-adapter.test.ts can check it on fixture bars. Places on the time axis are slot indexes (lwc-adapter.ts slotsOf);
// a fractional place sits between two slots.
import type { CandlePoint, HistPoint, LinePoint, Slot, Whitespace } from "./lwc-adapter.ts";

export type Dash = "solid" | "dot" | "dash" | "wide" | "sparse";

export type SeriesSpec =
  | { id: string; type: "candles"; pane: number; data: ReadonlyArray<CandlePoint | Whitespace>; up: string; down: string; noScale?: boolean }
  | { id: string; type: "area"; pane: number; data: ReadonlyArray<LinePoint | Whitespace>; color: string; top: string; bottom: string; width: number }
  | { id: string; type: "line"; pane: number; data: ReadonlyArray<LinePoint | Whitespace>; color: string; width: number; dash?: Dash; scale?: "left" | "right"; marker?: boolean; noScale?: boolean }
  | { id: string; type: "hist"; pane: number; data: ReadonlyArray<HistPoint | Whitespace>; color: string };

/** A level across a pane (previous close, 52-week lines, pivots, the RSI 70 and 30 lines), with its value on the axis when `axis`. */
export type LevelSpec = { pane: number; price: number; color: string; dash: Dash; width?: 1 | 2; axis?: boolean; axisColor?: string; axisText?: string; title?: string; scale?: "left" | "right" };

export type MarkerSpec = { slot: number; position: "aboveBar" | "belowBar" | "inBar"; shape: "circle" | "square" | "arrowUp" | "arrowDown"; color: string; id?: string; text?: string; size?: number };

/** Shapes drawn on a pane's canvas under or over its series. */
export type DecorSpec = {
  /** Full-height shaded stretches (pre-market, after hours, the squeeze, the days ahead), with a label at the top left. */
  vbands?: ReadonlyArray<{ from: number; to: number; color: string; label?: string; labelColor?: string }>;
  /** Thin vertical lines (a new trading day). */
  /** A dotted line at a place: between sessions (no words), or at an event such as an economic release (its words at the top). */
  vlines?: ReadonlyArray<{ at: number; color: string; label?: string; labelColor?: string }>;
  /** A band between two edges (Bollinger, the Ichimoku cloud, the tested range); a null point breaks it. */
  fills?: ReadonlyArray<{ pts: ReadonlyArray<{ at: number; lo: number; hi: number } | null>; color: string; edge?: string; edgeDash?: boolean }>;
  /** A price band across the pane (the buying window's zone), with words at its top right. */
  ybands?: ReadonlyArray<{ lo: number; hi: number; color: string; label?: string; labelColor?: string }>;
  /** Words at the left end of a level, just above it (the previous close, the 52-week high and low, Fibonacci levels). */
  texts?: ReadonlyArray<{ price: number; text: string; color: string; bg: string; below?: boolean }>;
  /** The verdict band along the foot of the pane, and its change marks. */
  foot?: { runs: ReadonlyArray<{ from: number; to: number; color: string }>; marks: ReadonlyArray<{ at: number; up: boolean; color: string }> };
  /** Volume by price at the right edge: each slice's length is its share of the largest. */
  profile?: { rows: ReadonlyArray<{ lo: number; hi: number; share: number }>; color: string };
  /** Short marks at the pane's top over a bar cut by the pane's height (the volume pane). */
  cuts?: ReadonlyArray<{ at: number; color: string }>;
  /** Words at the top right of the pane (the days ahead). */
  corner?: { text: string; color: string; from: number };
  /** charts3: the symbol, large and faint, in the middle of the pane. */
  watermark?: { text: string; color: string };
};

/**
 * charts3: the legend along the price pane's top left: the hovered bar's (or the newest bar's) open, high, low, close
 * and volume, then each drawn line's value in its own colour. Read by the engine from the series it draws, so it
 * follows the crosshair without redrawing the page.
 */
export type LegendSpec = {
  title: string;
  /** Which series has the bars ("price") and which the volume. */
  ohlc: boolean;
  volume: string | null;
  items: ReadonlyArray<{ series: string; label: string; color: string }>;
  text: string;
  muted: string;
  up: string;
  down: string;
  /** A price in the legend, at the page's price digits (the axis may round to fewer). */
  price: (v: number) => string;
};

export type PaneSpec = {
  /** Height in px; the price pane (0) takes what is left. */
  height: number;
  format: (v: number) => string;
  /** Fixed ends of the right scale (RSI 0 to 100, volume 0 to its cut); null keeps the engine's own end. */
  range?: readonly [number | null, number | null];
  /** A second scale on the left with its own format (the Bollinger pane's bandwidth). */
  left?: { format: (v: number) => string; range?: readonly [number | null, number | null] };
  /** charts3: a share of the plot's height this pane keeps at least (the volume pane: a fifth), above `height`. */
  share?: number;
  label: string;
  decor?: DecorSpec;
};

export type PlotColors = { text: string; grid: string; border: string; cross: string; crossLabel: string; bg: string; surface: string; font: string };

export type PlotSpec = {
  /** The view's identity (symbol, span, bar): a new key fits the whole window again. */
  key: string;
  slots: readonly Slot[];
  span: "1D" | "5D" | "1M" | "daily";
  intraday: boolean;
  zoneLabel: string;
  log: boolean;
  panes: readonly PaneSpec[];
  series: readonly SeriesSpec[];
  levels: readonly LevelSpec[];
  markers: readonly MarkerSpec[];
  /** Prices the price scale keeps in view (the previous close, the buying window's zone, the tested range). */
  extend: readonly number[];
  colors: PlotColors;
  /** charts2-b: pan and zoom (mouse wheel, pinch, drag) with kinetic scroll on touch. */
  pan: boolean;
  /** charts3: the legend along the top left of the price pane. */
  legend?: LegendSpec;
};

/** Where the pointer (or the keyboard, or a finger) has put the crosshair: the drawn bar, the pointer's place in the plot (px), and the id of a marker under it. */
export type PlotHover = { i: number; y: number | null; x: number | null; touch: boolean; objectId: string | null } | null;

/** The plot's geometry for overlays drawn by the page (the catalyst flags): pixels in the plot's own box. */
export type PlotGeo = {
  /** The price pane's left edge in the plot's box (a left scale, when a lower pane has one, moves it right). */
  left: number;
  /** A place on the time axis (a slot index, fractional between slots) in px, or null off the plot. */
  xAt: (place: number) => number | null;
  /** A price in the price pane in px. */
  yAt: (price: number) => number | null;
  /** The price pane's height and width (px). */
  height: number;
  width: number;
  /** The bars' spacing in px (charts2-b: candles appear once a zoom gives each bar room). */
  barPx: number;
  /** Bumped on every pan, zoom or resize. */
  version: number;
  /** charts2-b: the view is panned or zoomed away from the whole window (the reset button shows). */
  zoomed: boolean;
};

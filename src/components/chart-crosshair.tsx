// charts1 item 8: the price chart's crosshair. A thin vertical line on the bar under the pointer (in the price plot, the
// volume pane and every lower pane), a horizontal line at the pointer's height in the price plot with its price on the
// right axis, the bar's time on the time axis, and the read-out in the plot's upper corner away from the pointer, so it
// never covers the bars it describes. Mouse, pen and touch alike (a tap shows it; dragging sideways moves it; the page
// still scrolls up and down). It keeps its own small state, so moving the pointer never redraws the chart itself.
import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { nearestIndex, tipSide } from "@/lib/session-axis";

/** The bar under the pointer (its index among the drawn bars) and, inside the price plot, the pointer's height in px. */
export type Hover = { i: number; y: number | null; touch: boolean } | null;

export type HoverStore = { get: () => Hover; set: (h: Hover) => void; subscribe: (fn: () => void) => () => void };

export function createHoverStore(): HoverStore {
  let cur: Hover = null;
  const subs = new Set<() => void>();
  return {
    get: () => cur,
    set: (h) => {
      if (h === cur || (h && cur && h.i === cur.i && h.y === cur.y && h.touch === cur.touch)) return;
      cur = h;
      for (const fn of subs) fn();
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function useHoverStore(): HoverStore {
  const ref = useRef<HoverStore | null>(null);
  if (!ref.current) ref.current = createHoverStore();
  return ref.current;
}

/** A plot's scales in pixels, written by a Customized child on every draw (Recharts 2 hands them to it). */
export type Spy = { x: ((v: number) => number) & { invert?: (px: number) => number }; y: ((v: number) => number) & { invert?: (px: number) => number }; left: number; top: number; width: number; height: number };

/** A Customized child that draws nothing and keeps the plot's scales in `into`. */
export function scaleSpy(into: { current: Spy | null }) {
  return function ScaleSpy(props: unknown) {
    const p = props as { xAxisMap?: Record<string, { scale?: Spy["x"] }>; yAxisMap?: Record<string, { scale?: Spy["y"] }>; offset?: { left: number; top: number; width: number; height: number } };
    const xa = p.xAxisMap ? Object.values(p.xAxisMap)[0] : undefined;
    const ya = p.yAxisMap ? Object.values(p.yAxisMap)[0] : undefined;
    into.current = xa?.scale && ya?.scale && p.offset ? { x: xa.scale, y: ya.scale, ...p.offset } : null;
    return null;
  };
}

/** Pointer handlers for the chart's stack (price plot, volume, panes): they set the store from the price plot's scales. */
export function crosshairHandlers(store: HoverStore, spy: { current: Spy | null }, plot: { current: HTMLElement | null }, xs: readonly number[]) {
  const at = (e: { clientX: number; clientY: number; pointerType: string }) => {
    const s = spy.current;
    const box = plot.current?.getBoundingClientRect();
    if (!s || !box || !s.x.invert || !xs.length) return;
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    if (px < s.left - 2 || px > s.left + s.width + 2) {
      if (e.pointerType === "mouse") store.set(null);
      return;
    }
    const i = nearestIndex(xs, s.x.invert(px));
    const inPlot = py >= s.top && py <= s.top + s.height;
    store.set({ i, y: inPlot ? py : null, touch: e.pointerType !== "mouse" });
  };
  return {
    onPointerMove: at,
    onPointerDown: at,
    onPointerLeave: (e: { pointerType: string }) => {
      if (e.pointerType === "mouse") store.set(null);
    },
  };
}

/**
 * The price plot's crosshair: lines, the axis labels and the read-out. `tip(i)` is the read-out for bar i; `timeOf(i)`
 * its time label; `priceOf(y px)` the price at a height. `hidden` hides the read-out (a catalyst card is open).
 */
export function Crosshair({ store, spy, xs, ys, tip, timeOf, priceOf, axisWidth, hidden }: { store: HoverStore; spy: { current: Spy | null }; xs: readonly number[]; ys: readonly number[]; tip: (i: number) => ReactNode; /** The time label, when the time axis is under this plot (no volume or lower pane below it). */ timeOf?: (i: number) => string; priceOf: (y: number) => string; axisWidth: number; hidden?: boolean }) {
  const h = useSyncExternalStore(store.subscribe, store.get, () => null);
  const s = spy.current;
  if (!h || !s || h.i < 0 || h.i >= xs.length) return null;
  const x = Math.round(s.x(xs[h.i])) + 0.5;
  // Touch puts the finger over the bar: the horizontal line follows the bar's close instead of the finger.
  const y = h.y != null && !h.touch ? h.y : Number.isFinite(ys[h.i]) ? s.y(ys[h.i]) : null;
  const right = s.left + s.width;
  const side = tipSide(x, s.left, s.width);
  return (
    <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true" data-crosshair="">
      <svg className="absolute inset-0 h-full w-full overflow-visible">
        <line x1={x} x2={x} y1={s.top} y2={s.top + s.height} stroke="var(--color-fg)" strokeOpacity={0.45} strokeDasharray="3 3" shapeRendering="crispEdges" />
        {y != null && <line x1={s.left} x2={right} y1={Math.round(y) + 0.5} y2={Math.round(y) + 0.5} stroke="var(--color-fg)" strokeOpacity={0.45} strokeDasharray="3 3" shapeRendering="crispEdges" />}
      </svg>
      {y != null && (
        <span className="absolute rounded-sm bg-fg px-1 font-mono text-[10px] leading-4 text-bg" style={{ left: right + 1, top: y - 8, minWidth: axisWidth - 2 }}>
          {priceOf(y)}
        </span>
      )}
      {timeOf && <TimeLabel x={x} s={s} text={timeOf(h.i)} />}
      {!hidden && <div className="absolute top-1" style={side === "right" ? { right: axisWidth + 4 } : { left: s.left + 4 }}>{tip(h.i)}</div>}
    </div>
  );
}

/** The bar's time on the time axis, under the vertical line, kept inside the plot's width. */
function TimeLabel({ x, s, text }: { x: number; s: Spy; text: string }) {
  const w = text.length * 6 + 8;
  return (
    <span className="absolute whitespace-nowrap rounded-sm bg-fg px-1 font-mono text-[10px] leading-4 text-bg" style={{ left: Math.min(Math.max(s.left, x - w / 2), s.left + s.width - w), top: s.top + s.height + 2 }}>
      {text}
    </span>
  );
}

/** A lower pane's (or the volume pane's) part of the crosshair: the vertical line on the same bar, and the time label on the lowest. */
export function PaneCursor({ store, spy, xs, timeOf }: { store: HoverStore; spy: { current: Spy | null }; xs: readonly number[]; timeOf?: (i: number) => string }) {
  const h = useSyncExternalStore(store.subscribe, store.get, () => null);
  const s = spy.current;
  if (!h || !s || h.i < 0 || h.i >= xs.length) return null;
  const x = Math.round(s.x(xs[h.i])) + 0.5;
  return (
    <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      <svg className="absolute inset-0 h-full w-full overflow-visible">
        <line x1={x} x2={x} y1={s.top} y2={s.top + s.height} stroke="var(--color-fg)" strokeOpacity={0.35} strokeDasharray="3 3" shapeRendering="crispEdges" />
      </svg>
      {timeOf && <TimeLabel x={x} s={s} text={timeOf(h.i)} />}
    </div>
  );
}

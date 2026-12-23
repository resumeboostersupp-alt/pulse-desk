// The price chart's crosshair read-out (charts1 item 8; charts2: the lines and the price and time labels on the axes are
// now the chart engine's own, src/components/lwc-plot.tsx). The read-out sits in the plot's upper corner away from the
// pointer, so it never covers the bar it describes; mouse, pen, touch and the keyboard all move it. It keeps its own
// small state, so moving the pointer never redraws the chart or the page around it.
import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { tipSide } from "@/lib/session-axis";
import type { PlotGeo, PlotHover } from "@/lib/lwc-spec";

/** The bar under the pointer (its index among the drawn bars), the pointer's place in px, and a marker under it. */
export type Hover = PlotHover;

/** A value that changes often (the bar under the pointer, the plot's geometry) without redrawing whoever holds it. */
export type Store<T> = { get: () => T; set: (v: T) => void; subscribe: (fn: () => void) => () => void };

export function createStore<T>(first: T, same: (a: T, b: T) => boolean = Object.is): Store<T> {
  let cur = first;
  const subs = new Set<() => void>();
  return {
    get: () => cur,
    set: (v) => {
      if (same(v, cur)) return;
      cur = v;
      for (const fn of subs) fn();
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export type HoverStore = Store<Hover>;
const sameHover = (a: Hover, b: Hover) => a === b || (!!a && !!b && a.i === b.i && a.y === b.y && a.x === b.x && a.touch === b.touch && a.objectId === b.objectId);
export const createHoverStore = (): HoverStore => createStore<Hover>(null, sameHover);

export function useHoverStore(): HoverStore {
  const ref = useRef<HoverStore | null>(null);
  if (!ref.current) ref.current = createHoverStore();
  return ref.current;
}

export type GeoStore = Store<PlotGeo | null>;
export function useGeoStore(): GeoStore {
  const ref = useRef<GeoStore | null>(null);
  if (!ref.current) ref.current = createStore<PlotGeo | null>(null);
  return ref.current;
}

export function useStoreValue<T>(store: Store<T>, server: T): T {
  return useSyncExternalStore(store.subscribe, store.get, () => server);
}

/** One fact read from a store (a primitive): the component redraws only when that fact changes, not on every set. */
export function useStoreFact<T, R extends string | number | boolean | null>(store: Store<T>, pick: (v: T) => R, server: R): R {
  return useSyncExternalStore(store.subscribe, () => pick(store.get()), () => server);
}

/**
 * The read-out for the bar under the crosshair: `tip(i, objectId)` is its content (objectId: a marker under the pointer,
 * such as the forced-closes mark). It takes the upper corner away from the pointer; `axisWidth` keeps it off the price axis.
 */
export function ReadOut({ store, tip, width, axisWidth, hidden, top = 4 }: { store: HoverStore; tip: (i: number, objectId: string | null) => ReactNode; width: number; axisWidth: number; hidden?: boolean; /** charts3: px from the plot's top (under the legend). */ top?: number }) {
  const h = useStoreValue(store, null);
  if (!h || hidden || h.i < 0) return null;
  const side = h.x == null ? "right" : tipSide(h.x, 0, Math.max(1, width - axisWidth));
  return (
    <div className="pointer-events-none absolute z-10" style={side === "right" ? { right: axisWidth + 4, top } : { left: 4, top }} aria-hidden="true" data-crosshair="">
      {tip(h.i, h.objectId)}
    </div>
  );
}

// charts2: the price chart's plot box on the chart engine (src/lib/lwc-apply.ts, TradingView's lightweight-charts,
// Apache License 2.0; its notice is in that file). Loaded lazily by price-chart.tsx and only in a browser.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { PlotEngine, type PlotEvents } from "@/lib/lwc-apply";
import type { PlotSpec } from "@/lib/lwc-spec";

export default function LwcPlot({ spec, className, hoverAt, onHover, onGeo, onClickObject, children }: PlotEvents & {
  spec: PlotSpec;
  className: string;
  /** The keyboard crosshair: a drawn bar to put the crosshair on, or null. */
  hoverAt: number | null;
  /** Overlays the page draws over the plot (the read-out, the catalyst flags). */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const engine = useRef<PlotEngine | null>(null);
  const drawn = useRef("");
  const events: PlotEvents = { onHover, onGeo, onClickObject };
  const eventsRef = useRef(events);
  eventsRef.current = events;

  useEffect(() => {
    if (!box.current) return;
    const e = new PlotEngine(box.current, { onHover: (h) => eventsRef.current.onHover(h), onGeo: (g) => eventsRef.current.onGeo?.(g), onClickObject: (id) => eventsRef.current.onClickObject?.(id) });
    engine.current = e;
    drawn.current = "";
    return () => {
      engine.current = null;
      e.remove();
    };
  }, []);
  // The page builds a new spec on each of its renders (a key press, a card opening); the chart redraws only when what it
  // draws changed (the spec's text: its figures, colours and words; its formatters follow the figures).
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const text = JSON.stringify(spec);
    if (text === drawn.current) return;
    drawn.current = text;
    e.apply(spec);
  }, [spec]);
  useEffect(() => {
    engine.current?.crosshairAt(hoverAt);
  }, [hoverAt]);

  // Touch (charts1's behaviour): a tap shows the crosshair on the bar under the finger, a sideways drag moves it, and an
  // up-and-down drag scrolls the page (the box takes only sideways moves: touch-action pan-y).
  const touch = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const e = engine.current;
    const el = box.current;
    if (ev.pointerType !== "touch" || !e || !el) return;
    const x = ev.clientX - el.getBoundingClientRect().left;
    const i = e.rowAtX(x);
    if (i < 0) return;
    e.crosshairAt(i);
    eventsRef.current.onHover({ i, y: null, x, touch: true, objectId: null });
  };

  return (
    <div className={`relative touch-pan-y ${className}`} onPointerDown={touch} onPointerMove={touch}>
      <div ref={box} className="absolute inset-0" data-chart-canvas="" />
      {children}
    </div>
  );
}

// charts2: the price chart's plot box on the chart engine (src/lib/lwc-apply.ts, TradingView's lightweight-charts,
// Apache License 2.0; its notice is in that file). Loaded lazily by price-chart.tsx and only in a browser.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { PlotEngine, type PlotEvents } from "@/lib/lwc-apply";
import type { PlotGeo, PlotSpec } from "@/lib/lwc-spec";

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
  const geoRef = useRef<(g: PlotGeo) => void>(() => {});

  useEffect(() => {
    if (!box.current) return;
    const e = new PlotEngine(box.current, { onHover: (h) => eventsRef.current.onHover(h), onGeo: (g) => geoRef.current(g), onClickObject: (id) => eventsRef.current.onClickObject?.(id) });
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

  // The reset button: shown once a pan or zoom leaves part of the window out.
  const [zoomed, setZoomed] = useState(false);
  const geoOut = (g: PlotGeo) => {
    setZoomed(g.zoomed);
    eventsRef.current.onGeo?.(g);
  };
  geoRef.current = geoOut;

  // Touch. Without pan and zoom (charts1): a tap shows the crosshair on the bar under the finger and a sideways drag
  // moves it. With them (charts2-b): a sideways drag pans, a pinch zooms, and a tap starts reading: the crosshair shows
  // and a sideways drag moves it, until the next tap. An up-and-down drag always scrolls the page (touch-action pan-y).
  const finger = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const showAt = (clientX: number) => {
    const e = engine.current;
    const el = box.current;
    if (!e || !el) return;
    const x = clientX - el.getBoundingClientRect().left;
    const i = e.rowAtX(x);
    if (i < 0) return;
    e.crosshairAt(i);
    eventsRef.current.onHover({ i, y: null, x, touch: true, objectId: null });
  };
  const onDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType !== "touch") return;
    finger.current = { x: ev.clientX, y: ev.clientY, at: ev.timeStamp, moved: false };
    const e = engine.current;
    if (e && (!e.canPan || e.isReading)) showAt(ev.clientX);
  };
  const onMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const f = finger.current;
    if (ev.pointerType !== "touch" || !f) return;
    if (Math.hypot(ev.clientX - f.x, ev.clientY - f.y) > TAP_PX) f.moved = true;
    const e = engine.current;
    if (e && (!e.canPan || e.isReading)) showAt(ev.clientX);
  };
  const onUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const f = finger.current;
    finger.current = null;
    const e = engine.current;
    if (ev.pointerType !== "touch" || !f || !e || !e.canPan || f.moved || ev.timeStamp - f.at > TAP_MS) return;
    if (e.isReading) {
      e.setReading(false);
      e.crosshairAt(null);
      eventsRef.current.onHover(null);
    } else {
      e.setReading(true);
      showAt(ev.clientX);
    }
  };

  // The mouse wheel: an up-and-down turn scrolls the page as on any page; a pinch on a trackpad (the browser sends it
  // with ctrl), a turn with ctrl or cmd held, or a sideways swipe zooms or pans the chart.
  const wheelBox = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = wheelBox.current;
    if (!el) return;
    const filter = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
      ev.stopPropagation();
    };
    el.addEventListener("wheel", filter, { capture: true });
    return () => el.removeEventListener("wheel", filter, { capture: true });
  }, []);

  return (
    <div ref={wheelBox} className={`relative touch-pan-y ${className}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (finger.current = null)}>
      <div ref={box} className="absolute inset-0" data-chart-canvas="" />
      {children}
      {zoomed && (
        <button
          type="button"
          onClick={() => engine.current?.reset()}
          className="absolute left-2 top-2 z-10 rounded-md border border-border bg-surface/90 px-2 py-0.5 text-[11px] text-muted hover:text-fg"
          data-chart-reset=""
        >
          Show the whole window
        </button>
      )}
    </div>
  );
}

/** A touch that moves less than this (px) in less than TAP_MS is a tap. */
const TAP_PX = 10;
const TAP_MS = 400;

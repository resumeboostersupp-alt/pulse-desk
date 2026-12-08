import { useCallback, useEffect, useRef, useState } from "react";
import { VIRTUAL_FROM, windowRange } from "@/components/ui/data-table-sort";

/**
 * Draw only the rows in view for a long table inside a scrolling box (UI round 5, 2026-12-08): past VIRTUAL_FROM rows
 * the table draws the rows on screen plus a margin, with two spacer rows keeping the scroll bar true. Every row stays
 * in the data (sort, filter, CSV, the stream): only what is painted is windowed. The row height is measured from the
 * rows drawn, so rows of a different height (a coin's driver strip) still line up.
 *
 *   const win = useRowWindow(rows.length);
 *   <div ref={win.box} className="max-h-[80vh] overflow-auto"> … {win.on && <tr style={{ height: win.padTop }} />}
 *     {rows.slice(win.start, win.end).map(…)} {win.on && <tr style={{ height: win.padBottom }} />}
 */
export function useRowWindow(count: number, from = VIRTUAL_FROM) {
  const on = count > from;
  const box = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const [rowH, setRowH] = useState(44);
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    setView((was) => (was.top === el.scrollTop && was.height === el.clientHeight ? was : { top: el.scrollTop, height: el.clientHeight || 800 }));
    const rows = el.querySelectorAll("tbody > tr:not([data-spacer])");
    if (rows.length > 4) {
      let sum = 0;
      rows.forEach((r) => (sum += (r as HTMLElement).offsetHeight));
      const avg = sum / rows.length;
      if (avg > 8) setRowH((was) => (Math.abs(was - avg) > 1 ? avg : was));
    }
  }, []);
  useEffect(() => {
    if (!on) return;
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onScroll) : null;
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [on, measure]);
  if (!on) return { on: false as const, box, start: 0, end: count, padTop: 0, padBottom: 0 };
  const { start, end } = windowRange(view.top, view.height, rowH, count, 15);
  return { on: true as const, box, start, end, padTop: Math.round(start * rowH), padBottom: Math.round((count - end) * rowH) };
}

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * The small ⓘ button that opens a details card (first written for the Drivers row, 2026-12-07; shared with the
 * short-squeeze row). Opens on hover, keyboard focus or tap; Escape closes it. The card is fixed to the viewport so a
 * table's scroll box never clips it, opens on the side with more room and is never taller than that room, so it fits
 * on a phone too.
 */
export function InfoPop({ label, children }: { label: string; children: ReactNode }) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null);
  const open = pos != null;
  const id = useId();
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const width = Math.min(384, window.innerWidth * 0.88);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    setPos(below >= 320 || below >= above ? { top: r.bottom + 4, left, width, maxHeight: below } : { bottom: window.innerHeight - r.top + 4, left, width, maxHeight: above });
  };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setOpen = (v: boolean | ((o: boolean) => boolean), el?: HTMLElement | null) => {
    if (timer.current) clearTimeout(timer.current);
    const next = typeof v === "function" ? v(open) : v;
    if (next && el) show(el);
    else if (!next) setPos(null);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      // Scrolling inside the card itself keeps it open; scrolling the page closes it so it never floats loose.
      if (e.type === "scroll" && e.target instanceof Node && document.getElementById(id)?.contains(e.target)) return;
      setPos(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, id]);
  return (
    <span
      className="relative inline-flex align-middle"
      data-info-pop=""
      onMouseEnter={(e) => (open ? timer.current && clearTimeout(timer.current) : setOpen(true, e.currentTarget.querySelector("button")))}
      onMouseLeave={() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setPos(null), 200);
      }}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => setOpen((o) => !o, e.currentTarget)}
        onFocus={(e) => setOpen(true, e.currentTarget)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="relative inline-flex h-4 w-4 items-center justify-center rounded-full border border-border text-[9px] font-normal normal-case leading-none tracking-normal text-muted before:absolute before:-inset-1.5 before:content-[''] hover:border-primary hover:text-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
      >
        i
      </button>
      {pos ? (
        <div id={id} role="tooltip" style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }} className="fixed z-50 overflow-y-auto rounded-lg border border-border bg-bg p-2.5 text-[11px] leading-snug text-fg shadow-lg">
          {children}
        </div>
      ) : null}
    </span>
  );
}

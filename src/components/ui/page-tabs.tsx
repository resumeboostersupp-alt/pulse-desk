import { useEffect, useRef, useState, type ReactNode } from "react";
import { useUrlState } from "@/components/ui/use-url-state";
import { PANEL_IDLE_MS, panelsDrawn } from "@/lib/panels-drawn";

/**
 * Tabs inside one page (UI round 5, 2026-12-08): the market page's facts in a few tabs instead of one 23,000 px column.
 * Every panel stays mounted (its reads run, its figures stay current) and only the open one is shown; "Everything"
 * shows them all in order, as the page was before. The open tab is kept in the address (?mt=flows), so a link opens the
 * same view. A search or "On this page" jump to a heading inside a closed panel opens that panel first
 * (PANEL_EVENT, sent by page-sections.tsx).
 *
 * uiux3: the closed panels mount once the browser is idle after the first paint (or at once when opened, asked for, or
 * on "Everything"), not in the first render. On a market page their reads and the drawing of every closed card ran
 * while the open one waited: the chart's 1-minute bars were asked at 4.3 s on markets:fund on a phone (live check
 * after tabs31), the page settling at 5.8 s. A closed panel draws nothing on screen either way.
 */
export const PANEL_EVENT = "pulse-desk:open-panel";

export type PageTab<K extends string> = { key: K; label: string; count?: number | null };

export function PageTabs<K extends string>({ tabs, param, fallback, label, panels }: { tabs: ReadonlyArray<PageTab<K>>; param: string; fallback: K; label: string; panels: Readonly<Record<K, ReactNode>> }) {
  const keys = [...tabs.map((t) => t.key), "all"] as Array<K | "all">;
  const [open, setOpen] = useUrlState<K | "all">(param, keys, fallback);
  const bar = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);
  const drawn = useRef<Set<K>>(new Set());
  drawn.current = panelsDrawn(tabs.map((t) => t.key), open, drawn.current, idle);
  useEffect(() => {
    if (idle) return;
    const w = window as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setIdle(true), { timeout: PANEL_IDLE_MS });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => setIdle(true), PANEL_IDLE_MS);
    return () => window.clearTimeout(t);
  }, [idle]);
  useEffect(() => {
    const onWant = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (keys.includes(key as K) && open !== "all" && key !== open) setOpen(key as K);
    };
    window.addEventListener(PANEL_EVENT, onWant);
    return () => window.removeEventListener(PANEL_EVENT, onWant);
  });
  const all: PageTab<K | "all">[] = [...tabs, { key: "all", label: "Everything" }];
  const move = (by: number) => {
    const i = keys.indexOf(open);
    const next = keys[(i + by + keys.length) % keys.length];
    setOpen(next);
    bar.current?.querySelector<HTMLButtonElement>(`[data-key="${next}"]`)?.focus();
  };
  return (
    <div>
      <div
        ref={bar}
        role="tablist"
        aria-label={label}
        className="no-scrollbar sticky top-[var(--desk-head,56px)] z-10 -mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-border bg-bg/95 px-4 backdrop-blur"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(1);
          else if (e.key === "ArrowLeft") move(-1);
          else return;
          e.preventDefault();
        }}
      >
        {all.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            data-key={t.key}
            id={`${param}-tab-${t.key}`}
            aria-selected={open === t.key}
            aria-controls={t.key === "all" ? undefined : `${param}-panel-${t.key}`}
            tabIndex={open === t.key ? 0 : -1}
            onClick={() => setOpen(t.key)}
            className={`-mb-px min-h-10 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm ${open === t.key ? "border-primary font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {t.label}
            {t.count != null && t.count > 0 ? <span className="ml-1.5 rounded bg-surface-3 px-1.5 text-[11px] text-muted">{t.count}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.key} id={`${param}-panel-${t.key}`} role={open === "all" ? undefined : "tabpanel"} aria-labelledby={open === "all" ? undefined : `${param}-tab-${t.key}`} data-panel={t.key} hidden={open !== "all" && open !== t.key}>
          {open === "all" && <h2 className="t-label mb-2 mt-6 first:mt-0">{t.label}</h2>}
          {drawn.current.has(t.key) ? panels[t.key] : null}
        </div>
      ))}
    </div>
  );
}

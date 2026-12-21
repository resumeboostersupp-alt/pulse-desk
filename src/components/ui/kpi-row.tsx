import type { ReactNode } from "react";
import { DaySpark } from "@/components/day-spark";
import { Delta } from "@/components/ui/delta";
import { FreshChip } from "@/components/ui/desk-grid";

/**
 * The KPI header row (UI round 5, 2026-12-08): four to six tiles at the top of a tab, each with its figure, the day's
 * change (▲▼ and colour), a sparkline of the day where one is loaded, and its as-of. Built only from data the tab
 * already loads. On a phone the tiles sit two across.
 */
export type Kpi = {
  key: string;
  label: string;
  value: ReactNode;
  /** A fraction (0.012 = +1.20%). */
  change?: number | null;
  /** A line under the figure. */
  sub?: ReactNode;
  /** A symbol with a day sparkline (Yahoo's 5-minute closes, see DaySpark). */
  spark?: string;
  /** When this tile's figure is from (ms or ISO); a tile without one shares the row's. */
  at?: number | string | null;
  title?: string;
  onClick?: () => void;
};

export function KpiRow({ items, label, at, every, live, hold = 0, holdSubs = 0, className = "" }: { items: readonly Kpi[]; label: string; at?: number | string | null; every?: string; live?: boolean; /** tabs12: while the figures are read, this many grey tiles hold the row's place (it was drawn only once they landed, and the page under it dropped 324 px on a phone). */ hold?: number; /** How many of the held tiles (the last ones) carry a second line, as the real ones do. */ holdSubs?: number; className?: string }) {
  if (!items.length && hold > 0) {
    const n = Math.min(6, hold);
    const cols = { 4: "lg:grid-cols-4", 5: "lg:grid-cols-5", 6: "lg:grid-cols-6" }[Math.min(6, Math.max(4, n)) as 4 | 5 | 6];
    return (
      <section aria-label={label} aria-busy="true" className={`kpi-row ${className}`} data-kpi-hold="">
        <div className="mb-1.5 flex min-h-5 items-center justify-between gap-2">
          <h2 className="t-label">{label}</h2>
        </div>
        <ul aria-hidden="true" className={`grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border sm:grid-cols-3 ${cols}`}>
          {Array.from({ length: n }, (_, i) => (
            <li key={i} className="min-w-0 bg-surface">
              <div className="block h-full w-full min-w-0 px-3 py-2.5">
                <span className="t-label block">&nbsp;</span>
                <span className="mt-0.5 block h-6 w-2/3 rounded bg-surface-2 motion-safe:animate-pulse" />
                <span className="block h-4" />
                {i >= n - holdSubs && <span className="block text-xs">&nbsp;</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (!items.length) return null;
  const cols = { 4: "lg:grid-cols-4", 5: "lg:grid-cols-5", 6: "lg:grid-cols-6" }[Math.min(6, Math.max(4, items.length)) as 4 | 5 | 6];
  return (
    <section aria-label={label} className={`kpi-row ${className}`}>
      <div className="mb-1.5 flex min-h-5 items-center justify-between gap-2">
        <h2 className="t-label">{label}</h2>
        <FreshChip at={at} every={every} live={live} />
      </div>
      <ul className={`grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border sm:grid-cols-3 ${cols}`}>
        {items.map((k) => {
          const inner = (
            <>
              <span className="t-label block truncate">{k.label}</span>
              <span className="mt-0.5 flex items-baseline justify-between gap-2 whitespace-nowrap">
                <span className="num truncate text-base font-semibold text-fg">{k.value}</span>
                {k.change !== undefined && <Delta value={k.change} className="text-xs" />}
              </span>
              {k.spark ? <DaySpark symbol={k.spark} w={72} h={16} /> : <span aria-hidden="true" className="block h-4" />}
              {k.sub && <span className="block truncate text-xs text-muted" suppressHydrationWarning>{k.sub}</span>}
            </>
          );
          const box = "block h-full w-full min-w-0 px-3 py-2.5 text-left";
          return (
            <li key={k.key} className="min-w-0 bg-surface">
              {k.onClick ? (
                <button type="button" onClick={k.onClick} title={k.title} className={`${box} transition-colors hover:bg-surface-2`}>
                  {inner}
                </button>
              ) : (
                <div title={k.title} className={box}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import type { ReactNode } from "react";
import { Delta } from "@/components/ui/delta";

/**
 * A KPI tile (UI/UX round 3): a quiet label, the figure large in tabular mono, an optional change and one line under
 * it. Tiles sit in a StatGrid, which draws hairlines between them like a terminal's quote strip.
 *   <StatGrid><Stat label="S&P 500 fund · SPY" value="721.14" change={0.004} sub="above its 50-day" /></StatGrid>
 */
export function Stat({
  label,
  value,
  change,
  sub,
  title,
  onClick,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  /** A fraction (0.012 = +1.20%), drawn with ▲▼ and the up or down colour. */
  change?: number | null;
  sub?: ReactNode;
  /** The full words when the label or line is cut short. */
  title?: string;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <span className="t-label block truncate">{label}</span>
      <span className="mt-1 flex items-baseline gap-2 whitespace-nowrap">
        <span className="num text-lg font-semibold leading-tight text-fg">{value}</span>
        {change !== undefined && <Delta value={change} className="text-xs" />}
      </span>
      {sub && <span className="mt-0.5 block truncate text-xs text-muted">{sub}</span>}
    </>
  );
  const box = `block min-w-0 bg-surface px-3 py-2.5 text-left ${className}`;
  return onClick ? (
    <button type="button" onClick={onClick} title={title} className={`${box} w-full transition-colors hover:bg-surface-2`}>
      {body}
    </button>
  ) : (
    <div title={title} className={box}>
      {body}
    </div>
  );
}

/** A row of Stat tiles with hairlines between them; `cols` sets the computer's columns (two on a phone). */
export function StatGrid({ children, cols = 4, label, className = "" }: { children: ReactNode; cols?: 2 | 3 | 4 | 5 | 6; label?: string; className?: string }) {
  const grid = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4", 5: "sm:grid-cols-5", 6: "sm:grid-cols-3 lg:grid-cols-6" }[cols];
  return (
    <div role={label ? "group" : undefined} aria-label={label} className={`grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border ${grid} ${className}`}>
      {children}
    </div>
  );
}

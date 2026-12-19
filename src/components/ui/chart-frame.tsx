import type { CSSProperties, ReactNode } from "react";

/**
 * One look for every recharts chart (UI/UX round 3). Spread these into the chart's parts so axes, gridlines and
 * tooltips match across tabs and follow the theme (every colour is a CSS variable):
 *   <CartesianGrid {...chartGrid} />  <XAxis {...chartAxis} dataKey="d" />  <YAxis {...chartAxis} />
 *   <Tooltip {...chartTooltip} />    <Line stroke={chartColors.accent} … />
 */
export const chartColors = {
  accent: "var(--color-primary)",
  up: "var(--color-up)",
  down: "var(--color-down)",
  warn: "var(--color-warn)",
  info: "var(--color-info)",
  muted: "var(--color-muted)",
  grid: "var(--color-chart-grid)",
  /** ux2: the price line and the gradient under it. */
  price: "var(--color-chart-price)",
  /** A categorical order for several lines: accent first, then colours that stay apart in both themes. */
  series: ["var(--color-primary)", "var(--color-info)", "var(--color-warn)", "var(--color-up)", "var(--color-down)", "var(--color-muted)"],
} as const;

const tick = { fill: "var(--color-muted)", fontSize: 11, fontFamily: "var(--font-mono)" };

export const chartAxis = {
  tick,
  stroke: "var(--color-border)",
  tickLine: false,
  axisLine: { stroke: "var(--color-border)" },
  tickMargin: 6,
} as const;

export const chartGrid = { stroke: "var(--color-chart-grid)", vertical: false } as const;

const tooltipBox: CSSProperties = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-border-strong)",
  borderRadius: 8,
  boxShadow: "var(--shadow-pop)",
  fontSize: 12,
  padding: "6px 10px",
  color: "var(--color-fg)",
};

export const chartTooltip = {
  contentStyle: tooltipBox,
  labelStyle: { color: "var(--color-muted)", fontSize: 11, marginBottom: 2 },
  itemStyle: { color: "var(--color-fg)", fontFamily: "var(--font-mono)", padding: 0 },
  cursor: { stroke: "var(--color-border-strong)", strokeWidth: 1 },
} as const;

/** The frame around a chart: a title row, the chart at a fixed height (so the page does not jump), and a source line. */
export function ChartFrame({ title, aside, height = 220, source, children, className = "" }: { title?: ReactNode; aside?: ReactNode; height?: number; source?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <figure className={`min-w-0 ${className}`}>
      {(title || aside) && (
        <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          {title && <span className="t-label">{title}</span>}
          {aside}
        </figcaption>
      )}
      <div style={{ height }} className="w-full min-w-0">
        {children}
      </div>
      {source && <p className="mt-1.5 text-xs text-muted">{source}</p>}
    </figure>
  );
}

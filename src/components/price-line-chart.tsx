// charts2-b item 7: the site's other price-over-time charts (the live page's SPY and QQQ today, a stored close history)
// on the price chart's engine and look: the same builder (price-plot.ts) with only their own lines on, the same lazily
// loaded canvas (lwc-plot.tsx: TradingView's lightweight-charts, client-only behind the reserved height), the same
// crosshair read-out, pan and zoom. Every figure is the caller's; this file only draws it.
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { ReadOut, useGeoStore, useHoverStore, useStoreValue } from "@/components/chart-crosshair";
import { usePalette } from "@/lib/chart-palette";
import { pricePlot, type PricePlotInput } from "@/lib/price-plot";

const LwcPlot = lazy(() => import("@/components/lwc-plot"));

/** Room kept for the price axis on the right, so the read-out never covers it. */
const AXIS_PX = 56;

export function PriceLineChart({ input, className, label, tip }: {
  input: PricePlotInput;
  /** The box's height (a Tailwind class): the canvas and its loading state take exactly this room. */
  className: string;
  /** What a screen reader says for the chart (its summary). */
  label: string;
  /** The read-out for drawn bar i (the input's rows without gap rows, in order). */
  tip: (i: number) => ReactNode;
}) {
  const palette = usePalette();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const hover = useHoverStore();
  const geo = useGeoStore();
  const g = useStoreValue(geo, null);
  const spec = useMemo(() => (palette && mounted ? pricePlot(input, palette, { pan: true }) : null), [input, palette, mounted]);
  return (
    <div className={`relative w-full touch-pan-y ${className}`} role="group" aria-roledescription="chart" aria-label={label}>
      {spec ? (
        <Suspense fallback={null}>
          <LwcPlot spec={spec} className="h-full w-full" hoverAt={null} onHover={hover.set} onGeo={geo.set}>
            <ReadOut store={hover} tip={tip} width={g ? g.left + g.width + AXIS_PX : 0} axisWidth={AXIS_PX} />
          </LwcPlot>
        </Suspense>
      ) : null}
    </div>
  );
}

/** The read-out's box, as the price chart's. */
export function TipBox({ head, lines }: { head: string; lines: ReadonlyArray<readonly [string, ReactNode]> }) {
  return (
    <div className="max-w-[18rem] rounded-lg border border-border bg-surface px-2 py-1.5 text-[11px] shadow">
      <div className="mb-1 text-muted">{head}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2">
        {lines.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-mono">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

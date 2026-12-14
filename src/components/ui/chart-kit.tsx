import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { cleanPoints, downsample, nearestIndex, niceTicks, type Pt, type RangeSpec } from "@/lib/chart-kit";

// The shared chart foundation (charts-a). Three parts every chart can use:
//   ChartFigure: title row (with range chips), a plot at a fixed height (no jump when data lands), the loading,
//     empty and failed states at that same height, the one-line plain summary (also the figure's description for
//     screen readers), and an "as of · source" footer with a stale mark.
//   RangeChips: 1D 5D 1M 6M 1Y 5Y, only the ones the stored series can fill (lib/chart-kit fitRanges).
//   KitLine: a light SVG line chart with round y ticks, first/last dates, reference lines (a previous close, a
//     settlement line), event markers, an optional second series (the other exchange), and a read-out of the exact
//     value and time under the pointer, a tap, or the arrow keys. It draws no animation, so reduced motion is honoured.
// Colours are theme tokens only.

export type ChartState = "ready" | "loading" | "empty" | "error";

export function ChartFigure({
  title,
  actions,
  summary,
  asOf,
  source,
  height = 220,
  state = "ready",
  emptyText = "Nothing stored to draw yet.",
  errorText = "The figures for this chart could not be read.",
  children,
  className = "",
}: {
  title?: ReactNode;
  actions?: ReactNode;
  /** The plain one-line summary (lib/chart-kit chartSummary); null hides the line. */
  summary?: string | null;
  asOf?: { text: string; stale: boolean } | null;
  source?: ReactNode;
  height?: number;
  state?: ChartState;
  emptyText?: ReactNode;
  errorText?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <figure className={`min-w-0 ${className}`} aria-describedby={summary ? `${id}-sum` : undefined}>
      {(title || actions) && (
        <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {title && <span className="t-label">{title}</span>}
          {actions}
        </figcaption>
      )}
      <div style={{ minHeight: height }} className="relative w-full min-w-0">
        {state === "loading" ? (
          <div role="status" aria-live="polite" style={{ height }} className="w-full rounded-xl bg-surface-2 motion-safe:animate-pulse">
            <span className="sr-only">Loading the chart…</span>
          </div>
        ) : state === "empty" ? (
          <div style={{ height }} className="flex w-full items-center justify-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted">
            {emptyText}
          </div>
        ) : state === "error" ? (
          <div role="alert" style={{ height }} className="flex w-full items-center justify-center rounded-xl border border-down/40 bg-down/5 px-4 text-center text-sm text-down">
            {errorText}
          </div>
        ) : (
          children
        )}
      </div>
      {state === "ready" && summary && (
        <p id={`${id}-sum`} className="mt-1.5 text-sm">
          {summary}
        </p>
      )}
      {(asOf || source) && (
        <p className="mt-1 text-xs text-muted">
          {asOf && (
            <>
              {asOf.stale && <span className="mr-1 rounded border border-warn/50 px-1 text-warn">stale</span>}
              {asOf.text}
            </>
          )}
          {asOf && source ? " · " : ""}
          {source}
        </p>
      )}
    </figure>
  );
}

export function RangeChips({ ranges, value, onChange, label = "Time range" }: { ranges: readonly RangeSpec[]; value: string; onChange: (label: string) => void; label?: string }) {
  if (ranges.length < 2) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {ranges.map((r) => (
        <button
          key={r.label}
          type="button"
          title={r.title}
          aria-pressed={value === r.label}
          onClick={() => onChange(r.label)}
          className={`min-h-11 min-w-11 rounded-md border px-2 py-1 font-mono text-xs sm:min-h-0 sm:min-w-0 ${value === r.label ? "border-primary bg-primary text-primary-ink" : "border-border text-muted hover:text-fg"}`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

export type KitRef = { v: number; label: string; tone?: "muted" | "up" | "down" | "primary"; dash?: boolean };
export type KitMarker = { t: number; label: string; tone?: "muted" | "up" | "down" | "primary" };
export type KitSeries = { points: readonly Pt[]; label: string; tone?: "muted" | "info" | "warn" | "primary"; dash?: boolean };

const TONE: Record<string, string> = { muted: "var(--color-muted)", up: "var(--color-up)", down: "var(--color-down)", primary: "var(--color-primary)", info: "var(--color-info)", warn: "var(--color-warn)", fg: "var(--color-fg)" };

/** The plot's own width, read from its box (a chart never has a fixed pixel width). */
function useWidth<T extends HTMLElement>(fallback = 560): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((e) => {
      const next = Math.round(e[0]?.contentRect.width ?? 0);
      if (next > 0) setW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function KitLine({
  points: raw,
  label,
  height = 160,
  formatValue,
  formatTick,
  formatTime,
  tone = "fg",
  yDomain,
  refs = [],
  markers = [],
  others = [],
  area = false,
  maxPoints = 600,
  overlay,
}: {
  points: readonly Pt[];
  /** What the line is, for the read-out ("Yes price"). */
  label: string;
  height?: number;
  formatValue: (v: number) => string;
  /** Axis labels, when they need fewer or steadier decimals than the read-out (defaults to formatValue). */
  formatTick?: (v: number) => string;
  formatTime: (t: number) => string;
  tone?: keyof typeof TONE;
  /** A fixed value range (0..1 for a chance); otherwise the data's own, padded. */
  yDomain?: [number, number];
  refs?: readonly KitRef[];
  markers?: readonly KitMarker[];
  /** More lines on the same axes (the other exchange's price), drawn thinner. */
  others?: readonly KitSeries[];
  area?: boolean;
  maxPoints?: number;
  /** Drawn over the plot area only (catalyst flags): given the fraction across the plot of a time in ms. */
  overlay?: (frac: (tMs: number) => number) => ReactNode;
}) {
  const pts = useMemo(() => downsample(cleanPoints(raw), maxPoints), [raw, maxPoints]);
  const more = useMemo(() => others.map((s) => ({ ...s, points: downsample(cleanPoints(s.points), maxPoints) })).filter((s) => s.points.length >= 2), [others, maxPoints]);
  const [box, width] = useWidth<HTMLDivElement>();
  const [idx, setIdx] = useState<number | null>(null);
  const liveId = useId();

  const geo = useMemo(() => {
    if (pts.length < 2) return null;
    const all = [...pts, ...more.flatMap((s) => s.points)];
    const t0 = Math.min(...all.map((p) => p.t));
    const t1 = Math.max(...all.map((p) => p.t), ...markers.map((m) => m.t).filter((t) => t <= pts[pts.length - 1].t));
    let lo = yDomain?.[0] ?? Math.min(...all.map((p) => p.v), ...refs.map((r) => r.v));
    let hi = yDomain?.[1] ?? Math.max(...all.map((p) => p.v), ...refs.map((r) => r.v));
    if (!yDomain) {
      const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
      lo -= pad;
      hi += pad;
    }
    const ticks = niceTicks(lo, hi, height >= 140 ? 4 : 2).filter((v) => v >= lo && v <= hi);
    const padL = 4;
    const padR = 48;
    const padT = 8;
    const padB = 18;
    const pw = Math.max(40, width - padL - padR);
    const ph = Math.max(20, height - padT - padB);
    const x = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * pw;
    const y = (v: number) => padT + (1 - (v - lo) / Math.max(1e-12, hi - lo)) * ph;
    return { t0, t1, lo, hi, ticks, x, y, padL, padR, padT, padB, pw, ph };
  }, [pts, more, refs, markers, yDomain, width, height]);

  if (!geo) return <p className="text-xs text-muted">Too few stored points to draw a line.</p>;
  const { x, y, padL, padT, pw, ph } = geo;
  const path = (ps: readonly Pt[]) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const line = path(pts);
  const fill = area ? `${line}L${x(pts[pts.length - 1].t).toFixed(1)},${(padT + ph).toFixed(1)}L${x(pts[0].t).toFixed(1)},${(padT + ph).toFixed(1)}Z` : null;
  const at = idx != null ? pts[Math.min(idx, pts.length - 1)] : null;

  const pick = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const t = geo.t0 + ((clientX - r.left - padL) / pw) * (geo.t1 - geo.t0);
    setIdx(nearestIndex(pts, t));
  };
  const onPointer = (e: PointerEvent<SVGSVGElement>) => pick(e.clientX, e.currentTarget);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? Math.max(1, Math.round(pts.length / 10)) : 1;
    const cur = idx ?? pts.length - 1;
    if (e.key === "ArrowLeft") setIdx(Math.max(0, cur - step));
    else if (e.key === "ArrowRight") setIdx(Math.min(pts.length - 1, cur + step));
    else if (e.key === "Home") setIdx(0);
    else if (e.key === "End") setIdx(pts.length - 1);
    else if (e.key === "Escape") setIdx(null);
    else return;
    e.preventDefault();
  };
  const otherAt = (s: (typeof more)[number]) => (at ? s.points[nearestIndex(s.points, at.t)] : null);
  const readout = at ? `${formatTime(at.t)}: ${label} ${formatValue(at.v)}${more.map((s) => { const o = otherAt(s); return o ? `; ${s.label} ${formatValue(o.v)}` : ""; }).join("")}` : "";

  return (
    <div
      ref={box}
      className="relative w-full min-w-0 select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary"
      tabIndex={0}
      aria-label={`${label} chart. Arrow keys read each point; Home and End jump to the first and last.`}
      aria-describedby={liveId}
      onKeyDown={onKey}
      onBlur={() => setIdx(null)}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-hidden="true" className="block max-w-full touch-pan-y" onPointerMove={onPointer} onPointerDown={onPointer} onPointerLeave={(e) => e.pointerType === "mouse" && setIdx(null)}>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line x1={padL} x2={padL + pw} y1={y(v)} y2={y(v)} stroke="var(--color-border)" strokeDasharray="2 4" />
            <text x={padL + pw + 6} y={y(v) + 4} fontSize={11} fontFamily="var(--font-mono)" fill="var(--color-muted)">{(formatTick ?? formatValue)(v)}</text>
          </g>
        ))}
        {refs.map((r) => (
          <g key={`${r.label}${r.v}`}>
            <line x1={padL} x2={padL + pw} y1={y(r.v)} y2={y(r.v)} stroke={TONE[r.tone ?? "muted"]} strokeDasharray={r.dash === false ? undefined : "5 4"} strokeWidth={1} />
            <text x={padL + 4} y={y(r.v) - 4} fontSize={10} fill="var(--color-muted)">{r.label}</text>
          </g>
        ))}
        {markers.filter((m) => m.t >= geo.t0 && m.t <= geo.t1).map((m) => (
          <g key={`${m.t}${m.label}`}>
            <line x1={x(m.t)} x2={x(m.t)} y1={padT} y2={padT + ph} stroke={TONE[m.tone ?? "muted"]} strokeDasharray="2 3" strokeWidth={1} />
            <title>{m.label}</title>
          </g>
        ))}
        {fill && <path d={fill} fill={TONE[tone]} opacity={0.08} />}
        {more.map((s) => <path key={s.label} d={path(s.points)} fill="none" stroke={TONE[s.tone ?? "info"]} strokeWidth={1.25} strokeDasharray={s.dash ? "4 3" : undefined} />)}
        <path d={line} fill="none" stroke={TONE[tone]} strokeWidth={1.75} strokeLinejoin="round" />
        <text x={padL} y={height - 3} fontSize={11} fontFamily="var(--font-mono)" fill="var(--color-muted)">{formatTime(pts[0].t)}</text>
        <text x={padL + pw} y={height - 3} fontSize={11} fontFamily="var(--font-mono)" fill="var(--color-muted)" textAnchor="end">{formatTime(pts[pts.length - 1].t)}</text>
        {at && (
          <g>
            <line x1={x(at.t)} x2={x(at.t)} y1={padT} y2={padT + ph} stroke="var(--color-border-strong)" />
            <circle cx={x(at.t)} cy={y(at.v)} r={3.5} fill={TONE[tone]} stroke="var(--color-surface)" strokeWidth={1.5} />
            {more.map((s) => { const o = otherAt(s); return o ? <circle key={s.label} cx={x(o.t)} cy={y(o.v)} r={3} fill={TONE[s.tone ?? "info"]} /> : null; })}
          </g>
        )}
      </svg>
      {at && (
        <div className="pointer-events-none absolute top-0 max-w-[16rem] rounded-lg border border-border-strong bg-surface px-2 py-1 text-[11px] shadow" style={{ left: Math.min(Math.max(0, x(at.t) - 60), Math.max(0, width - 180)) }}>
          <div className="text-muted">{formatTime(at.t)}</div>
          <div className="font-mono">{label} {formatValue(at.v)}</div>
          {more.map((s) => { const o = otherAt(s); return o ? <div key={s.label} className="font-mono text-muted">{s.label} {formatValue(o.v)}</div> : null; })}
        </div>
      )}
      {overlay && (
        <div className="pointer-events-none absolute" style={{ left: padL, width: pw, top: padT, height: ph }}>
          {overlay((tMs) => (tMs - geo.t0) / Math.max(1, geo.t1 - geo.t0))}
        </div>
      )}
      <span id={liveId} className="sr-only" aria-live="polite">{readout}</span>
    </div>
  );
}

/**
 * Text in a viewBox-scaled SVG shrinks with the chart: 8 units in a 320-wide box drew 6 px text on a 375 px phone.
 * This reads the drawn width and gives the units for a wanted pixel size, so labels stay readable at every width.
 *   const [ref, fs] = useTextUnits(320);  <svg ref={ref} viewBox="0 0 320 240"> <text fontSize={fs(11)}>
 */
export function useTextUnits(viewBoxWidth: number): [RefObject<SVGSVGElement | null>, (px: number) => number] {
  const ref = useRef<SVGSVGElement | null>(null);
  const [drawn, setDrawn] = useState(viewBoxWidth);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((e) => {
      const w = e[0]?.contentRect.width ?? 0;
      if (w > 0) setDrawn(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = viewBoxWidth / Math.max(1, drawn);
  return [ref, (px: number) => Number((px * k).toFixed(2))];
}

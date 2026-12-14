import { useState } from "react";
import { ladderCurve } from "@/lib/odds";

// charts-d (audit-bets-sports-weather 3.3): an Economy card's whole ladder of "above X" prices as one small cumulative
// chance curve: for each value, the crowd's chance the release comes in above it, with the even-money middle marked.
// Display only: the prices the card already holds, no new figure. A tap or the arrow keys read out a rung.

const W = 320;
const H = 120;
const PAD = { l: 34, r: 8, t: 8, b: 22 };
const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });

export function LadderCurve({ curve, middle, title }: { curve: ReadonlyArray<readonly [number, number]>; middle: number | null; title: string }) {
  const c = ladderCurve(curve);
  const [at, setAt] = useState<number | null>(null);
  if (!c) return null;
  const xs = c.points.map((p) => p[0]);
  const lo = xs[0];
  const hi = xs[xs.length - 1];
  const x = (k: number) => PAD.l + ((k - lo) / Math.max(1e-9, hi - lo)) * (W - PAD.l - PAD.r);
  const y = (p: number) => PAD.t + (1 - p) * (H - PAD.t - PAD.b);
  const mid = middle ?? c.middle;
  const path = c.points.map(([k, p], i) => `${i ? "L" : "M"}${x(k).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const pick = at == null ? null : c.points[at];
  const summary = `Crowd's chance the release comes in above each value, from ${Math.round(c.points[0][1] * 100)}% above ${num(lo)} to ${Math.round(c.points[c.points.length - 1][1] * 100)}% above ${num(hi)}${mid != null ? `; even money at ${num(mid)}` : ""}.`;
  return (
    <figure className="mt-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full max-w-md touch-none select-none"
        role="img"
        aria-label={`${title}: ${summary}`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setAt((i) => Math.min(c.points.length - 1, (i ?? -1) + 1));
          else if (e.key === "ArrowLeft") setAt((i) => Math.max(0, (i ?? c.points.length) - 1));
          else if (e.key === "Escape") setAt(null);
        }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          c.points.forEach(([k], i) => {
            if (Math.abs(x(k) - px) < Math.abs(x(c.points[best][0]) - px)) best = i;
          });
          setAt(best);
        }}
        onPointerLeave={() => setAt(null)}
      >
        {[0, 0.5, 1].map((p) => (
          <g key={p}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(p)} y2={y(p)} stroke="var(--color-border)" strokeDasharray={p === 0.5 ? "3 3" : undefined} />
            <text x={PAD.l - 4} y={y(p) + 3} textAnchor="end" fontSize={11} fill="var(--color-muted)">{Math.round(p * 100)}%</text>
          </g>
        ))}
        <text x={PAD.l} y={H - 6} fontSize={11} fill="var(--color-muted)">{num(lo)}</text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" fontSize={11} fill="var(--color-muted)">{num(hi)}</text>
        <path d={path} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinejoin="round" />
        {c.points.map(([k, p], i) => <circle key={k} cx={x(k)} cy={y(p)} r={i === at ? 4 : 2.5} fill="var(--color-primary)" />)}
        {mid != null && mid >= lo && mid <= hi && (
          <g>
            <line x1={x(mid)} x2={x(mid)} y1={PAD.t} y2={H - PAD.b} stroke="var(--color-fg)" strokeDasharray="2 3" />
            <text x={x(mid)} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--color-fg)">{num(mid)}</text>
          </g>
        )}
      </svg>
      <figcaption className="mt-1 text-xs text-muted">
        <span aria-live="polite">{pick ? <span className="font-mono text-fg">Above {num(pick[0])}: {Math.round(pick[1] * 100)}% </span> : null}</span>
        {summary}
        {c.crossed ? ` ${c.crossed} rung${c.crossed === 1 ? " was" : "s were"} priced above a lower rung, which cannot hold; drawn at the lower rung's chance.` : ""}
      </figcaption>
    </figure>
  );
}

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { backtest } from "@/lib/backtest-results";
import { DASH, patternEvidence } from "@/lib/daily-tabs";
import { loadThumbs, type Thumbs } from "@/lib/daily-tabs.functions";
import { thumbsToAsk } from "@/lib/tabs-upgrade";

// Patterns: beside every match, the scored record of its pattern (the repeat group's result from the backtest, in
// N-in-100 words, with its verdict as written) and a three-month chart thumbnail. Display only; no list changes.

const ThumbsContext = createContext<Thumbs | null | undefined>(undefined);
const MAX_THUMBS = 60;

export function PatternThumbs({ ids, carried = {}, children }: { ids: readonly string[]; carried?: Readonly<Record<string, readonly number[] | undefined>>; children: ReactNode }) {
  const fetchThumbs = useServerFn(loadThumbs);
  // Rows read by the stored scan carry their own three months of closes (tabs upgrade 2026-12-07); only rows from an
  // older stored scan are asked for, at most 60 of them.
  const { have, ask } = useMemo(() => thumbsToAsk(ids, carried, MAX_THUMBS), [ids, carried]);
  const [asked, setAsked] = useState<Thumbs | null | undefined>(undefined);
  const key = ask.join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetchThumbs({ data: { ids: key.split(",") } }).then((t) => live && setAsked(t)).catch(() => live && setAsked(null));
    return () => {
      live = false;
    };
  }, [fetchThumbs, key]);
  const thumbs = useMemo<Thumbs | null | undefined>(() => {
    if (!key) return { closes: have, at: "", paused: null };
    if (asked === undefined) return Object.keys(have).length ? { closes: have, at: "", paused: null } : undefined;
    return { closes: { ...(asked?.closes ?? {}), ...have }, at: asked?.at ?? "", paused: asked?.paused ?? null };
  }, [asked, have, key]);
  return <ThumbsContext.Provider value={thumbs}>{children}</ThumbsContext.Provider>;
}

export function Spark({ closes, width = 96, height = 28 }: { closes: readonly number[]; width?: number; height?: number }) {
  const lo = Math.min(...closes);
  const hi = Math.max(...closes);
  const span = hi - lo || 1;
  const pts = closes.map((c, i) => `${((i / Math.max(1, closes.length - 1)) * width).toFixed(1)},${(height - ((c - lo) / span) * height).toFixed(1)}`).join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Three months of daily closes, ${up ? "up" : "down"} ${Math.abs((closes[closes.length - 1] / closes[0] - 1) * 100).toFixed(0)}%`} className="shrink-0">
      <polyline fill="none" strokeWidth="1.5" className={up ? "stroke-up" : "stroke-down"} points={pts} />
    </svg>
  );
}

/** One line under a pattern match: the pattern's scored record and its thumbnail. */
export function PatternMatchLine({ s }: { s: { id: string; pattern: string; stance: string; above50?: boolean } }) {
  const thumbs = useContext(ThumbsContext);
  const ev = patternEvidence(s, backtest.rows);
  const closes = thumbs?.closes[s.id];
  return (
    <div className="mt-1 flex items-center gap-2">
      {closes && closes.length >= 2 ? (
        <Spark closes={closes} />
      ) : (
        <span className="w-24 shrink-0 text-[10px] text-muted" title={thumbs === undefined ? "Loading the chart." : thumbs?.paused ?? "No chart: Yahoo gave no closes for this market."}>
          chart {thumbs === undefined ? "…" : DASH}
        </span>
      )}
      <span className="text-[11px] text-muted">
        {ev ? (
          <>
            <span className="text-fg">{ev.in100 != null ? `${ev.in100} in 100` : DASH}</span> vs any day {ev.baseIn100 ?? DASH} in 100 · {ev.question.toLowerCase()} · {ev.n.toLocaleString("en-US")} cases · verdict <span className="text-fg">{ev.verdict}</span> (tested on history, {backtest.window.from} to {backtest.window.to}; group B, other names)
          </>
        ) : (
          `No scored record for this pattern: ${DASH}.`
        )}
      </span>
    </div>
  );
}

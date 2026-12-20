import { useEffect, useState } from "react";
import { readAtState } from "@/components/ui/read-at-text";
import { LEVEL_TEXT, repaintMs } from "@/lib/freshness";
import { lineageNote, type FigureId } from "@/lib/lineage";

/**
 * The clock an as-of line counts from: repainted every 15 s while the figure is under an hour old, every minute after
 * (freshness.ts repaintMs), so "as of 3 min ago" moves on its own while the page is open.
 */
export function useAgeClock(at: string | number | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  const t = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : NaN;
  const ms = repaintMs(Number.isFinite(t) ? Math.max(0, now - t) : Infinity);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * The site's one "as of" line (fresh1, 2026-12-14): muted "as of 3 min ago" within its expected cadence, amber
 * "late: as of 40 min ago" past one cadence, red "stale: as of 9 hours ago" past three (src/lib/freshness.ts). The
 * relative time updates live. `every` is the cadence in words ("5 min", "1 hour") or ms; without one the age is shown
 * and never coloured. Shows nothing when the time is unknown.
 *   <ReadAt at={iso} every="5 min" />
 */
export function ReadAt({ at, every, className = "", prefix = "", from }: { at: string | number | null | undefined; every?: string | number | null; className?: string; /** Words before the time ("Prices "). */ prefix?: string; /** pipeline4: the figure this time belongs to (lib/lineage.ts); its source note joins the hover title. */ from?: FigureId }) {
  const now = useAgeClock(at);
  const s = readAtState(at, every, now);
  if (!s) return null;
  return (
    <span title={from ? `${s.title} ${lineageNote(from)}` : s.title} data-asof={s.level} suppressHydrationWarning className={`text-xs ${LEVEL_TEXT[s.level]} ${className}`}>
      {prefix}
      {s.text}
    </span>
  );
}

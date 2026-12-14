// The words behind <ReadAt>: how long ago a figure was read, and whether that is past three of its own read cycles.
// Pure, so it is tested without a browser (read-at-text.test.ts).

/** "5 min", "10 min", "1 hour", "1 day", "30 s": a figure's read cycle in plain words. Unknown text means no cycle. */
export function cycleMs(every: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|weeks?)\s*$/i.exec(every ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const ms = unit.startsWith("s") ? 1000 : unit.startsWith("m") ? 60_000 : unit.startsWith("h") ? 3600_000 : unit.startsWith("d") ? 86400_000 : 7 * 86400_000;
  return n > 0 ? n * ms : null;
}

/** "just now", "3 min ago", "9 hours ago", "2 days ago". */
export function agoText(ms: number): string {
  if (ms < 45_000) return "just now";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min ago`;
  const hours = Math.round(ms / 3600_000);
  if (hours < 36) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(ms / 86400_000);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export type ReadAtState = { text: string; stale: boolean; title: string } | null;

/** null when there is no usable read time: the caller shows nothing (or "–"), never "Invalid Date". */
export function readAtState(at: string | number | null | undefined, every: string, now: number): ReadAtState {
  const t = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return null;
  const age = Math.max(0, now - t);
  const cycle = cycleMs(every);
  const stale = cycle != null && age > 3 * cycle;
  const when = new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return {
    text: stale ? `stale: last read ${agoText(age)}` : `read ${agoText(age)}`,
    stale,
    title: `Read ${when} New York time${cycle != null ? `; normally re-read every ${every.trim()}` : ""}.`,
  };
}

/**
 * The across-the-card line for a list whose newest read is past three of its own read cycles (backlog, from tabs1
 * review: only Options had one). null when the read is fresh or its time is unknown: the caller shows nothing.
 */
export function staleBannerText(at: string | number | null | undefined, every: string, now: number, what: string): string | null {
  const s = readAtState(at, every, now);
  if (!s || !s.stale) return null;
  const t = typeof at === "number" ? at : Date.parse(String(at));
  return `This ${what} was last read ${agoText(Math.max(0, now - t))}; it is normally re-read every ${every.trim()}. Read it as of then, not as now.`;
}

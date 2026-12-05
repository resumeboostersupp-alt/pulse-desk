import { useEffect, useState } from "react";
import { readAtState } from "@/components/ui/read-at-text";

/**
 * When a figure was read: muted "read 3 min ago", or, past three of its own read cycles, a warning-toned
 * "stale: last read 9 hours ago". Re-renders itself once a minute. Shows nothing when the time is unknown.
 *   <ReadAt at={iso} every="5 min" />
 */
export function ReadAt({ at, every, className = "" }: { at: string | number | null | undefined; every: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const s = readAtState(at, every, now);
  if (!s) return null;
  return (
    <span title={s.title} className={`text-xs ${s.stale ? "font-medium text-down" : "text-muted"} ${className}`}>
      {s.text}
    </span>
  );
}

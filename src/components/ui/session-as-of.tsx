import { sessionFresh } from "@/lib/session-fresh";
import { LEVEL_TEXT } from "@/lib/freshness";
import { useAgeClock } from "@/components/ui/read-at";

/**
 * tabs22: "as of the Dec 18 close" for a figure built from a session's close; amber "late: … 1 session behind" when a
 * newer session is due, red three or more behind (lib/session-fresh.ts). Shows nothing without a day.
 *   <SessionAsOf day={view.last} />
 */
export function SessionAsOf({ day, className = "" }: { day: string | null | undefined; className?: string }) {
  const now = useAgeClock(Date.now() - 3600_000);
  const s = sessionFresh(day, now);
  if (!s) return null;
  return (
    <span className={`text-xs ${LEVEL_TEXT[s.level]} ${className}`} title={s.title} data-asof={s.level} data-session-asof={day ?? ""} suppressHydrationWarning>
      {s.text}
    </span>
  );
}

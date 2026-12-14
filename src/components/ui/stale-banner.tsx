import { useEffect, useState } from "react";
import { staleBannerText } from "@/components/ui/read-at-text";

/**
 * A list's stale warning across the card, in the style of the Options tab's "behind" line: shown only when the newest
 * read is past three of its own read cycles; nothing otherwise. Re-checks once a minute.
 *   <StaleBanner at={iso} every="30 min" what="schedule" />
 */
export function StaleBanner({ at, every, what, className = "mt-2" }: { at: string | number | null | undefined; every: string | number; what: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const text = staleBannerText(at, every, now, what);
  if (!text) return null;
  return (
    <p role="status" className={`${className} rounded-md border border-down/50 bg-down/10 px-3 py-2 text-sm text-fg`}>
      {text}
    </p>
  );
}

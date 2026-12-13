import { useEffect, useState } from "react";
import { nyTime, priceAge, type PriceKind } from "@/lib/feed-freshness";
import { stalePrint } from "@/lib/row-status";

/**
 * How fresh a price is, from the source's own trade time (never the time of the read), with the market's hours:
 * "Live", "last trade 6 min ago", "market closed · last trade Dec 4, 4:00 PM ET", or a warning-toned
 * "late: last trade 3 hours ago" when it is older than it should be while the market trades. "–" with no time.
 *   <PriceAt asOf={quote.asOf} kind={quote.kind} />
 */
export function PriceAt({ asOf, kind, symbol, className = "" }: { asOf: number | null | undefined; kind: PriceKind; symbol?: string | null; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const a = priceAge(asOf, kind, now, symbol);
  const text =
    a.state === "unknown" ? "–" : a.state === "live" ? "Live" : a.state === "recent" ? `last trade ${nyTime(asOf, now)}` : a.state === "closed" ? `market closed · last trade ${nyTime(asOf, now)}` : stalePrint(asOf, now) ? `stale: last trade ${nyTime(asOf, now)} (${Math.round((now - (asOf as number)) / 86_400_000)} days ago)` : `late: last trade ${nyTime(asOf, now)}`;
  return (
    <span title={a.text} suppressHydrationWarning className={`text-xs ${a.state === "late" ? "font-medium text-down" : a.state === "live" ? "text-primary" : "text-muted"} ${className}`}>
      {text}
    </span>
  );
}

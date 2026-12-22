import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExchangePause } from "@/lib/exchange-pause.functions";
import { pauseLine, type ExchangePause } from "@/lib/exchange-pause";

/**
 * polish1 item 3: drawn only under a priced board that came back empty. When the exchange it is priced from is paused
 * after a refusal it says so, and until when ("Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC; showing
 * nothing rather than stale prices."); otherwise nothing, and the board's own empty line stands.
 */
export function ExchangePauseNote({ venue = "kalshi", className = "" }: { venue?: ExchangePause["venue"]; className?: string }) {
  const fetchPause = useServerFn(loadExchangePause);
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchPause()
      .then((r) => live && setLine(pauseLine(r.pauses, venue)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchPause, venue]);
  return line ? <p className={`text-sm text-warn ${className}`} data-exchange-pause={venue}>{line}</p> : null;
}

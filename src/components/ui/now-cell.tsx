import { useEffect, useRef, useState } from "react";
import type { PriceKind } from "@/lib/feed-freshness";
import { nowLabel } from "@/lib/now-cell";
import { streamSourceOf, useStreamPrice } from "@/lib/use-stream-price";

/**
 * The streamed price of one stock beside a stored close (src/lib/now-cell.ts): asked of the shared stream only while
 * the cell is on screen, "Live · 12s" while the trade is under a minute old, else the trade's time; no price at all
 * when nothing has streamed. Never a stored price.
 *   <th>Now</th> … <td><NowCell id={row.symbol} /></td>
 */
export function NowCell({ id, kind = "equity", className = "", inline = false }: { id: string | null | undefined; kind?: PriceKind; className?: string; /** One line, "now 12.50 · Live · 12s", for cards and lists. */ inline?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const quote = useStreamPrice(id, streamSourceOf(id ?? "", kind), ref);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const l = nowLabel(quote, Math.max(now, quote?.receivedAt ?? 0), kind);
  const d = l.price != null && l.price < 10 ? 4 : 2;
  if (inline)
    return (
      <span ref={ref} title={l.title} suppressHydrationWarning className={`text-[11px] ${className}`}>
        <span className="text-muted">now </span>
        {l.price != null && <span className="font-mono tabular-nums text-fg">{l.price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })} · </span>}
        <span className={l.state === "live" ? "text-primary" : "text-muted"}>{l.text}</span>
      </span>
    );
  return (
    <span ref={ref} title={l.title} suppressHydrationWarning className={`inline-flex flex-col items-end leading-tight ${className}`}>
      {l.price != null && <span className="font-mono tabular-nums">{l.price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}</span>}
      <span className={`text-[11px] ${l.state === "live" ? "text-primary" : "text-muted"}`}>{l.text}</span>
    </span>
  );
}

/** The header cell's tooltip, the same on every page. */
export const NOW_HEADER_TITLE = "The latest streamed trade, while the row is on screen. The page's figures use the stored close in its own column; this price does not change them.";

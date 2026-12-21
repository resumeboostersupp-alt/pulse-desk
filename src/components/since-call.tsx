import { useRef } from "react";
import { sinceCall, type SinceKind } from "@/lib/since-call";
import { streamSourceOf, useStreamPrice } from "@/lib/use-stream-price";

/**
 * tabs21: one fixed line under a list row: the close the reading was made on and, once the shared stream has a newer
 * print, the price now and the move since (src/lib/since-call.ts). The stream is asked only while the row is on screen.
 */
export function SinceCall({ symbol, kind, close, day, className = "", compact = false }: { symbol: string; kind: SinceKind; close: number; day: string | null | undefined; className?: string; /** In a table cell beside the close: only "now 12.40 +2.5%", or an empty line of the same height. */ compact?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const q = useStreamPrice(symbol, streamSourceOf(symbol, kind), ref);
  const s = sinceCall(close, day, kind, q);
  if (compact) {
    const now = s?.move != null ? s.text.slice(s.text.indexOf(" · now ") + 3) : null;
    return (
      <span ref={ref} className={`block whitespace-nowrap text-[11px] text-muted ${className}`} data-since-call={now ? "now" : "close"} title={s?.at ? `Since the ${day} close: the shared stream's newest print, ${new Date(s.at).toLocaleString("en-US")}.` : undefined}>
        {now ? (
          <>
            {now.slice(0, now.lastIndexOf(", "))} <span className={(s?.move ?? 0) > 0 ? "text-up" : (s?.move ?? 0) < 0 ? "text-down" : ""}>{now.slice(now.lastIndexOf(", ") + 2)}</span>
          </>
        ) : (
          " "
        )}
      </span>
    );
  }
  return (
    <span ref={ref} className={`block truncate text-[11px] text-muted ${className}`} data-since-call={s?.move == null ? "close" : "now"} title={s?.at ? `The price now is the shared stream's newest print, ${new Date(s.at).toLocaleString("en-US")}; the close is the one the reading was made on.` : "The close the reading was made on. The move since shows once the stream has a newer print."}>
      {s ? (
        s.move == null ? (
          s.text
        ) : (
          <>
            {s.text.slice(0, s.text.lastIndexOf(", ") + 2)}
            <span className={s.move > 0 ? "text-up" : s.move < 0 ? "text-down" : ""}>{s.text.slice(s.text.lastIndexOf(", ") + 2)}</span>
          </>
        )
      ) : (
        " "
      )}
    </span>
  );
}

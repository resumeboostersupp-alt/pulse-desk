import { useEffect, useRef, useState } from "react";
import type { PriceKind } from "@/lib/feed-freshness";
import { isLive, pickPrice, sessionLabel, streamStatusText, type ExtraLive, type StreamSource } from "@/lib/stream-hub";
import { streamSourceOf, useStreamPrice, useStreamStats } from "@/lib/use-stream-price";
import { PriceAt } from "@/components/ui/price-at";

const SOURCE_NAME: Record<StreamSource, string> = { yahoo: "Yahoo stream", coinbase: "Coinbase stream", pyth: "Pyth Pro stream" };

/**
 * A price that follows the shared stream while it is on screen. It shows "Live" with a pulse while the feed's own
 * trade times are under a minute old; otherwise the page's price with its age (PriceAt). Pre-market, after-hours and
 * overnight ticks are labelled. `fallback` is the price the page already has (a poll or a stored read).
 *   <LiveQuote id="AAPL" kind="equity" fallback={{ price: q.price, asOf: q.asOf }} />
 * `staleAge={false}` shows the Live mark while streaming and nothing otherwise (for rows that already say what
 * session their price is from). `prefix` goes before the number (e.g. "$"). With no fallback and no tick yet the
 * element renders empty, so a card can carry a price only once the stream has one.
 */
export function LiveQuote({ id, kind, fallback, digits, className = "", showAge = true, staleAge = true, prefix = "" }: { id: string | null | undefined; kind: PriceKind; fallback?: { price: number | null | undefined; asOf: number | null | undefined } | null; digits?: number; className?: string; showAge?: boolean; staleAge?: boolean; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const source = streamSourceOf(id ?? "", kind);
  const quote = useStreamPrice(id, source, ref);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const shown = pickPrice(quote, fallback);
  const live = shown.from === "stream" && isLive(quote, Math.max(now, quote?.receivedAt ?? 0));
  const session = shown.from === "stream" && kind !== "crypto" ? sessionLabel(quote?.session) : null;
  const d = digits ?? (shown.price != null && shown.price < 10 ? 4 : 2);
  if (shown.price == null && fallback === undefined) return <span ref={ref} className={className} />;
  return (
    <span ref={ref} className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="font-mono tabular-nums">{shown.price != null ? prefix + shown.price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–"}</span>
      {showAge && (live || staleAge) &&
        (live ? (
          <span className="inline-flex items-center gap-1 text-xs text-primary" title={`${SOURCE_NAME[quote?.source ?? source]}: trade at ${new Date(shown.asOf ?? 0).toLocaleTimeString()}`}>
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-up motion-reduce:animate-none" aria-hidden="true" />
            Live
          </span>
        ) : (
          <PriceAt asOf={shown.asOf} kind={kind} symbol={id} />
        ))}
      {session && <span className="rounded bg-surface-2 px-1 text-[10px] font-medium uppercase tracking-wide text-muted" title="This trade happened outside regular hours (9:30 AM–4:00 PM ET).">{session}</span>}
    </span>
  );
}

/**
 * The header's stream line: "Live: N stocks, M coins streaming · last tick 1 s ago", plus a warning naming any feed
 * that is down and saying its prices fall back to the 15-second poll. `extra` counts the board's own sockets.
 */
export function StreamStatusLine({ extra, className = "" }: { extra?: ExtraLive; className?: string }) {
  const { stats, now } = useStreamStats();
  const line = streamStatusText(stats, now || Date.now(), extra);
  return (
    <span className={className} suppressHydrationWarning>
      <span className="block font-mono text-xs text-muted">{line.text}</span>
      {line.problems.map((p) => (
        <span key={p} className="block text-xs text-down">{p}</span>
      ))}
    </span>
  );
}

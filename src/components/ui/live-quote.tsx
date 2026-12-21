import { useEffect, useRef, useState } from "react";
import type { PriceKind } from "@/lib/feed-freshness";
import { isLive, pickPrice, sessionLabel, streamStatusText, type ExtraLive, type StreamSource } from "@/lib/stream-hub";
import { sharedStreamClient } from "@/lib/stream-client";
import { streamSourceOf, useStreamPrice, useStreamStats } from "@/lib/use-stream-price";
import { PriceAt } from "@/components/ui/price-at";

const SOURCE_NAME: Record<StreamSource, string> = { yahoo: "Yahoo stream", coinbase: "Coinbase stream", pyth: "Pyth Pro stream", kraken: "Kraken stream" };

/**
 * A price that follows the shared stream while it is on screen. It shows "Live" with a pulse while the feed's own
 * trade times are under a minute old; otherwise the page's price with its age (PriceAt). Pre-market, after-hours and
 * overnight ticks are labelled. `fallback` is the price the page already has (a poll or a stored read).
 *   <LiveQuote id="AAPL" kind="equity" fallback={{ price: q.price, asOf: q.asOf }} />
 * `staleAge={false}` shows the Live mark while streaming and nothing otherwise (for rows that already say what
 * session their price is from). `prefix` goes before the number (e.g. "$"). With no fallback and no tick yet the
 * element renders empty, so a card can carry a price only once the stream has one.
 */
export function LiveQuote({ id, kind, fallback, digits, className = "", showAge = true, staleAge = true, prefix = "", flash = false, liveAge = false }: { id: string | null | undefined; kind: PriceKind; fallback?: { price: number | null | undefined; asOf: number | null | undefined } | null; digits?: number; className?: string; showAge?: boolean; staleAge?: boolean; prefix?: string; /** Tint the number green or red for a moment when a tick moves it (the ticker header). */ flash?: boolean; /** "Live · 3s": the age of the newest trade, counted every second (the ticker header). */ liveAge?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const source = streamSourceOf(id ?? "", kind);
  const quote = useStreamPrice(id, source, ref);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), liveAge ? 1_000 : 5_000);
    return () => clearInterval(t);
  }, [liveAge]);
  const shown = pickPrice(quote, fallback);
  const tick = useTickFlash(flash ? shown.price : null);
  const live = shown.from === "stream" && isLive(quote, Math.max(now, quote?.receivedAt ?? 0));
  const session = shown.from === "stream" && kind !== "crypto" ? sessionLabel(quote?.session) : null;
  const d = digits ?? (shown.price != null && shown.price < 10 ? 4 : 2);
  if (shown.price == null && fallback === undefined) return <span ref={ref} className={className} />;
  return (
    <span ref={ref} className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className={`font-mono tabular-nums ${tick === "up" ? "rounded bg-up/20 text-up transition-colors" : tick === "down" ? "rounded bg-down/20 text-down transition-colors" : flash ? "transition-colors duration-700" : ""}`}>{shown.price != null ? prefix + shown.price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–"}</span>
      {showAge && (live || staleAge) &&
        (live ? (
          <span className="inline-flex items-center gap-1 text-xs text-primary" title={`${SOURCE_NAME[quote?.source ?? source]}: trade at ${new Date(shown.asOf ?? 0).toLocaleTimeString("en-US")}`}>
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-up motion-reduce:animate-none" aria-hidden="true" />
            Live{liveAge && shown.asOf ? ` · ${Math.max(0, Math.round((now - shown.asOf) / 1000))}s` : ""}
          </span>
        ) : (
          <PriceAt asOf={shown.asOf} kind={kind} symbol={id} />
        ))}
      {session && <span className="rounded bg-surface-2 px-1 text-[10px] font-medium uppercase tracking-wide text-muted" title="This trade happened outside regular hours (9:30 AM–4:00 PM ET).">{session}</span>}
    </span>
  );
}

/**
 * tabs21: the big price's age on a line of its own ("Live · 3s", "market closed · last trade Dec 18, 4:00 PM ET"), the
 * same words LiveQuote writes beside a price. In the market header it sat in the price's line and, on a phone, wrapped
 * onto a second line when it landed (the price line grew 32 to 82 px and the page under it moved: 0.15 of layout shift
 * on the phone fund page, live check of 3b3698d7). On its own one-line row ("–" until the price is read) it never wraps.
 */
export function QuoteAge({ id, kind, fallback, className = "" }: { id: string | null | undefined; kind: PriceKind; fallback?: { price: number | null | undefined; asOf: number | null | undefined } | null; className?: string }) {
  const source = streamSourceOf(id ?? "", kind);
  const quote = useStreamPrice(id, source);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  const shown = pickPrice(quote, fallback);
  const live = shown.from === "stream" && isLive(quote, Math.max(now, quote?.receivedAt ?? 0));
  return (
    <span className={`block truncate leading-4 ${className}`} data-quote-age="">
      {live ? (
        <span className="inline-flex items-center gap-1 text-xs text-primary" title={`${SOURCE_NAME[quote?.source ?? source]}: trade at ${new Date(shown.asOf ?? 0).toLocaleTimeString("en-US")}`}>
          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-up motion-reduce:animate-none" aria-hidden="true" />
          Live{shown.asOf ? ` · ${Math.max(0, Math.round((now - shown.asOf) / 1000))}s` : ""}
        </span>
      ) : (
        <PriceAt asOf={shown.asOf} kind={kind} symbol={id} />
      )}
    </span>
  );
}

/**
 * The header's stream line: "Live: N stocks, M coins traded in the last minute · K subscribed · last tick 1 s ago", plus a warning naming any feed
 * that is down or paused (refused this browser) and saying its prices fall back to the 15-second poll, and a plain note
 * when another tab holds the browser's one Kraken socket. `extra` counts the board's own sockets.
 */
const NO_NOTES: string[] = [];
/**
 * tabs25: notes shown once they have stood for `ms`. While a page opens, the browser's coin-socket lock is free a moment
 * after it is asked for, and "coins on 15-second updates in this tab" came and went inside a second: the side column's
 * menu lost and regained 80 px on every page (491 of 522 loads, live check 50757580229). A note that is true stays true.
 */
function useSteady(notes: string[], ms = 5_000): string[] {
  const key = notes.join("\n");
  const [steady, setSteady] = useState("");
  useEffect(() => {
    if (!key) {
      setSteady("");
      return;
    }
    const t = setTimeout(() => setSteady(key), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return steady && steady === key ? notes : NO_NOTES;
}

/** `compact` (the side column, round 2 2026-12-07): the first clause on one line, the rest one tap away; problems stay in view. */
export function StreamStatusLine({ extra, className = "", compact = false }: { extra?: ExtraLive; className?: string; compact?: boolean }) {
  const { stats, now } = useStreamStats();
  const line = streamStatusText(stats, now || Date.now(), extra);
  const heldNotes = useSteady(line.notes ?? NO_NOTES);
  if (compact) {
    const [head, ...rest] = line.text.split(" · ");
    return (
      <div className={className} suppressHydrationWarning>
        {rest.length ? (
          <details className="group">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-xs text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${line.problems.length ? "bg-down" : "bg-up"}`} />
              <span className="min-w-0 flex-1 truncate">{head}</span>
              <span aria-hidden="true" className="fold-chev">›</span>
            </summary>
            <p className="pb-1 pl-3 text-xs leading-snug text-muted">{rest.join(" · ")}</p>
          </details>
        ) : (
          <p className="flex min-h-8 items-center gap-1.5 text-xs text-muted">
            <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${line.problems.length ? "bg-down" : "bg-up"}`} />
            {head}
          </p>
        )}
        {line.problems.map((p) => (
          <p key={p} className="text-xs text-down">{p}</p>
        ))}
        {heldNotes.map((p) => (
          <p key={p} className="text-xs text-muted">{p}</p>
        ))}
        {line.retryable && <ReconnectButton />}
      </div>
    );
  }
  return (
    <span className={className} suppressHydrationWarning>
      <span className="block font-mono text-xs text-muted">{line.text}</span>
      {line.problems.map((p) => (
        <span key={p} className="block text-xs text-down">{p}</span>
      ))}
      {line.notes?.map((p) => (
        <span key={p} className="block text-xs text-muted">{p}</span>
      ))}
      {line.retryable && <ReconnectButton />}
    </span>
  );
}

/** Retries every price stream that is down now, instead of waiting for its next try. */
function ReconnectButton() {
  return (
    <button type="button" onClick={() => sharedStreamClient()?.reconnectNow("button")} className="mt-1 min-h-8 rounded border border-border px-2 text-xs text-fg hover:bg-surface-2">
      Reconnect now
    </button>
  );
}

/** "up" or "down" for 700 ms after a price moves, else null. Off (always null) when given null. */
export function useTickFlash(price: number | null | undefined): "up" | "down" | null {
  const prev = useRef<number | null>(null);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (price == null || !Number.isFinite(price)) return;
    const was = prev.current;
    prev.current = price;
    if (was == null || was === price) return;
    setDir(price > was ? "up" : "down");
    const t = window.setTimeout(() => setDir(null), 700);
    return () => window.clearTimeout(t);
  }, [price]);
  return dir;
}

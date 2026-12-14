// The "Now" cell (realtime stage A, 2026-12-13): pages that rank stocks on stored closes (Swing, What to buy, Picks,
// Spikes, Squeeze watch, Breakout, Under $10 all stocks, Challenge, Action board, the watchlist) show the streamed
// price beside the stored one. The stored close keeps its own column and date: entries, stops and every tested figure
// are computed on closes and do not move with a tick. This cell is a quote, not a statistic.
// Honesty rules (research/realtime-design.md section 3): "Live" only while the trade's own time is under a minute old;
// otherwise the trade's time; extended-hours trades are labelled; with no streamed trade, no price at all, only why.
import { nyTime, type PriceKind } from "./feed-freshness.ts";
import { isMarketOpen, newYorkNow } from "./nyse-calendar.ts";
import { STREAM_LIVE_MS, sessionLabel } from "./stream-hub.ts";

export type NowLabel = {
  /** The streamed price, or null when no trade has streamed. */
  price: number | null;
  state: "live" | "aged" | "none";
  /** "Live · 12s", "last trade 9:59 AM ET", "no trade yet", "market closed", "weekend". */
  text: string;
  /** "Pre-market", "After hours", "Overnight", or null. */
  session: string | null;
  /** The longer explanation, for a tooltip. */
  title: string;
};

export function nowLabel(quote: { price: number; asOf: number; session?: number | null } | null | undefined, now: number, kind: PriceKind): NowLabel {
  const ok = quote != null && Number.isFinite(quote.price) && quote.price > 0 && Number.isFinite(quote.asOf) && quote.asOf > 0;
  if (!ok) {
    const shut = kind === "equity" && !isMarketOpen(now);
    const dow = new Date(`${newYorkNow(now).day}T12:00:00Z`).getUTCDay();
    const weekend = shut && (dow === 0 || dow === 6);
    const text = weekend ? "weekend" : shut ? "market closed" : "no trade yet";
    return {
      price: null,
      state: "none",
      text,
      session: null,
      title: shut
        ? "The market is shut, so no trade streams now. The stored close is in its own column."
        : "No trade has streamed for this stock since the page opened (a quiet stock, past the stream's room, or the stream is paused). The stored close is in its own column.",
    };
  }
  const session = kind === "crypto" ? null : sessionLabel(quote.session);
  const age = Math.max(0, now - quote.asOf);
  const live = age < STREAM_LIVE_MS;
  const base = live ? `Live · ${Math.round(age / 1000)}s` : `last trade ${nyTime(quote.asOf, now)}`;
  return {
    price: quote.price,
    state: live ? "live" : "aged",
    text: session ? `${base} · ${session}` : base,
    session,
    title: `Streamed trade at ${nyTime(quote.asOf, now)}${session ? ` (${session.toLowerCase()})` : ""}. A quote, not the stored close the page's figures use.`,
  };
}

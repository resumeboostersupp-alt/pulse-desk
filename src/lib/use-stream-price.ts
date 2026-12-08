// React side of the shared price stream (stream-client.ts).
//   useStreamPrice(id, source, ref)  the newest streamed tick for one symbol, asked for only while `ref` is on screen
//   useStreamStats()                 the page-wide counts for the header line, repainted at most once a second
import { useEffect, useState, type RefObject } from "react";
import { sharedStreamClient } from "./stream-client.ts";
import type { StreamQuote, StreamSource, StreamStats } from "./stream-hub.ts";

/** True while the element is within 200 px of the viewport. Without IntersectionObserver it is always true. */
export function useOnScreen(ref: RefObject<Element | null> | undefined): boolean {
  const [on, setOn] = useState(ref == null);
  useEffect(() => {
    const el = ref?.current;
    if (!ref) return setOn(true);
    if (!el || typeof IntersectionObserver === "undefined") return setOn(true);
    const io = new IntersectionObserver((entries) => setOn(entries.some((e) => e.isIntersecting)), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

/** Coinbase product ids end in -USD / -USDC etc.; everything else streams from Yahoo. */
export function streamSourceOf(id: string, kind?: string | null): StreamSource {
  if (kind === "crypto" || kind === "coin") return "coinbase";
  return "yahoo";
}

/** The id a board row streams under: a coin's Coinbase product id, else its Yahoo feed symbol (the row's id when it has none). */
export function streamIdOf(row: { id: string; kind: string; feed?: string | null }): string {
  return row.kind === "crypto" ? row.id : (row.feed ?? row.id);
}

export function useStreamPrice(id: string | null | undefined, source: StreamSource, ref?: RefObject<Element | null>): StreamQuote | null {
  const onScreen = useOnScreen(ref);
  const [quote, setQuote] = useState<StreamQuote | null>(null);
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client || !id || !onScreen) return;
    setQuote(client.latest(source, id));
    // Repaint at most once a second however fast the ticks come.
    let pending: StreamQuote | null = null;
    let timer = 0;
    const stop = client.watch(source, id, (q) => {
      pending = q;
      if (!timer)
        timer = window.setTimeout(() => {
          timer = 0;
          if (pending) setQuote(pending);
        }, 1_000);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [id, source, onScreen]);
  return id ? quote : null;
}

const EMPTY: StreamStats = { stocks: 0, coins: 0, wantedStocks: 0, wantedCoins: 0, newestTickAt: null, feeds: { yahoo: "idle", coinbase: "idle", pyth: "idle", kraken: "idle" }, liveIds: { yahoo: [], coinbase: [] }, sockets: { yahoo: [], coinbase: [], pyth: [], kraken: [] }, overflow: { yahoo: 0, coinbase: 0, pyth: 0, kraken: 0 } };

export function useStreamStats(): { stats: StreamStats; now: number } {
  const [state, setState] = useState<{ stats: StreamStats; now: number }>({ stats: EMPTY, now: 0 });
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client) return;
    const paint = () => setState({ stats: client.stats(), now: Date.now() });
    paint();
    const off = client.onStats(paint);
    const t = window.setInterval(paint, 1_000);
    return () => {
      off();
      window.clearInterval(t);
    };
  }, []);
  return state;
}

// The bridge between a wide price list (useLivePrices: the Live page, the top strip, Under $10, the model portfolio)
// and the tab's one shared stream (stream-client.ts). The list watches every symbol it shows on the shared client, so
// two pages or a page and the board asking for AAPL share one subscription, and every streamed tick is merged into the
// list's own price states (the same states the fallback poll fills). Nothing here is React, so it is tested with a
// fake socket (live-bridge.test.ts).

import type { PriceState } from "./live-hub.ts";
import type { StreamClient } from "./stream-client.ts";
import type { FeedState, StreamQuote } from "./stream-hub.ts";

export type SocketState = "connecting" | "up" | "down" | "gave up";

/**
 * A streamed tick as a list's price state. The base (previous close, or the price 24 hours ago for coins) comes back from
 * the tick's change, except where Yahoo's change is not measured from the previous close (e2e1, the board's rule in
 * desk.tsx): after the close (session 2) and overnight (3) Yahoo measures it from the session's own close, and a
 * future's from the same session's last trade once it has settled. Those ticks carry no base, so mergePrice keeps the
 * poll's previous close, and the Live tiles and lists read the day's move as the Stocks and Futures boards do (they
 * read the after-hours move alone, about 0% for a settled future).
 */
export function stateOfQuote(q: StreamQuote): PriceState {
  const notFromClose = q.source === "yahoo" && (q.session === 2 || q.session === 3 || q.id.endsWith("=F"));
  const base = !notFromClose && q.change != null && q.change > -0.999 ? q.price / (1 + q.change) : null;
  return { price: q.price, asOf: q.asOf, base: base != null && Number.isFinite(base) && base > 0 ? base : null, session: q.session, source: "stream", receivedAt: q.receivedAt };
}

/**
 * Watches every symbol of a list on the shared client and merges each tick into `states` with `merge` (mergePrice:
 * an older tick never overwrites a newer polled price). Prices already held by the client are copied in at once.
 * Returns the stop function.
 */
export function bridgeLivePrices(
  client: Pick<StreamClient, "watchMany" | "latest">,
  list: { symbols: readonly string[]; coins: readonly string[] },
  states: Map<string, PriceState>,
  merge: (cur: PriceState | undefined, next: PriceState) => PriceState,
  onChange: () => void,
): () => void {
  const take = (q: StreamQuote) => {
    states.set(q.id, merge(states.get(q.id), stateOfQuote(q)));
    onChange();
  };
  const symbols = [...new Set(list.symbols.filter(Boolean))];
  const coins = [...new Set(list.coins.filter(Boolean))];
  let seeded = false;
  for (const [source, ids] of [["yahoo", symbols], ["coinbase", coins]] as const) {
    for (const id of ids) {
      const held = client.latest(source, id);
      if (held) {
        states.set(id, merge(states.get(id), stateOfQuote(held)));
        seeded = true;
      }
    }
  }
  if (seeded) onChange();
  const stopStocks = client.watchMany("yahoo", symbols, take);
  const stopCoins = client.watchMany("coinbase", coins, take);
  return () => {
    stopStocks();
    stopCoins();
  };
}

const asSocket = (s: FeedState): SocketState => (s === "idle" ? "connecting" : s);

/**
 * The list's view of the shared sockets: each Yahoo socket's state, the Coinbase socket's state, and which of the
 * list's own stock symbols are past every socket's room (the fallback poll prices those).
 */
export function socketSummary(
  client: Pick<StreamClient, "socketStates" | "overflow">,
  list: { symbols: readonly string[]; coins: readonly string[] },
): { stocks: SocketState[]; coins: SocketState | null; overflow: string[]; planned: number } {
  const stocks = list.symbols.length ? client.socketStates("yahoo").map(asSocket) : [];
  const coinStates = client.socketStates("coinbase");
  const coins = list.coins.length ? (coinStates.length ? asSocket(coinStates[0]) : "connecting") : null;
  const over = new Set(client.overflow("yahoo"));
  const overflow = [...new Set(list.symbols)].filter((id) => over.has(id));
  return { stocks, coins, overflow, planned: Math.max(stocks.length, list.symbols.length ? 1 : 0) + (list.coins.length ? 1 : 0) };
}

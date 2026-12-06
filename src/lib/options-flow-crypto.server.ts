// Big BTC and ETH option trades from Deribit's public trade tape (www.deribit.com, keyless; the host the Crypto tab's
// volatility panel already reads). Two requests a read (the last 1,000 option trades of each coin, which on 2026-12-06
// covered about 3.5 hours for BTC), kept 15 minutes in kv "feed:deribit-big-trades", paused a day after a refusal
// (feed-cache.server.ts). Unlike the stock chains this IS a tape: each trade's taker side is published. Context only.
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { DERIBIT_API } from "./outside/deribit-vol.ts";
import { bigCryptoTrades, type CryptoTrade } from "./options-flow.ts";

export const deribitTradesUrl = (coin: "BTC" | "ETH") => `${DERIBIT_API}/get_last_trades_by_currency?currency=${coin}&kind=option&count=1000`;

export function loadDeribitBigTrades(deps: FeedDeps = {}): Promise<FeedView<CryptoTrade[]>> {
  return loadFeed<CryptoTrade[]>(
    {
      key: "feed:deribit-big-trades",
      source: "Deribit",
      refreshMs: 15 * 60_000,
      read: async (get) => {
        const [btc, eth] = await Promise.all([get(deribitTradesUrl("BTC")), get(deribitTradesUrl("ETH"))]);
        if (btc == null && eth == null) return null;
        return [...bigCryptoTrades(btc), ...bigCryptoTrades(eth)].sort((a, b) => b.premiumUsd - a.premiumUsd).slice(0, 40);
      },
    },
    deps,
  );
}

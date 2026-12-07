// Big BTC and ETH option trades from Deribit's public trade tape (www.deribit.com, keyless; the host the Crypto tab's
// volatility panel already reads). Two requests a read (the last 1,000 option trades of each coin, which on 2026-12-06
// covered about 3.5 hours for BTC), kept 15 minutes in kv "feed:deribit-big-trades", paused a day after a refusal
// (feed-cache.server.ts). Unlike the stock chains this IS a tape: each trade's taker side is published. Context only.
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { DERIBIT_API } from "./outside/deribit-vol.ts";
import { bigCryptoTrades, type CryptoTrade } from "./options-flow.ts";
import { cryptoOptionsSummary, type CryptoOptionsSummary } from "./options-unusual.ts";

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

/**
 * BTC and ETH options market-wide (options round 2, 2026-12-07): put/call by open interest and by 24-hour volume, the
 * 25-delta skew and ATM IV of the expiry nearest 30 days, from Deribit's book summary (the same host and request the
 * Crypto tab's options chances already read; two requests a read), kept 30 minutes in kv "feed:deribit-options-summary".
 * DVOL itself is the Crypto tab's "feed:deribit-vol" (crypto-derivatives.server.ts), shown beside it, not read again.
 */
export function loadDeribitOptionsSummary(deps: FeedDeps = {}): Promise<FeedView<CryptoOptionsSummary[]>> {
  return loadFeed<CryptoOptionsSummary[]>(
    {
      key: "feed:deribit-options-summary",
      source: "Deribit",
      refreshMs: 30 * 60_000,
      read: async (get) => {
        const now = deps.now ?? Date.now();
        const [btc, eth] = await Promise.all([get(`${DERIBIT_API}/get_book_summary_by_currency?currency=BTC&kind=option`), get(`${DERIBIT_API}/get_book_summary_by_currency?currency=ETH&kind=option`)]);
        const out = [cryptoOptionsSummary(btc, "BTC", now), cryptoOptionsSummary(eth, "ETH", now)].filter((x): x is CryptoOptionsSummary => x != null);
        return out.length ? out : null;
      },
    },
    deps,
  );
}

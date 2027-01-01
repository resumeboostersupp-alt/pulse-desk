import { readPairAnswer } from "../../pair-quotes.ts";
import type { Row, Source } from "../card.ts";

export type KalshiMarket = Record<string, string | number | boolean>;
export const kalshiMade: KalshiMarket[] = [
  { ticker: "KXA-26DEC-1", status: "active", yes_bid_dollars: "0.4100", yes_ask_dollars: "0.4300", no_bid_dollars: "0.5700", no_ask_dollars: "0.5900", yes_bid_size_fp: "120.00", yes_ask_size_fp: "35.50", last_price_dollars: "0.4200", previous_yes_bid_dollars: "0.3900", previous_yes_ask_dollars: "0.4100", volume_fp: "5000.00", volume_24h_fp: "250.00", open_interest_fp: "1800.00", open_time: "2026-11-01T15:00:00Z", close_time: "2026-12-31T23:59:00Z" },
  { ticker: "KXA-26DEC-2", status: "active", yes_bid_dollars: "0.0000", yes_ask_dollars: "0.0200", no_bid_dollars: "0.9800", no_ask_dollars: "1.0000", yes_bid_size_fp: "0.00", yes_ask_size_fp: "900.00", last_price_dollars: "0.0100", previous_yes_bid_dollars: "0.0000", previous_yes_ask_dollars: "0.0200", volume_fp: "40.00", volume_24h_fp: "0.00", open_interest_fp: "40.00", open_time: "2026-11-01T15:00:00Z", close_time: "2026-12-31T23:59:00Z" },
  { ticker: "KXA-26DEC-3", status: "closed", yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000", yes_bid_size_fp: "0.00", yes_ask_size_fp: "0.00", last_price_dollars: "0.3000", volume_fp: "7.00", volume_24h_fp: "0.00", open_interest_fp: "7.00", open_time: "2026-11-01T15:00:00Z", close_time: "2026-12-01T23:59:00Z" },
];

/** From the description: a side at 0 (bid) or 1 (ask) is no order at all, and a size beside it is of nothing. */
export const kalshiQuote = (m: KalshiMarket) => {
  const bid = Number(m.yes_bid_dollars), ask = Number(m.yes_ask_dollars);
  return { bid: bid === 0 ? null : bid, ask: ask === 1 ? null : ask, bidSize: bid === 0 ? null : Number(m.yes_bid_size_fp), askSize: ask === 1 ? null : Number(m.yes_ask_size_fp) };
};

export const kalshiMarkets: Source = {
  card: {
    id: "kalshi-markets",
    publisher: "Kalshi, its public market list",
    addresses: ["api.elections.kalshi.com/trade-api/v2/markets", "api.elections.kalshi.com/trade-api/v2/markets/*"],
    measures: "for each market asked for: the best bid and ask for Yes and how many contracts stand there",
    unit: "dollars a contract as text (\"0.4100\"), a contract pays one dollar; contracts as text",
    smallestStep: "0.01, on some markets 0.001; a hundredth of a contract",
    time: { is: "the answer carries no time of the quote: ours is the moment the answer came", zone: "UTC" },
    published: "running",
    corrected: "no; the next answer replaces it",
    missing: "bid \"0.0000\" and ask \"1.0000\" mean nobody stands there; a ticker it does not know is left out",
    description: { from: "our notes", where: "src/lib/bets.ts, src/lib/pair-quotes.ts" },
    reader: { file: "src/lib/pair-quotes.ts", names: ["readPairAnswer"] },
    key: ["ticker"],
    fields: [{ name: "bid", is: "best bid for Yes" }, { name: "ask", is: "best ask for Yes" }, { name: "bidSize", is: "contracts at the bid" }, { name: "askSize", is: "contracts at the ask" }],
    raws: [{ file: null, real: false, note: "two markets that trade, one with no bid, and one that is shut", made: { markets: kalshiMade, cursor: "" } }],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on a made-up answer; no true one is kept" },
    open: [[9, "the older names in cents (yes_bid) are no longer read here: if the dollar names went, the market would fall out without a word"]],
  },
  ours(raw) {
    const { quotes } = readPairAnswer((raw as { markets: KalshiMarket[] }).markets.map((m) => String(m.ticker)), raw, 0);
    return Object.entries(quotes).map(([ticker, q]): Row => ({ ticker, bid: q.bid, ask: q.ask, bidSize: q.bidSize, askSize: q.askSize }));
  },
  second: (raw) => (raw as { markets: KalshiMarket[] }).markets.filter((m) => m.status === "active").map((m): Row => ({ ticker: m.ticker, ...kalshiQuote(m) })),
  more: (raw) => (raw as { cursor?: string }).cursor !== "" && (raw as { cursor?: string }).cursor !== undefined,
};

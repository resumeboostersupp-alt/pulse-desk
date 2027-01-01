// read1: every source that has a card, and the rounds whose whole list must have one. A card: card.ts. Adding one: import it here.
import type { Source } from "./card.ts";
import { coinbaseCandles } from "./sources/coinbase-candles.ts";
import { kalshiBook } from "./sources/kalshi-book.ts";
import { kalshiEvents } from "./sources/kalshi-events.ts";
import { kalshiMarkets } from "./sources/kalshi-markets.ts";
import { kalshiSeries } from "./sources/kalshi-series.ts";
import { kalshiTrades } from "./sources/kalshi-trades.ts";
import { polymarketBook } from "./sources/polymarket-book.ts";
import { polymarketEvents } from "./sources/polymarket-events.ts";
import { polymarketPriceHistory } from "./sources/polymarket-price-history.ts";
import { polymarketTrades } from "./sources/polymarket-trades.ts";
import { treasuryAverageRates } from "./sources/treasury-average-rates.ts";
import { yahooChart } from "./sources/yahoo-chart.ts";
import { yahooSpark } from "./sources/yahoo-spark.ts";

export const SOURCES: readonly Source[] = [
  yahooChart, treasuryAverageRates, polymarketTrades, polymarketEvents, kalshiMarkets, polymarketBook, kalshiEvents, kalshiTrades, kalshiSeries, polymarketPriceHistory,
  kalshiBook, yahooSpark, coinbaseCandles,
];

/** A round whose work is finished puts its number here: from then on an address of its group without a card fails the test. */
export const DONE_ROUNDS: readonly number[] = [];

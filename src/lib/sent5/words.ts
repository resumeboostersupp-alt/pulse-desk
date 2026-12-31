// sent5: the four lines beside sent4's (register 2026-12-31-sent5-surveys-flows-and-uncounted-lines): what each says.
// Pure. A description: it feeds no buy, lean or score.
import type { Market } from "../sent4/lines.ts";
import type { Step } from "../sent4/rule.ts";

export const MORE_MARKETS: readonly Market[] = [
  { id: "survey-stocks", name: "the survey of US households", kind: "survey", code: "sce", fund: "SPY", priceOf: "US stocks", count: "survey-stocks" },
  { id: "bitcoin-flows", name: "money in bitcoin funds", kind: "flows", code: "tftc", series: "yahoo:BTC-USD:close-1d", priceOf: "Bitcoin" },
  { id: "bitcoin-swing", name: "the Bitcoin options gauge", kind: "swing", code: "BTC", series: "yahoo:BTC-USD:close-1d", priceOf: "Bitcoin" },
  { id: "ether-swing", name: "the Ether options gauge", kind: "swing", code: "ETH", series: "yahoo:ETH-USD:close-1d", priceOf: "Ether" },
];

const dollars = (x: number): string => (Math.abs(x) >= 1e9 ? `$${(Math.abs(x) / 1e9).toFixed(1)} billion` : `$${Math.round(Math.abs(x) / 1e6)} million`);

/** The line's first sentence. `value` is the reading itself: the households' chance, the money, or the swing. */
export function moreSaid(m: Market, s: Step, value: number): string {
  if (m.kind === "survey") return s === "usual" ? "US households are about as hopeful as usual about US stocks." : `US households are ${s} hopeful than usual about US stocks.`;
  if (m.kind === "swing") return s === "usual" ? `Traders expect the price of ${m.priceOf} to move about as much as usual.` : `Traders expect the price of ${m.priceOf} to move ${s} than usual.`;
  const way = value < 0 ? "came out of" : "went into";
  if (s === "usual") return value === 0 ? "No more money went into bitcoin funds than came out." : `Money ${way} bitcoin funds, but no unusual amount.`;
  if ((s === "more") === value > 0) return `More money than usual ${way} bitcoin funds.`;
  return `Money ${way} bitcoin funds, but less than is usual.`;
}
/** `than` ("higher than on 94 of 100 days"), `low` and `k` (94) are worked out by the caller; this puts them into the kind's own sentence. */
export function moreHow(m: Market, than: string, value: number, low: boolean, k: number): string {
  if (m.kind === "survey") return `Asked how likely it is that US stock prices will be higher in a year, they said ${Math.round(value)} in 100 on average. That was ${than} of the past ten years.`;
  if (m.kind === "swing") return `The size of move that option prices point to, averaged over the last 7 days, was ${than} of the past year. It says how far the price may move, not which way.`;
  const past = low && value < 0 ? `Even more came out on ${100 - k} of 100 days of the past year.` : !low && value > 0 ? `Even more went in on ${100 - k} of 100 days of the past year.`
    : `On ${k} of 100 days of the past year, ${low ? "more had gone in, or less had come out" : "less had gone in, or more had come out"}.`;
  return `Over the last 5 trading days ${value === 0 ? "as much money went in as came out" : `${dollars(value)} more ${value < 0 ? "came out than went in" : "went in than came out"}`}, all US bitcoin funds together. ${past}`;
}
export const MORE_NOT_HELD = "No reading for parts of the US stock market (such as banks or energy), and no fear gauge for any market but US stocks, Bitcoin and Ether: we do not store one.";
export const MORE_CREDIT = "Households: Survey of Consumer Expectations, © Federal Reserve Bank of New York; asked each month and given out in the month after. Money in bitcoin funds: The Commoner Bitcoin ETF Tracker by TFTC, tftc.io/bitcoin-etf-flows, licensed CC BY 4.0. Options gauge of Bitcoin and Ether: Deribit's volatility index (DVOL).";

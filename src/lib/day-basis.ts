// What a board row's day change is measured from, in words (dataaudit4 M3). Pure.
// market.functions.ts quoteWide prices a coin from one of four places, and each counts "the day" its own way:
//  - Yahoo (the row carries its Yahoo `feed`, BTC-USD among them): against the close at 00:00 UTC;
//  - Kraken (`venue: "kraken"`): against Kraken's open at 00:00 UTC;
//  - Coinbase's day summary (no feed, no venue): against the price 24 hours before;
//  - a further exchange (`venue` another name): against its open 24 hours before.
// Everything else (stocks, funds, futures, currencies) is against the previous session's close.

export type DayBasisRow = { kind: string; venue?: string | null; feed?: string | null };

export function dayBasis(q: DayBasisRow): "utc-day" | "rolling-24h" | "prior-close" {
  if (q.kind !== "crypto") return "prior-close";
  if (q.venue === "kraken" || (!q.venue && q.feed)) return "utc-day";
  return "rolling-24h";
}

export const DAY_BASIS_WORDS: Record<ReturnType<typeof dayBasis>, string> = {
  "utc-day": "since 00:00 UTC",
  "rolling-24h": "over the last 24 hours",
  "prior-close": "from the previous session's close",
};

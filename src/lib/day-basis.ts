// What a board row's day change is measured from, in words (dataaudit4 M3). Pure.
// market.functions.ts quoteWide prices a coin from one of four places, and each counts "the day" its own way:
//  - Yahoo (the row carries its Yahoo `feed`, BTC-USD among them): against the close at 00:00 UTC;
//  - Kraken (`venue: "kraken"`): against Kraken's open at 00:00 UTC;
//  - Coinbase's day summary (no feed, no venue): against the price 24 hours before;
//  - a further exchange (`venue` another name): against its open 24 hours before.
// Everything else (stocks, funds, futures, currencies) is against the previous session's close.
// e2e3 (owner yes 2026-12-25, item G): every coin is measured over the last 24 hours where its source allows; the board
// row then says which (Quote.dayBasis), and that word wins. The source rule above is kept for rows written before it.

export type DayBasisRow = { kind: string; venue?: string | null; feed?: string | null; dayBasis?: "rolling-24h" | "utc-day" | null; sinceLastTrade?: boolean };

export function dayBasis(q: DayBasisRow): "utc-day" | "rolling-24h" | "prior-close" | "last-trade" {
  if (q.sinceLastTrade) return "last-trade";
  if (q.kind !== "crypto") return "prior-close";
  if (q.dayBasis === "rolling-24h" || q.dayBasis === "utc-day") return q.dayBasis;
  if (q.venue === "kraken" || (!q.venue && q.feed)) return "utc-day";
  return "rolling-24h";
}

export const DAY_BASIS_WORDS: Record<ReturnType<typeof dayBasis>, string> = {
  "utc-day": "since 00:00 UTC",
  "rolling-24h": "over the last 24 h",
  "prior-close": "from the previous session's close",
  // A finished future whose settlement is not known yet (futures-prior.ts SINCE_LAST_TRADE).
  "last-trade": "since the session's own last trade: the settlement before it is not known yet",
};

/**
 * The basis of a list of rows in words (dataaudit5 D10): one basis when every row shares it, else both named. The
 * Crypto lead line said "since 00:00 UTC" over coins of which most are measured over the last 24 hours.
 */
export function basisWordsFor(rows: readonly DayBasisRow[]): string {
  const kinds = new Set(rows.map(dayBasis));
  if (kinds.size === 1) return DAY_BASIS_WORDS[[...kinds][0]];
  if (!kinds.size) return DAY_BASIS_WORDS["prior-close"];
  const parts = (["utc-day", "rolling-24h", "prior-close", "last-trade"] as const).filter((k) => kinds.has(k)).map((k) => DAY_BASIS_WORDS[k].replace(/^from the /, "the "));
  return `each on its own basis (${parts.join(" or ")})`;
}

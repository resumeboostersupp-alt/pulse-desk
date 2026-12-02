/**
 * Which plain heading an outside read is shown under on a question's detail, by the start of its id
 * (OutsideRead.id). Presentation only: the heading changes where a read sits, never what it says, and no
 * heading ranks a source above the exchange's price.
 */
export type GroupId = "markets" | "models" | "background";

/** The three headings, in the order they are shown. */
export const GROUPS: Array<{ id: GroupId; title: string; blurb: string }> = [
  { id: "markets", title: "Markets and prices elsewhere", blurb: "Other exchanges, options, futures and bookmakers' lines: money placed on a related question." },
  { id: "models", title: "Models and base rates", blurb: "Ratings, weather models, climatology, nowcasts and past swings: a calculation, not a price." },
  { id: "background", title: "Background", blurb: "News, filings, surveys, counts, and the order book and holders on this exchange." },
];

/**
 * First match wins. An id not listed here goes under Background, so a new reader is shown, just not promoted.
 * Background ids are named too, so the table reads complete.
 */
export const GROUP_BY_PREFIX: Array<[prefix: string, group: GroupId]> = [
  // Markets and prices elsewhere: a price someone can trade at.
  ["cboe-", "markets"],
  ["deribit-options-", "markets"],
  ["deribit-dvol-", "markets"],
  ["fed-futures", "markets"],
  ["boe-ois", "markets"],
  ["treasury-par-yield-", "markets"],
  ["okx-funding-", "markets"],
  ["espn-moneyline", "markets"],
  ["nflverse-line", "markets"],
  ["smarkets", "markets"],
  ["predictit", "markets"],
  ["manifold", "markets"],
  ["bovada-moneyline", "markets"],
  ["the-odds-api", "markets"],
  ["football-data-", "markets"],
  ["hyperliquid-outcomes", "markets"],
  // Models and base rates: a calculation from data, not a price.
  ["espn-predictor", "models"],
  ["clubelo", "models"],
  ["tennis-elo", "models"],
  ["moneypuck", "models"],
  ["dratings-", "models"],
  ["cleveland-nowcast", "models"],
  ["gdpnow", "models"],
  ["nyfed-nowcast", "models"],
  ["torvik-trank", "models"],
  ["site-mortgage-model", "models"],
  ["site-gas-model", "models"],
  ["nws-", "models"],
  ["open-meteo-", "models"],
  ["acis-climatology", "models"],
  ["nhc-", "models"],
  ["xtracker-base-rate", "models"],
  ["lmarena-", "models"],
  // Realised swings are a statistic of past daily closes, not a quote anyone is offering.
  ["coinbase-realised-", "models"],
  // Background.
  ["polymarket-book", "background"],
  ["polymarket-flow", "background"],
  ["central-bank-", "background"],
  ["bls", "background"],
  ["eia-", "background"],
  ["bea-", "background"],
  ["coingecko-", "background"],
  ["alpha-vantage-", "background"],
  ["congress-", "background"],
  ["fec-", "background"],
  ["tsa-", "background"],
  ["usgs-", "background"],
  ["launch-library-", "background"],
  ["wikipedia-polls", "background"],
  ["sec-8k-", "background"],
  ["hn-", "background"],
  ["boxofficemojo-", "background"],
  ["xtracker-count", "background"],
  ["jolpica-", "background"],
  // A weekly survey of lenders' offered rates: reported, not traded.
  ["freddie-mac-", "background"],
];

export function groupOf(id: unknown): GroupId {
  const key = typeof id === "string" ? id.toLowerCase() : "";
  if (!key) return "background";
  return GROUP_BY_PREFIX.find(([prefix]) => key.startsWith(prefix))?.[1] ?? "background";
}

/**
 * Most relevant first, stable otherwise: a read whose chance can be set beside one of this question's quoted
 * outcomes, then any read that states a chance, then the rest, each tier in the readers' own order.
 */
export function rankReads<T extends { chance?: unknown; chanceFor?: unknown }>(reads: T[], quoted: (r: T) => boolean): T[] {
  const tier = (r: T) => (typeof r.chance === "number" && Number.isFinite(r.chance) && r.chanceFor ? (quoted(r) ? 2 : 1) : 0);
  return reads
    .map((r, i) => ({ r, i, t: tier(r) }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.r);
}

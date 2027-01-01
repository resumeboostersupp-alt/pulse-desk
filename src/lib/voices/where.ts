// sent1: "Where our sentiment comes from": the sources a visitor's sentiment readings can rest on, by kind, in plain
// words. Pure: which kept copy each one is, and what its state is called. The times come from where.server.ts.
export type Where = { kind: string; name: string; gives: string; copy: string; /** Hours after which a read is late. */ late: number; /** The kv switch it waits on, when it is new. */ mode?: string };
export const WHERE: readonly Where[] = [
  { kind: "News and commentary", name: "Market news", gives: "headlines about companies from Benzinga, Nasdaq.com and others", copy: "feed:news-markets", late: 72 },
  { kind: "News and commentary", name: "Coin news", gives: "headlines from CoinDesk, The Block and Decrypt", copy: "feed:news-crypto", late: 48 },
  { kind: "News and commentary", name: "Companies' own releases", gives: "what companies say about themselves, never counted as an outside voice", copy: "feed:news-press", late: 72 },
  { kind: "News and commentary", name: "Regulators and central banks", gives: "press releases", copy: "feed:news-regulator", late: 96 },
  { kind: "People talking", name: "Mastodon posts", gives: "how many people name a stock or a coin each hour", copy: "feed:voices-mastodon", late: 24, mode: "voices-mastodon-mode" },
  { kind: "People talking", name: "Lemmy comments", gives: "the same, from a discussion site", copy: "feed:voices-lemmy", late: 24, mode: "voices-lemmy-mode" },
  { kind: "People talking", name: "Mastodon counts", gives: "how many posts carry a few market tags", copy: "feed:sentiment-mastodon", late: 72 },
  { kind: "Central banks", name: "Speeches", gives: "titles of speeches by central banks around the world", copy: "feed:voices-speeches", late: 24, mode: "voices-speeches-mode" },
  { kind: "Central banks", name: "Their economists", gives: "titles of articles by the New York Fed, the Federal Reserve and the ECB", copy: "feed:voices-writing", late: 48, mode: "voices-writing-mode" },
  { kind: "Surveys", name: "University of Michigan", gives: "how US consumers feel, twice a month", copy: "feed:sweep2-umich", late: 72 },
  { kind: "Surveys", name: "New York Fed", gives: "how many households expect higher stock prices", copy: "feed:sentiment-sce", late: 960 },
  { kind: "Surveys", name: "European Commission", gives: "how managers in the euro area say business is going, each month", copy: "feed:managers-ec", late: 72, mode: "managers-survey-mode" },
  { kind: "What traders hold", name: "Futures positions (CFTC)", gives: "who holds futures, each week", copy: "feed:macro-cftc-tff", late: 72 },
  { kind: "What traders hold", name: "Bitcoin funds", gives: "money into and out of them, each day", copy: "feed:tftc-etf-flows", late: 72 },
  { kind: "Fear gauges", name: "Stock fear gauges (VIX)", gives: "what protection against a fall costs", copy: "feed:sentiment-vix", late: 72 },
  { kind: "Fear gauges", name: "Coin fear gauges", gives: "the same for Bitcoin and Ethereum", copy: "feed:deribit-vol", late: 48 },
];
/** Places people ask about that this site may not read, or that want money. */
export const NOT_READ = "Not read, because they do not allow it, turned us away or want money: Reddit, X, StockTwits, Bluesky, TradingView, Google Trends, Wikipedia page views, AAII and sentix.";

export type Held = { key: string; at: string | null; paused: boolean; on: boolean };
export type WhereState = "on" | "late" | "resting" | "not on yet";
export type WhereRow = { kind: string; name: string; gives: string; state: WhereState; at: string | null };
export function whereRows(held: readonly Held[], now: number): WhereRow[] {
  const by = new Map(held.map((h) => [h.key, h]));
  return WHERE.map((w) => {
    const h = by.get(w.copy), t = Date.parse(h?.at ?? "");
    const off = w.mode != null && !h?.on;
    const state: WhereState = off ? "not on yet" : h?.paused ? "resting" : Number.isFinite(t) && now - t <= w.late * 3_600_000 ? "on" : "late";
    return { kind: w.kind, name: w.name, gives: w.gives, state, at: off || !Number.isFinite(t) ? null : new Date(t).toISOString() };
  });
}
export const STATE_SAID: Record<WhereState, string> = { on: "On", late: "Late", resting: "Paused for a day: it turned us away", "not on yet": "Built, not on yet" };

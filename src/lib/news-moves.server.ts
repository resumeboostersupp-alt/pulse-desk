// Quotes for the News tab's ticker groups: Yahoo chart bars (15-minute, five days) for at most ten symbols, kept in kv
// under feed:news-moves (feed-cache.server.ts: kept copy when fresh, a day's pause after a refusal). Yahoo's chart API
// is already read by the site. The symbols read are the ones asked for when the kept copy goes stale; one not in the
// kept copy shows "–" until the next refresh. Display only.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { parseChartBars, type Bar } from "./news-moves.ts";

const MIN = 60_000;
const chartUrl = (s: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=15m&range=5d`;

export type NewsQuotes = { bars: Record<string, Bar[]> };

export function loadNewsQuotes(symbols: string[], deps: FeedDeps = {}): Promise<FeedView<NewsQuotes>> {
  const list = [...new Set(symbols.map((s) => String(s).toUpperCase()).filter((s) => /^[A-Z0-9^=.\-]{1,12}$/.test(s)))].slice(0, 10);
  return safeFeed(loadFeed<NewsQuotes>({
    key: "feed:news-moves", source: "Yahoo Finance (15-minute prices)", refreshMs: 30 * MIN, budgetMs: 12000,
    off: list.length ? null : "No headline names a quoted company or market just now, so no price is read.",
    read: async (get) => {
      const bars: Record<string, Bar[]> = {};
      for (const s of list) {
        const b = parseChartBars(await get(chartUrl(s)));
        if (b.length) bars[s] = b;
      }
      return Object.keys(bars).length ? { bars } : null;
    },
  }, deps), "Yahoo Finance (15-minute prices)");
}

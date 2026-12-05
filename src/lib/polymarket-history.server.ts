// Loader for the Bets tab's "Polymarket's busiest markets this week" panel: one events list, then a week of hourly
// prices and the open interest for the busiest market of each event (at most 1 + 2 x 6 = 13 requests), kept 30
// minutes in kv. A refusal from any of the three Polymarket hosts pauses the whole panel for a day.
// Facts only: no chance, not used in any score. Kalshi is not contacted.
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { parsePmEvents, parsePmHistory, parsePmOi, pmEventsUrl, pmHistoryUrl, pmOiUrl, type PmRow } from "./outside/polymarket-history.ts";

export function loadPolymarketHistory(deps: FeedDeps = {}): Promise<FeedView<PmRow[]>> {
  return loadFeed<PmRow[]>({
    key: "feed:polymarket-history", source: "Polymarket", refreshMs: 30 * 60_000, budgetMs: 12_000,
    read: async (get) => {
      const picks = parsePmEvents(await get(pmEventsUrl()));
      if (!picks.length) return null;
      const rows: PmRow[] = [];
      // Two at a time, to stay gentle on the hosts.
      for (let i = 0; i < picks.length; i += 2) {
        rows.push(...(await Promise.all(picks.slice(i, i + 2).map(async (p) => {
          const [h, oi] = await Promise.all([get(pmHistoryUrl(p.yesToken)), p.condition ? get(pmOiUrl(p.condition)) : Promise.resolve(null)]);
          return { ...p, history: parsePmHistory(h), openInterest: p.condition ? parsePmOi(oi, p.condition) : null };
        }))));
      }
      return rows;
    },
  }, deps);
}

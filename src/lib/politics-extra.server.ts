// The Politics tab's extras, kept in kv (feed-cache.server.ts; refresh by the feed's own time, a day's pause after a
// refusal). No new host: Polymarket's gamma and CLOB APIs and VoteHub are already read by the site.
//   feed:politics-history  gamma politics events (1 request) + 30 days of the leading name's price, twice a day (≤12)
//   feed:votehub-polls     VoteHub approval and generic-ballot polls of the last 35 days (2 requests)
// Display only: a price path or a published poll, never a pick.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { API as POLLS_API, LIMIT as POLLS_LIMIT, parsePolls } from "./outside/polls-api.ts";
import { latestPolls, parseLeads, parseSpark, type PmLead, type PmSpark, type PollLine } from "./politics-groups.ts";

const HOUR = 3600_000;
const EVENTS = "https://gamma-api.polymarket.com/events?closed=false&tag_slug=politics&order=volume24hr&ascending=false&limit=12";
const historyUrl = (token: string) => `https://clob.polymarket.com/prices-history?market=${encodeURIComponent(token)}&interval=1m&fidelity=720`;
const POLL_TYPES = ["approval", "generic-ballot"] as const;

export type PoliticsHistory = Array<PmLead & { spark: PmSpark | null }>;

export function loadPoliticsHistory(deps: FeedDeps = {}): Promise<FeedView<PoliticsHistory>> {
  return loadFeed<PoliticsHistory>({
    key: "feed:politics-history", source: "Polymarket (price history)", refreshMs: 3 * HOUR, budgetMs: 15000,
    read: async (get) => {
      const leads = parseLeads(await get(EVENTS)).slice(0, 12);
      if (!leads.length) return null;
      const out: PoliticsHistory = [];
      for (const lead of leads) out.push({ ...lead, spark: parseSpark(await get(historyUrl(lead.token))) });
      return out;
    },
  }, deps);
}

export type PollsView = { polls: PollLine[]; types: string[] };

export function loadPolls(deps: FeedDeps = {}): Promise<FeedView<PollsView>> {
  const now = deps.now ?? Date.now();
  const from = new Date(now - 35 * 86_400_000).toISOString().slice(0, 10);
  return loadFeed<PollsView>({
    key: "feed:votehub-polls", source: "VoteHub (public poll list)", refreshMs: 6 * HOUR,
    read: async (get) => {
      const all: PollLine[] = [];
      for (const t of POLL_TYPES) {
        const polls = parsePolls(await get(`${POLLS_API}?poll_type=${t}&from_date=${from}&limit=${POLLS_LIMIT}`));
        all.push(...latestPolls(polls, now, 30, 8));
      }
      return all.length ? { polls: all, types: [...POLL_TYPES] } : null;
    },
  }, deps);
}

export type PoliticsExtra = { history: FeedView<PoliticsHistory>; polls: FeedView<PollsView> };

export async function loadPoliticsExtra(deps: FeedDeps = {}): Promise<PoliticsExtra> {
  const [history, polls] = await Promise.all([safeFeed(loadPoliticsHistory(deps), "Polymarket (price history)"), safeFeed(loadPolls(deps), "VoteHub (public poll list)")]);
  return { history, polls };
}

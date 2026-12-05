// Loaders for the Health/Science tab's panel: openFDA approvals and recalls (two requests every six hours, far
// under FDA's 1,000-a-day key-less allowance) and CDC wastewater (one request every twelve hours).
// Delphi FluView is not read (retired for data after 2026-09-22; see outside/health-signals.ts).
// Context only; not used in any score.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { FDA_DISCLAIMER, fdaApprovalsUrl, fdaRecallsUrl, fdaUpdated, nwssUrl, parseFdaApprovals, parseFdaRecalls, parseNwss, type FdaView, type Wastewater } from "./outside/health-signals.ts";

const HOUR = 3600_000;

export function loadOpenFda(deps: FeedDeps = {}): Promise<FeedView<FdaView>> {
  const now = deps.now ?? Date.now();
  return loadFeed<FdaView>({
    key: "feed:openfda", source: "openFDA", refreshMs: 6 * HOUR,
    read: async (get) => {
      const [a, r] = await Promise.all([get(fdaApprovalsUrl(now)), get(fdaRecallsUrl())]);
      const approvals = parseFdaApprovals(a, now);
      const recalls = parseFdaRecalls(r);
      if (a == null && r == null) return null;
      return { approvals, recalls, updated: fdaUpdated(r) ?? fdaUpdated(a), disclaimer: FDA_DISCLAIMER };
    },
  }, deps);
}

export function loadWastewater(deps: FeedDeps = {}): Promise<FeedView<Wastewater>> {
  const now = deps.now ?? Date.now();
  return loadFeed<Wastewater>({
    key: "feed:cdc-nwss", source: "CDC wastewater (NWSS)", refreshMs: 12 * HOUR, budgetMs: 14_000, timeoutMs: 13_000,
    read: async (get) => parseNwss(await get(nwssUrl(now))),
  }, deps);
}

export type HealthSignals = { fda: FeedView<FdaView>; wastewater: FeedView<Wastewater> };

export async function loadHealthSignals(deps: FeedDeps = {}): Promise<HealthSignals> {
  const [fda, wastewater] = await Promise.all([safeFeed(loadOpenFda(deps), "openFDA"), safeFeed(loadWastewater(deps), "CDC wastewater (NWSS)")]);
  return { fda, wastewater };
}

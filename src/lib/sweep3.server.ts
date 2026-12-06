// Free-source sweep 3 (2026-12-07): the FDIC's BankFind Suite, kept in kv like the other free feeds
// (feed-cache.server.ts): a time budget, a per-request timeout, a day's pause after a 403, 418, 429 or 451, and the
// last figures kept when a read fails. One feed, so one reader for api.fdic.gov: the failures list and the industry
// totals are asked one after the other. Context only; used in no score. Parsers: src/lib/outside/fdic.ts.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { fdicFailuresUrl, fdicIndustryUrl, parseFailures, parseIndustry, type BankFailure, type IndustryView } from "./outside/fdic.ts";

const HOUR = 3600_000;
export const FDIC_KEY = "feed:sweep3-fdic";
export const FDIC_SOURCE = "FDIC BankFind Suite";

export type FdicBanks = { failures: BankFailure[] | null; industry: IndustryView | null };

export function loadFdicBanks(deps: FeedDeps = {}): Promise<FeedView<FdicBanks>> {
  const year = new Date(deps.now ?? Date.now()).getUTCFullYear();
  return loadFeed<FdicBanks>(
    {
      key: FDIC_KEY,
      source: FDIC_SOURCE,
      refreshMs: 12 * HOUR,
      budgetMs: 12_000,
      read: async (get) => {
        const failures = parseFailures(await get(fdicFailuresUrl(5)));
        const industry = parseIndustry(await get(fdicIndustryUrl(year - 2, year)));
        return failures || industry ? { failures, industry } : null;
      },
    },
    deps,
  );
}

export type Sweep3Economy = { fdic: FeedView<FdicBanks> };

export async function loadSweep3Economy(deps: FeedDeps = {}): Promise<Sweep3Economy> {
  return { fdic: await safeFeed(loadFdicBanks(deps), FDIC_SOURCE) };
}

/** Collector step: refreshes the FDIC feed when it is due and says what it holds. */
export async function collectSweep3(deps: FeedDeps = {}): Promise<string> {
  const v = await loadFdicBanks(deps);
  const d = v.data;
  return `sweep 3: FDIC ${d ? `${d.failures?.length ?? 0} failures, industry to ${d.industry?.latest.date ?? "–"}` : "nothing held"}${v.note ? ` (${v.note})` : ""}`;
}

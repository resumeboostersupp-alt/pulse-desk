// Loaders for the Economy tab's extras card: the Chicago Fed's financial conditions index (NFCI) and retail-sales
// estimate (CARTS), the New York Fed's central bank swap lines, and two EIA weekly series (gas storage and refinery
// use; switched off until EIA_API_KEY is set). Every feed is kept in kv (feed-cache.server.ts) and paused a day after
// a refusal. Context only; not used in any score.
import { keyOffText, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { CARTS_CSV, NFCI_CSV, parseCarts, parseNfci, type CartsView, type NfciView } from "./outside/chicago-fed.ts";
import { FXS_URL, parseSwaps, type SwapsView } from "./outside/nyfed-swaps.ts";
import { EIA_SIGNUP, EIA_WEEKLY_IDS, eiaWeeklyUrl, parseEiaWeekly, type WeeklySeries } from "./outside/eia-weekly.ts";
import { readSecret } from "./outside/keyed-sources.ts";

const HOUR = 3600_000;
export type ExtrasDeps = FeedDeps & { env?: Record<string, string | undefined> };

export type ChicagoFed = { nfci: NfciView | null; carts: CartsView | null };

export function loadChicagoFed(deps: FeedDeps = {}): Promise<FeedView<ChicagoFed>> {
  // NFCI is published Wednesdays, CARTS on a few set days a month; twelve hours is plenty.
  return loadFeed<ChicagoFed>({
    key: "feed:chicagofed", source: "Federal Reserve Bank of Chicago", refreshMs: 12 * HOUR,
    read: async (get) => {
      const [a, b] = await Promise.all([get(NFCI_CSV, { as: "text" }), get(CARTS_CSV, { as: "text" })]);
      const out = { nfci: parseNfci(a), carts: parseCarts(b) };
      return out.nfci || out.carts ? out : null;
    },
  }, deps);
}

export function loadSwapLines(deps: FeedDeps = {}): Promise<FeedView<SwapsView>> {
  const today = new Date(deps.now ?? Date.now()).toISOString().slice(0, 10);
  return loadFeed<SwapsView>({ key: "feed:nyfed-swaps", source: "New York Fed", refreshMs: 6 * HOUR, read: async (get) => parseSwaps(await get(FXS_URL), today) }, deps);
}

export function loadEiaWeekly(deps: ExtrasDeps = {}): Promise<FeedView<WeeklySeries[]>> {
  const key = readSecret("EIA_API_KEY", deps.env);
  return loadFeed<WeeklySeries[]>({
    key: "feed:eia-weekly", source: "US Energy Information Administration", refreshMs: 6 * HOUR,
    off: key ? null : keyOffText(["EIA_API_KEY"], EIA_SIGNUP),
    read: async (get) => {
      // The key travels only in this request's address; it is never returned, stored or logged.
      const xs = await Promise.all(EIA_WEEKLY_IDS.map(async (id) => parseEiaWeekly(await get(eiaWeeklyUrl(id, key as string)), id)));
      const out = xs.filter((x): x is WeeklySeries => x != null);
      return out.length ? out : null;
    },
  }, deps);
}

export type EconomyExtras = { chicago: FeedView<ChicagoFed>; swaps: FeedView<SwapsView>; eia: FeedView<WeeklySeries[]> };

export async function loadEconomyExtras(deps: ExtrasDeps = {}): Promise<EconomyExtras> {
  const [chicago, swaps, eia] = await Promise.all([
    safeFeed(loadChicagoFed(deps), "Federal Reserve Bank of Chicago"),
    safeFeed(loadSwapLines(deps), "New York Fed"),
    safeFeed(loadEiaWeekly(deps), "US Energy Information Administration"),
  ]);
  return { chicago, swaps, eia };
}

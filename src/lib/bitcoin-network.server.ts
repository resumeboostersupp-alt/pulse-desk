// Loaders for the Crypto tab's Bitcoin panel: US spot Bitcoin ETF flows from the TFTC tracker (CC BY 4.0) and the
// network's fees, difficulty and hashrate from mempool.space. Kept in kv, paused a day after a refusal.
// Context only; not used in any score.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { TFTC_DATA_URL, parseTftc, tftcNets, type EtfFlows } from "./outside/tftc-etf-flows.ts";
import { FLOWS } from "./sent5/keep.ts";
import { beside, keepDays } from "./sent5/keep.server.ts";
import type { OnchainView } from "./sources2.server.ts";
import { MEMPOOL_API, parseDifficulty, parseFees, parseHashrate, type BitcoinNetwork } from "./outside/mempool-network.ts";

const MIN = 60_000;

export async function loadEtfFlows(deps: FeedDeps = {}): Promise<FeedView<EtfFlows>> {
  // The tracker updates once a day after the US close; three hours is plenty.
  let answer: unknown = null;
  const view = await loadFeed<EtfFlows>({ key: "feed:tftc-etf-flows", source: "TFTC ETF tracker", refreshMs: 180 * MIN, timeoutMs: 9000, read: async (get) => parseTftc((answer = await get(TFTC_DATA_URL))) }, deps);
  // sent5: the same answer holds every day since the funds began; the day's number is kept from it (switch mood-days).
  if (answer != null) await beside((sql) => keepDays(sql, FLOWS, tftcNets(answer), deps.now ?? Date.now()), deps.sql);
  return view;
}

export function loadBitcoinNetwork(deps: FeedDeps = {}): Promise<FeedView<BitcoinNetwork>> {
  return loadFeed<BitcoinNetwork>({
    key: "feed:mempool-network", source: "mempool.space", refreshMs: 15 * MIN,
    read: async (get) => {
      const [f, d, h] = await Promise.all([get(`${MEMPOOL_API}/v1/fees/recommended`), get(`${MEMPOOL_API}/v1/difficulty-adjustment`), get(`${MEMPOOL_API}/v1/mining/hashrate/1m`)]);
      const out: BitcoinNetwork = { fees: parseFees(f), difficulty: parseDifficulty(d), hashrate: parseHashrate(h) };
      return out.fees || out.difficulty || out.hashrate ? out : null;
    },
  }, deps);
}

// sources2 round 2 (2026-12-19): the on-chain block (Coin Metrics, kept copy only; the collector reads it).
export type BitcoinPanel = { flows: FeedView<EtfFlows>; network: FeedView<BitcoinNetwork>; onchain?: OnchainView };

export async function loadBitcoinPanel(deps: FeedDeps = {}): Promise<BitcoinPanel> {
  const [flows, network, onchain] = await Promise.all([
    safeFeed(loadEtfFlows(deps), "TFTC ETF tracker"),
    safeFeed(loadBitcoinNetwork(deps), "mempool.space"),
    import("./sources2.server.ts").then((m) => m.keptOnchain(deps)).catch((): OnchainView => ({ source: "Coin Metrics Community", data: null, readAt: null, note: "Could not read the kept copy.", off: null })),
  ]);
  return { flows, network, onchain };
}

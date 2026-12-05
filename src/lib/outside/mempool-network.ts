// The Bitcoin network from mempool.space's public REST API (no key): the fee a transaction needs to be picked up
// soon, how far the network is through its two-week difficulty period and the expected change, and the network's
// hashrate (computing power) over the last month. Three requests. mempool.space enforces an unpublished rate limit
// and bans clients that keep going after a 429, so a refusal pauses the feed for a day.

export const MEMPOOL_API = "https://mempool.space/api";
export const MEMPOOL_PAGE = "https://mempool.space";

export type BitcoinNetwork = {
  fees: { fastest: number | null; halfHour: number | null; hour: number | null; economy: number | null; minimum: number | null } | null;
  difficulty: { progress: number | null; change: number | null; previousChange: number | null; remainingBlocks: number | null; retargetAt: string | null; nextHeight: number | null } | null;
  hashrate: { current: number | null; monthAgo: number | null; change: number | null; difficulty: number | null } | null;
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** /v1/fees/recommended, in sat/vB. Pure. */
export function parseFees(json: unknown): BitcoinNetwork["fees"] {
  const o = json as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || num(o.fastestFee) == null) return null;
  return { fastest: num(o.fastestFee), halfHour: num(o.halfHourFee), hour: num(o.hourFee), economy: num(o.economyFee), minimum: num(o.minimumFee) };
}

/** /v1/difficulty-adjustment. Percent figures are turned into shares (5.2 -> 0.052). Pure. */
export function parseDifficulty(json: unknown): BitcoinNetwork["difficulty"] {
  const o = json as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || num(o.progressPercent) == null) return null;
  const share = (x: unknown) => (num(x) == null ? null : (x as number) / 100);
  const at = num(o.estimatedRetargetDate);
  return {
    progress: share(o.progressPercent), change: share(o.difficultyChange), previousChange: share(o.previousRetarget),
    remainingBlocks: num(o.remainingBlocks), retargetAt: at != null ? new Date(at).toISOString() : null, nextHeight: num(o.nextRetargetHeight),
  };
}

/** /v1/mining/hashrate/1m: current hashrate (hashes a second), the first daily average of the month, and the change. Pure. */
export function parseHashrate(json: unknown): BitcoinNetwork["hashrate"] {
  const o = json as { hashrates?: Array<{ timestamp?: unknown; avgHashrate?: unknown }>; currentHashrate?: unknown; currentDifficulty?: unknown } | null;
  if (!o || typeof o !== "object") return null;
  const list = (Array.isArray(o.hashrates) ? o.hashrates : []).filter((h) => num(h?.avgHashrate) != null && num(h?.timestamp) != null).sort((a, b) => (a.timestamp as number) - (b.timestamp as number));
  const current = num(o.currentHashrate) ?? (list.length ? (list[list.length - 1].avgHashrate as number) : null);
  if (current == null) return null;
  const monthAgo = list.length ? (list[0].avgHashrate as number) : null;
  return { current, monthAgo, change: monthAgo ? current / monthAgo - 1 : null, difficulty: num(o.currentDifficulty) };
}

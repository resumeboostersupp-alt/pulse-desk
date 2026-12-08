// CoinGecko's per-coin community and developer figures (/coins/{id}) with the owner's Demo key (sources round 3,
// 2026-12-08). The keyless answer on 2026-12-07 had both blocks empty; whether the Demo key fills them was untested
// and the builder cannot read keys, so the collector asks for a few coins a day and keeps what comes back. When
// three reads in a row carry no figure at all, the step stops asking (to keep the Demo plan's 10,000 calls a month for
// the market data) and the panel says so.
//   GET https://api.coingecko.com/api/v3/coins/{id}?localization=false&tickers=false&market_data=false
//       &community_data=true&developer_data=true&sparkline=false        header x-cg-demo-api-key
// Context only, in no score. CoinGecko's attribution is shown.

export const CG_COINS: Array<{ id: string; coin: string }> = [
  { id: "bitcoin", coin: "BTC" }, { id: "ethereum", coin: "ETH" }, { id: "solana", coin: "SOL" }, { id: "ripple", coin: "XRP" },
  { id: "cardano", coin: "ADA" }, { id: "dogecoin", coin: "DOGE" }, { id: "chainlink", coin: "LINK" }, { id: "avalanche-2", coin: "AVAX" },
  { id: "polkadot", coin: "DOT" }, { id: "near", coin: "NEAR" }, { id: "sui", coin: "SUI" }, { id: "cosmos", coin: "ATOM" },
];
export const CG_PER_RUN = 3;
export const CG_EMPTY_STOP = 3;
export const cgCoinUrl = (id: string) => `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=true&developer_data=true&sparkline=false`;

export type CgCommunity = { id: string; coin: string; readDay: string; telegram: number | null; reddit: number | null; twitter: number | null; stars: number | null; forks: number | null; commits4w: number | null; contributors: number | null };

const pos = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);

/** A coin's figures; zero counts are CoinGecko's "not known" and are kept as null. Pure. */
export function parseCgCommunity(json: unknown, id: string, coin: string, readDay: string): CgCommunity {
  const o = (json ?? {}) as { community_data?: Record<string, unknown> | null; developer_data?: Record<string, unknown> | null };
  const c = o.community_data ?? {};
  const d = o.developer_data ?? {};
  return {
    id, coin, readDay,
    telegram: pos(c.telegram_channel_user_count), reddit: pos(c.reddit_subscribers), twitter: pos(c.twitter_followers),
    stars: pos(d.stars), forks: pos(d.forks), commits4w: pos(d.commit_count_4_weeks), contributors: pos(d.pull_request_contributors),
  };
}

export const hasFigures = (r: CgCommunity) => [r.telegram, r.reddit, r.twitter, r.stars, r.forks, r.commits4w, r.contributors].some((x) => x != null);

/** The coins to ask this run: the ones read longest ago (never read first). Pure. */
export function cgDue(kept: readonly CgCommunity[], n = CG_PER_RUN): Array<{ id: string; coin: string }> {
  const last = new Map(kept.map((k) => [k.id, k.readDay]));
  return [...CG_COINS].sort((a, b) => (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? "")).slice(0, n);
}

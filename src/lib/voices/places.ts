// sent1: the fixed tags and communities the voices readers read, and their pace. Chosen on 2026-12-30 from the publishers'
// own public counts of posts a day, before a post was read beside any price. A change here is a new line in
// research/sent/sources.json as well.
export const MASTODON_HOST = "mastodon.social", LEMMY_HOST = "lemmy.world", BIS_HOST = "www.bis.org", FED_HOST = "www.federalreserve.gov";

/** Read in turn, seven a run; each tag about every two and a half hours. */
export const TAGS: readonly string[] = [
  "stocks", "stockmarket", "wallstreet", "investing", "finance", "economy", "trading", "inflation", "fed",
  "nvidia", "tesla", "apple", "microsoft", "amazon", "boeing", "intel", "google", "meta", "amd", "netflix", "disney", "paypal", "spacex", "openai",
  "bitcoin", "ethereum", "crypto", "solana", "xrp", "dogecoin",
  "gold", "silver", "oil", "natgas", "forex",
];
export const TAGS_A_RUN = 7, TAG_GAP_MS = 2500;
/** Read in turn, one a run: the publisher's robots file asks for 60 seconds between requests. */
export const COMMUNITIES: readonly string[] = ["technology", "stocks", "economics", "cryptocurrency", "business", "electricvehicles"];

export const tagUrl = (tag: string): string => `https://${MASTODON_HOST}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`;
export const communityUrl = (name: string): string => `https://${LEMMY_HOST}/api/v3/comment/list?community_name=${encodeURIComponent(name)}&sort=New&limit=50`;
export const BIS_URL = `https://${BIS_HOST}/doclist/cbspeeches.rss`, FED_URL = `https://${FED_HOST}/feeds/speeches.xml`;

/** The next `n` places after `from`, going round. */
export function turn<T>(list: readonly T[], from: number, n: number): { read: T[]; next: number } {
  const start = ((Math.trunc(from) || 0) % list.length + list.length) % list.length, k = Math.min(n, list.length);
  return { read: Array.from({ length: k }, (_, i) => list[(start + i) % list.length]), next: (start + k) % list.length };
}

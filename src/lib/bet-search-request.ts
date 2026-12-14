// ux1 (brief: "a command-K search across every asset, tab and bet"): the search's bet hits open the bet list with the
// words already in its box. The words wait here until the list is up (it mounts when its sub-tab first opens), and the
// list keeps them in the address (?bq=) so the search can be shared or reloaded.
export const BET_SEARCH_EVENT = "pulse-desk:bet-search";
export const BET_QUERY_PARAM = "bq";
/** The bet pages that draw the question list. */
export const BET_TABS: readonly string[] = ["bets", "kalshi", "polymarket"];

let pending: string | null = null;

/** Ask the bet list to search these words (now if it is up, else when it mounts). */
export function requestBetSearch(words: string) {
  pending = words.trim().slice(0, 80);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(BET_SEARCH_EVENT));
}

/** The words waiting for the list, once: the list takes them on mount or on the event. */
export function takeBetSearch(): string | null {
  const w = pending;
  pending = null;
  return w;
}

/** The words an address asks the bet list for (?bq=), when it is a bet page's address. */
export function betQueryOf(search: string): string | null {
  const p = new URLSearchParams(search);
  if (!BET_TABS.includes(p.get("tab") ?? "")) return null;
  const q = (p.get(BET_QUERY_PARAM) ?? "").trim().slice(0, 80);
  return q || null;
}

/** The address with the list's words written in (or taken out when empty); null when it is not a bet page's address. */
export function withBetQuery(href: string, words: string): string | null {
  const url = new URL(href);
  if (!BET_TABS.includes(url.searchParams.get("tab") ?? "")) return null;
  const q = words.trim().slice(0, 80);
  if (q) url.searchParams.set(BET_QUERY_PARAM, q);
  else url.searchParams.delete(BET_QUERY_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

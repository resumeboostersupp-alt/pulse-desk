/**
 * The page finder's rules (UI/UX round 2, 2026-12-07): how a typed word matches a page, and how pinned and recent
 * pages are kept in this browser. Pure functions, so they are tested without a browser.
 */

export type FinderItem = { id: string; label: string; hint: string; group: string };

/** Extra words people type for a page that its name does not carry. A page missing here still matches by its name. */
export const FINDER_WORDS: Readonly<Record<string, string>> = {
  today: "home start summary dashboard",
  board: "overview all markets day",
  equity: "shares prices quotes tickers",
  windows: "buy signals entry",
  live: "movers now gainers losers realtime",
  markets: "price chart ticker company",
  screener: "filter scan search",
  setups: "technical breakout chart patterns",
  buy: "what to buy bet picks top best bets lean edge after fees best price line shopping risk before you buy record",
  cheap: "penny small caps under 10",
  exploder: "explosive big moves volatility",
  spikes: "volume unusual",
  catalysts: "upcoming events earnings trial dates company documents reports filings 10-k 10-q 8-k annual quarterly trends",
  deals: "small company deals strategic investment partner private placement financing warrants dilution form d 13d penny",
  undervalued: "undervalued value cheap stocks p/e pe ratio price to book ev ebit free cash flow piotroski f-score altman z value trap buy not a buy",
  dividends: "dividend yield income payers payout ratio growers aristocrats ex-dividend total return buybacks safety score dividend cut",
  swing: "swing trades setups pullback breakout gap rebound relative strength atr stop target bollinger bands tightest squeeze",
  desk: "watchlists pinned cards dashboard layout my own",
  options: "calls puts flow unusual",
  funds: "hedge funds 13f institutions institutional holders managers big investors who holds",
  congress: "house senate politicians disclosures insider",
  plays: "momentum top ranked",
  picks: "model score",
  crypto: "bitcoin btc ethereum eth coins",
  cryptodev: "developer developers github commits coding repositories dev activity",
  futures: "es nq oil gold rates",
  commodities: "oil gold silver copper wheat corn",
  fx: "forex currencies dollar euro yen",
  kalshi: "bets prediction markets event",
  polymarket: "bets prediction markets event",
  bets: "arbitrage compare both exchanges",
  weather: "temperature forecast highs lows",
  politics: "elections policy",
  nfl: "football games lines",
  props: "player football",
  sports: "nba nhl mlb soccer college games",
  econ: "calendar releases cpi jobs gdp",
  macro: "rates inflation fed",
  events: "headlines news",
  holdings: "portfolio positions mine",
  works: "passed tests evidence",
  portfolio: "model holdings",
  challenge: "1000 1k thousand",
  model: "method how built",
  record: "history graded calls results",
  report: "tests verdicts checks",
  sources: "data feeds provenance",
  changelog: "updates whats new release notes",
};

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9$ ]+/g, " ").replace(/\s+/g, " ").trim();

/** How well one page matches the typed words: 0 for no match, higher for a closer one (its name before its line). */
export function scoreItem(item: FinderItem, query: string): number {
  const q = norm(query);
  if (!q) return 1;
  const label = norm(item.label);
  const extra = norm(FINDER_WORDS[item.id] ?? "");
  const hay = `${label} ${norm(item.group)} ${norm(item.hint)} ${extra} ${item.id}`;
  if (label === q) return 120;
  if (label.startsWith(q)) return 100;
  if (label.split(" ").some((w) => w.startsWith(q))) return 80;
  if (label.includes(q)) return 60;
  if (extra.split(" ").some((w) => w.startsWith(q))) return 50;
  if (norm(item.group).includes(q)) return 40;
  if (norm(item.hint).includes(q)) return 30;
  const words = q.split(" ");
  if (words.every((w) => hay.split(" ").some((h) => h.startsWith(w)))) return 20;
  return 0;
}

/**
 * The finder's list. With nothing typed: pinned pages, then recent ones, then the rest in menu order. With words
 * typed: only the pages that match, best match first; a pinned or recent page wins a tie.
 */
export function findTabs(items: readonly FinderItem[], query: string, pinned: readonly string[] = [], recent: readonly string[] = []): FinderItem[] {
  const bonus = (id: string) => (pinned.includes(id) ? 2 : recent.includes(id) ? 1 : 0);
  if (!norm(query)) {
    const byId = new Map(items.map((item) => [item.id, item]));
    const first = [...pinned, ...recent.filter((id) => !pinned.includes(id))].map((id) => byId.get(id)).filter((item): item is FinderItem => !!item);
    return [...first, ...items.filter((item) => !first.includes(item))];
  }
  return items
    .map((item, order) => ({ item, order, score: scoreItem(item, query) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || bonus(b.item.id) - bonus(a.item.id) || a.order - b.order)
    .map((row) => row.item);
}

/** The newest visit first, no repeats, at most `max`. */
export function pushRecent(recent: readonly string[], id: string, max = 6): string[] {
  return [id, ...recent.filter((x) => x !== id)].slice(0, max);
}

/** Pin a page, or unpin it if it is pinned. At most `max` pins; the oldest pin drops off. */
export function togglePin(pins: readonly string[], id: string, max = 8): string[] {
  return pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id].slice(-max);
}

/** A stored list of page ids, keeping only pages that still exist, without repeats. Anything malformed reads as empty. */
export function parseIds(raw: string | null | undefined, valid: ReadonlySet<string>, max = 8): string[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const x of parsed) if (typeof x === "string" && valid.has(x) && !out.includes(x)) out.push(x);
    return out.slice(0, max);
  } catch {
    return [];
  }
}

/** Which menu groups show their pages: the open page's group always; any other only if the reader opened it. */
export function groupOpen(group: string, current: string | undefined, opened: Readonly<Record<string, boolean>>, filtering: boolean): boolean {
  if (filtering) return true;
  if (group === current) return true;
  return opened[group] === true;
}

/**
 * A heading worth offering in the finder: a few words that stay put from day to day. Headings carrying a date, a
 * count or a price ("2,465 stocks scanned for 2026-12-07") change every read, so they are left out.
 */
export function usableHeading(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 3 || t.length > 80) return false;
  if (/\d{4}-\d{2}-\d{2}|\d{1,3},\d{3}|\d{3,}|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{1,2}\b|\d+(\.\d+)?%|\$\d+\.\d/i.test(t)) return false;
  // A ticker on its own ("AAPL"), a heading carrying any other figure ("The 1 bet"), or a name with its symbol
  // ("Chain explorer · SPY") changes with what is open; generic fold titles say nothing about where they are.
  if (/^[A-Z0-9.^=-]{1,6}$/.test(t) || /\d/.test(t.replace("$1K", "")) || t.includes(" · ")) return false;
  if (/^(filters?|more filters|how this works|day by day)$/i.test(t)) return false;
  // A loading line ("Reading the funds…") or an empty state standing where a heading goes ("No prices contradict each
  // other right now") is not a section: it is gone once the page has its data (tabs2, watch finding W3).
  if (/(…|\.\.\.)$/.test(t) || /^(no|nothing|none)\b.*\bright now$/i.test(t)) return false;
  return true;
}

/**
 * tabs34: a heading that names one week's or one day's data, so a site map must not keep it: an NFL matchup ("MIN at
 * NE", "NO at CARdivision game") or a weather station's ladder ("Chicago Midway, daily high"). Same rule as the live
 * check's datedHeading (scripts/smoke-lib.mjs) and the site map's SITE_SECTIONS.
 */
export function datedHeading(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  return /^[A-Z]{2,4} at [A-Z]{2,4}(division game)?$/.test(t) || /^[A-Z][^,]{2,60}, daily (high|low)$/.test(t);
}

/** How well a heading inside a page matches the typed words: every typed word must start a word of the heading. */
export function sectionScore(heading: string, query: string): number {
  const q = norm(query);
  const h = norm(heading);
  if (!q || !h) return 0;
  const words = h.split(" ");
  if (!q.split(" ").every((w) => words.some((x) => x.startsWith(w)))) return 0;
  return h.startsWith(q) ? 35 : 25;
}

export type FinderHit = { item: FinderItem; section?: string };

/**
 * The finder's whole answer: matching pages first (as findTabs), then up to `maxSections` headings inside pages, so
 * "developer" also finds the developer section on the Crypto page. With nothing typed it is just the page list.
 */
export function findHits(items: readonly FinderItem[], query: string, pinned: readonly string[] = [], recent: readonly string[] = [], sections: Readonly<Record<string, readonly string[]>> = {}, maxSections = 8): FinderHit[] {
  const pages: FinderHit[] = findTabs(items, query, pinned, recent).map((item) => ({ item }));
  if (!norm(query)) return pages;
  const seen = new Set<string>();
  const inside: Array<FinderHit & { score: number; order: number }> = [];
  items.forEach((item, order) => {
    for (const heading of sections[item.id] ?? []) {
      const key = `${item.id}|${norm(heading)}`;
      if (seen.has(key) || norm(heading) === norm(item.label)) continue;
      seen.add(key);
      const score = sectionScore(heading, query);
      if (score > 0) inside.push({ item, section: heading, score, order });
    }
  });
  inside.sort((a, b) => b.score - a.score || a.order - b.order);
  return [...pages, ...inside.slice(0, maxSections).map(({ item, section }) => ({ item, section }))];
}

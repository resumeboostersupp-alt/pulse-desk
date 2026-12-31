/**
 * The site's pages and how they are grouped (UI/UX round 4, 2026-12-08; owner: "Info is still hard to find").
 *
 * Groups follow what a visitor is trying to do (look a market up, find stocks, follow flows and filings, bet, read
 * the economy, check their own list, check the proof). Every page keeps its id: the id is its address (?tab=), so a
 * link from before any regrouping or renaming still opens the same page. A page whose name changed keeps its old name
 * in `was`, which the command palette searches, so the name a reader remembers still finds it.
 *
 * Pure data and pure functions, so the routing rules are tested in node (nav.test.ts).
 */

export type Tab =
  | "buy" | "picks" | "today" | "board" | "windows" | "equity" | "futures" | "crypto" | "fx" | "setups" | "screener" | "plays" | "portfolio" | "macro" | "econ" | "politics" | "weather" | "props" | "nfl" | "record" | "report" | "markets" | "events" | "holdings" | "changelog" | "challenge" | "sources" | "spikes" | "works" | "bets" | "kalshi" | "polymarket" | "model" | "cheap" | "funds" | "live" | "options" | "exploder" | "commodities" | "congress" | "sports" | "cryptodev" | "strategic" | "swing" | "desk" | "dividends" | "undervalued" | "glossary" | "deals" | "catalysts";

export type NavItem = {
  id: Tab;
  label: string;
  /** What the page is for, in a few words (tooltip and palette text). */
  hint: string;
  /** Names this page went by before, still found by the palette. */
  was?: readonly string[];
};
export type NavGroup = { label: string; /** A shorter name where space is tight. */ short?: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { label: "", items: [{ id: "today", label: "Today", hint: "Start here: what the tested rule holds, open windows, what moved" }, { id: "buy", label: "What to buy and bet on", hint: "Every market's top picks, ranked, each with its record and an untested or passed badge" }, { id: "board", label: "Today's board", hint: "Every rule's flags today, with each rule's scoreboard" }] },
  {
    label: "Look up a market",
    short: "Markets",
    items: [
      { id: "markets", label: "Market page", hint: "One stock, coin, future or currency: chart, signals, events, flows, news", was: ["Chart"] },
      { id: "equity", label: "Stock prices", hint: "Live prices for every listed name, dark-pool volume, catalysts", was: ["Stocks"] },
      { id: "crypto", label: "Crypto prices", hint: "Coins live, fund flows, derivatives, developers", was: ["Crypto"] },
      { id: "futures", label: "Futures prices", hint: "Indexes, rates, energy, metals, crops; positioning", was: ["Futures"] },
      { id: "commodities", label: "Commodities", hint: "Oil, metals, grains and livestock: cash prices, supply" },
      { id: "fx", label: "Currencies", hint: "Currency pairs, live; carry and central-bank days" },
      { id: "strategic", label: "Strategic materials", hint: "Mines the US government is backing" },
      { id: "live", label: "Live movers", hint: "What is moving right now, halts, after hours", was: ["Live"] },
    ],
  },
  {
    label: "Find stocks",
    short: "Find",
    items: [
      { id: "windows", label: "Buying windows", hint: "Only signals that passed a test, and why each is open" },
      { id: "screener", label: "Screener", hint: "Filter every instrument; tested, nothing held" },
      { id: "cheap", label: "Under $10", hint: "Cheap stocks and what moves them" },
      { id: "exploder", label: "Explosive stocks & assets", hint: "Likely big moves, either way; squeeze watch" },
      { id: "catalysts", label: "Catalysts", hint: "Upcoming company events (earnings, trial completions, lock-ups, splits), what history says about each kind, the last 72 hours, what company reports show now, past explosions and what came before them" },
      { id: "spikes", label: "Volume spikes", hint: "Unusually heavy trading" },
      { id: "swing", label: "Swing setups", hint: "A combined ranking, twelve strategy families and five setups, each with its record after costs; none passed yet" },
      { id: "deals", label: "Small-company deals", hint: "Strategic investments and share sales in companies priced $0.01 to $5: each deal's pluses and minuses; not tested yet" },
      { id: "undervalued", label: "Undervalued", hint: "Every stock ranked cheap on valuation, quality, momentum and context, each BUY or NOT A BUY with the reason; not tested yet" },
      { id: "dividends", label: "Dividends", hint: "Which stocks and funds pay the most, and which have made holders the most money; described, not a tested signal" },
      { id: "setups", label: "Chart patterns", hint: "Chart patterns and revenue jumps; tested, nothing held", was: ["Patterns"] },
      { id: "plays", label: "Top-ranked stocks (monthly)", hint: "The month's strongest tenth by 12-month return", was: ["Strongest tenth"] },
      { id: "picks", label: "Model picks score", hint: "One learned score for every stock, re-fitted monthly", was: ["Picks"] },
    ],
  },
  {
    label: "Flows & filings",
    short: "Flows",
    items: [
      { id: "options", label: "Options flow & chains", hint: "Big and unusual option trades, chains, sentiment", was: ["Options"] },
      { id: "congress", label: "Politicians' trades", hint: "What House members disclosed buying and selling" },
      { id: "funds", label: "Hedge funds and other big investors", hint: "What large managers of US stocks reported they held at a quarter's end, and what they bought and sold; up to 45 days late", was: ["Funds"] },
      { id: "events", label: "News", hint: "Headlines as they land, by company" },
      { id: "cryptodev", label: "Crypto developer activity", hint: "Which coins have the most coding work", was: ["Crypto dev ranking"] },
    ],
  },
  {
    label: "Bets & sports",
    short: "Bets",
    items: [
      { id: "kalshi", label: "Kalshi", hint: "Event bets and their prices" },
      { id: "polymarket", label: "Polymarket", hint: "Event bets and their prices" },
      { id: "bets", label: "Kalshi vs Polymarket", hint: "The same bet priced on both exchanges", was: ["Both exchanges"] },
      { id: "weather", label: "Weather bets", hint: "Temperature bets against forecasts", was: ["Weather"] },
      { id: "politics", label: "Politics bets", hint: "Election and policy bets", was: ["Politics"] },
      { id: "nfl", label: "NFL", hint: "Games, lines and the model" },
      { id: "props", label: "NFL props", hint: "Player bets and usage" },
      { id: "sports", label: "Other sports", hint: "Every other game the exchanges price" },
    ],
  },
  {
    label: "Economy",
    items: [
      { id: "econ", label: "Economic calendar", hint: "Releases, the Fed, money markets, banks", was: ["Economy"] },
      { id: "macro", label: "Macro tests", hint: "Rates and inflation states; tested, nothing held" },
    ],
  },
  {
    label: "Yours",
    items: [
      { id: "desk", label: "My desk", hint: "Your watchlists and the cards you pinned from any page", was: ["Watchlists", "Dashboard"] },
      { id: "holdings", label: "My holdings", hint: "What you own, kept in this browser", was: ["Holdings"] },
      { id: "portfolio", label: "Model portfolio", hint: "What the model stock rule holds", was: ["Portfolio"] },
      { id: "challenge", label: "$1K challenge", hint: "$1,000 run only on scored rules" },
    ],
  },
  {
    label: "Tests & sources",
    short: "Proof",
    items: [
      { id: "works", label: "What passed a test", hint: "What has passed a test, and today's reading", was: ["What works"] },
      { id: "report", label: "Tests", hint: "Every registered test and its verdict; the daily check" },
      { id: "record", label: "Track record", hint: "Every call and how it came out; the collector", was: ["Record"] },
      { id: "model", label: "How the model works", hint: "How the model is built, scorecards, accuracy", was: ["Model"] },
      { id: "sources", label: "Sources", hint: "Where each figure comes from" },
      { id: "glossary", label: "Glossary", hint: "Every special word on the site, in plain language", was: ["Dictionary", "Terms"] },
      { id: "changelog", label: "Changelog", hint: "What changed, by day" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);
export const TAB_IDS: Tab[] = NAV_ITEMS.map((i) => i.id);
export const isTab = (x: unknown): x is Tab => typeof x === "string" && (TAB_IDS as string[]).includes(x);
export const navItem = (id: string): NavItem | undefined => NAV_ITEMS.find((i) => i.id === id);
export const groupOf = (id: string): string => NAV.find((g) => g.items.some((i) => i.id === id))?.label || "Start";

/**
 * Old, guessed and plain-word ids that open a real page. Keys are compared lower-case with spaces, underscores and
 * dots read as hyphens. A typed id that is not here and not a page gets the "did you mean" list, never a silent jump.
 */
export const TAB_ALIASES: Readonly<Record<string, Tab>> = {
  home: "today", start: "today", summary: "today", dashboard: "today",
  "todays-board": "board", "today-board": "board", scoreboard: "board",
  chart: "markets", charts: "markets", stock: "markets", market: "markets", ticker: "markets", quote: "markets", symbol: "markets", asset: "markets", company: "markets", entity: "markets",
  stocks: "equity", equities: "equity", prices: "equity", "stock-prices": "equity", "dark-pool": "equity", darkpool: "equity",
  coins: "crypto", coin: "crypto", bitcoin: "crypto", btc: "crypto", "crypto-prices": "crypto",
  "crypto-dev": "cryptodev", "crypto-developers": "cryptodev", dev: "cryptodev", developers: "cryptodev",
  future: "futures", "futures-prices": "futures",
  commodity: "commodities", oil: "commodities", gold: "commodities", cattle: "commodities", grains: "commodities",
  forex: "fx", currency: "fx", currencies: "fx",
  "strategic-materials": "strategic", minerals: "strategic", mines: "strategic",
  movers: "live", "live-movers": "live", now: "live", halts: "live", "after-hours": "live",
  "buying-windows": "windows", window: "windows", "buy-windows": "windows",
  screen: "screener", scanner: "screener", scan: "screener",
  "under-10": "cheap", under10: "cheap", penny: "cheap", "penny-stocks": "cheap", "cheap-stocks": "cheap", "cheap-growth": "cheap",
  catalyst: "catalysts", "company-documents": "catalysts", "company-docs": "catalysts", "company-reports": "catalysts", "catalyst-calendar": "catalysts", "upcoming-catalysts": "catalysts", "catalyst-identifier": "catalysts", "upcoming-events": "catalysts", "lock-ups": "catalysts", lockups: "catalysts", "trial-dates": "catalysts", "clinical-trials": "catalysts", "price-explosions": "catalysts",
  explosive: "exploder", explosives: "exploder", "explosive-stocks": "exploder", squeeze: "exploder", "short-squeeze": "exploder", breakout: "exploder",
  spike: "spikes", volume: "spikes", "volume-spikes": "spikes",
  "swing-trades": "swing", "swing-trade": "swing", "swing-setups": "swing", "swing-setup": "swing", swings: "swing", "swing-trading": "swing",
  "small-company-deals": "deals", "small-deals": "deals", deal: "deals", "strategic-investments": "deals", "strategic-investment": "deals", "private-placements": "deals", "private-placement": "deals", "penny-stock-deals": "deals",
  value: "undervalued", "undervalued-stocks": "undervalued", "value-stocks": "undervalued", "value-investing": "undervalued", valuation: "undervalued", "value-score": "undervalued",
  dividend: "dividends", "dividend-stocks": "dividends", yield: "dividends", "dividend-yield": "dividends", "high-yield": "dividends", income: "dividends", payers: "dividends", "dividend-growth": "dividends", "ex-dividend": "dividends",
  patterns: "setups", pattern: "setups", "chart-patterns": "setups", setup: "setups",
  "strongest-tenth": "plays", strongest: "plays", momentum: "plays", "top-ranked": "plays",
  "what-to-buy": "buy", "what-to-bet": "buy", "top-picks": "buy", "best-bets": "buy", "buy-and-bet": "buy", "what-to-buy-and-bet-on": "buy", bet: "buy", "best-price": "buy", "line-shopping": "buy",
  pick: "picks", "picks-score": "picks",
  option: "options", "options-flow": "options", flow: "options", "unusual-options": "options", chain: "options", "options-chain": "options",
  politicians: "congress", "congress-trades": "congress", "politicians-trades": "congress", house: "congress", senate: "congress",
  "hedge-funds": "funds", "hedge-fund": "funds", "13f": "funds", "big-investors": "funds", institutions: "funds", institutional: "funds", "fund-holdings": "funds", "institutional-holdings": "funds",
  news: "events", headlines: "events",
  "kalshi-board": "kalshi", "polymarket-board": "polymarket", poly: "polymarket", pm: "polymarket",
  both: "bets", "both-exchanges": "bets", compare: "bets", arbitrage: "bets", "kalshi-vs-polymarket": "bets",
  temperature: "weather", "weather-bets": "weather",
  elections: "politics", election: "politics", "politics-bets": "politics",
  football: "nfl", "nfl-props": "props", "player-props": "props", prop: "props",
  "other-sports": "sports", nba: "sports", nhl: "sports", soccer: "sports",
  economy: "econ", calendar: "econ", "economic-calendar": "econ", fed: "econ",
  "macro-tests": "macro", rates: "macro", inflation: "macro",
  "my-desk": "desk", mydesk: "desk", watchlists: "desk", "my-watchlists": "desk", pinned: "desk", pins: "desk", layout: "desk", "my-dashboard": "desk",
  holding: "holdings", "my-holdings": "holdings", mine: "holdings", watchlist: "holdings",
  "model-portfolio": "portfolio",
  "1k": "challenge", "1k-challenge": "challenge",
  "what-works": "works", passed: "works", "what-passed": "works",
  // tabs1 merges: the families' own names.
  proof: "works", "proof-and-tests": "works", "prediction-markets": "kalshi", exchanges: "kalshi", "event-bets": "kalshi",
  tests: "report", test: "report", verdicts: "report", register: "report", health: "report", "daily-check": "report",
  "track-record": "record", collector: "record",
  "how-the-model-works": "model", method: "model", scorecard: "model",
  source: "sources", feeds: "sources", data: "sources",
  terms: "glossary", dictionary: "glossary", definitions: "glossary", words: "glossary", jargon: "glossary", meaning: "glossary",
  changes: "changelog", "whats-new": "changelog", updates: "changelog", log: "changelog",
};

const key = (raw: string) => raw.trim().toLowerCase().replace(/[\s_.]+/g, "-").replace(/^-+|-+$/g, "");

/** Edit distance, for "did you mean". */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = was;
    }
  }
  return row[b.length];
}

export type TabRoute = { kind: "page"; tab: Tab; aliased: boolean } | { kind: "none" } | { kind: "unknown"; asked: string; suggestions: Tab[] };

/**
 * What an address's ?tab= asks for. A real id opens its page; an alias opens the page it stands for (and the address
 * is rewritten to the real id); nothing asked opens Today. Anything else is "unknown", with up to three pages it may
 * have meant (closest spelling of an id, alias or page name first), so the palette can say "No page called X".
 */
export function resolveTab(raw: string | null | undefined): TabRoute {
  if (raw == null || !raw.trim()) return { kind: "none" };
  if (isTab(raw)) return { kind: "page", tab: raw, aliased: false };
  const k = key(raw);
  if (!k) return { kind: "none" };
  if (isTab(k)) return { kind: "page", tab: k, aliased: true };
  const alias = TAB_ALIASES[k];
  if (alias) return { kind: "page", tab: alias, aliased: true };
  // Names of pages (now and before) read as ids: "stock-prices", "politicians-trades".
  for (const item of NAV_ITEMS) for (const name of [item.label, ...(item.was ?? [])]) if (key(name.replace(/['’$]/g, "")) === k) return { kind: "page", tab: item.id, aliased: true };
  return { kind: "unknown", asked: raw.trim().slice(0, 60), suggestions: suggestTabs(k) };
}

/** Up to `n` pages a mistyped id may have meant, nearest first. */
export function suggestTabs(raw: string, n = 3): Tab[] {
  const k = key(raw);
  const scored = new Map<Tab, number>();
  const offer = (tab: Tab, name: string) => {
    const nk = key(name);
    let d = distance(k, nk) / Math.max(nk.length, k.length, 1);
    if (nk.startsWith(k) || k.startsWith(nk)) d = Math.min(d, 0.2);
    else if (nk.includes(k) || k.includes(nk)) d = Math.min(d, 0.3);
    if (d < (scored.get(tab) ?? Infinity)) scored.set(tab, d);
  };
  for (const item of NAV_ITEMS) {
    offer(item.id, item.id);
    offer(item.id, item.label);
    for (const w of item.was ?? []) offer(item.id, w);
  }
  for (const [alias, tab] of Object.entries(TAB_ALIASES)) offer(tab, alias);
  return [...scored.entries()].filter(([, d]) => d <= 0.5).sort((a, b) => a[1] - b[1]).slice(0, n).map(([t]) => t);
}

/**
 * Pages to list under "Recent" in the menu: the newest first, without the open page, pinned pages or any page already
 * on screen in an open group, at most `max`. (Round 4: the list repeated "Today's board" and "Options" right above
 * where they already showed.)
 */
export function recentToShow(recent: readonly string[], opts: { current: string; pinned: readonly string[]; visible: readonly string[]; max?: number }): string[] {
  const hide = new Set([opts.current, ...opts.pinned, ...opts.visible]);
  const out: string[] = [];
  for (const id of recent) if (!hide.has(id) && !out.includes(id) && isTab(id)) out.push(id);
  return out.slice(0, opts.max ?? 4);
}

/**
 * Merged tabs (tabs1, owner 2026-12-13: "Yes merge all the tabs"; proposals in research/tabs1-review.md section 5).
 * A merged tab is a family: one entry in the menu, and a row of parts across the top of each of its pages. Nothing is
 * deleted: every part keeps its own id, address (?tab=), sub-tabs (?v=, remembered per id), pinned cards ("tab:id"),
 * pins, recents and search entries, so every old link lands on the same page, now shown as a part of its family.
 * The menu shows the host's entry under the family's name; choosing it opens the part used last (else the host).
 */
export type TabFamily = {
  /** The part the menu entry stands in for: its place in the menu is the family's place. */
  host: Tab;
  label: string;
  hint: string;
  /** In the order the part row shows them; the host first. */
  parts: ReadonlyArray<{ tab: Tab; label: string }>;
  /** Which proposal of the review this is (1 to 11). */
  proposal: number;
  /** A plain line the part row carries on every part (proposal 4: "none of these passed"). */
  note?: string;
};

export const TAB_FAMILIES: readonly TabFamily[] = [
  { proposal: 1, host: "kalshi", label: "Bets", hint: "Event bets and their prices on Kalshi, on Polymarket, and the same bet on both", parts: [{ tab: "kalshi", label: "Kalshi" }, { tab: "polymarket", label: "Polymarket" }, { tab: "bets", label: "Both exchanges" }] },
  // tabs11 (owner 2026-12-20, "Yes to all three decisions"): Track record joins Proof as its fourth part; every ?tab=record
  // address, sub-tab and anchor still lands on the same page, now under Proof.
  { proposal: 2, host: "works", label: "Proof", hint: "What passed a test, every registered test and its verdict, how the model works, and every call's track record", parts: [{ tab: "works", label: "What passed" }, { tab: "report", label: "Tests" }, { tab: "model", label: "How the model works" }, { tab: "record", label: "Track record" }] },
  { proposal: 3, host: "econ", label: "Economy", hint: "The economic calendar, the Fed and money markets, and the macro tests", parts: [{ tab: "econ", label: "Calendar" }, { tab: "macro", label: "Macro tests" }] },
  { proposal: 5, host: "crypto", label: "Crypto prices", hint: "Coins live, fund flows, derivatives, and developer activity", parts: [{ tab: "crypto", label: "Prices and flows" }, { tab: "cryptodev", label: "Developer activity" }] },
  { proposal: 6, host: "desk", label: "My desk", hint: "Your watchlists, the cards you pinned from any page, and what you own", parts: [{ tab: "desk", label: "Watchlists and pins" }, { tab: "holdings", label: "Holdings" }] },
  { proposal: 4, host: "plays", label: "Model lists", hint: "The month's top-ranked stocks, the model picks score, the model portfolio and the $1K challenge; none has passed a test", note: "None of these four lists has passed a registered test: each is shown with its record, not as a pick.", parts: [{ tab: "plays", label: "Top-ranked (monthly)" }, { tab: "picks", label: "Model picks score" }, { tab: "portfolio", label: "Model portfolio" }, { tab: "challenge", label: "$1K challenge" }] },
  { proposal: 7, host: "windows", label: "Buying windows", hint: "Only signals that passed a test: the open windows, and today's board of every rule's flags", parts: [{ tab: "windows", label: "Open windows" }, { tab: "board", label: "Today's board" }] },
  { proposal: 8, host: "nfl", label: "NFL", hint: "Games, lines and the model; player props and usage", parts: [{ tab: "nfl", label: "Games" }, { tab: "props", label: "Player props" }] },
  { proposal: 9, host: "commodities", label: "Commodities", hint: "Oil, metals, grains and livestock: cash prices, supply and potential shortages; the mines the US government is backing", parts: [{ tab: "commodities", label: "Prices and supply" }, { tab: "strategic", label: "Strategic materials" }] },
  // tabs11 (owner 2026-12-20): proposal 10 now puts Chart patterns with Swing setups, the other pattern setups on stored
  // closes, instead of with the Screener; ?tab=setups and its sub-tabs land where they did.
  { proposal: 10, host: "swing", label: "Swing setups", hint: "A combined ranking, strategy families, setups and the Bollinger list; chart patterns and revenue jumps; each with its record after costs, none passed yet", parts: [{ tab: "swing", label: "Rankings and setups" }, { tab: "setups", label: "Chart patterns" }] },
];

/** The family a page belongs to, or null for a page on its own. */
export function familyOf(tab: string | null | undefined): TabFamily | null {
  if (!tab) return null;
  return TAB_FAMILIES.find((f) => f.parts.some((p) => p.tab === tab)) ?? null;
}

/** The menu entry a page sits under: its family's host, or the page itself. */
export const menuIdOf = (tab: Tab): Tab => familyOf(tab)?.host ?? tab;

/** The name of a page wherever it is listed on its own (pins, recents, search): "Bets › Polymarket", or its label. */
export function pageTitle(tab: Tab): string {
  const f = familyOf(tab);
  const part = f?.parts.find((p) => p.tab === tab);
  if (f && part) return `${f.label} › ${part.label}`;
  return navItem(tab)?.label ?? tab;
}

/**
 * The menu as drawn: every group, with each family shown once (at its host's place, under the family's name) and its
 * other parts reached through the family's part row. NAV itself keeps every page, so every lookup by id still works.
 */
export const MENU: NavGroup[] = NAV.map((g) => ({
  ...g,
  items: g.items.flatMap((item) => {
    const f = familyOf(item.id);
    if (!f) return [item];
    if (f.host !== item.id) return [];
    return [{ ...item, label: f.label, hint: f.hint, was: [...(item.was ?? []), item.label] }];
  }),
})).filter((g) => g.items.length > 0);
export const MENU_ITEMS: NavItem[] = MENU.flatMap((g) => g.items);

/** The side column's "Start here" shortcuts, in order. */
export const START_HERE: readonly Tab[] = ["today", "buy", "desk"];

/**
 * The side column, each page once (tabs8, 2026-12-19). "Start here" holds the shortcuts and the rest of the unnamed
 * first group (Today's board); the named groups follow without those pages. Before, Today and "What to buy and bet on"
 * showed twice at 1440 px: under Start here, then again in the unnamed group just below (live check of 3103b8b8), and
 * My desk again in its group.
 */
export function sidebarGroups(menu: readonly NavGroup[] = MENU): { start: NavItem[]; groups: NavGroup[] } {
  const all = new Map(menu.flatMap((g) => g.items.map((i) => [i.id, i] as const)));
  const start: NavItem[] = START_HERE.map((id) => all.get(id)).filter((i): i is NavItem => !!i);
  for (const g of menu) if (!g.label) for (const i of g.items) if (!start.some((s) => s.id === i.id)) start.push(i);
  const taken = new Set(start.map((i) => i.id));
  const groups = menu.filter((g) => g.label).map((g) => ({ ...g, items: g.items.filter((i) => !taken.has(i.id)) })).filter((g) => g.items.length);
  return { start, groups };
}

/** The page a family's menu entry opens: the part used last (newest first in `recent`), else the host. */
export function familyTarget(host: Tab, recent: readonly string[]): Tab {
  const f = familyOf(host);
  if (!f || f.host !== host) return host;
  for (const id of recent) {
    const part = f.parts.find((p) => p.tab === id);
    if (part) return part.tab;
  }
  return host;
}

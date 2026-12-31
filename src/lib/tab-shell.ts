/**
 * What a page shows while it loads (stocks round 5, 2026-12-08; owner screenshot: Explosive's body blank, sidebar and
 * breadcrumb only, while it loaded). Every page paints at once with its question, the sections that are coming and
 * what is being read, so the body is never empty. Pure data, tested in node (tab-shell.test.ts). Navigation only: no
 * figure is read from here.
 *
 * The sections are the page's own top-level headings (src/lib/site-map.ts, read 2026-12-08), shortened to the ones a
 * reader looks for first.
 */
import { navItem, resolveTab, type Tab } from "./nav.ts";

export type TabShellSpec = {
  /** The question the page answers, in plain words. */
  question: string;
  /** The page's main sections, in page order. */
  sections: readonly string[];
  /** What is being read while the page loads. */
  loading: string;
  /** The skeleton's shape: a table of rows, cards, or a chart over rows. */
  shape: "rows" | "cards" | "chart";
};

export const TAB_SHELL: Readonly<Partial<Record<Tab, TabShellSpec>>> = {
  today: { question: "What moved, what is open, and what the tested rules hold today?", sections: ["Where things stand", "Buying windows", "Biggest moves on the board", "Coming up"], loading: "the board, the tested rules and today's readings", shape: "cards" },
  buy: { question: "What does the site's best model say to buy and bet on in each market, and has that model passed a test?", sections: ["Best bets right now", "Bets", "Big movers to watch", "Stocks to own (monthly)", "Coins", "Coming next", "Each list's record"], loading: "the best bets and their reasons, the ranked references, the big-move and monthly lists and each list's record", shape: "rows" },
  equity: { question: "Where is every listed stock trading now, and what moved most?", sections: ["Every US-listed stock, ADR and fund", "Upcoming catalysts", "Price alerts", "Dark-pool volume by stock (FINRA)"], loading: "the latest print for each name and the stored 5- and 20-day changes", shape: "rows" },
  windows: { question: "Which signals that passed a test are open now, and why?", sections: ["Open windows", "Why each is open"], loading: "the open buying windows and their evidence", shape: "cards" },
  live: { question: "What is moving right now?", sections: ["Intraday movers", "Breadth, fear curve, put/call, rotation", "SPY and QQQ today", "Every market we watch, live"], loading: "the live movers, breadth and the streaming grid", shape: "rows" },
  markets: { question: "One market: its chart, signals, events, flows and news.", sections: ["Chart", "Signals", "Events and news"], loading: "the price history and this market's readings", shape: "chart" },
  screener: { question: "Which stocks match a filter, and has any filter passed a test?", sections: ["Breakout watchlist", "Screen everything", "Shares sold short", "Analysts' forecasts and insiders' trades", "Everything the scan stored"], loading: "the nightly scan of every stock", shape: "rows" },
  setups: { question: "Which chart patterns are showing, and did any pass a test?", sections: ["Stock patterns", "Crypto patterns", "Revenue jumped, price did not"], loading: "the pattern scan and its thumbnails", shape: "cards" },
  // u10explode2: the sections a page opens on, in the order its default view shows them (the deployed shell named
  // three Explosive cards that sit on other sub-tabs).
  cheap: { question: "Which US stocks from $1 to under $10 tend to jump, and what is moving them?", sections: ["Today's 10", "Under $10 lists", "What's pushing these stocks", "Short squeeze watch"], loading: "today's 10, their risks and the Under $10 lists", shape: "rows" },
  exploder: { question: "Which stocks, coins and other assets look set for a big move, either way?", sections: ["Today's 10", "Most likely to explode next", "Just happened", "Every scored stock: most likely to move big"], loading: "today's 10, the catalysts and the scored list", shape: "rows" },
  deals: { question: "Which small companies priced $0.01 to $5 made strategic deals, and what does each deal give and cost them?", sections: ["Strategic deals", "Partnership / new market", "Financing, not strategic", "Insiders and other filings", "How this tab works"], loading: "the stored deals from SEC filings", shape: "rows" },
  undervalued: { question: "Which US stocks rank cheapest on valuation, quality, momentum and context, and which are a BUY?", sections: ["How the value score and the verdict are worked out", "What earlier cheap-stock tests found"], loading: "the stored list, its figures and their dates", shape: "rows" },
  dividends: { question: "Which stocks and funds pay the most in dividends, and which have made their holders the most money?", sections: ["Dividends at a glance", "Highest yield now", "Most money made for holders", "Biggest payers in dollars", "Dividend growers", "Safest payers (untested score)", "Next ex-dividend days (estimated)"], loading: "the stored dividend payments, prices and SEC figures", shape: "rows" },
  swing: { question: "Which multi-day swing setups fired at the last close, and has any setup family passed a test after costs?", sections: ["Swing candidates by the combined model", "How the ranking has done", "The twelve strategy families", "The five scored setups", "Passed a test", "Watching (untested)", "Track record"], loading: "the last close's ranking, setups and each family's tested record", shape: "rows" },
  spikes: { question: "Which stocks traded far more than usual at the last close?", sections: ["Heavy-volume days", "What stored spikes went on to do", "Will it hold, or is it a fake spike?"], loading: "the last close's volume spikes", shape: "rows" },
  options: { question: "Where are the big and unusual option trades, and what do the chains say?", sections: ["Unusual options", "Big and unusual calls today", "Option chain", "Options activity", "Market sentiment gauges"], loading: "the unusual trades, the chains and the sentiment gauges", shape: "rows" },
  congress: { question: "What did House members disclose buying and selling, and when?", sections: ["Politicians' trades", "Members", "Filters"], loading: "the House disclosures", shape: "rows" },
  funds: { question: "Which US stocks do hedge funds and other big investors hold, and what did they buy and sell last quarter?", sections: [], loading: "the stored reports", shape: "rows" },
  plays: { question: "Which stocks are this month's strongest tenth by 12-month return?", sections: ["This month's candidates", "Names under the other rules", "How long to hold"], loading: "this month's ranked list", shape: "rows" },
  picks: { question: "What does the one learned score say about every stock this month?", sections: ["Picks: one learned score", "The picks model's record on history", "Buy and sell rules, tested together"], loading: "this month's scores and the model's record", shape: "rows" },
};

/**
 * The shell for a page. uiux3: a page with no shell of its own says what it is for in the menu's own words (nav.ts's
 * hint), not its name a second time: 30 pages' first paint read "Kalshi / Kalshi" or "Glossary / Glossary".
 */
export function shellFor(tab: Tab, label: string): TabShellSpec {
  return TAB_SHELL[tab] ?? { question: navItem(tab)?.hint ?? label, sections: [], loading: "this page", shape: "rows" };
}

/** "Loading this week's list, the board, drivers and the squeeze watch…" */
export function loadingLine(spec: TabShellSpec): string {
  return `Loading ${spec.loading}…`;
}

/**
 * The page an address opens on its first paint, the same on the server and in the browser: a page id or alias opens
 * its page, ?s= alone opens the market page, anything else Today (an unknown id then opens the search with "No page
 * called …" once the browser reads the address, as before).
 */
export function firstTab(rawTab: unknown, rawSymbol?: unknown): Tab {
  const route = resolveTab(typeof rawTab === "string" ? rawTab : rawTab == null ? null : String(rawTab));
  if (route.kind === "page") return route.tab;
  if (route.kind === "none" && rawSymbol != null && String(rawSymbol).trim()) return "markets";
  return "today";
}

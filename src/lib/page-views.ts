/**
 * Every tab's sub-tabs (nav2, 2026-12-08; owner: "We need to make all tabs easier to navigate - have to scroll too
 * much"). A tab's long stack of sections becomes a row of sub-tabs under its header, one on screen at a time; the last
 * sub-tab, "Everything", is the old long view, so nothing is removed. This file is the one list of them: the page
 * (ui/page-views.tsx), the search (Ctrl K lists every sub-tab) and the breadcrumb all read it.
 *
 * Rules, tested in page-views.test.ts:
 *  - the open sub-tab is in the address as ?v=key; the default sub-tab writes nothing, so old links are unchanged;
 *  - a tab remembers its last sub-tab in this browser; the address wins over the memory;
 *  - an old #anchor (or a card id) that now sits inside a sub-tab opens that sub-tab;
 *  - keys 1 to 9 open the first nine sub-tabs, 0 opens Everything.
 *
 * Navigation only: no figure, verdict or wording is decided here.
 */
import { NAV_ITEMS, type Tab } from "./nav.ts";

export type ViewDef = {
  key: string;
  label: string;
  /** What is in it, in a few words (tooltip, search text). */
  hint?: string;
  /** Extra words the search finds it by. */
  words?: string;
  /** Element ids that live in this sub-tab (old #links). A trailing * matches a prefix. */
  anchors?: readonly string[];
  /**
   * Off the sub-tab row (tabs1, proposal 11): still opened by its address (?v=), the memory, the search and keys, and
   * still inside Everything; the row shows it only while it is the open one. Nothing is deleted.
   */
  offBar?: boolean;
};
export type TabViews = {
  views: readonly ViewDef[];
  /** The sub-tab a first visit opens: the tab's most wanted part. */
  fallback: string;
  /** Dashboard-grid cards (desk.tsx card ids) and the sub-tab each sits in; "a b" puts a card in two. */
  cards?: Readonly<Record<string, string>>;
  /**
   * The sub-tab a first visit opens instead, when the page says its default has nothing in it today (tabs1 stage A:
   * Politics opened on "No question is paired on both exchanges right now"). Never overrides an address or a memory.
   */
  whenEmpty?: string;
  /**
   * tabs7-b (performance budget): in Everything, each sub-tab other than the default is a fold, built the first time it
   * opens (or when a search or an old link names something inside it). Off: Everything draws every part at length.
   */
  foldInAll?: boolean;
};

export const ALL_VIEW = "all";
export const VIEW_PARAM = "v";
export const VIEWS_KEY = "pulse-desk-views";

const PRICE_VIEWS = (what: string): readonly ViewDef[] => [
  { key: "prices", label: "Prices", hint: `Live ${what} prices: the whole list, sortable`, words: "live quotes list table" },
];


const BET_VIEWS: TabViews = {
  fallback: "opportunities",
  views: [
    { key: "opportunities", label: "Opportunities", hint: "Today's opportunities: money that locks in, cross-exchange gaps, big moves, closing near even", words: "today value lock in gap moved closing" },
    { key: "events", label: "Events", hint: "Every event on one line: the market's pick, its chance and the day's move; press for the whole card", words: "event cards market pick site pick media sentiment" },
    { key: "markets", label: "Movers and markets", hint: "Each exchange's markets one per contract: movers, new, closing, most traded; the likeliest winners", words: "movers new closing most traded favourites likeliest winners board" },
    { key: "mismatches", label: "Mismatches", hint: "Where an outside source disagrees with the price (research, untested)", words: "mismatch outside source disagree research" },
    { key: "questions", label: "Every question", hint: "Every open question: search, order, subjects, filters", words: "search every open question watching starred" },
    { key: "record", label: "Record and proof", hint: "Is the market wrong? The proof, the record, the tests and each exchange's status", words: "record proof wrong gaps tests strategy status history", anchors: ["bet-extras", "bet-gaps"] },
  ],
};

export const PAGE_VIEWS: Partial<Record<Tab, TabViews>> = {
  kalshi: BET_VIEWS,
  polymarket: BET_VIEWS,
  bets: BET_VIEWS,
  nfl: {
    fallback: "week",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "week", label: "This week", hint: "The week at a glance: every game's favourite and chance, and how far to trust each number", words: "week glance favourite chance trust" },
      { key: "games", label: "Game cards", hint: "One card per game: the market's favourite, weather, injuries, the model", words: "matchups games cards weather" },
      { key: "news", label: "Role and injury news", hint: "This week's role news; injury news and who gains", words: "injury injuries role depth chart news" },
      { key: "players", label: "Best players", hint: "Best back, receiver and tight end in each game, by a described-only projection", words: "running back receiver tight end top pick players" },
      { key: "standings", label: "Standings and ratings", hint: "Standings and the playoff picture, what moved this week, power ratings", words: "standings playoff fpi power ratings moved" },
      { key: "model", label: "Model record", hint: "The model's record against the betting market", words: "record model market accuracy" },
      { key: "more", label: "Fantasy and more data", hint: "Daily-fantasy slate, player usage, college football, quarterback ratings", words: "dfs fantasy salaries usage college qbr" },
    ],
  },
  weather: {
    fallback: "stations",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "stations", label: "Stations at a glance", hint: "One line per station: the next open day, the crowd's favourite range and ours", words: "station next day crowd ours glance" },
      { key: "ladders", label: "Ladders", hint: "Each station's full ladder of ranges with the crowd's odds and ours; today's ladders against readings so far", words: "ladder ranges odds chicago miami austin boston new york los angeles washington" },
      { key: "record", label: "Record and tests", hint: "How our pick has done, model against market, the forward record, what has been tested", words: "record tested score forward calibration" },
      { key: "more", label: "More weather data", hint: "Normals, live readings, hazards, alerts, outlooks, Pacific temperatures and drought", words: "normals hazards alerts outlooks snow enso drought settlement stations" },
    ],
  },
  econ: {
    fallback: "next",
    // tabs23: Everything was over 30,000 px on a phone (live check 50717983861: 40,521 px); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "next", label: "Next releases", hint: "The next releases at a glance: when each comes out and what the crowd expects", words: "next releases glance cpi jobs fed gdp" },
      { key: "releases", label: "Release cards", hint: "One card per release: the crowd's pick and ours, every range", words: "release cards crowd pick ours cpi pce unemployment gdp gas" },
      { key: "calendar", label: "Calendar", hint: "Release calendar: the next 14 days", words: "calendar 14 days schedule" },
      { key: "money", label: "Fed, banks and households", hint: "Fed and money markets, financial conditions, wages and prices, banks, how households feel", words: "fed money markets repo reserves banks failures sentiment wages tax receipts" },
      { key: "world", label: "World economy", hint: "World economy", words: "world global imf oecd" },
      { key: "record", label: "Record and tests", hint: "Our picks against the crowd's; what has been tested and how each market looks", words: "record tested score" },
    ],
  },
  politics: {
    fallback: "same",
    // tabs23: Everything was over 30,000 px on a phone (live check 50717983861: 38,273 px); the other sub-tabs fold there.
    foldInAll: true,
    whenEmpty: "busiest",
    views: [
      { key: "same", label: "On both exchanges", hint: "Same names on both venues: what Kalshi and Polymarket pay on the same contests", words: "same names both venues compare" },
      { key: "busiest", label: "Busiest questions", hint: "Kalshi's and Polymarket's busiest political questions over the last 24 hours", words: "busiest 24 hours nomination election" },
      { key: "questions", label: "Every question", hint: "Every listed question, by race or topic", words: "every listed question race topic" },
      { key: "money", label: "Big money and Congress", hint: "Big money moving on Polymarket politics; on the House floor this week", words: "big money whales house floor bills congress" },
      { key: "record", label: "Record and tests", hint: "Our picks against the crowd's; what has been tested and how each market looks", words: "record tested score" },
    ],
  },
  events: {
    fallback: "stream",
    // tabs24: Everything was 23,136 px on a phone, 0.37 of layout shift wide (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "stream", label: "News stream", hint: "Press releases, regulators, markets and crypto news as they land", words: "stream press releases regulators latest" },
      { key: "company", label: "By company", hint: "Headlines by company and market", words: "company ticker headlines" },
      { key: "readers", label: "Every reader", hint: "News from every reader the site has", words: "every reader sources feeds" },
      // tabs1 proposal 11 (owner: yes): film dates and wastewater are not trading news, so this part left the row.
      { key: "themes", label: "AI, health and films", hint: "AI models: attention and releases; drug approvals, recalls and wastewater; films", words: "ai models health fda recalls wastewater films tmdb", offBar: true },
    ],
  },
  macro: {
    fallback: "now",
    // tabs24: Everything was 19,279 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "now", label: "States now", hint: "Where each indicator is now, and any state that held in both halves", words: "indicator now state held" },
      { key: "tests", label: "Every test", hint: "Every state against every market, with every test in figures", words: "state market test figures" },
      { key: "published", label: "Published figures", hint: "Published figures from outside sources: the Fed's next decision, yields, auctions, inflation estimate, jobs, claims, central banks, mortgage, gasoline, energy", words: "fed decision yields auctions nowcast cpi jobs claims central banks mortgage gasoline tsa oil storage energy" },
      { key: "money", label: "Money markets and stress", hint: "Money markets, Treasury cash and auctions; market-wide stress, money funds, world policy rates", words: "money markets treasury cash stress money funds policy rates" },
      { key: "activity", label: "Activity, housing and debt", hint: "Weekly activity gauges, Census retail sales and housing, what the national debt costs", words: "job postings weekly economic index census retail housing national debt interest" },
    ],
  },
  record: {
    fallback: "calls",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "calls", label: "Calls graded", hint: "Entry levels, exit levels, NFL top picks and games: every call and how it came out", words: "entry exit levels nfl games graded calls" },
      { key: "events", label: "Event contracts", hint: "Event contracts: the crowd's price against what happened", words: "event contracts crowd price calibration" },
      { key: "marks", label: "Price marks", hint: "Stored price marks", words: "price marks stored" },
      { key: "collector", label: "Collector", hint: "Every collector run: when, how long, the result and its note", words: "collector runs health background failures" },
    ],
  },
  report: {
    fallback: "register",
    foldInAll: true,
    views: [
      { key: "register", label: "Registered tests", hint: "Every registered test and its verdict", words: "register verdict passed failed tests" },
      // tabs11 (owner 2026-12-20): moved from Track record, which joined Proof; MOVED_VIEWS keeps its old links.
      { key: "edge", label: "Do we have an edge?", hint: "Kalshi and Polymarket: every edge test, including the ones that failed", words: "edge tests failed passed polymarket kalshi", anchors: ["pm-edge"] },
      { key: "health", label: "Is the data current?", hint: "The daily check and the data checks: which feeds are fresh, which are late", words: "health daily check fresh late feeds current", anchors: ["daily-check"] },
      { key: "scoreboard", label: "Scoreboard", hint: "The forward scoreboard: every rule's live record", words: "scoreboard forward live record rules" },
      { key: "market", label: "Model against market", hint: "Model against market: NFL games, weather, economy", words: "model market nfl weather economy" },
      { key: "timing", label: "When to buy", hint: "When to buy: the registered timing tests (open or close, spread, earnings, entry levels)", words: "when to buy open close spread earnings entry levels timing" },
      { key: "other", label: "Crowd, props and trend tests", hint: "Crowd prices, NFL props, trend tests and how the statistics are read", words: "crowd props trend statistics context" },
    ],
  },
  model: {
    fallback: "scorecard",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "scorecard", label: "Scorecard", hint: "The model scorecard and the register's headline counts", words: "scorecard register counts passed failed", anchors: ["model-scorecard"] },
      { key: "how", label: "How it's made", hint: "How a prediction is made, step by step, and the four confidence levels", words: "how prediction made confidence levels", anchors: ["model-how"] },
      { key: "cards", label: "Model cards", hint: "One card per model: what it predicts, on what, and how it scored", words: "model cards", anchors: ["model-cards"] },
      { key: "accuracy", label: "Accuracy", hint: "How accurate the price has been; our weekly mortgage and gas models against the crowd", words: "accuracy brier log loss calibration mortgage gas", anchors: ["model-accuracy"] },
      { key: "tests", label: "Every test", hint: "What has passed, and what has not: every registered test", words: "tests passed failed registered every", anchors: ["model-tests", "test-*"] },
      { key: "sources", label: "Sources' record", hint: "Every source's track record", words: "sources track record", anchors: ["model-sources"] },
      { key: "forward", label: "Paper record", hint: "The forward paper record", words: "forward paper record", anchors: ["model-forward"] },
      { key: "data", label: "Data", hint: "What is being collected and what is missing", words: "data collected missing", anchors: ["model-data"] },
    ],
  },
  commodities: {
    fallback: "overview",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "overview", label: "Overview", hint: "Every commodity on one table: price, curve, stocks, positioning; the next releases; spreads and ratios", words: "overview table spreads ratios releases crack crush" },
      { key: "cards", label: "By commodity", hint: "One card per commodity, by group: energy, metals, grains, softs, livestock", words: "cards energy metals grains softs livestock oil gold copper wheat corn cattle hogs", anchors: ["commod-*"] },
      { key: "shortages", label: "Potential shortages", hint: "Which commodities read tight: stocks, the futures curve, price, positioning and supply shocks, ranked, each with its figure and date; then the companies tied to each and how their shares have moved with it", words: "shortage shortages tight tightness scarce inventories stocks backwardation deficit companies benefit producers miners exposed exposure hurt royalty", anchors: ["shortages", "shortage-*", "companies", "companies-*"] },
      { key: "shock", label: "Supply-shock watch", hint: "What the news says about supply this week, by commodity", words: "supply shock strike outage export ban drought headlines", anchors: ["supply-shock"] },
      { key: "weather", label: "Weather and crops", hint: "Drought, El Niño, crop condition and progress (USDA)", words: "weather drought nino crop condition progress usda", anchors: ["weather-crops"] },
      { key: "lanes", label: "Shipping chokepoints", hint: "Shipping chokepoints (IMF PortWatch): a card and chart for each sea lane", words: "chokepoints suez hormuz panama malacca portwatch shipping lanes", anchors: ["chokepoints"] },
      { key: "world", label: "World prices", hint: "World Bank and FAO monthly prices", words: "world bank pink sheet fao monthly" },
      { key: "movers", label: "Most likely to move", hint: "Commodities ranked for a big move (the test did not pass)", words: "big move ranked" },
      { key: "sources", label: "Method and sources", hint: "How each figure is worked out, every source and what is not read", words: "method sources not read" },
    ],
  },
  setups: {
    fallback: "status",
    // tabs23: Everything was over 30,000 px on a phone (live check 50717983861: 44,042 px); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "status", label: "Where the patterns stand", hint: "What the tests found, the stock pullback status and the crypto status", words: "pullback status base rate crypto conviction" },
      { key: "lists", label: "Trend breaks and stand-asides", hint: "Every scored name: trend break or stand aside, one line each", words: "trend break stand aside names list" },
      { key: "revenue", label: "Revenue jumped, price did not", hint: "Companies whose revenue jumped and whose price did not", words: "revenue jumped lag" },
      { key: "tests", label: "Tests", hint: "The two pattern tests in figures and how the statistics are read", words: "tests figures statistics" },
    ],
  },
  screener: {
    // owner 2026-12-20, asked whether Best buys should be the landing view: "Yes, open on it". Every stock is second.
    fallback: "opportunities",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      // screener4 BEST (owner 2026-12-20: "lets continue upgrading our screener board to pick the best buys"): first in
      // the list; the key stays "opportunities" so old links land here, and screener3's agreement list follows it.
      { key: "opportunities", label: "Best buys", hint: "Today's BUYs ranked by registered evidence: a rule whose test passed first, then BUYs under a forward test with more readings agreeing, each with its record and liquidity; then the agreement list", words: "best buys top picks ranked evidence record tested forward hit rate spy liquidity opportunities agree undervalued insider buying laggard tradable" },
      { key: "every", label: "Every stock", hint: "Every US stock with a stored price: size, exchange, price, close date, moves, volume, BUY / NOT A BUY", words: "every stock all stocks otc micro small cap nyse nasdaq american buy signal liquidity thin" },
      { key: "screen", label: "Screen everything", hint: "Screen every instrument: filters, sort, columns", words: "screen filter every instrument up or down" },
      { key: "unusual", label: "Unusual moves and scans", hint: "Scans today (new and dropped BUYs, stocks moving now, before the open and after hours, whether every scan ran on time), then the last close's unusual moves and the wider scan", words: "unusual move large up down day new high low wider scan scans new buy dropped movers gap breakout premarket after hours late coverage" },
      { key: "breakout", label: "Breakout watchlist", hint: "The breakout watchlist", words: "breakout watchlist" },
      { key: "premarket", label: "Before the open and halts", hint: "Before the open: pre-market movers; today's trading halts", words: "premarket before open halts halted" },
      { key: "short", label: "Shares sold short", hint: "Shares sold short: short interest and short volume", words: "short interest short volume" },
      { key: "analysts", label: "Analysts and insiders", hint: "Analysts' forecasts and insiders' trades", words: "analysts forecasts insiders form 4 targets" },
      { key: "history", label: "Scan history", hint: "Everything the scan stored", words: "history stored sessions" },
    ],
  },
  windows: {
    fallback: "open",
    // tabs24: Everything was 19,663 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "open", label: "Open windows", hint: "Every open buying window: list, cards or timeline, with filters", words: "open windows list cards timeline filters" },
      { key: "record", label: "Has this worked?", hint: "Has this worked so far? The page's own record", words: "record worked results" },
      { key: "method", label: "Inputs and method", hint: "Past windows, every input and its test, how windows are made", words: "inputs tested method history how made" },
    ],
  },
  sports: {
    fallback: "nhl",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "nhl", label: "NHL this week", hint: "NHL: this week's games and who the exchanges favour", words: "nhl hockey games favourite" },
      { key: "slate", label: "Every other game", hint: "Every other game the exchanges price, next three days", words: "nba mlb soccer college games slate three days" },
      { key: "fantasy", label: "Fantasy slate", hint: "The current daily-fantasy slate: salaries and one site's projections", words: "dfs fantasy salaries projections" },
      { key: "record", label: "Record and sources", hint: "How far to trust an exchange favourite: the NHL record; where the figures come from", words: "record trust favourite sources" },
    ],
  },
  live: {
    fallback: "now",
    // tabs24: Everything was 17,694 px on a phone, settled 7.9 s wide (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    // tabs1 stage A: with the market shut, "Right now" has nothing to say; open on catalysts and movers instead.
    whenEmpty: "movers",
    views: [
      { key: "now", label: "Right now", hint: "The session lead and what changed in the last 15 minutes", words: "now session lead changed 15 minutes" },
      { key: "tape", label: "Internals, charts and strips", hint: "Breadth, the fear curve, put/call and rotation; SPY and QQQ today with VWAP; Explosive and Under $10 names moving now; Bitcoin and ether funding, open interest and forced closes", words: "breadth fear curve put call rotation internals spy qqq vwap intraday chart explosive under 10 moving bitcoin ether funding open interest" },
      { key: "movers", label: "Movers and sectors", hint: "Today's catalysts, movers that matter, today's trading halts, sector heat", words: "movers catalysts halts sector heat watchlist" },
      { key: "news", label: "Bets, headlines, the week", hint: "Prediction markets moving most, headlines for your names, catalysts this week", words: "prediction markets headlines catalysts week" },
      { key: "monitor", label: "Every market, live", hint: "Every market we watch, live: the full price grid; forced closes on OKX", words: "monitor every market price grid forced closes okx" },
    ],
  },
  board: {
    fallback: "signals",
    views: [
      { key: "signals", label: "Signals today", hint: "The signals that passed a test and what each names today", words: "signals flags picks context today" },
      { key: "events", label: "Today's events", hint: "Today's events and alerts", words: "events alerts today" },
      { key: "scoreboard", label: "Scoreboard", hint: "Every rule's scoreboard", words: "scoreboard rules record" },
    ],
  },
  picks: {
    fallback: "lists",
    // tabs24: Everything was 18,682 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "lists", label: "The lists", hint: "What the model ranks highest and lowest this month", words: "highest lowest ranked lists month" },
      { key: "rules", label: "Buy and sell rules", hint: "Buy and sell rules, tested together", words: "buy sell rules stops balances" },
      { key: "research", label: "Record and research", hint: "The live record, calibration, model tests, history and the rule sweep", words: "record calibration history rule sweep research" },
    ],
  },
  deals: {
    fallback: "strategic",
    // tabs23: Everything was over 30,000 px on a phone (live check 50717983861: 37,591 px); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "strategic", label: "Strategic deals", hint: "A company or other strategic buyer takes shares; newest first", words: "strategic investment partner agreement stake" },
      { key: "partnership", label: "Partnership / new market", hint: "Distribution, licensing, joint ventures, supply and government contracts that take a company to new markets", words: "partnership new market distribution licensing joint venture supply offtake government contract defence expansion" },
      { key: "financing", label: "Financing, not strategic", hint: "Money raised from financing houses and other investors, kept apart from strategic deals", words: "financing private placement warrants convertible equity line" },
      { key: "other", label: "Insiders and other filings", hint: "Large holders, insiders and filings the reader could not place", words: "insider 13D large holder other" },
      { key: "method", label: "How this tab works", hint: "Which filings are read, how a deal is sorted, where each plus and minus comes from", words: "method sources rules dilution" },
    ],
  },
  dividends: {
    fallback: "yield",
    views: [
      { key: "yield", label: "Highest yield", hint: "Trailing and forward yield on the latest stored close, with yield traps flagged", words: "highest yield trailing forward traps income" },
      { key: "money", label: "Most money made", hint: "Total return with dividends reinvested over 1, 3, 5 and 10 years, beside price alone; income on $10,000 bought years ago", words: "total return reinvested made money yield on cost" },
      { key: "payers", label: "Biggest payers", hint: "Cash paid to shareholders in twelve months: dividends and, separately, buybacks (SEC filings)", words: "biggest payers dollars buybacks cash returned" },
      { key: "growers", label: "Growers", hint: "Years of increases in a row, growth rates and the last raise", words: "growers streak raises growth rate aristocrats" },
      { key: "safety", label: "Safest payers", hint: "An untested safety score with its five parts shown: payout of profit and of free cash flow, debt, years without a cut, the latest payments", words: "safest safety score payout ratio debt cut untested" },
      { key: "calendar", label: "Next ex-dates", hint: "Estimated next ex-dividend days from each payer's own rhythm", words: "calendar ex-dividend dates upcoming buy before" },
      { key: "method", label: "Method and sources", hint: "How each figure is worked out, where it comes from, coverage and what is not shown", words: "method sources coverage conventions" },
    ],
  },
  swing: {
    fallback: "ranking",
    // tabs24: Everything was 13,837 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "ranking", label: "Ranking", hint: "The swing desk at a glance and the candidates by the combined model", words: "ranking combined model candidates desk" },
      { key: "setups", label: "Setups firing", hint: "Today's setups, the five scored setups, candidates that passed a test, and the untested watch list", words: "setups firing five scored passed watching untested pullback breakout gap" },
      { key: "bands", label: "Tightest bands", hint: "Stocks with the narrowest Bollinger bands against their own past year: quiet prices, no direction", words: "tightest bollinger bands squeeze narrow quiet width volatility", anchors: ["tightest-bands"] },
      { key: "families", label: "Strategy families", hint: "The twelve strategy families, each as an exact rule with its record after costs", words: "twelve strategy families rules" },
      { key: "record", label: "Record", hint: "How the ranking has done on history, and the track record of every candidate", words: "record history track graded" },
      { key: "more", label: "Risk and what was left out", hint: "Reference stops and risk; registered tests not yet run and families left out", words: "risk stops considered left out" },
    ],
  },
  buy: {
    fallback: "bets",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "bets", label: "Bets", hint: "Best bets right now, each with its reason; bets where an outside reference beats the price after fees", words: "best bets reason why lock-in outside view reference fees best price venues line shopping", anchors: ["best-bets", "bets", "best-price"] },
      { key: "stocks", label: "Stocks", hint: "Big movers to watch and the stocks to own (monthly)", words: "stocks movers own monthly picks engine", anchors: ["stocks", "movers"] },
      { key: "coins", label: "Coins", hint: "Coins ranked for a big move, either way (the coin test did not pass)", words: "coins crypto big move", anchors: ["coins"] },
      { key: "record", label: "Records and what is next", hint: "Each list's record, and the lists that are coming next", words: "record coming next", anchors: ["records", "coming", "record-*"] },
    ],
  },
  works: {
    fallback: "holds",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "holds", label: "What it holds now", hint: "What actually works after costs, and what the tested rule holds today", words: "holds now funds uptrend edge after costs" },
      { key: "rule", label: "The rule", hint: "What to hold: broad funds, each only while it is in an uptrend, and its record", words: "rule uptrend broad funds record" },
      { key: "history", label: "Market history", hint: "Market history: what a century of prices says", words: "century history prices" },
      { key: "research", label: "Research and what failed", hint: "Stress test, timing tests, signals that did not pass, common beliefs, factor returns, data behind the models", words: "stress test timing beliefs factor returns fama french did not pass sources" },
    ],
  },
  today: {
    fallback: "now",
    // tabs24: Everything was 19,971 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "now", label: "Start here", hint: "What the tested rule says now, open buying windows, what to buy and bet on", words: "start rule holds buying windows buy bet" },
      { key: "since", label: "Since the close", hint: "Since the last close: futures and world markets, after-hours movers, squeeze watch, new explosive entries, coin drivers, catalysts, biggest bet moves", words: "since close overnight after hours premarket futures catalysts" },
      { key: "stand", label: "Where things stand", hint: "Where things stand: your holdings, watchlist and the model's readings", words: "where things stand readings holdings" },
      { key: "around", label: "Around the desk", hint: "Track record, Bitcoin this 15 minutes, your watchlist, biggest moves, unusual days, next games, macro states, coming up", words: "around desk track record bitcoin watchlist movers unusual games macro coming up" },
      { key: "more", label: "More from the site", hint: "Catalysts this week, politicians' newest buys, strongest tenth, outside readings, sentiment gauges, weather and rates", words: "more catalysts politicians sentiment gauges outside readings" },
    ],
    // uiux9: Today's lead card, Best plays only (owner yes 2026-12-25), sits in Start here above the open windows.
    cards: { action: "now", bestplays: "now", windows: "now", buybet: "now", digest: "since", readings: "stand", record: "around", btc15: "around", watchlist: "around", movers: "around", unusual: "around", games: "around", macro: "around", coming: "around" },
  },
  plays: {
    fallback: "list",
    views: [
      { key: "list", label: "This month's list", hint: "This month's candidates: the strongest tenth by 12-month return", words: "candidates month strongest tenth momentum list" },
      { key: "others", label: "Dropped and other rules", hint: "Names that dropped off this month, and names under the other rules", words: "dropped other rules" },
      { key: "tests", label: "How it was tested", hint: "Complete data, every rule and variable, holding periods", words: "tested complete data variables holding rules" },
    ],
  },
  portfolio: {
    fallback: "stock",
    views: [
      { key: "stock", label: "Stock portfolio", hint: "The model stock portfolio: what the rule holds now, its changes and its record", words: "model stock portfolio holds now record" },
      { key: "rules", label: "What each rule holds", hint: "What each of the five fund rules holds now, across nine funds", words: "five rules funds hold now" },
      { key: "scored", label: "The rules, scored", hint: "The five rules, scored month by month", words: "rules scored returns drawdown" },
    ],
  },
  spikes: {
    fallback: "today",
    views: [
      { key: "today", label: "Heavy-volume days", hint: "Stocks that traded far more than usual at the last close", words: "heavy volume days spikes last close" },
      { key: "previous", label: "One session on", hint: "The previous list, one session on", words: "previous list one session on" },
      { key: "research", label: "Research", hint: "What stored spikes went on to do, and whether a spike holds or is a fake", words: "research hold fake follow" },
    ],
  },
  strategic: {
    fallback: "companies",
    views: [
      { key: "companies", label: "Companies", hint: "The mines and companies the US government is backing, sortable", words: "companies mines government money" },
      { key: "materials", label: "By material", hint: "The same list by material", words: "material lithium rare earths copper graphite" },
      { key: "actions", label: "Federal actions and method", hint: "Federal actions, and how this list was made", words: "federal actions method" },
    ],
  },
  challenge: {
    fallback: "account",
    views: [
      { key: "account", label: "The account", hint: "What the pretend account holds and what it has done", words: "account holds done pretend money" },
      { key: "days", label: "Day by day", hint: "The account day by day", words: "day by day history" },
      { key: "long", label: "How long, and the backtest", hint: "How long this should take, honestly, and more aggressive versions scored on history", words: "how long backtest aggressive versions" },
    ],
  },
  props: {
    fallback: "week",
    views: [
      { key: "week", label: "This week's props", hint: "This week's player props: the crowd's pick against the site's, every stat", words: "props week player receptions yards" },
      { key: "model", label: "How the model scored", hint: "How the site's props model has scored", words: "props model score record" },
    ],
  },
  sources: {
    fallback: "watch",
    foldInAll: true,
    views: [
      { key: "watch", label: "Coverage and watch", hint: "What the site covers, which sources are answering now, and the live feeds", words: "coverage watch answering alarms feeds", anchors: ["source-watch"] },
      { key: "status", label: "Data status", hint: "Whether each stored dataset is fresh, complete and sane; the site's checks on itself; every request budget", words: "data status fresh late stopped stale coverage validity budgets quota dead man", anchors: ["data-status"] },
      { key: "use", label: "Data use and quality", hint: "Each provider's terms and how its data is used; data quality checks; options data quality", words: "data use terms licence quality options" },
      { key: "list", label: "Every source", hint: "Every source by area, with a filter", words: "every source list filter", anchors: ["src-*"] },
      { key: "marketstack", label: "Marketstack", hint: "Every Marketstack endpoint: its last read, the rows stored and where each is shown", words: "marketstack endpoints eod intraday real-time splits dividends indexes bonds commodities funds currencies exchanges time zones", anchors: ["marketstack"] },
      { key: "msx", label: "Marketstack explorer", hint: "Every stored Marketstack figure: search all tickers, each listing's whole history, exchanges, indexes, bonds, commodities, funds, coverage, CSV", words: "marketstack explorer tickers search history chart exchanges time zones currencies indexes bonds commodities etf holdings coverage csv download", anchors: ["ms-explorer"] },
      { key: "missing", label: "Not used yet", hint: "Free sources not used yet", words: "free sources not used missing" },
      { key: "research", label: "Research", hint: "What the models learned: the winners and losers model's held-out tests, what passed and what did not, and its live record", words: "research model winners losers rating held-out tested learned champion", anchors: ["research"] },
    ],
  },
  equity: {
    fallback: "prices",
    views: [
      ...PRICE_VIEWS("stock"),
      { key: "sentiment", label: "Sentiment", hint: "What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes", words: "sentiment experts media public analysts insiders options short news coverage disagree" },
      { key: "catalysts", label: "Catalysts", hint: "Upcoming earnings and events, more stock readings, and the likely laggards", words: "earnings events calendar readings laggards sell-side" },
      { key: "directory", label: "Every listed name", hint: "Every US-listed stock, ADR and fund", words: "directory adr fund listed" },
      { key: "darkpool", label: "Dark pool", hint: "Dark-pool volume by stock (FINRA)", words: "finra otc ats off exchange" },
    ],
    // tabs25: News signals and the likely laggards had no sub-tab, so both sat above every other view's own part (Every
    // listed name, Dark pool, Catalysts) and pushed it down as they were read; each now has its one place.
    cards: { sentiment: "sentiment", signals: "sentiment", catalysts: "catalysts", sweep2: "catalysts", laggards: "catalysts", directory: "directory", finra: "darkpool" },
  },
  crypto: {
    fallback: "prices",
    // tabs24: Everything was 20,783 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      ...PRICE_VIEWS("coin"),
      { key: "sentiment", label: "Sentiment", hint: "What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes", words: "sentiment experts media public analysts insiders options short news coverage disagree" },
      { key: "movers", label: "Big movers and mood", hint: "Coins ranked for a big move (the test did not pass), crypto mood, fund flows, Bitcoin this 15 minutes", words: "move big mood etf flows bitcoin fear greed" },
      { key: "dev", label: "Developers", hint: "Crypto developer activity at a glance", words: "github commits developer" },
      { key: "coins", label: "Every coin", hint: "Every coin on Coinbase and Binance", words: "coinbase binance all coins" },
      { key: "more", label: "Network and derivatives", hint: "More crypto readings: network, derivatives, the whole market", words: "funding open interest network stablecoins derivatives" },
    ],
    cards: { sentiment: "sentiment", signals: "sentiment", bigmove: "movers", mood: "movers", btc: "movers", glance: "dev", coins: "coins", sweep2: "more", more: "more" },
  },
  futures: {
    fallback: "prices",
    // tabs23: Everything was over 30,000 px on a phone (live check 50717983861: 30,711 px); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      ...PRICE_VIEWS("futures"),
      { key: "sentiment", label: "Sentiment", hint: "What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes", words: "sentiment experts media public analysts insiders options short news coverage disagree" },
      { key: "movers", label: "Big movers", hint: "Futures ranked for a big move (the test did not pass)", words: "move big" },
      { key: "context", label: "Context and the economy", hint: "Futures in context; futures and the economy", words: "curve term structure economy macro" },
      { key: "more", label: "Crops and positioning", hint: "More futures readings: crops, positioning", words: "cot positioning crop condition usda" },
    ],
    cards: { sentiment: "sentiment", bigmove: "movers", context: "context", macro: "context", sweep2: "more", more: "more" },
  },
  fx: {
    fallback: "prices",
    // tabs24: Everything was 27,982 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      ...PRICE_VIEWS("currency"),
      { key: "sentiment", label: "Sentiment", hint: "What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes", words: "sentiment experts media public analysts insiders options short news coverage disagree" },
      { key: "movers", label: "Big movers", hint: "Currencies ranked for a big move (the test did not pass)", words: "move big" },
      { key: "context", label: "Context, carry and central banks", hint: "Currencies in context, central banks and carry, more readings", words: "carry central bank rates" },
    ],
    cards: { sentiment: "sentiment", bigmove: "movers", context: "context", sweep2: "context", sweep: "context" },
  },
  exploder: {
    fallback: "top",
    foldInAll: true,
    views: [
      { key: "top", label: "Most likely to move", hint: "Today's 10 with reasons, risks and whether each trades; then every scored stock", words: "big move ranked list today top 10 ten scorecard new" },
      { key: "board", label: "Explosive board", hint: "Explosive stocks & assets: today's flags, and this week's stock list", words: "flags today week list" },
      { key: "assets", label: "Coins and other assets", hint: "Coins and other assets: going up or down? Their big-move lists", words: "crypto coins futures direction big move" },
      { key: "drivers", label: "What's pushing them", hint: "What's pushing these stocks", words: "drivers why moving" },
      { key: "squeeze", label: "Squeeze watch", hint: "Short squeeze watch", words: "short squeeze interest borrow" },
      { key: "breakout", label: "Breakout rules", hint: "What trips the breakout rules today", words: "breakout radar rules" },
      { key: "research", label: "Research and trials", hint: "Research behind this tab; late-stage drug trials finishing soon", words: "research study lifecycle trials fda" },
    ],
    // tabs7-b: Most likely to explode next and Just happened sit in Most likely to move, What moves stocks most in
    // Research (they were on every sub-tab: 6,700 words on each).
    cards: { today: "top", explodenext: "top", justhappened: "top", bigmove: "top", bigmoveassets: "assets", board: "board", week: "board", assets: "assets", drivers: "drivers", squeeze: "squeeze", radar: "breakout", research: "research", trials: "research", whatmoves: "research" },
  },
  cheap: {
    fallback: "today",
    // ux1: Everything over the 15,000-word first-render budget in the 2026-12-14 live check: the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "today", label: "Today's 10", hint: "Today's 10 under $10: the strongest 20-day runs by the one Under $10 rule whose pass survives the whole-register correction, with each name's risks and trading cost", words: "today top 10 ten strongest run momentum risks cost default" },
      // u10explode2: Today's 10 took a number key, so the two growth lists share one sub-tab (nine is the most keys 1-9 open).
      { key: "growing", label: "Growing revenue", hint: "Under $10: is the business growing? The growing-revenue list and the early-revenue list (cash to get there), every company on one line", words: "growing revenue cheap growth list business early young company cash runway" },
      { key: "news", label: "With good news", hint: "Either of those lists, with good news; the flipped check list; what the experts and the media are saying about every name under $10", words: "good news headlines flipped sentiment experts media disagree coverage" },
      { key: "price", label: "Price flags", hint: "Stocks under $10: which ones tend to jump. Breakout on heavy volume, strongest 20-session run, the business behind today's flags", words: "jump breakout heavy volume strongest run flags price rules" },
      { key: "movers", label: "Most likely to move", hint: "Under $10: most likely to move big", words: "big move ranked" },
      { key: "drivers", label: "What's pushing them", hint: "What's pushing these stocks", words: "drivers why moving" },
      { key: "squeeze", label: "Squeeze watch", hint: "Short squeeze watch", words: "short squeeze" },
      { key: "wide", label: "All stocks under $10", hint: "Every US stock under $10 with its growth card: a wider list than the tested ones, sortable, with CSV", words: "all every stock under 10 wide list table growth card new csv" },
      { key: "more", label: "More readings and trials", hint: "More readings on cheap stocks; late-stage drug trials finishing soon", words: "trials fda readings reg sho delivery failures" },
    ],
    cards: { today: "today", sentiment: "news", lists: "growing news price", bigmove: "movers", drivers: "drivers", squeeze: "squeeze", wide: "wide", sweep: "more", trials: "more" },
  },
  options: {
    fallback: "unusual",
    // tabs24: Everything was settled 7.4 s wide (every sub-tab's reads in eight waves), 13,847 px on a phone (live check 50734319098); the other sub-tabs fold there.
    foldInAll: true,
    views: [
      { key: "unusual", label: "Unusual and big trades", hint: "Unusual options; big and unusual calls today", words: "unusual sweeps flow big calls" },
      { key: "chains", label: "Chains", hint: "Chain explorer and the option chain for any stock", words: "chain strikes expiries explorer" },
      { key: "activity", label: "Activity", hint: "Options activity", words: "volume open interest activity" },
      { key: "sentiment", label: "Sentiment", hint: "Market sentiment today and the sentiment gauges", words: "fear greed put call vix sentiment" },
      { key: "more", label: "More readings and research", hint: "More options readings, other sources, research behind this tab", words: "research other sources" },
    ],
    cards: { unusual: "unusual", bigcalls: "unusual", explorer: "chains", chain: "chains", activity: "activity", sentiment: "sentiment", gauges: "sentiment", sweep: "more", sweep2: "more", research: "more" },
  },
};

export const viewsOf = (tab: Tab | string | null | undefined): TabViews | null => (tab && (PAGE_VIEWS as Record<string, TabViews | undefined>)[tab]) || null;

/** The sub-tab to open: the address's (when it names one of this tab's), else the remembered one, else the default. */
export function resolveView(tab: Tab, fromAddress: string | null | undefined, remembered: string | null | undefined): string {
  const def = viewsOf(tab);
  if (!def) return ALL_VIEW;
  const ok = (k: string | null | undefined): k is string => !!k && (k === ALL_VIEW || def.views.some((v) => v.key === k));
  const typed = fromAddress?.trim().toLowerCase();
  if (ok(typed)) return typed;
  if (ok(remembered)) return remembered;
  return def.fallback;
}

/** Whether a tab opened on its default only because nothing named a sub-tab (no valid address, link or memory). */
export function openedByDefault(tab: Tab, asked: string | null | undefined, remembered: string | null | undefined): boolean {
  const def = viewsOf(tab);
  if (!def) return false;
  const valid = (k: string | null | undefined) => !!k && (k.trim().toLowerCase() === ALL_VIEW || def.views.some((v) => v.key === k.trim().toLowerCase()));
  return !valid(asked) && !valid(remembered);
}

/**
 * The sub-tab to switch to because the default is empty today, or null to stay: only when the open sub-tab is the
 * default and it was opened as the default (not asked for by the address, the memory, a link or the reader).
 */
export function viewWhenDefaultEmpty(tab: Tab, opts: { active: string; byDefault: boolean; empty: boolean }): string | null {
  const def = viewsOf(tab);
  if (!def?.whenEmpty || !opts.empty || !opts.byDefault || opts.active !== def.fallback) return null;
  return def.views.some((v) => v.key === def.whenEmpty) ? def.whenEmpty : null;
}

/** The sub-tab an element id lives in, when the list above names it; null leaves the open sub-tab alone. */
export function viewForAnchor(tab: Tab, id: string): string | null {
  const def = viewsOf(tab);
  if (!def || !id) return null;
  for (const v of def.views) for (const a of v.anchors ?? []) if (a.endsWith("*") ? id.startsWith(a.slice(0, -1)) : a === id) return v.key;
  return null;
}

/**
 * tabs7-b: whether a part in sub-tab(s) `view` is drawn folded (built on open) because Everything is open on a tab that
 * folds there. A part on every sub-tab (view null) and a part of the default sub-tab are drawn.
 */
export function foldsInAll(tab: Tab | string | null | undefined, view: string | null | undefined, active: string): boolean {
  const def = viewsOf(tab);
  if (!def?.foldInAll || active !== ALL_VIEW || !view) return false;
  return !view.split(" ").includes(def.fallback);
}

/** The sub-tab (or sub-tabs, space-separated) a dashboard card sits in; null: the card shows in every sub-tab. */
export function viewForCard(tab: Tab, card: string): string | null {
  return viewsOf(tab)?.cards?.[card] ?? null;
}

/**
 * Whether a tab's card is shown with sub-tab `active` open (nav2: a card belongs to one of its page's sub-tabs). `here`
 * is the page drawing it (a card pinned to My desk is drawn on its own page there), `views` the page's sub-tab keys.
 */
export function cardShownIn(tab: string, card: string, here: string, views: readonly string[], active?: string): boolean {
  if (!views.length || here !== tab) return true;
  const view = viewForCard(here as Tab, card);
  return active === ALL_VIEW || view == null || view.split(" ").includes(active ?? "");
}

/** The cards built when the page opens on `active` (nextlevel bet 6: a card in a closed sub-tab is built on first open). */
export function cardsBuiltOn(tab: Tab | string, cards: readonly string[], active: string): string[] {
  const keys = viewsOf(tab)?.views.map((v) => v.key) ?? [];
  return cards.filter((c) => cardShownIn(String(tab), c, String(tab), keys, active));
}

/** Built from now on: already built, shown now, or wanted by a search or an old link naming something inside it. */
export function nextBuilt(built: boolean, shown: boolean, wanted: boolean): boolean {
  return built || shown || wanted;
}

/** Keys 1 to 9: the nth sub-tab; 0: Everything. Null for any other key or a tab with no sub-tabs. */
export function digitView(tab: Tab, key: string): string | null {
  const def = viewsOf(tab);
  if (!def || !/^[0-9]$/.test(key)) return null;
  if (key === "0") return ALL_VIEW;
  // Numbered as the row shows them (a sub-tab off the row has no number).
  return def.views.filter((v) => !v.offBar)[Number(key) - 1]?.key ?? null;
}

/** The remembered sub-tab per tab, as stored; anything malformed reads as empty. */
export function readRemembered(raw: string | null | undefined): Record<string, string> {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [tab, key] of Object.entries(parsed as Record<string, unknown>)) {
      const def = viewsOf(tab);
      if (def && typeof key === "string" && (key === ALL_VIEW || def.views.some((v) => v.key === key))) out[tab] = key;
    }
    return out;
  } catch {
    return {};
  }
}

/** The memory with one tab's choice set; choosing the default forgets it. */
export function withRemembered(was: Readonly<Record<string, string>>, tab: Tab, key: string): Record<string, string> {
  const next = { ...was };
  if (key === viewsOf(tab)?.fallback) delete next[tab];
  else next[tab] = key;
  return next;
}

/** The address of a sub-tab (for links and the search): the default sub-tab is the tab's plain address. */
/** tabs11: sub-tabs that moved to another page. An address naming the old page with the old sub-tab (or one of its anchors) opens the new one. */
export const MOVED_VIEWS: ReadonlyArray<{ from: Tab; key: string; anchors: readonly string[]; to: Tab; toKey: string }> = [
  { from: "record", key: "edge", anchors: ["pm-edge"], to: "report", toKey: "edge" },
];

/** Where an old page + sub-tab (or anchor) address now lives, or null when it did not move. */
export function movedView(tab: Tab, v: string | null | undefined, hash?: string | null): { tab: Tab; v: string } | null {
  for (const m of MOVED_VIEWS) if (m.from === tab && (v === m.key || (!v && !!hash && m.anchors.includes(hash)))) return { tab: m.to, v: m.toKey };
  return null;
}

export function viewHref(tab: Tab, key: string): string {
  const p = new URLSearchParams();
  if (tab !== "today") p.set("tab", tab);
  if (key !== viewsOf(tab)?.fallback) p.set(VIEW_PARAM, key);
  const q = p.toString();
  return `/${q ? `?${q}` : ""}`;
}

export type ViewEntry = { tab: Tab; page: string; key: string; label: string; hint: string; words: string };

/** Every sub-tab of every tab, for the search: "Kalshi › Record", found by its name, its hint and its words. */
export function viewEntries(): ViewEntry[] {
  const out: ViewEntry[] = [];
  for (const item of NAV_ITEMS) {
    const def = viewsOf(item.id);
    if (!def) continue;
    for (const v of def.views) out.push({ tab: item.id, page: item.label, key: v.key, label: v.label, hint: v.hint ?? "", words: v.words ?? "" });
    out.push({ tab: item.id, page: item.label, key: ALL_VIEW, label: "Everything", hint: "The whole page in one long view", words: "all long full everything" });
  }
  return out;
}

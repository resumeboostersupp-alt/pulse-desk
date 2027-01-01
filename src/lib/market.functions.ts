import { withCalendarGaps } from "@/lib/catalyst-gaps";
import { createServerFn } from "@tanstack/react-start";
import { analyze, finishedBars as finishedDailyBars, type Bar, type Pattern } from "@/lib/signals";
import { seriesMetaOf, type SeriesMeta } from "@/lib/series-meta";
export type { SeriesMeta } from "@/lib/series-meta";
import { lastClosedSession } from "@/lib/nyse-calendar";
import { boardKvWriteDue } from "@/lib/fast-lane";
import { ordinal } from "@/lib/ordinal";
import { thumbCloses } from "@/lib/tabs-upgrade";
import { fitBtc, type Bar5, type BtcModel } from "@/lib/btc-estimate";
import { crowdResults } from "@/lib/crowd-results";
import { bucketChance, ENSEMBLE_SPREAD } from "@/lib/events";
import { fredSeries } from "@/lib/fred";
import { MONTHS, MONTH_NAMES, REVENUE_TAGS, daysBetween, eventKey, pickRows, quarterlyRevenue, type Fact, type Quarter } from "@/lib/feed-math";
import { ADDED_COINS, ADDED_ETFS, ADDED_FUTURES, ADDED_FX, CANADA_GROUP, CANADA_TSX, COINBASE_ONLY_COINS, everyListingItems, FUTURES_GROUP, KRAKEN_PAIRS, MORE_COIN_ITEMS, ORIGINAL_COIN_IDS, VENUE_PAIRS, TREASURY_YIELDS, WORLD_INDEXES, YAHOO_PLAIN_COINS, type ListedMarket } from "@/lib/market-lists";
import { yahooFxSymbol } from "@/lib/market-address";
import { worldListingItems } from "@/lib/world-listings";
import { EVERY_US_LISTING } from "@/lib/every-stock-data";
import { bigMoveHolds, cleanBars, parseYahooDaily, quoteCheck, sourceTime, stillHeld, type BarEvents } from "@/lib/price-quality";
import { keptPoint, type PointProps } from "@/lib/nws-points";
import type { GtempFields, GtempYear } from "@/lib/models9/gtemp-ytd";
import type { Gtemp2Fields } from "@/lib/models10/gtemp-rule";

export type Quote = {
  id: string;
  symbol: string;
  name: string;
  kind: "equity" | "crypto" | "fx" | "futures";
  price: number;
  change: number;
  asOf?: number;
  /** The symbol this market goes by on the streaming feed. */
  feed?: string;
  /** Futures: the contract's group (Energy, Metals, …). Currencies: Majors, Crosses, … Absent elsewhere. */
  group?: string;
  /** "kraken" for a coin read from Kraken's ticker (no socket: the 15-second poll prices it). Absent elsewhere. */
  /** Where a coin outside Coinbase is read: Kraken (its own socket), or a further exchange's poll (venue-coins.ts). */
  venue?: "kraken" | import("@/lib/venue-coins").CoinVenue;
  /**
   * True when asOf is the time this server read the price, not a trade time: Coinbase's day summary, Kraken's ticker
   * and the further exchanges' polls carry none (assets2-a: 71 coins read "Last print · 9:23 PM ET", which looked like
   * a trade at 9:23). A streamed tick laid over the row (kpi.ts withTick) clears it.
   */
  readTime?: true;
  /** src21-c: when the source was really asked for this price (ms), on rows from a copy the servers share. */
  readAt?: number;
  /** src21-c: the exchange is shut and this is the price read after its close, kept until it opens (exchange-rest.ts). */
  rest?: true;
  /**
   * tabs14: futures only. The session is over and the settlement before it could not be read, so `change` is Yahoo's,
   * measured from that same session's last trade, not from the prior close (futures-prior.ts). The row says so.
   */
  sinceLastTrade?: true;
  /**
   * e2e3 (owner yes 2026-12-25, item G): coins only. "rolling-24h" when `change` is over the last 24 hours (every coin
   * when its source allows: Coinbase's day summary, the further exchanges' 24-hour opens, Coinbase's 24-hour figure for a
   * Yahoo-priced coin, the board's own sample 24 hours back for a Kraken coin); "utc-day" when it could only be since
   * 00:00 UTC (a Yahoo coin Coinbase does not price alike, a Kraken coin with no sample a day back yet). day-basis.ts.
   */
  dayBasis?: "rolling-24h" | "utc-day";
};

export type Series = Quote & {
  bars: Bar[];
  /** When the oldest bars come from a second source (Marketstack's stored history, before Yahoo's first day): its label. */
  olderFrom?: string;
  /** Set when older stored closes were left out of the chart: how many, before which day and why (sig24/trusted.ts). */
  olderNote?: string;
  /** When every bar comes from a second source because Yahoo does not carry the listing: its label. */
  onlySource?: string;
  /** Where the daily closes came from, named on the page beside the figures worked from them (stocks6). */
  source?: string;
  /** Bad prints the shared filter (src/lib/price-quality.ts) took out of the daily history; 0 when none. */
  badPrints?: number;
  /** The exchange's own time zone for the bars, when the source gives it (e.g. "Europe/London"). */
  timezone?: string | null;
  /** Splits and dividends the source reported with the bars (Yahoo only); the chart marks them. */
  events?: BarEvents | null;
  /** Recent bars that moved over 40% with no split or dividend, not yet confirmed by a second read (price-quality.ts). */
  unconfirmed?: Array<{ t: number; move: number }>;
  /** formulas2: the stored Yahoo copies of the newest session disagree and nothing settles which is right (pipeline13), in words. */
  uncertain?: string;
  /** What Yahoo's chart answer says about the listing (the same read as the bars; Yahoo only). The ticker header shows it. */
  meta?: SeriesMeta | null;
};


export type Headline = { title: string; url: string; source: string; date: string; /** When the feed was read (ISO), for the page's "read N min ago" (audit L6). */ readAt?: string };

export type ContextCard = { label: string; value: string; detail: string };

export type GrowthHit = {
  symbol: string;
  name: string;
  form: string;
  period: string;
  qoq: number;
  priceChange: number;
};

export type CompanyNews = {
  symbol: string;
  lean: "positive" | "negative" | "mixed" | "unclear";
  headlines: Array<{ title: string; url: string }>;
};

export type Setup = {
  id: string;
  symbol: string;
  name: string;
  kind: Quote["kind"];
  stance: "enter" | "exit" | "wait";
  pattern: Pattern;
  title: string;
  score: number;
  last: number;
  above50: boolean;
  stop: number | null;
  target: number | null;
  exitHitRate: number | null;
  exitSamples: number;
  exitRight: number;
  exitBaseRate: number | null;
  upOdds: number | null;
  why: string;
  /** The date of the last daily close the row was read on (an unfinished session's bar is never used). */
  day?: string | null;
  /** Descriptions shown on the row (none is a tested signal): 14-day RSI, distance from the 20- and 50-day averages, and the average daily move as a share of price. */
  rsi?: number | null;
  vs20?: number | null;
  vs50?: number | null;
  atrPct?: number | null;
  /** About three months of the finished daily closes the row was read on, for its Patterns thumbnail (tabs-upgrade.ts thumbCloses). */
  thumb?: number[];
};

export type BoardRow = {
  label: string;
  crowd: number;
  volume: number;
  forecast?: boolean;
  /** The contract's exchange ticker and closing time, so its price can be graded later. */
  ticker?: string;
  closes?: string;
  /** The site's own probability for this contract, when it has one. */
  ours?: number | null;
};
export type BoardCard = {
  id: string;
  group: string;
  title: string;
  when: string;
  rows: BoardRow[];
  ours: string | null;
  players: string | null;
  forecastF?: number | null;
  /**
   * weak4 (owner 2026-12-24): the monthly rain cards' own price-free chance per contract (register
   * 2026-12-24-weak4-rain-month-forward, src/lib/weak4/rain-month.ts), written to the ledger only; no page shows it.
   */
  rain?: { byTicker: Record<string, RainLedgerFields>; why: string | null; why2?: string | null };
  /**
   * models9 (register 2026-12-26-models9-gtemp-ytd-forward, src/lib/models9/gtemp-ytd.ts): the yearly global
   * temperature card's own price-free chance per contract, written to the ledger only; no page shows the chance.
   */
  gtemp?: { byTicker: Record<string, GtempFields & Gtemp2Fields> };
};
/**
 * v1's fields (null oursRain when v1 is silent) and, weak7, rain-month-v2's (register
 * 2026-12-24-weak7-rain-month-normals-forward, src/lib/weak7/rain-month-v2.ts), both ledger only.
 */
export type RainLedgerFields =
  | { oursRain: number; rainSoFar: number; rainGrid: number; rainDaysLeft: number; oursRain2?: number; rainNormal?: number; rainGridLast?: string; rainShape2?: number }
  | { oursRain: null; oursRain2: number; rainNormal: number; rainGridLast: string; rainShape2: number; rainDaysLeft: number };

export type BtcPulse = {
  last: number;
  /** Open of the 15-minute window that is running now. */
  line: number;
  settle: string;
  /** null when there was too little history to fit and score an estimate. */
  model: BtcModel | null;
  days: number;
};

const NAMES: Array<[string, string]> = [
  ["SPY", "S&P 500"], ["QQQ", "Nasdaq 100"], ["IWM", "Russell 2000"], ["DIA", "Dow"],
  ["GLD", "Gold"], ["SLV", "Silver"], ["USO", "Oil"], ["TLT", "Long Treasuries"],
  ["XLF", "Financials"], ["XLE", "Energy"], ["XLK", "Technology"], ["XLV", "Health care"],
  ["SMH", "Semiconductors"], ["HYG", "High yield"], ["LQD", "Investment grade"], ["UNG", "Natural gas fund"],
  ["AAPL", "Apple"], ["MSFT", "Microsoft"], ["NVDA", "NVIDIA"], ["AMZN", "Amazon"],
  ["META", "Meta"], ["GOOGL", "Alphabet"], ["AVGO", "Broadcom"], ["TSLA", "Tesla"],
  ["AMD", "AMD"], ["JPM", "JPMorgan"], ["LLY", "Eli Lilly"], ["JNJ", "Johnson & Johnson"],
  ["XOM", "Exxon"], ["UNH", "UnitedHealth"], ["COST", "Costco"], ["WMT", "Walmart"],
  ["ABBV", "AbbVie"], ["ZTS", "Zoetis"], ["ITW", "Illinois Tool"], ["PEP", "Pepsi"],
  ["MA", "Mastercard"], ["TMUS", "T-Mobile"], ["ORCL", "Oracle"], ["PLTR", "Palantir"],
  ["CAT", "Caterpillar"], ["HD", "Home Depot"], ["GS", "Goldman Sachs"], ["BAC", "Bank of America"],
  ["NFLX", "Netflix"], ["CRM", "Salesforce"], ["DIS", "Disney"], ["BA", "Boeing"],
  ["NKE", "Nike"], ["MU", "Micron"], ["PANW", "Palo Alto"], ["TSM", "TSMC"],
  ["ASML", "ASML"], ["LMT", "Lockheed"], ["GE", "GE Aerospace"], ["COP", "ConocoPhillips"],
  ["VLO", "Valero"], ["KO", "Coca-Cola"], ["MCD", "McDonald's"], ["HON", "Honeywell"],
  ["UNP", "Union Pacific"], ["LOW", "Lowe's"], ["AMAT", "Applied Materials"], ["QCOM", "Qualcomm"],
  ["INTU", "Intuit"], ["BKNG", "Booking"], ["NEE", "NextEra"], ["IBIT", "Bitcoin ETF"],
  ["EEM", "Emerging markets"], ["FXI", "China"], ["DBC", "Commodities"], ["FCX", "Freeport"],
];

const MORE: Array<[string, string]> = [
  ["VTI", "Total market"], ["EFA", "Developed markets"], ["EWJ", "Japan"], ["EWZ", "Brazil"],
  ["VNQ", "Real estate"], ["XBI", "Biotech"], ["XOP", "Oil producers"], ["KRE", "Regional banks"],
  ["GDX", "Gold miners"], ["BITO", "Bitcoin futures"], ["ETHA", "Ether ETF"], ["UUP", "US dollar"],
  ["XLY", "Discretionary"], ["XLP", "Staples"], ["XLU", "Utilities"], ["XLB", "Materials"],
  ["PG", "Procter & Gamble"], ["MRK", "Merck"], ["CVX", "Chevron"], ["WFC", "Wells Fargo"],
  ["AXP", "American Express"], ["SBUX", "Starbucks"], ["LIN", "Linde"], ["ACN", "Accenture"],
  ["BLK", "BlackRock"], ["NOW", "ServiceNow"], ["ADBE", "Adobe"], ["CSCO", "Cisco"],
  ["IBM", "IBM"], ["INTC", "Intel"], ["PFE", "Pfizer"], ["ABT", "Abbott"],
];

const MORE2: Array<[string, string]> = [
  ["BRK-B", "Berkshire"], ["V", "Visa"], ["PYPL", "PayPal"], ["UBER", "Uber"], ["ABNB", "Airbnb"],
  ["CRWD", "CrowdStrike"], ["DDOG", "Datadog"], ["SNOW", "Snowflake"], ["NET", "Cloudflare"], ["ANET", "Arista"],
  ["TXN", "Texas Instruments"], ["KLAC", "KLA"], ["LRCX", "Lam Research"], ["SNPS", "Synopsys"], ["CDNS", "Cadence"],
  ["AMGN", "Amgen"], ["GILD", "Gilead"], ["REGN", "Regeneron"], ["VRTX", "Vertex"], ["TMO", "Thermo Fisher"],
  ["DHR", "Danaher"], ["ISRG", "Intuitive Surgical"], ["SYK", "Stryker"], ["CVS", "CVS"], ["CI", "Cigna"],
  ["DE", "Deere"], ["ETN", "Eaton"], ["UPS", "UPS"], ["FDX", "FedEx"], ["NUE", "Nucor"],
  ["SHW", "Sherwin-Williams"], ["APD", "Air Products"], ["EOG", "EOG"], ["SLB", "SLB"], ["MPC", "Marathon Petroleum"],
  ["NEM", "Newmont"], ["SO", "Southern"], ["DUK", "Duke Energy"], ["PLD", "Prologis"], ["AMT", "American Tower"],
  ["EQIX", "Equinix"], ["SPG", "Simon"], ["MS", "Morgan Stanley"], ["C", "Citigroup"], ["SCHW", "Schwab"],
  ["SPGI", "S&P Global"], ["CME", "CME"], ["CB", "Chubb"], ["PGR", "Progressive"], ["PM", "Philip Morris"],
  ["MO", "Altria"], ["CL", "Colgate"], ["MDLZ", "Mondelez"], ["TGT", "Target"], ["TJX", "TJX"],
  ["CMG", "Chipotle"], ["MAR", "Marriott"], ["DAL", "Delta"], ["LULU", "Lululemon"], ["BMY", "Bristol-Myers"],
  ["MDT", "Medtronic"], ["SOXX", "Semiconductor ETF"], ["IGV", "Software ETF"], ["XLC", "Communication"],
  ["XLRE", "Real estate sector"], ["KWEB", "China internet"], ["ARKK", "ARK Innovation"], ["SCHD", "Dividend ETF"],
  ["VEA", "Developed ex-US"], ["VWO", "Emerging ETF"], ["IEF", "7-10y Treasuries"], ["SHY", "Short Treasuries"],
  ["TIP", "Inflation bonds"], ["EMB", "EM bonds"], ["DBA", "Agriculture"], ["CPER", "Copper"],
  ["WEAT", "Wheat"], ["CORN", "Corn"], ["PPLT", "Platinum"], ["TAN", "Solar"], ["OIH", "Oil services"],
  ["JETS", "Airlines"], ["XRT", "Retail"], ["XHB", "Homebuilders"], ["IEMG", "Core emerging"],
  ["BABA", "Alibaba"], ["TM", "Toyota"], ["SHEL", "Shell"], ["BP", "BP"],
  ["RIO", "Rio Tinto"], ["BHP", "BHP"], ["AZN", "AstraZeneca"], ["NVS", "Novartis"],
  ["SAP", "SAP"], ["MELI", "Mercado Libre"], ["SHOP", "Shopify"], ["ARM", "Arm"],
  ["FTNT", "Fortinet"], ["ZS", "Zscaler"], ["ITB", "Home construction"], ["XLI", "Industrials"],
  ["XME", "Metals miners"], ["VIG", "Dividend growth"], ["SONY", "Sony"],
];

// Yahoo files a few coins under a numbered symbol; the plain one is either empty or a different, dead token
// (TON-USD there is "TON Token", not Toncoin). The board id stays the exchange's own (TON-USD on Coinbase).
// Toncoin has no daily history on Yahoo under any symbol, so its bars come from Coinbase's own daily candles
// (about 350 days; the history is shorter than the other coins' and the page says where it is from).
// Coins added on 2026-12-05 outside the long-established few (src/lib/market-lists.ts YAHOO_PLAIN_COINS) read
// Coinbase's candles too: a wrong coin's history under a right coin's name is the worst outcome.
const COINBASE_BARS = new Set(["TON-USD", ...COINBASE_ONLY_COINS]);
const YAHOO_COIN: Record<string, string> = { "UNI-USD": "UNI7083-USD", "APT-USD": "APT21794-USD", "SUI-USD": "SUI20947-USD" };
export const yahooCoin = (id: string): string => YAHOO_COIN[id] ?? id;

const COINS = [
  { symbol: "BTC-USD", label: "BTC", name: "Bitcoin" },
  { symbol: "ETH-USD", label: "ETH", name: "Ethereum" },
  { symbol: "SOL-USD", label: "SOL", name: "Solana" },
  { symbol: "XRP-USD", label: "XRP", name: "XRP" },
  { symbol: "BNB-USD", label: "BNB", name: "BNB" },
  { symbol: "DOGE-USD", label: "DOGE", name: "Dogecoin" },
  { symbol: "LINK-USD", label: "LINK", name: "Chainlink" },
  { symbol: "ADA-USD", label: "ADA", name: "Cardano" },
  { symbol: "AVAX-USD", label: "AVAX", name: "Avalanche" },
  { symbol: "DOT-USD", label: "DOT", name: "Polkadot" },
  { symbol: "LTC-USD", label: "LTC", name: "Litecoin" },
  { symbol: "BCH-USD", label: "BCH", name: "Bitcoin Cash" },
  { symbol: "UNI-USD", label: "UNI", name: "Uniswap" },
  { symbol: "ATOM-USD", label: "ATOM", name: "Cosmos" },
  { symbol: "NEAR-USD", label: "NEAR", name: "NEAR" },
  { symbol: "APT-USD", label: "APT", name: "Aptos" },
  { symbol: "SUI-USD", label: "SUI", name: "Sui" },
  { symbol: "TON-USD", label: "TON", name: "Toncoin" },
];

const FX = [
  { id: "EURUSD", symbol: "EUR", name: "Euro", yahoo: "EURUSD=X" },
  { id: "USDJPY", symbol: "JPY", name: "Yen", yahoo: "JPY=X" },
  { id: "GBPUSD", symbol: "GBP", name: "Pound", yahoo: "GBPUSD=X" },
  { id: "AUDUSD", symbol: "AUD", name: "Aussie", yahoo: "AUDUSD=X" },
  { id: "USDCHF", symbol: "CHF", name: "Swiss franc", yahoo: "USDCHF=X" },
  { id: "USDCAD", symbol: "CAD", name: "Canadian dollar", yahoo: "USDCAD=X" },
  { id: "NZDUSD", symbol: "NZD", name: "New Zealand dollar", yahoo: "NZDUSD=X" },
];

const FUTURES: Array<[string, string]> = [
  ["GC=F", "Gold futures"], ["SI=F", "Silver futures"], ["CL=F", "Crude oil"], ["NG=F", "Natural gas"],
  ["HG=F", "Copper"], ["ZC=F", "Corn futures"], ["ZW=F", "Wheat futures"], ["ZS=F", "Soybean futures"],
  ["ES=F", "S&P futures"], ["NQ=F", "Nasdaq futures"],
  ["RB=F", "Gasoline futures"], ["HO=F", "Heating oil"], ["ZN=F", "10-year note"], ["ZB=F", "Treasury bond"],
];

// NAMES, MORE, MORE2, COINS, FX and FUTURES above are the board as it stood before 2026-12-05 and stay frozen: the
// setups scan (SCAN), the collector (scoredBoardQuotes, which stores prices and entry/exit levels) and
// scripts/backtest-entry-open-close.mjs (which reads those six lists from this file's text) see only them.
// The lists below widen what the page shows, searches and opens; nothing scored reads them.
type BoardItem = { id: string; symbol: string; name: string; kind: Quote["kind"]; yahoo: string; group?: string; venue?: "kraken" | import("@/lib/venue-coins").CoinVenue };

const SCORED_BOARD_ITEMS = (): BoardItem[] => [
  ...NAMES.map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "equity" as const, yahoo: symbol })),
  ...MORE.map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "equity" as const, yahoo: symbol })),
  ...MORE2.map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "equity" as const, yahoo: symbol })),
  ...COINS.map((c) => ({ id: c.symbol, symbol: c.label, name: c.name, kind: "crypto" as const, yahoo: yahooCoin(c.symbol) })),
  ...FX.map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, kind: "fx" as const, yahoo: c.yahoo })),
  ...FUTURES.map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "futures" as const, yahoo: symbol })),
];

/** The group the every-listing file gives a ticker (its sector, or what kind of fund it is), for the board's own names. */
const LISTING_GROUP = new Map(EVERY_US_LISTING.map((row) => [row[0], row[2]]));
const ORIGINAL_EQUITY: BoardItem[] = [...NAMES, ...MORE, ...MORE2].map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "equity" as const, yahoo: symbol, ...(LISTING_GROUP.has(symbol) ? { group: LISTING_GROUP.get(symbol) } : {}) }));
const ADDED_ETF_ITEMS: BoardItem[] = ADDED_ETFS.map((e) => ({ id: e.symbol, symbol: e.symbol, name: e.name, kind: "equity" as const, yahoo: e.symbol, group: e.group as string }));

const WIDE_BOARD_ITEMS: BoardItem[] = [
  ...ORIGINAL_EQUITY,
  // Funds added 2026-12-07 (market-lists.ts ADDED_ETFS): sector, thematic, country, and leveraged/inverse, each labelled.
  ...ADDED_ETF_ITEMS,
  // Every other US stock and fund Pyth Pro carries (2026-12-07, src/lib/every-stock-data.ts), grouped by sector or
  // fund type; and the largest Toronto listings in CAD (market-lists.ts CANADA_TSX).
  ...everyListingItems(EVERY_US_LISTING, new Set([...ORIGINAL_EQUITY, ...ADDED_ETF_ITEMS].map((item) => item.id))).map((e) => ({ id: e.symbol, symbol: e.symbol, name: e.name, kind: "equity" as const, yahoo: e.symbol, group: e.group })),
  ...CANADA_TSX.map((e) => ({ id: e.symbol, symbol: e.symbol, name: e.name, kind: "equity" as const, yahoo: e.symbol, group: CANADA_GROUP })),
  // The largest listings of London, Frankfurt, Zurich, Tokyo, Hong Kong, Taipei, Sydney, Toronto (more), Mumbai and São
  // Paulo (2026-12-07, src/lib/world-exchanges.ts and world-listings-data.ts), in each exchange's own currency.
  ...worldListingItems(new Set(CANADA_TSX.map((e) => e.symbol))).map((e) => ({ id: e.id, symbol: e.symbol, name: e.name, kind: "equity" as const, yahoo: e.id, group: e.group })),
  ...[...COINS, ...ADDED_COINS].map((c) => ({ id: c.symbol, symbol: c.label, name: c.name, kind: "crypto" as const, yahoo: yahooCoin(c.symbol) })),
  // Every further coin with real dollar trading on Coinbase or Kraken (2026-12-07, market-lists.ts MORE_COIN_ITEMS).
  ...MORE_COIN_ITEMS.map((c) => ({ id: c.symbol, symbol: c.label, name: c.name, kind: "crypto" as const, yahoo: c.venue === "coinbase" ? c.symbol : `${c.venue}:${c.symbol}`, ...(c.venue === "coinbase" ? {} : { venue: c.venue }) })),
  ...FX.map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, kind: "fx" as const, yahoo: c.yahoo, group: "Majors" })),
  ...ADDED_FX.map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, kind: "fx" as const, yahoo: c.yahoo, group: c.group as string })),
  ...[...FUTURES, ...ADDED_FUTURES].map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "futures" as const, yahoo: symbol, group: FUTURES_GROUP[symbol] as string | undefined })),
  // World stock indexes and Treasury yields (2026-12-05, feeds round) sit with the futures: no company, no earnings.
  ...WORLD_INDEXES.map((x) => ({ id: x.id, symbol: x.id, name: x.name, kind: "futures" as const, yahoo: x.id, group: "World stock indexes" })),
  ...TREASURY_YIELDS.map((x) => ({ id: x.id, symbol: x.id, name: x.name, kind: "futures" as const, yahoo: x.id, group: "Treasury yields" })),
];

/** The widened board's items, one kind or all (scripts and tests; the page reads listBoard). */
export const wideBoardItems = (kind?: Quote["kind"] | null): BoardItem[] => (kind ? WIDE_BOARD_ITEMS.filter((item) => item.kind === kind) : WIDE_BOARD_ITEMS.slice());

/** Every market on the widened board, for the search box. */
export const BOARD_MARKETS: ListedMarket[] = WIDE_BOARD_ITEMS.map((item) => ({ id: item.id, symbol: item.symbol, name: item.name, kind: item.kind, group: item.group ?? "" }));

const ADDED_FX_YAHOO = new Map(ADDED_FX.map((c) => [c.id, c.yahoo]));

type KalshiMarket = {
  ticker?: string;
  event_ticker?: string;
  title?: string;
  yes_sub_title?: string;
  yes_bid_dollars?: string;
  yes_ask_dollars?: string;
  last_price_dollars?: string;
  volume_fp?: string;
  close_time?: string;
  floor_strike?: number | null;
  cap_strike?: number | null;
  strike_type?: string | null;
  /** The market's rule text (models9: the global temperature card reads which source it settles on). */
  rules_primary?: string;
  rules_secondary?: string;
};

async function kalshiGate(url: string): Promise<void> {
  if (!url.includes("kalshi.com")) return;
  const { hostTurn, refusedSince, hostOf } = await import("@/lib/bets-guard");
  if (refusedSince(hostOf(url)) != null) throw new Error("Upstream cooling off after a refusal");
  if (!(await hostTurn(url, 8000))) throw new Error("Upstream queue is full");
}

async function getJson(url: string, ms = 12000): Promise<unknown> {
  // Kalshi requests take their turn in the site-wide queue and respect a refusal's cooling-off time.
  await kalshiGate(url);
  const headers = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
  // Coinbase Exchange takes its turn with every other Coinbase reader at its published pace (polite-fetch.ts
  // HOST_MIN_GAP_MS, feeds round 3): the board's candle reads used to go out all at once beside the collector's.
  const res = /(^|\.)coinbase\.com\//.test(new URL(url).host + "/")
    ? await (await import("@/lib/polite-fetch")).politeFetch(url, { headers, timeoutMs: ms })
    : await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
  // kpm3-a: counted, with the wait Kalshi asks for, as every other Kalshi reader does; it was only paused here.
  if (url.includes("kalshi.com")) (await import("@/lib/bets-guard")).noteRefused(url, res.status, res.headers.get("retry-after"));
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json();
}

/** Daily candles from Coinbase Exchange, newest first on the wire: [time, low, high, open, close, volume]. */
async function coinbaseBars(id: string, clean = false): Promise<{ price: number; change: number; asOf: number; bars: Bar[]; badPrints?: number } | null> {
  const raw = (await getJson(`https://api.exchange.coinbase.com/products/${encodeURIComponent(id)}/candles?granularity=86400`)) as unknown;
  if (!Array.isArray(raw)) return null;
  const bars: Bar[] = [];
  for (const row of raw as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [t, l, h, o, c, v] = row as number[];
    if (![t, l, h, c].every((x) => typeof x === "number" && Number.isFinite(x)) || c <= 0) continue;
    const hi = Math.max(h, c);
    const lo = Math.min(l, c);
    bars.push({ t: t * 1000, c, h: hi, l: lo, ...(typeof o === "number" && o > 0 ? { o: Math.min(hi, Math.max(lo, o)) } : {}), ...(typeof v === "number" && Number.isFinite(v) && v >= 0 ? { v } : {}) });
  }
  bars.sort((a, b) => a.t - b.t);
  // Pages read the candles through the shared bad-print filter; the scored collector's read stays as it was.
  let badPrints = 0;
  if (clean) {
    const cleaned = cleanBars(bars);
    badPrints = cleaned.dropped.length;
    bars.splice(0, bars.length, ...cleaned.bars);
  }
  if (bars.length < 2) return null;
  const last = bars[bars.length - 1].c;
  const prev = bars[bars.length - 2].c;
  // The newest candle's own start time, not the time of this read: a stale feed must not look fresh (audit L2).
  // The candles are sorted oldest first above, so the newest is the last.
  // e2e1: the price is the close of the candle still trading, so it is stamped with this read's minute, held inside the
  // candle's own day (a candle from days ago keeps its day, so a stale feed still looks stale). Stamped at the candle's
  // start (00:00 UTC), every read of a day shared one price_points key (symbol, at) and only the first after midnight
  // was kept ("on conflict do nothing"): TON's stored price was one read a day, stamped up to 24 hours before it was read.
  const newestStart = bars[bars.length - 1].t;
  const readMinute = Math.floor(Date.now() / 60000) * 60000;
  const asOf = Number.isFinite(newestStart) ? Math.max(newestStart, Math.min(readMinute, newestStart + 86_400_000 - 60_000)) : readMinute;
  return { price: last, change: prev ? last / prev - 1 : 0, asOf, bars, badPrints };
}

/** Kraken's daily bars for one pair: [time, open, high, low, close, vwap, volume, count], oldest first; the last is today's. */
async function krakenBars(id: string): Promise<{ price: number; change: number; asOf: number; bars: Bar[]; badPrints?: number } | null> {
  const k = KRAKEN_PAIRS.get(id);
  if (!k) return null;
  const raw = (await getJson(`https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(k.pair)}&interval=1440`)) as { error?: string[]; result?: Record<string, unknown> };
  const rows = Object.entries(raw?.result ?? {}).find(([key]) => key !== "last")?.[1];
  if (!Array.isArray(rows)) return null;
  const bars: Bar[] = [];
  for (const row of rows as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [t, o, h, l, c, , v] = (row as Array<string | number>).map(Number);
    if (![t, h, l, c].every(Number.isFinite) || c <= 0) continue;
    const hi = Math.max(h, c);
    const lo = Math.min(l, c);
    bars.push({ t: t * 1000, c, h: hi, l: lo, ...(o > 0 ? { o: Math.min(hi, Math.max(lo, o)) } : {}), ...(Number.isFinite(v) && v >= 0 ? { v } : {}) });
  }
  const cleaned = cleanBars(bars);
  if (cleaned.bars.length < 2) return null;
  const last = cleaned.bars[cleaned.bars.length - 1];
  const prev = cleaned.bars[cleaned.bars.length - 2].c;
  // The newest bar's own start (00:00 UTC of its day), never the time of this read.
  return { price: last.c, change: prev ? last.c / prev - 1 : 0, asOf: last.t, bars: cleaned.bars, badPrints: cleaned.dropped.length };
}

/** tabs9: a Kraken coin's daily closes (the same read as its page's chart), for the coins' Signal step. [] when Kraken has none. */
export async function krakenDailyCloses(id: string): Promise<Array<{ day: string; close: number }>> {
  const got = await krakenBars(id);
  return (got?.bars ?? []).map((b) => ({ day: new Date(b.t).toISOString().slice(0, 10), close: b.c }));
}

/** Kraken's ticker for the board's Kraken coins, in one request: last trade and the change since today's open (00:00 UTC). */
async function krakenDay(items: BoardItem[]): Promise<Map<string, { price: number; change: number }>> {
  const out = new Map<string, { price: number; change: number }>();
  const pairs = items.map((item) => KRAKEN_PAIRS.get(item.id)).filter((k): k is { pair: string; key: string } => k != null);
  if (!pairs.length) return out;
  const raw = (await getJson(`https://api.kraken.com/0/public/Ticker?pair=${pairs.map((k) => encodeURIComponent(k.pair)).join(",")}`)) as { result?: Record<string, { c?: string[]; o?: string }> };
  for (const item of items) {
    const k = KRAKEN_PAIRS.get(item.id);
    const t = k ? raw?.result?.[k.key] : undefined;
    const price = Number(t?.c?.[0]);
    const open = Number(t?.o);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(open) && open > 0) out.set(item.id, { price, change: price / open - 1 });
  }
  return out;
}

/** weak46: the board's Kraken coins' prices now, one request, for the half-hourly sample the nudge keeps. */
export const krakenBoardPrices = () => krakenDay(WIDE_BOARD_ITEMS.filter((item) => item.venue === "kraken"));

/** A market's daily bars from the source that actually carries it. */
async function barsOf(yahoo: string): Promise<ChartRead | null> {
  if (COINBASE_BARS.has(yahoo)) return coinbaseBars(yahoo, true);
  return yahooChart(yahoo);
}

export type ChartRead = { price: number; change: number; asOf: number; bars: Bar[]; badPrints?: number; timezone?: string | null; events?: BarEvents; meta?: SeriesMeta | null };
/** Ten years of daily bars, one request to Yahoo. */
export async function yahooChart(yahoo: string): Promise<ChartRead | null> {
  const raw = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=1d&range=10y&events=div%2Csplit`);
  const parsed = yahooBars(raw);
  return parsed ? { ...parsed, meta: seriesMetaOf(raw) } : null;
}

/**
 * Daily bars from Yahoo's chart answer through the shared bad-print filter (src/lib/price-quality.ts): no close of
 * zero or below, no repeated or out-of-order times, no one-day spike five times (or a fifth of) both neighbours.
 * The price is the newest bar's close and asOf that bar's time; the latest trade, when Yahoo gives one that passes
 * the check against that close, replaces both.
 */
function yahooBars(raw: unknown): { price: number; change: number; asOf: number; bars: Bar[]; badPrints: number; timezone: string | null; events: BarEvents } | null {
  const parsed = parseYahooDaily(raw);
  if (!parsed || parsed.bars.length < 2) return null;
  const bars = parsed.bars as Bar[];
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2].c;
  return { price: last.c, change: prev ? last.c / prev - 1 : 0, asOf: last.t, bars, badPrints: parsed.dropped.length, timezone: parsed.timezone, events: parsed.events };
}

/** The scored collector's parser, exactly as it read Yahoo before 2026-12-05 (no filter), so stored prices do not move. */
function yahooBarsAsBefore(raw: unknown): { price: number; change: number; asOf: number; bars: Bar[] } | null {
  const chart = (raw as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> } }> } }).chart;
  const result = chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0];
  const closes = quote?.close ?? [];
  const stamps = result?.timestamp ?? [];
  const bars: Bar[] = [];
  for (let i = 0; i < stamps.length; i++) {
    const c = closes[i];
    if (c == null || !Number.isFinite(c)) continue;
    const h = quote?.high?.[i];
    const l = quote?.low?.[i];
    // A high under the close or a low over it is a bad print; the close bounds both.
    if (h != null && l != null && h > 0 && l > 0) bars.push({ t: stamps[i] * 1000, c, h: Math.max(h, c), l: Math.min(l, c) });
    else bars.push({ t: stamps[i] * 1000, c });
  }
  if (bars.length < 2) return null;
  const last = bars[bars.length - 1].c;
  const prev = bars[bars.length - 2].c;
  return { price: last, change: prev ? last / prev - 1 : 0, asOf: bars[bars.length - 1].t, bars };
}

/**
 * src21-c: the same bars for a page's chart, one read of Yahoo shared by every server instance: 15 seconds while the
 * market trades, up to an hour once its exchange has closed (src21/copies.ts). `readAt` is when Yahoo was really asked.
 */
async function pageBarsOf(yahoo: string): Promise<(ChartRead & { readAt?: number }) | null> {
  if (COINBASE_BARS.has(yahoo)) return barsOf(yahoo);
  const [shared, { COPY_NAME }] = await Promise.all([import("@/lib/src21/copies.server"), import("@/lib/src21/copies")]);
  const origin = await shared.pageOrigin();
  const name = `chart:${yahoo}`;
  if (!origin || !COPY_NAME.test(name)) return barsOf(yahoo);
  try {
    const copy = await shared.sharedCopy<ChartRead>(name, origin);
    // A copy of the object: the caller lays older bars in front of these.
    return { ...copy.data, readAt: copy.at };
  } catch (e) {
    if (e instanceof shared.NoAnswer) return null;
    throw e;
  }
}

/**
 * One symbol's latest quote. `checked` (pages): a price that fails the check against its previous close is not used,
 * and a missing trade time stays missing (never 1970). Unchecked is the scored collector's read, as before.
 */
async function quoteOf(yahoo: string, checked = false): Promise<{ price: number; change: number; asOf?: number } | null> {
  try {
    const raw = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=1m&range=1d`);
    const meta = (raw as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; regularMarketTime?: number } }> } }).chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.chartPreviousClose ?? meta?.previousClose;
    if (price != null && Number.isFinite(price) && prev && (!checked || quoteCheck(price, prev).ok)) {
      const time = (meta?.regularMarketTime ?? 0) * 1000;
      return { price, change: price / prev - 1, asOf: checked ? (sourceTime(time) ?? undefined) : time };
    }
    const parsed = checked ? yahooBars(raw) : yahooBarsAsBefore(raw);
    return parsed ? { price: parsed.price, change: parsed.change, asOf: parsed.asOf } : null;
  } catch {
    return null;
  }
}

/** Batched latest quotes. `checked` (pages): the quote check and no 1970 times, as quoteOf. */
async function sparkMap(symbols: string[], checked = false): Promise<Map<string, { price: number; change: number; asOf?: number }>> {
  const out = new Map<string, { price: number; change: number; asOf?: number }>();
  const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map((symbol) => encodeURIComponent(symbol)).join(",")}&range=1d&interval=1m`;
  const data = (await getJson(url)) as {
    spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; regularMarketTime?: number } }> }> };
  };
  for (const row of data.spark?.result ?? []) {
    const meta = row.response?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.chartPreviousClose ?? meta?.previousClose;
    if (!row.symbol || price == null || !Number.isFinite(price) || !prev) continue;
    if (checked && !quoteCheck(price, prev).ok) continue;
    const time = (meta?.regularMarketTime ?? 0) * 1000;
    out.set(row.symbol, { price, change: price / prev - 1, asOf: checked ? (sourceTime(time) ?? undefined) : time });
  }
  return out;
}

/**
 * The board as it stood before 2026-12-05, quoted exactly as listBoard quoted it then (no cache). The collector
 * (src/lib/ledger.server.ts) stores these prices and writes entry and exit levels for these markets, so its list and
 * its reads stay as they were.
 */
export async function scoredBoardQuotes(): Promise<Quote[]> {
  const items = SCORED_BOARD_ITEMS();
  const rows: Quote[] = [];
  const chunks: typeof items[] = [];
  for (let i = 0; i < items.length; i += 20) chunks.push(items.slice(i, i + 20));
  const maps = await Promise.all(chunks.map(async (chunk) => {
    try {
      return await sparkMap(chunk.map((item) => item.yahoo));
    } catch {
      return new Map<string, { price: number; change: number; asOf?: number }>();
    }
  }));
  const latest = new Map<string, { price: number; change: number; asOf?: number }>();
  for (const map of maps) for (const [symbol, quote] of map) latest.set(symbol, quote);
  const part = await Promise.all(items.map(async (item) => {
    const fromExchange = COINBASE_BARS.has(item.yahoo) ? await coinbaseBars(item.yahoo).catch(() => null) : null;
    const q = fromExchange ?? (COINBASE_BARS.has(item.yahoo) ? null : latest.get(item.yahoo) ?? (await quoteOf(item.yahoo)));
    return q ? { id: item.id, symbol: item.symbol, name: item.name, kind: item.kind, price: q.price, change: q.change, asOf: q.asOf, feed: COINBASE_BARS.has(item.yahoo) ? undefined : item.yahoo } : null;
    // No Yahoo feed is handed out for a coin Yahoo does not carry, so nothing downstream reads the wrong token's history.
  }));
  rows.push(...part.filter((row): row is NonNullable<(typeof part)[number]> => row != null));
  rows.sort((a, b) => a.symbol.localeCompare(b.symbol));
  return rows;
}

/** How long a board answer is reused for every viewer, in this server's memory and in the kv table. */
const BOARD_TTL_MS = 60_000;
/** Yahoo chart requests a refresh may spend on symbols the batched read left out. */
const BOARD_FALLBACKS = 10;
const BOARD_KINDS: Array<Quote["kind"]> = ["equity", "crypto", "fx", "futures"];
const boardMemo = new Map<string, { at: number; rows: Quote[] }>();
const boardPending = new Map<string, Promise<Quote[]>>();

/** Coinbase's 24-hour summary for every product, in one request: last trade and the price 24 hours before. */
async function coinbaseDay(): Promise<Map<string, { price: number; change: number }>> {
  const out = new Map<string, { price: number; change: number }>();
  const raw = (await getJson("https://api.exchange.coinbase.com/products/stats")) as Record<string, { stats_24hour?: { open?: string; last?: string } } | undefined>;
  for (const [id, row] of Object.entries(raw ?? {})) {
    const price = Number(row?.stats_24hour?.last);
    const open = Number(row?.stats_24hour?.open);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(open) && open > 0) out.set(id, { price, change: price / open - 1 });
  }
  return out;
}

/**
 * Quotes for the widened board. Yahoo's batched read takes 20 symbols a request; symbols it leaves out get at most
 * BOARD_FALLBACKS single reads. Coins whose prices come from Coinbase share one request for all of them, and their
 * change is over the last 24 hours (Coinbase's day summary), not since a daily close.
 */
export async function quoteWide(items: BoardItem[], opts: { db?: boolean; origin?: string; shared?: string | null } = {}): Promise<Quote[]> {
  const fromKraken = items.filter((item) => item.venue === "kraken");
  // e2e13: a server that has just started asks for the coins' prices a day ago now, beside the outside reads below, and
  // uses them if they are in when those are done. Never waited for.
  const coinBase = fromKraken.length ? await import("@/lib/e2e3/coin-day-base.server") : null;
  coinBase?.primeCoinBases(Date.now(), { db: opts.db !== false, origin: opts.origin });
  // e2e14: the same for the closes a finished future is measured from (futures-session-prev.server.ts).
  const futures = items.filter((item) => item.yahoo.endsWith("=F")).map((item) => item.yahoo);
  const closes = futures.length ? await import("@/lib/futures-session-prev.server") : null;
  closes?.primeSessionPrevs(futures, Date.now(), { db: opts.db !== false, origin: opts.origin });
  // Coins from the further exchanges (feeds round 4): one all-pairs read a venue, kept two minutes (venue-coins.server.ts).
  const fromVenue = items.filter((item) => item.venue != null && item.venue !== "kraken" && VENUE_PAIRS.has(item.id));
  const fromYahoo = items.filter((item) => !COINBASE_BARS.has(item.yahoo) && item.venue == null);
  const fromCoinbase = items.filter((item) => COINBASE_BARS.has(item.yahoo));
  const chunks: BoardItem[][] = [];
  for (let i = 0; i < fromYahoo.length; i += 20) chunks.push(fromYahoo.slice(i, i + 20));
  const venuePrices = fromVenue.length
    ? await (await import("@/lib/venue-coins.server")).venueReader.venueDay(fromVenue.map((item) => ({ id: item.id, venue: VENUE_PAIRS.get(item.id)!.venue, pair: VENUE_PAIRS.get(item.id)!.pair }))).catch(() => new Map<string, { price: number; change: number; asOf: number }>())
    : new Map<string, { price: number; change: number; asOf: number }>();
  // src21-c: on the site itself each exchange's prices come from one copy every instance shares (src21/copies.ts).
  const shared = opts.shared ? await Promise.all([import("@/lib/src21/copies"), import("@/lib/src21/copies.server")]) : null;
  const [parts, maps, day, kraken] = await Promise.all([
    shared ? shared[1].sharedBoard([...new Set(fromYahoo.map((item) => shared[0].boardGroup(item)))], opts.shared!) : Promise.resolve([]),
    Promise.all((shared ? [] : chunks).map((chunk) => sparkMap(chunk.map((item) => item.yahoo), true).catch(() => new Map<string, { price: number; change: number; asOf?: number }>()))),
    // e2e3: the same one request also gives the Yahoo-priced coins their 24-hour change (every board that holds those
    // coins holds the Coinbase ones too, so this asks Coinbase nothing more).
    fromCoinbase.length ? coinbaseDay().catch(() => new Map<string, { price: number; change: number }>()) : Promise.resolve(new Map<string, { price: number; change: number }>()),
    fromKraken.length ? krakenDay(fromKraken).catch(() => new Map<string, { price: number; change: number }>()) : Promise.resolve(new Map<string, { price: number; change: number }>()),
  ]);
  const latest = new Map<string, { price: number; change: number; asOf?: number }>();
  for (const map of maps) for (const [symbol, quote] of map) latest.set(symbol, quote);
  const read = new Map<string, { at: number; rest: boolean }>();
  for (const part of parts) for (const [symbol, price, change, asOf] of part.data.rows) {
    latest.set(symbol, { price, change, asOf: asOf ?? undefined });
    read.set(symbol, { at: part.at, rest: shared![0].isRest(part) });
  }
  const missing = shared ? [] : fromYahoo.filter((item) => !latest.has(item.yahoo)).slice(0, BOARD_FALLBACKS);
  for (const item of missing) {
    const q = await quoteOf(item.yahoo, true);
    if (q) latest.set(item.yahoo, q);
  }
  // accuracy2: while a session trades, Yahoo's previous close is the settlement before it, of the same contract: kept per
  // symbol, and what the day's change is measured from once the session is over (settleFutures, below).
  const readAt = Date.now();
  const { sessionPrevOf } = await import("@/lib/futures-prior");
  if (closes) {
    // Futures are one group, so a shared copy's read time is the same for all of them (src21-c).
    const notedAt = read.get(futures[0])?.at ?? readAt;
    closes.noteSessionPrevs(futures.map((s) => [s, sessionPrevOf(latest.get(s), notedAt)] as const), notedAt);
    // Not awaited: no answer waits on the database; inside its window the kv copy is merged in for the next answer.
    void closes.syncSessionPrevs(readAt, { db: opts.db !== false });
  }
  const minute = Math.floor(Date.now() / 60000) * 60000;
  // e2e3 (item G): Kraken's ticker counts from 00:00 UTC; the board's own half-hourly samples give the price a day back.
  const { base24, coinbase24 } = await import("@/lib/e2e3/coin-day-base");
  if (coinBase) {
    coinBase.noteCoinSamples([...kraken].map(([id, q]) => [id, minute, q.price] as const), minute);
    void coinBase.syncCoinSamples(minute, { db: opts.db !== false });
  }
  const rows: Quote[] = [];
  for (const item of items) {
    const viaCoinbase = COINBASE_BARS.has(item.yahoo);
    const viaKraken = item.venue === "kraken";
    // Coinbase's day summary and Kraken's ticker carry no trade time: the time shown is the read's minute.
    const viaVenue = item.venue != null && !viaKraken;
    const q = viaVenue ? (venuePrices.get(item.id) ?? null) : viaKraken ? (kraken.get(item.id) ? { ...kraken.get(item.id)!, asOf: minute } : null) : viaCoinbase ? (day.get(item.id) ? { ...day.get(item.id)!, asOf: minute } : null) : latest.get(item.yahoo) ?? null;
    if (!q || !Number.isFinite(q.price) || !Number.isFinite(q.change)) continue;
    let dayBasis: Quote["dayBasis"];
    let change = q.change;
    if (item.kind === "crypto") {
      if (viaCoinbase || viaVenue) dayBasis = "rolling-24h";
      else if (viaKraken) {
        const b = coinBase ? base24(coinBase.heldCoinSamples(), item.id, minute) : null;
        if (b) change = q.price / b.price - 1;
        dayBasis = b ? "rolling-24h" : "utc-day";
      } else {
        const c24 = coinbase24(q.price, day.get(item.id));
        if (c24 != null) change = c24;
        dayBasis = c24 != null ? "rolling-24h" : "utc-day";
      }
    }
    // No Yahoo feed is handed out for a coin read from Coinbase, so nothing downstream reads the wrong token's history.
    const row: Quote = { id: item.id, symbol: item.symbol, name: item.name, kind: item.kind, price: q.price, change, asOf: q.asOf, feed: viaCoinbase || viaKraken || viaVenue ? undefined : item.yahoo };
    if (dayBasis) row.dayBasis = dayBasis;
    const source = viaCoinbase || viaKraken || viaVenue ? undefined : read.get(item.yahoo);
    if (source) row.readAt = source.at;
    if (source?.rest) row.rest = true;
    if (item.group) row.group = item.group;
    if (viaCoinbase || viaKraken || viaVenue) row.readTime = true;
    if (viaKraken) row.venue = "kraken";
    else if (viaVenue) row.venue = item.venue;
    rows.push(row);
  }
  rows.sort((a, b) => a.symbol.localeCompare(b.symbol));
  return closes ? withSessionCloses(rows) : rows;
}

/** e2e14: finished futures measured from the closes this server holds now, or marked "since last trade" (futures-prior.ts). */
async function withSessionCloses(rows: Quote[]): Promise<Quote[]> {
  const [{ settleFutures }, { heldSessionPrevs }, { SAME_CONTRACT }] = await Promise.all([import("@/lib/futures-prior"), import("@/lib/futures-session-prev.server"), import("@/lib/signals/same-contract")]);
  return settleFutures(rows, heldSessionPrevs(), Date.now(), SAME_CONTRACT);
}

/** src21-c: one group of the board's Yahoo prices (an exchange's listings, or a kind), read once for every instance. */
export async function boardPart(group: string): Promise<import("@/lib/src21/copies").BoardPart | null> {
  const { boardGroup } = await import("@/lib/src21/copies");
  const symbols = WIDE_BOARD_ITEMS.filter((item) => item.venue == null && !COINBASE_BARS.has(item.yahoo) && boardGroup(item) === group).map((item) => item.yahoo);
  if (!symbols.length) return null;
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  let failed = 0;
  const maps = await Promise.all(chunks.map((chunk) => sparkMap(chunk, true).catch(() => (failed++, null))));
  const got = new Map<string, { price: number; change: number; asOf?: number }>();
  for (const map of maps) for (const [symbol, quote] of map ?? []) got.set(symbol, quote);
  // As before, a few symbols the batch left out are asked for alone; not when whole requests are failing.
  if (failed <= 1) for (const symbol of symbols.filter((s) => !got.has(s)).slice(0, BOARD_FALLBACKS)) {
    const q = await quoteOf(symbol, true);
    if (q) got.set(symbol, q);
  }
  if (!got.size) return null;
  return { rows: [...got].map(([symbol, q]) => [symbol, q.price, q.change, q.asOf ?? null]), missing: symbols.filter((s) => !got.has(s)).length, failed };
}

async function readBoardKv(key: string): Promise<{ at: number; rows: Quote[] } | null> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    const value = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { at?: number; rows?: Quote[] } | undefined;
    return value && typeof value.at === "number" && Array.isArray(value.rows) ? { at: value.at, rows: value.rows } : null;
  } catch {
    return null;
  }
}

async function writeBoardKv(key: string, value: { at: number; rows: Quote[] }): Promise<void> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch {
    /* the memory copy still serves this instance */
  }
}

/** When this instance last wrote the board's kv copy from the fast lane (it writes only inside the database window). */
const boardKvWritten = new Map<string, number>();

/**
 * The widened board for one kind or all of them, shared by every viewer for a minute. With `fast` (the fast lane,
 * /api/quotes?board=…), nothing on the request path waits on the database: the kv copy is not read (the edge cache
 * shares the answer between instances instead) and is written only inside the database window (fast-lane.ts
 * boardKvWriteDue), where the daily health check still finds it. With `store: false` (the market-hours refresh) it is
 * never written. `origin` is the site's own address, where the edge keeps the coins' prices a day ago (e2e13).
 */
export async function wideBoard(kind: Quote["kind"] | null, opts: { fast?: boolean; store?: boolean; origin?: string } = {}): Promise<Quote[]> {
  // src21-c: on the site's own address the board is put together from the shared copies, kept apart in this memory from
  // the reads made without one (the collector's), which ask Yahoo themselves as they always have.
  const shared = opts.origin ? (await import("@/lib/src21/copies.server")).sharedOrigin(opts.origin) : null;
  const memoKey = (k: string) => (shared ? `shared:${k}` : k);
  const key = memoKey(kind ?? "all");
  const now = Date.now();
  const fresh = (hit: { at: number } | null | undefined) => hit != null && now - hit.at < BOARD_TTL_MS && now >= hit.at;
  // e2e13: day-back prices that arrived after a kept answer was made still reach the viewers it is shared with.
  const based = async (kept: Quote[]) => {
    const rows = kept.some((r) => r.sinceLastTrade) ? await withSessionCloses(kept) : kept;
    if (!rows.some((r) => r.venue === "kraken" && r.dayBasis === "utc-day")) return rows;
    const [{ heldCoinSamples }, { rebase24 }] = await Promise.all([import("@/lib/e2e3/coin-day-base.server"), import("@/lib/e2e3/coin-day-base")]);
    return rebase24(rows, heldCoinSamples());
  };
  const own = boardMemo.get(key);
  if (fresh(own)) return based(own!.rows);
  // A whole-board answer already in hand covers any one kind.
  const whole = boardMemo.get(memoKey("all"));
  if (kind && fresh(whole)) return based(whole!.rows.filter((row) => row.kind === kind));
  const pending = boardPending.get(key);
  if (pending) return pending;
  const job = (async () => {
    const kvKey = `board-quotes:v1:${kind ?? "all"}`;
    if (!opts.fast) {
      const stored = await readBoardKv(kvKey);
      if (fresh(stored) && stored!.rows.length) {
        boardMemo.set(key, stored!);
        return stored!.rows;
      }
    }
    const rows = await quoteWide(kind ? WIDE_BOARD_ITEMS.filter((item) => item.kind === kind) : WIDE_BOARD_ITEMS, { db: opts.store !== false, origin: opts.origin, shared });
    if (rows.length) {
      // A shared board is as old as its oldest live read, so sharing never lets a price outlive its minute.
      const entry = { at: Math.min(Date.now(), ...rows.filter((r) => r.readAt != null && !r.rest).map((r) => r.readAt!)), rows };
      boardMemo.set(key, entry);
      // The stored copy waits for the coins' prices a day ago; the fast lane's own answer never does.
      const settle = async () => {
        const { withCoinBases } = await import("@/lib/e2e3/coin-day-base.server");
        // e2e14: and for the futures' settlements (the merge under way, or one started now inside the window).
        const { syncSessionPrevs } = await import("@/lib/futures-session-prev.server");
        await syncSessionPrevs(entry.at, { db: true });
        const settled = await withSessionCloses(entry.rows).catch(() => entry.rows);
        const based = { at: entry.at, rows: await withCoinBases(settled, entry.at).catch(() => settled) };
        if (boardMemo.get(key) === entry) boardMemo.set(key, based);
        await writeBoardKv(kvKey, based);
        return based.rows;
      };
      if (!opts.fast) return await settle();
      if (opts.store !== false && boardKvWriteDue(entry.at, boardKvWritten.get(kvKey) ?? null)) {
        boardKvWritten.set(kvKey, entry.at);
        // Not awaited: the answer does not wait on the database. The host is asked to finish it after the answer.
        const { hostDefer } = await import("@/lib/stored-answer.server");
        hostDefer(settle());
      }
    }
    return rows;
  })().finally(() => boardPending.delete(key));
  boardPending.set(key, job);
  return job;
}

/**
 * Prices for the board. With no input, every market on the widened board; with { kind }, only that kind's markets
 * (fewer outside requests for a page that shows one kind). Shared by every viewer for a minute.
 */
export const listBoard = createServerFn({ method: "GET" })
  .validator((input?: { kind?: Quote["kind"] } | null) => ({ kind: input?.kind && BOARD_KINDS.includes(input.kind) ? input.kind : null }))
  .handler(async ({ data }): Promise<Quote[]> => wideBoard(data.kind));

const SCAN = [
  ...NAMES.map(([symbol, name]) => ({ id: symbol, symbol, name, kind: "equity" as const, yahoo: symbol })),
  ...COINS.map((c) => ({ id: c.symbol, symbol: c.label, name: c.name, kind: "crypto" as const, yahoo: yahooCoin(c.symbol) })),
];

/** Patterns are read on daily closes, so one reading serves every viewer until the next close (audit H7). */
const setupsMemo: { key: string; rows: Setup[] } = { key: "", rows: [] };

/** The key a Patterns reading is good for: the newest closed NYSE session and, for the coins, the UTC day. */
const setupsKey = (now: number) => `${lastClosedSession(now)}|${new Date(now).toISOString().slice(0, 10)}`;

export const scanSetups = createServerFn({ method: "GET" }).handler(async (): Promise<Setup[]> => {
  const key = setupsKey(Date.now());
  if (setupsMemo.key === key && setupsMemo.rows.length) return setupsMemo.rows;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'setups'`;
    const value = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { key?: string; build?: string; rows?: Setup[] } | undefined;
    if (value?.key === key && Array.isArray(value.rows) && value.rows.length) {
      // e2e13: a reading made by another build is shown now and read again after the answer (once across servers), so a
      // fix to a pattern's rule shows on the day it is deployed instead of after the next close. It is not kept in this
      // server's memory, which would hold it until that close.
      const [{ fromOtherBuild }, kept] = await Promise.all([import("@/lib/build-id"), import("@/lib/stored-answer.server")]);
      if (fromOtherBuild(value)) {
        if (await kept.takeAnswerLock(sql, "setups", Date.now())) kept.hostDefer(readAndKeepSetups(key));
        return value.rows;
      }
      setupsMemo.key = key;
      setupsMemo.rows = value.rows;
      return value.rows;
    }
  } catch {
    /* no database: read the feeds */
  }
  return readAndKeepSetups(key);
});

/** One full Patterns reading, kept in memory and in kv for `key` with the build that made it. */
async function readAndKeepSetups(key: string): Promise<Setup[]> {
  const rows = await readSetups();
  if (rows.length) {
    setupsMemo.key = key;
    setupsMemo.rows = rows;
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const { BUILD_ID } = await import("@/lib/build-id");
      await sql`insert into kv (key, value, at) values ('setups', ${JSON.stringify({ key, at: Date.now(), build: BUILD_ID, rows })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      /* the memory copy still serves this instance */
    }
  }
  return rows;
}

async function readSetups(): Promise<Setup[]> {
  const now = Date.now();
  const closed = lastClosedSession(now);
  // An unfinished session's bar is not a close (audit M27): stocks keep bars through the newest closed session, coins
  // through yesterday (UTC).
  const done = <T extends { t: number }>(bars: T[] | undefined, kind: "equity" | "crypto") => (bars ? finishedDailyBars(bars, kind, now, closed).bars : undefined);
  let spyBars: Bar[] | undefined;
  let btcBars: Bar[] | undefined;
  try {
    spyBars = done(yahooBars(await getJson("https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1d&range=10y"))?.bars, "equity");
  } catch { spyBars = undefined; }
  try {
    btcBars = done(yahooBars(await getJson("https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?interval=1d&range=10y"))?.bars, "crypto");
  } catch { btcBars = undefined; }
  const rows: Setup[] = [];
  for (let i = 0; i < SCAN.length; i += 8) {
    await Promise.all(SCAN.slice(i, i + 8).map(async (item) => {
      try {
        const got = await barsOf(item.yahoo);
        if (!got) return;
        const crypto = item.kind === "crypto";
        const kept = finishedDailyBars(got.bars, crypto ? "crypto" : "equity", now, closed);
        const market = crypto ? (item.yahoo === "BTC-USD" ? undefined : btcBars) : item.yahoo === "SPY" ? undefined : spyBars;
        const signal = analyze(kept.bars, market, crypto ? "Bitcoin" : "the S&P");
        if (!signal) return;
        rows.push({
          id: item.id, symbol: item.symbol, name: item.name, kind: item.kind, stance: signal.stance, pattern: signal.pattern,
          title: signal.title, score: signal.score, last: signal.last, above50: signal.above50, stop: signal.stop, target: signal.target,
          exitHitRate: signal.exitHitRate, exitSamples: signal.exitSamples, exitRight: signal.exitRight,
          exitBaseRate: signal.exitBaseRate, upOdds: signal.upOdds, why: signal.why, day: kept.day,
          rsi: signal.rsi,
          vs20: signal.smaFast ? signal.last / signal.smaFast - 1 : null,
          vs50: signal.smaSlow ? signal.last / signal.smaSlow - 1 : null,
          // The bands are last ± 1.5 and 2.2 average moves, so their width over 3.7 is one average move.
          atrPct: signal.stop != null && signal.target != null && signal.last > 0 ? (signal.target - signal.stop) / 3.7 / signal.last : null,
          // The thumbnail comes from the same finished bars, so the page needs no second read of Yahoo for it.
          thumb: thumbCloses(kept.bars),
        });
      } catch { /* one name can fail */ }
    }));
  }
  const rank = { enter: 0, exit: 1, wait: 2 };
  rows.sort((a, b) => rank[a.stance] - rank[b.stance] || b.score - a.score);
  return rows;
}

export const loadSeries = createServerFn({ method: "POST" })
  .validator((input: { id: string; kind: Quote["kind"]; symbol: string; name: string }) => input)
  .handler(async ({ data }): Promise<Series> => {
    const yahoo = data.kind === "crypto" ? yahooCoin(data.id) : data.kind === "fx" ? yahooFxSymbol(data.id, ADDED_FX_YAHOO) : data.id;
    // A coin outside the board's checked lists (one opened from a link, say) reads Coinbase's candles: Yahoo's plain
    // <COIN>-USD can be a different token of the same ticker.
    const kraken = data.kind === "crypto" && KRAKEN_PAIRS.has(data.id);
    const further = data.kind === "crypto" ? VENUE_PAIRS.get(data.id) ?? null : null;
    if (further) {
      // A coin from a further exchange: that venue's own daily candles, through the shared bad-print filter.
      const raw = await (await import("@/lib/venue-coins.server")).venueReader.venueBars(further.venue, further.pair);
      const cleaned = cleanBars(raw.map((b) => ({ t: b.t, c: b.c, h: b.h, l: b.l, ...(b.o != null ? { o: b.o } : {}), ...(b.v != null ? { v: b.v } : {}) })));
      if (cleaned.bars.length < 2) throw new Error("No daily history: the exchange this coin is read from did not answer.");
      const last = cleaned.bars[cleaned.bars.length - 1];
      const prev = cleaned.bars[cleaned.bars.length - 2].c;
      const unconfirmedVenue = await holdBigMoves(data.id, cleaned.bars, null);
      return { id: data.id, symbol: data.symbol, name: data.name, kind: data.kind, price: last.c, change: prev ? last.c / prev - 1 : 0, asOf: last.t, bars: cleaned.bars, badPrints: cleaned.dropped.length, timezone: null, unconfirmed: unconfirmedVenue, source: `${further.venue} daily candles` } as Series;
    }
    const unchecked = !kraken && data.kind === "crypto" && !ORIGINAL_COIN_IDS.includes(data.id) && !YAHOO_PLAIN_COINS.has(data.id) && !COINBASE_BARS.has(data.id);
    let parsed = kraken ? await krakenBars(data.id) : unchecked ? (/^[A-Z0-9]{1,12}-USD$/.test(data.id) ? await coinbaseBars(data.id, true) : null) : await pageBarsOf(yahoo);
    let onlyMarketstack = false;
    let onlyLabel = "Marketstack, end of day";
    if (!parsed && data.kind === "equity") {
      // A listing Yahoo does not carry (marketstack3 b: OTC and foreign names): Marketstack's stored daily rows, shown
      // only once its closes have passed their comparison with Yahoo; otherwise the page says why there is no chart.
      try {
        const { getSql } = await import("@/lib/db");
        const ms = await (await import("@/lib/marketstack.server")).marketstackCloses(await getSql(), data.id);
        if (!ms.shown) throw new Error(`No price history from Yahoo for this listing, and Marketstack's figures are ${ms.why ?? "not shown yet"}.`);
        const bars = ms.rows.map((r) => ({ t: Date.parse(`${r.day}T14:30:00Z`), c: r.closeAdj, ...(r.volume != null ? { v: r.volume } : {}) })) as Bar[];
        if (bars.length >= 2) {
          const last = bars[bars.length - 1];
          const prev = bars[bars.length - 2].c;
          parsed = { price: last.c, change: prev ? last.c / prev - 1 : 0, asOf: last.t, bars };
          onlyMarketstack = true;
          onlyLabel = ms.source;
        }
      } catch (e) {
        if (e instanceof Error && /^No price history from Yahoo/.test(e.message)) throw e;
      }
    }
    if (!parsed) throw new Error(unchecked ? "No daily history: Coinbase does not trade this coin against the dollar, and the site does not read its history from anywhere else." : "No price history");
    const unconfirmed = await holdBigMoves(data.id, parsed.bars, "events" in parsed ? ((parsed.events as BarEvents | undefined) ?? null) : null, "readAt" in parsed ? (parsed.readAt as number | undefined) : undefined);
    // A stock's chart reaches back past Yahoo's ten years with Marketstack's stored 15-year history, once Marketstack's
    // closes have passed their comparison with Yahoo (marketstack3). No outside request: the store only.
    let olderFrom: string | null = null;
    // sig24: only where the two agree at the join and no unexplained step lies between; otherwise the chart says from when.
    let olderNote = "";
    if (data.kind === "equity" && !onlyMarketstack && !data.id.startsWith("^") && parsed.bars.length) {
      try {
        const { getSql } = await import("@/lib/db");
        const older = await (await import("@/lib/marketstack.server")).marketstackOlderBars(await getSql(), data.id, parsed.bars);
        olderNote = older.note;
        if (older.bars.length) {
          parsed.bars = [...(older.bars as Bar[]), ...parsed.bars];
          olderFrom = older.source;
        }
      } catch {
        olderFrom = null;
      }
    }
    // formulas2: two stored Yahoo copies of this stock's session that disagree and cannot be settled (pipeline13's kept
    // census, GLTR 151.70 against 15.17): the page says so beside the price, as the directory and listing pages do.
    const uncertain = data.kind === "equity" ? await uncertainCopy(data.id) : null;
    // asOf is the newest bar's own time (the session's open for a stock's running day), never the time of this read.
    return { ...(uncertain ? { uncertain } : {}), id: data.id, symbol: data.symbol, name: data.name, kind: data.kind, price: parsed.price, change: parsed.change, asOf: parsed.asOf, bars: parsed.bars, badPrints: parsed.badPrints ?? 0, timezone: "timezone" in parsed && typeof parsed.timezone === "string" ? parsed.timezone : null, events: "events" in parsed ? ((parsed.events as BarEvents | undefined) ?? null) : null, unconfirmed, meta: "meta" in parsed ? ((parsed.meta as SeriesMeta | null | undefined) ?? null) : null, ...(olderFrom ? { olderFrom } : {}), ...(olderNote ? { olderNote } : {}), ...(onlyMarketstack ? { onlySource: onlyLabel } : {}), source: onlyMarketstack ? onlyLabel : kraken ? "Kraken daily candles" : unchecked ? "Coinbase daily candles" : "Yahoo daily chart" };
  });

/** The kept census's sentence for a stock whose two Yahoo copies disagree unsettled, or null. Never throws. */
async function uncertainCopy(id: string): Promise<string | null> {
  try {
    const { getSql } = await import("@/lib/db");
    const [{ readPriceChecks }, { copyNote }] = await Promise.all([import("@/lib/pipeline13/price-checks.server"), import("@/lib/pipeline13/price-checks")]);
    const c = (await readPriceChecks(await getSql()))?.copies[id.toUpperCase().replace(/\./g, "-")];
    return c && c.verdict === "uncertain" ? copyNote(c) : null;
  } catch {
    return null;
  }
}

/**
 * The big-move hold (price-quality.ts bigMoveHolds): a recent bar that moved over 40% with no split or dividend is
 * unconfirmed until a second read gives the same close. The first read's closes are kept in kv "price-hold:<id>" (only
 * when there is a held bar), so the next read can confirm them. Never throws: without a store every hold stays shown.
 */
async function holdBigMoves(id: string, bars: Bar[], events: BarEvents | null, readAt: number = Date.now()): Promise<Array<{ t: number; move: number }>> {
  const holds = bigMoveHolds(bars, events);
  if (!holds.length) return [];
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const key = `price-hold:${id}`.slice(0, 80);
    const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
    const seen = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as Record<string, number>) : null;
    // A read within the same minute is the same read again, not a second one (nor is a shared copy read before it).
    const second = row && readAt - Date.parse(row.at) > 60_000 ? seen : null;
    const left = stillHeld(holds, second);
    const next = Object.fromEntries(holds.map((h) => [String(h.t), h.c]));
    if (!seen || holds.some((h) => seen[String(h.t)] !== h.c)) await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return left.map((h) => ({ t: h.t, move: h.move }));
  } catch {
    return holds.map((h) => ({ t: h.t, move: h.move }));
  }
}

/** Feed text with its character codes turned back into characters. "&amp;" goes last, so "&amp;lt;" stays as written. */
const plain = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** How long one read of the news feed is kept and shared by every visitor (audit L6). */
export const EVENTS_KEEP_MS = 5 * 60 * 1000;
let eventsCache: { at: number; rows: Headline[] } | null = null;

export const loadEvents = createServerFn({ method: "GET" }).handler(async (): Promise<Headline[]> => {
  if (eventsCache && Date.now() - eventsCache.at < EVENTS_KEEP_MS) return eventsCache.rows;
  // A timeout or a failed read is an empty list, never an error the page has to catch (audit L6).
  try {
    const res = await fetch("https://feeds.bbci.co.uk/news/business/rss.xml", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return eventsCache?.rows ?? [];
    const xml = await res.text();
    const readAt = new Date().toISOString();
    const headlines: Headline[] = [];
    for (const match of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 12)) {
      const block = match[1];
      const title = plain(block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1] ?? "")
        .replace(/<!\[CDATA\[|\]\]>/g, "").replace(/\s+/g, " ").trim();
      const url = plain(block.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ?? "");
      const date = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ?? "";
      if (title && url && !headlines.some((h) => h.url === url)) headlines.push({ title, url, source: "BBC", date, readAt });
    }
    if (headlines.length) eventsCache = { at: Date.now(), rows: headlines };
    return headlines;
  } catch {
    // The last good read, if there is one, rather than nothing; it carries its own read time.
    return eventsCache?.rows ?? [];
  }
});

const UP_WORDS = ["beat", "beats", "surge", "upgrade", "record", "raises", "bullish", "soar", "jump", "buyback", "approval"];
const DOWN_WORDS = ["miss", "downgrade", "lawsuit", "probe", "layoff", "warning", "plunge", "fraud", "recall", "bankruptcy", "slump"];

function wordHits(title: string, words: string[]): number {
  const text = ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return words.reduce((n, word) => n + (text.includes(` ${word} `) ? 1 : 0), 0);
}

const COMPANY_NEWS_MS = 10 * 60_000;
const companyNewsKept = new Map<string, { at: number; news: CompanyNews }>();

export const loadCompanyNews = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<CompanyNews> => {
    const symbol = data.symbol.replace(/[^A-Z0-9.=^-]/gi, "");
    const empty: CompanyNews = { symbol, lean: "unclear", headlines: [] };
    if (!symbol || symbol.includes("-USD")) return empty;
    // Kept ten minutes per symbol (apiaudit 2026-12-08): every stock card and spike asked the feed again.
    const kept = companyNewsKept.get(symbol);
    if (kept && Date.now() - kept.at < COMPANY_NEWS_MS) return kept.news;
    try {
      const res = await fetch(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return empty;
      const xml = await res.text();
      const headlines: CompanyNews["headlines"] = [];
      let up = 0;
      let down = 0;
      for (const match of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6)) {
        const block = match[1];
        const title = plain(block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1] ?? "")
          .replace(/<!\[CDATA\[|\]\]>/g, "").replace(/\s+/g, " ").trim();
        const url = plain(block.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ?? "");
        if (!title || !url) continue;
        headlines.push({ title, url });
        up += wordHits(title, UP_WORDS);
        down += wordHits(title, DOWN_WORDS);
      }
      // One word in one headline is not a lean: "upgrade" can be about a product. Two more hits one way than the other are needed.
      const lean = up === 0 && down === 0 ? "unclear" : up - down >= 2 ? "positive" : down - up >= 2 ? "negative" : up > 0 && down > 0 ? "mixed" : "unclear";
      const news: CompanyNews = { symbol, lean, headlines };
      if (companyNewsKept.size >= 500) companyNewsKept.delete(companyNewsKept.keys().next().value as string);
      companyNewsKept.set(symbol, { at: Date.now(), news });
      return news;
    } catch {
      return empty;
    }
  });

type IntradayResult = { timestamp?: number[]; meta?: { regularMarketPrice?: number }; indicators?: { quote?: Array<{ open?: Array<number | null>; close?: Array<number | null> }> } };

async function btcFive(range: string): Promise<IntradayResult | undefined> {
  return ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?interval=5m&range=${range}`, 20000)) as { chart?: { result?: IntradayResult[] } }).chart?.result?.[0];
}

/** Finished 5-minute bars, oldest first. The feed's newest row is a live print, not a bar. */
function finishedBars(result: IntradayResult | undefined): Bar5[] {
  const stamps = result?.timestamp ?? [];
  const opens = result?.indicators?.quote?.[0]?.open ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const newest = stamps.at(-1) ?? 0;
  const running = Math.floor(newest / 300) * 300;
  const out: Bar5[] = [];
  for (let i = 0; i < stamps.length; i++) {
    const o = opens[i];
    const c = closes[i];
    if (stamps[i] % 300 !== 0 || stamps[i] >= running) continue;
    if (o == null || c == null || !Number.isFinite(o) || !Number.isFinite(c) || o <= 0 || c <= 0) continue;
    out.push({ t: stamps[i], o, c });
  }
  return out;
}

// Fitting reads sixty days of bars. The shape moves slowly, so it is refitted
// every five minutes and the window's open is read from a one-day request.
let btcFit: { at: number; model: BtcModel | null; days: number } | null = null;

/** The page's card: one read shared by every server instance for 15 seconds, never past its window (src21-c). */
export const loadBtcPulse = createServerFn({ method: "GET" }).handler(async (): Promise<BtcPulse | null> => {
  const shared = await import("@/lib/src21/copies.server");
  const origin = await shared.pageOrigin();
  if (!origin) return btcPulseNow();
  return shared.sharedCopy<BtcPulse>("btc15", origin).then((c) => c.data, (e) => {
    if (e instanceof shared.NoAnswer) return null;
    throw e;
  });
});

/** The 15-minute reading, asked of Yahoo now. The collector's record reads this one (ledger.server.ts). */
export async function btcPulseNow(): Promise<BtcPulse | null> {
  if (!btcFit || Date.now() - btcFit.at > 5 * 60 * 1000) {
    let days = 60;
    let history: IntradayResult | undefined;
    try {
      history = await btcFive("60d");
    } catch {
      history = undefined;
    }
    if (!history?.timestamp?.length) {
      days = 5;
      history = await btcFive("5d").catch(() => undefined);
    }
    const model = fitBtc(finishedBars(history));
    if (model || !btcFit) btcFit = { at: Date.now(), model, days };
  }
  const today = await btcFive("1d");
  const stamps = today?.timestamp ?? [];
  const opens = today?.indicators?.quote?.[0]?.open ?? [];
  const closes = today?.indicators?.quote?.[0]?.close ?? [];
  // The newest row is stamped with the last trade, so the running window is found by rounding down.
  const newest = stamps.at(-1) ?? Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(newest / 900) * 900;
  let line: number | null = null;
  let before: number | null = null;
  for (let i = 0; i < stamps.length; i++) {
    const o = opens[i];
    const c = closes[i];
    if (stamps[i] < windowStart) {
      if (c != null && Number.isFinite(c)) before = c;
    } else if (line == null && o != null && Number.isFinite(o)) {
      line = o;
    }
  }
  const last = today?.meta?.regularMarketPrice ?? before;
  if (last == null || !Number.isFinite(last)) return null;
  return { last, line: line ?? before ?? last, settle: new Date((windowStart + 900) * 1000).toISOString(), model: btcFit.model, days: btcFit.days };
}

async function fredLatest(id: string): Promise<{ date: string; value: number } | null> {
  try {
    const last = (await fredSeries(id)).points.at(-1);
    return last ? { date: last.d, value: last.v } : null;
  } catch {
    return null;
  }
}

/**
 * The context strip (latency round 2026-12-07; about 3 s inline). The slow cards (the Weather Service forecast and the
 * weekly and monthly official prints) come from a stored copy kept twenty minutes, under the forecast's own hourly
 * update; the VIX card is a price, so it is never stored: one read a minute, shared (src21-c).
 */
export const contextAnswer = {
  name: "context",
  refreshMs: 20 * 60 * 1000,
  compute: () => slowContextCards(),
  keep: (cards: ContextCard[]) => cards.length > 0,
};

export const loadContext = createServerFn({ method: "GET" }).handler(async (): Promise<ContextCard[]> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  const [slow, vix] = await Promise.all([storedAnswer(contextAnswer).catch(() => [] as ContextCard[]), sharedVix().catch(() => null)]);
  return vix ? [...slow, vix] : slow;
});

/** A point lookup read with the caller's headers: the properties on a 200, else null (nws-points.ts keeps good ones). */
const readPoint = (headers: Record<string, string>) => async (url: string): Promise<PointProps | null> => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return ((await res.json()) as { properties?: PointProps }).properties ?? null;
};

async function slowContextCards(): Promise<ContextCard[]> {
  const cards: ContextCard[] = [];
  try {
    const headers = { "User-Agent": "PulseDesk/1.0 (research; pulse-desk@example.com)", Accept: "application/geo+json" };
    // The point lookup never changes: kept a day (nws-points.ts, apiaudit 2026-12-08).
    const point = { properties: await keptPoint(40.71, -74.01, async (url) => ((await (await fetch(url, { headers, signal: AbortSignal.timeout(10000) })).json()) as { properties?: PointProps }).properties ?? null) };
    if (point.properties?.forecast) {
      const forecast = (await (await fetch(point.properties.forecast, { headers, signal: AbortSignal.timeout(10000) })).json()) as { properties?: { periods?: Array<{ name?: string; temperature?: number; shortForecast?: string }> } };
      const period = forecast.properties?.periods?.[0];
      if (period?.temperature != null) {
        cards.push({ label: "New York City", value: `${period.temperature}°F`, detail: `${period.name ?? "Today"} · ${period.shortForecast ?? "forecast"}. Weather Service grid, 40.71°N 74.01°W, lower Manhattan.` });
      }
    }
  } catch { /* skip */ }
  try {
    const gas = await fredLatest("GASREGW");
    if (gas) cards.push({ label: "US pump gasoline", value: `$${gas.value.toFixed(2)}`, detail: `Weekly EIA average through ${gas.date}` });
  } catch { /* skip */ }
  try {
    const cpi = await fredLatest("CPIAUCSL");
    if (cpi) cards.push({ label: "CPI index", value: cpi.value.toFixed(1), detail: `FRED through ${cpi.date.slice(0, 7)}` });
  } catch { /* skip */ }
  try {
    const unrate = await fredLatest("UNRATE");
    if (unrate) cards.push({ label: "Unemployment", value: `${unrate.value.toFixed(1)}%`, detail: `Latest official print ${unrate.date.slice(0, 7)}` });
  } catch { /* skip */ }
  return cards;
}

/** The VIX card from one read a minute, shared by every server instance (src21-c); its words carry the read's own time. */
async function sharedVix(): Promise<ContextCard | null> {
  const shared = await import("@/lib/src21/copies.server");
  const origin = await shared.pageOrigin();
  return origin ? (await shared.sharedCopy<ContextCard>("vix", origin)).data : vixCard();
}

/** The VIX card, asked of Yahoo now: a price, never kept in the database. */
export async function vixCard(): Promise<ContextCard | null> {
  try {
    const parsed = yahooBars(await getJson("https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?interval=1d&range=1y"));
    if (parsed && parsed.bars.length > 50) {
      const level = parsed.price;
      const pctile = Math.round((100 * parsed.bars.filter((bar) => bar.c <= level).length) / parsed.bars.length);
      // The newest bar is today's unfinished one while the session runs: say which it is (audit 2026-12-05).
      const { lastClosedSession: closedThrough } = await import("@/lib/nyse-calendar");
      const { nyTime } = await import("@/lib/feed-freshness");
      const barDay = new Date(parsed.asOf).toISOString().slice(0, 10);
      const closedDay = closedThrough(Date.now());
      const when = barDay <= closedDay ? `Close of ${barDay}` : `Today's level so far (read ${nyTime(Date.now())}; Cboe's index, Yahoo's copy)`;
      return {
        label: "VIX sentiment",
        value: level.toFixed(1),
        detail: `${when}. ${ordinal(pctile)} percentile of the past year. The Tests tab scores what the S&P did after a reading of 25 or more. A level is not an entry.`,
      };
    }
  } catch { /* skip */ }
  return null;
}

const FILINGS: Array<[string, string, string]> = [
  ["NVDA", "NVIDIA", "0001045810"],
  ["AAPL", "Apple", "0000320193"],
  ["MSFT", "Microsoft", "0000789019"],
  ["AMZN", "Amazon", "0001018724"],
  ["META", "Meta", "0001326801"],
  ["GOOGL", "Alphabet", "0001652044"],
  ["LLY", "Eli Lilly", "0000059478"],
  ["AVGO", "Broadcom", "0001730168"],
];

// filings (2026-12-14, api-audit OD6): the SEC is asked only through the site's one SEC helper (secRequest: no
// contact header set means no request; a 403 or 429 throws), one company at a time 250 ms apart, never while the shared
// SEC pause is on, and a refusal writes that pause so every SEC reader stops for a day. The old placeholder
// User-Agent fallback is gone.
export const loadGrowth = createServerFn({ method: "GET" }).handler(async (): Promise<GrowthHit[]> => {
  const hits: GrowthHit[] = [];
  const [{ secRequest, SecRefused }, { secHeaders }] = await Promise.all([import("@/lib/outside/sec-facts"), import("@/lib/outside/sec-contact")]);
  if (!secHeaders()) return hits;
  const { getSql } = await import("@/lib/db");
  const { secPausedAt, noteSecRefusal } = await import("@/lib/company-fundamentals.server");
  const sql = await getSql().catch(() => null);
  // Without the store the pause cannot be read, so nothing is asked.
  if (!sql || (await secPausedAt(sql, Date.now()).catch(() => Date.now())) != null) return hits;
  const docs = new Map<string, Response>();
  for (const [, , cik] of FILINGS) {
    try {
      const res = await secRequest(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, fetch, 12_000);
      if (res) docs.set(cik, res);
    } catch (error) {
      if (error instanceof SecRefused) {
        await noteSecRefusal(sql, Date.now(), error.status);
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await Promise.all(FILINGS.map(async ([symbol, name, cik]) => {
    try {
      const res = docs.get(cik);
      if (!res) return;
      const facts = (await res.json()) as { facts?: { "us-gaap"?: Record<string, { units?: { USD?: Fact[] } }> } };
      const gaap = facts.facts?.["us-gaap"] ?? {};
      // A company can leave an old tag behind when it changes how it reports,
      // so the tag with the most recent quarter wins.
      let points: Quarter[] = [];
      for (const tag of REVENUE_TAGS) {
        const found = quarterlyRevenue(gaap[tag]?.units?.USD ?? []);
        if (found.length && (!points.length || found.at(-1)!.end > points.at(-1)!.end)) points = found;
      }
      const last = points.at(-1);
      const prev = points.at(-2);
      if (!last || !prev || prev.val <= 0) return;
      const gap = daysBetween(prev.end, last.end);
      if (gap < 80 || gap > 100) return;
      if (daysBetween(last.end, new Date().toISOString().slice(0, 10)) > 200) return;
      const qoq = last.val / prev.val - 1;
      const history = yahooBars(await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=6mo`));
      const bars = history?.bars ?? [];
      const recent = bars.at(-1)?.c;
      const prior = bars.length > 63 ? bars[bars.length - 64].c : undefined;
      if (!recent || !prior) return;
      const priceChange = recent / prior - 1;
      if (qoq >= 0.1 && priceChange < qoq) hits.push({ symbol, name, form: last.form, period: last.end, qoq, priceChange });
    } catch { /* skip */ }
  }));
  hits.sort((a, b) => b.qoq - a.qoq);
  return hits;
});

function midPrice(m: KalshiMarket): number | null {
  const bid = Number(m.yes_bid_dollars);
  const ask = Number(m.yes_ask_dollars);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || ask <= 0) return null;
  if (ask - bid > 0.1) return null;
  return (bid + ask) / 2;
}

/** Kalshi's open markets for a query; null when the read failed (betsnext2, debugall C1): not the same as none. */
/** audit18: the same read, throwing its own error, so the board's named reads (board-reads.ts gatherReads) keep why. */
async function kalshiMarketsOrThrow(query: string, limit = 200): Promise<KalshiMarket[]> {
  const data = (await getJson(`https://api.elections.kalshi.com/trade-api/v2/markets?limit=${limit}&status=open&${query}`)) as { markets?: KalshiMarket[] };
  return Array.isArray(data.markets) ? data.markets : [];
}
async function kalshiMarketsRead(query: string): Promise<KalshiMarket[] | null> {
  return kalshiMarketsOrThrow(query).catch(() => null);
}
/** The climate cards' form: they skip a card whose read failed, so a failure is an empty list there. */
async function kalshiMarkets(query: string): Promise<KalshiMarket[]> {
  return (await kalshiMarketsRead(query)) ?? [];
}

/** Open events in a series, soonest first; null when the read failed. */
async function openEventsOrThrow(series: string): Promise<string[]> {
  const data = (await getJson(`https://api.elections.kalshi.com/trade-api/v2/events?status=open&series_ticker=${series}&limit=20`)) as { events?: Array<{ event_ticker?: string }> };
  return (data.events ?? []).map((event) => event.event_ticker).filter((id): id is string => !!id).sort((a, b) => eventKey(a) - eventKey(b));
}
async function openEventsRead(series: string): Promise<string[] | null> {
  return openEventsOrThrow(series).catch(() => null);
}
async function openEvents(series: string): Promise<string[]> {
  return (await openEventsRead(series)) ?? [];
}

function cardFromMarkets(id: string, group: string, markets: KalshiMarket[], ours: string | null): BoardCard | null {
  const rows: BoardRow[] = [];
  for (const m of markets) {
    const crowd = midPrice(m);
    if (crowd == null) continue;
    rows.push({ label: (m.yes_sub_title || m.title || "Contract").replace(/\*\*/g, ""), crowd, volume: Number(m.volume_fp) || 0, forecast: false, ticker: m.ticker, closes: m.close_time });
  }
  if (!rows.length) return null;
  const when = markets.find((m) => m.close_time)?.close_time?.slice(0, 16).replace("T", " ") ?? "";
  const title = (markets[0]?.title || id).replace(/\*\*/g, "");
  return { id, group, title, when, rows: pickRows(rows), ours, players: null, forecastF: null };
}

function lineHoldsTemp(label: string, temp: number): boolean {
  const nums = [...label.matchAll(/\d+/g)].map((match) => Number(match[0]));
  if (!nums.length) return false;
  if (/or above|or higher/i.test(label)) return temp >= nums[0];
  if (/or below|or lower/i.test(label)) return temp <= nums[0];
  if (nums.length >= 2) return temp >= Math.min(nums[0], nums[1]) && temp <= Math.max(nums[0], nums[1]);
  return false;
}

export function eventDay(eventId: string): string | null {
  const match = eventId.match(/(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})/i);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].toUpperCase()) + 1;
  return `20${match[1]}-${String(month).padStart(2, "0")}-${match[3]}`;
}

function eventMonth(eventId: string): { year: number; month: number } | null {
  const match = eventId.match(/-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)/i);
  return match ? { year: 2000 + Number(match[1]), month: MONTHS.indexOf(match[2].toUpperCase()) + 1 } : null;
}

export async function gridTemps(lat: number, lon: number, day: string | null): Promise<{ high: number | null; low: number | null }> {
  const headers = { "User-Agent": "PulseDesk/1.0 (research; pulse-desk@example.com)", Accept: "application/geo+json" };
  const empty = { high: null, low: null };
  try {
    const point = { properties: await keptPoint(lat, lon, readPoint(headers)) };
    if (!point.properties) return empty;
    if (!point.properties?.forecastGridData) return empty;
    const gridRes = await fetch(point.properties.forecastGridData, { headers, signal: AbortSignal.timeout(12000) });
    if (!gridRes.ok) return empty;
    const grid = (await gridRes.json()) as {
      properties?: {
        maxTemperature?: { values?: Array<{ validTime?: string; value?: number | null }> };
        minTemperature?: { values?: Array<{ validTime?: string; value?: number | null }> };
      };
    };
    const toF = (c: number | null | undefined) => (c == null ? null : Math.round((c * 9) / 5 + 32));
    const pick = (slots: Array<{ validTime?: string; value?: number | null }> | undefined) => {
      const hit = day ? slots?.find((slot) => slot.validTime?.startsWith(day)) : slots?.[0];
      return toF(hit?.value);
    };
    return { high: pick(grid.properties?.maxTemperature?.values), low: pick(grid.properties?.minTemperature?.values) };
  } catch {
    return empty;
  }
}

/**
 * The station's finished days with each day's source, for the Weather correction and the card's wording: the Weather
 * Service climate report kept in this site's own store, else an ACIS day while bp11's switch is on, else NOAA's daily
 * summary (climate-days.server.ts; weather switch 2026-12-14). Empty on failure.
 */
export async function stationHistory(station: string): Promise<Map<string, import("@/lib/climate-days").ClimateDay>> {
  try {
    const { climateHistory } = await import("@/lib/climate-days.server");
    return await climateHistory(station);
  } catch {
    return new Map();
  }
}

/**
 * How close a day-ahead forecast came to the reading the contract settles on.
 * The forecast is Open-Meteo's run from the day before. The reading is the
 * station's official climate report, not a model's own later estimate.
 */
async function dayAheadSkill(lat: number, lon: number, station: string, kind: "high" | "low"): Promise<string | null> {
  try {
    const url = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&timezone=auto&past_days=21&forecast_days=1`;
    const [res, official] = await Promise.all([
      fetch(url, { headers: { "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(12000) }),
      stationHistory(station),
    ]);
    if (!res.ok) return null;
    const data = (await res.json()) as { hourly?: { time?: string[]; temperature_2m_previous_day1?: Array<number | null> } };
    const hours = data.hourly;
    if (!hours?.time) return null;
    const forecast = new Map<string, { high: number; low: number; n: number }>();
    hours.time.forEach((stamp, i) => {
      const prior = hours.temperature_2m_previous_day1?.[i];
      if (prior == null) return;
      const day = stamp.slice(0, 10);
      const cell = forecast.get(day) ?? { high: prior, low: prior, n: 0 };
      cell.high = Math.max(cell.high, prior);
      cell.low = Math.min(cell.low, prior);
      cell.n += 1;
      forecast.set(day, cell);
    });
    let hit = 0;
    let n = 0;
    let miss = 0;
    const counted: import("@/lib/climate-days").ClimateDay[] = [];
    for (const [day, cell] of forecast) {
      const seen = official.get(day);
      const value = seen?.[kind];
      if (!seen || value == null || cell.n < 24) continue;
      const gap = Math.abs((cell[kind] * 9) / 5 + 32 - value);
      n += 1;
      miss += gap;
      if (gap <= 2) hit += 1;
      counted.push(seen);
    }
    if (n < 8) return null;
    const { sourceCounts, sourceWords } = await import("@/lib/climate-days");
    const from = sourceWords(sourceCounts(counted));
    return `Open-Meteo's day-ahead ${kind} was within 2°F of the official ${station} reading on ${hit} of the last ${n} days, with an average miss of ${(miss / n).toFixed(1)}°F.${from ? ` ${from}` : ""} That is a different model from the Weather Service number here, and a contract is only 2°F wide.`;
  } catch {
    return null;
  }
}

/** Every member of two forecast ensembles for one day's high or low, in °F. Null when the read failed (debugall:55), so the card can say so. */
async function ensembleTemps(lat: number, lon: number, day: string | null, kind: "high" | "low"): Promise<number[] | null> {
  if (!day) return [];
  try {
    const field = kind === "high" ? "temperature_2m_max" : "temperature_2m_min";
    const data = (await getJson(`https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&daily=${field}&models=gfs_seamless,ecmwf_ifs025&temperature_unit=fahrenheit&timezone=auto&forecast_days=4`)) as { daily?: Record<string, Array<number | string | null>> };
    const at = (data.daily?.time ?? []).indexOf(day);
    if (at < 0) return [];
    const out: number[] = [];
    for (const [key, values] of Object.entries(data.daily ?? {})) {
      const value = values[at];
      if (key.startsWith(field) && typeof value === "number" && Number.isFinite(value)) out.push(value);
    }
    return out;
  } catch {
    return null;
  }
}

function withForecastLine(card: BoardCard, markets: KalshiMarket[], temp: number, skill: string | null, place: string, read: number[] | null = []): BoardCard {
  const members = read ?? [];
  const all: BoardRow[] = [];
  for (const market of markets) {
    const crowd = midPrice(market);
    if (crowd == null) continue;
    const label = (market.yes_sub_title || market.title || "Contract").replace(/\*\*/g, "");
    const ours = members.length >= 20 ? bucketChance({ type: market.strike_type, floor: market.floor_strike, cap: market.cap_strike }, members, ENSEMBLE_SPREAD) : null;
    all.push({ label, crowd, volume: Number(market.volume_fp) || 0, forecast: lineHoldsTemp(label, temp), ticker: market.ticker, closes: market.close_time, ours });
  }
  const forecast = all.find((row) => row.forecast);
  const have = new Set(card.rows.map((row) => row.label));
  const oursOf = new Map(all.map((row) => [row.label, row.ours ?? null]));
  const rows = card.rows.map((row) => ({ ...row, forecast: lineHoldsTemp(row.label, temp), ours: oursOf.get(row.label) ?? null }));
  if (forecast && !have.has(forecast.label)) rows.push({ ...forecast, forecast: true, ours: forecast.ours ?? null });
  rows.sort((a, b) => {
    const na = Number((a.label.match(/-?\d+(?:\.\d+)?/) ?? [])[0]);
    const nb = Number((b.label.match(/-?\d+(?:\.\d+)?/) ?? [])[0]);
    return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : b.crowd - a.crowd;
  });
  const line = rows.find((row) => row.forecast)?.label ?? `${temp}°F`;
  const fav = [...all].sort((a, b) => b.crowd - a.crowd)[0];
  card.rows = rows;
  card.forecastF = temp;
  card.ours = `${place}. Weather Service ${temp}°F lands on “${line}.”${fav && fav.label !== line ? ` The crowd’s top price is “${fav.label}” at ${Math.round(fav.crowd * 100)}%.` : " That is also the crowd’s top price."} ${skill ?? "No recent forecast-error sample for this station."}`;
  const top = [...all].filter((row) => row.ours != null).sort((a, b) => (b.ours ?? 0) - (a.ours ?? 0))[0];
  if (top?.ours != null) {
    card.ours += ` ${members.length} ensemble forecasts put ${Math.round(top.ours * 100)}% on “${top.label}”; the crowd prices that at ${Math.round(top.crowd * 100)}%.`;
  } else if (read == null) {
    card.ours += " The ensemble forecasts could not be read just now.";
  }
  const h = crowdResults.headToHead;
  if (h.crowd != null && h.ours != null) {
    card.ours += ` On ${h.contracts.toLocaleString()} settled contracts the crowd's miss score was ${h.crowd.toFixed(3)} against ${h.ours.toFixed(3)} for a day-ahead forecast, so where the two disagree the crowd has usually been right.`;
  }
  return card;
}

/** Month-to-date rain from the newest stored climate report in the month (climate-days.server.ts). Null when none. */
async function monthInches(station: string, year: number, month: number): Promise<{ inches: number; through: string; final: boolean; trace: boolean } | null> {
  try {
    const { monthRain } = await import("@/lib/climate-days.server");
    return await monthRain(station, year, month);
  } catch {
    return null;
  }
}

/**
 * Forecast rain, in inches, that falls before `cutoff` (an ISO date, not included), and the grid's last day (the UTC
 * start date of its last rain slot; weak7: rain-month-v2 adds normal rain only for the days after it).
 */
async function remainingInches(lat: number, lon: number, cutoff: string): Promise<{ inches: number; lastDay: string | null } | null> {
  const headers = { "User-Agent": "PulseDesk/1.0 (research; pulse-desk@example.com)", Accept: "application/geo+json" };
  try {
    const point = { properties: await keptPoint(lat, lon, readPoint(headers)) };
    if (!point.properties) return null;
    if (!point.properties?.forecastGridData) return null;
    const gridRes = await fetch(point.properties.forecastGridData, { headers, signal: AbortSignal.timeout(12000) });
    if (!gridRes.ok) return null;
    const grid = (await gridRes.json()) as { properties?: { quantitativePrecipitation?: { values?: Array<{ validTime?: string; value?: number | null }> } } };
    let mm = 0;
    let lastDay: string | null = null;
    for (const slot of grid.properties?.quantitativePrecipitation?.values ?? []) {
      const start = slot.validTime?.slice(0, 10) ?? "";
      if (start && start < cutoff) mm += slot.value ?? 0;
      if (/^\d{4}-\d\d-\d\d$/.test(start) && (lastDay == null || start > lastDay)) lastDay = start;
    }
    return { inches: mm / 25.4, lastDay };
  } catch {
    return null;
  }
}

/** The soonest open event whose book is not already settled in all but name. */
async function soonTempEvent(series: string): Promise<string | null> {
  const ids = await openEvents(series);
  for (const id of ids) {
    const markets = await kalshiMarkets(`event_ticker=${id}`);
    const mids = markets.map(midPrice).filter((n): n is number => n != null);
    const top = mids.length ? Math.max(...mids) : 1;
    if (top < 0.9) return id;
  }
  return ids.at(-1) ?? null;
}

/** kpm194: the run's own reader of a series' soonest open question, with fewer requests; null while its switch is off and for every other caller. */
type Soonest = ((series: string) => Promise<{ event: string | null; markets: KalshiMarket[] }>) | null;

async function climateCards(opts: { temps: boolean } = { temps: true }, soonest: Soonest = null): Promise<BoardCard[]> {
  const out: BoardCard[] = [];
  const temps: Array<[string, number, number, "high" | "low", string, string]> = [
    ["KXHIGHCHI", 41.79, -87.75, "high", "Chicago Midway Airport (MDW), 41.79°N 87.75°W", "KMDW"],
    ["KXHIGHMIA", 25.8, -80.29, "high", "Miami International Airport (MIA), 25.80°N 80.29°W", "KMIA"],
    ["KXHIGHAUS", 30.19, -97.67, "high", "Austin-Bergstrom Airport (AUS), 30.19°N 97.67°W", "KAUS"],
    ["KXHIGHTBOS", 42.37, -71.01, "high", "Boston Logan Airport (BOS), 42.37°N 71.01°W", "KBOS"],
    ["KXHIGHTDC", 38.85, -77.04, "high", "Washington National Airport (DCA), 38.85°N 77.04°W", "KDCA"],
    ["KXHIGHLAX", 33.94, -118.41, "high", "Los Angeles International Airport (LAX), 33.94°N 118.41°W", "KLAX"],
    ["KXLOWTNYC", 40.78, -73.97, "low", "New York Central Park, 40.78°N 73.97°W", "KNYC"],
  ];
  // weak3 (owner 2026-12-24): the daily ledger asks for the rain and global-temperature cards only; the temperature
  // cards' contracts are the Weather rows the weather reader already writes, so building them there would be thrown away.
  if (opts.temps) await Promise.all(temps.map(async ([series, lat, lon, kind, place, station]) => {
    try {
      const eventId = await soonTempEvent(series);
      if (!eventId) return;
      const [markets, tempsF, skill, members] = await Promise.all([
        kalshiMarkets(`event_ticker=${eventId}`),
        gridTemps(lat, lon, eventDay(eventId)),
        dayAheadSkill(lat, lon, station, kind),
        ensembleTemps(lat, lon, eventDay(eventId), kind),
      ]);
      const reading = kind === "high" ? tempsF.high : tempsF.low;
      const card = cardFromMarkets(eventId, "Climate", markets, null);
      if (!card || reading == null) return;
      out.push(withForecastLine(card, markets, reading, skill, place, members));
    } catch { /* skip */ }
  }));
  const rains: Array<[string, string, number, number, string]> = [
    ["KXRAINLAXM", "Los Angeles International Airport (KLAX), 33.94°N 118.41°W", 33.94, -118.41, "KLAX"],
    ["KXRAINPVDM", "Providence, T.F. Green Airport (KPVD), 41.72°N 71.43°W", 41.72, -71.43, "KPVD"],
  ];
  for (const [series, place, lat, lon, station] of rains) {
    try {
      const own = await soonest?.(series);
      const eventId = own ? own.event : (await openEvents(series))[0];
      const span = eventId ? eventMonth(eventId) : null;
      if (!eventId || !span) continue;
      const next = span.month === 12 ? `${span.year + 1}-01-01` : `${span.year}-${String(span.month + 1).padStart(2, "0")}-01`;
      const [markets, soFar, grid] = await Promise.all([
        own?.markets ?? kalshiMarkets(`event_ticker=${eventId}`),
        monthInches(station, span.year, span.month),
        remainingInches(lat, lon, next),
      ]);
      const card = cardFromMarkets(eventId, "Climate", markets, null);
      if (!card || grid == null) continue;
      const extra = grid.inches;
      const month = MONTH_NAMES[span.month - 1];
      const fallen = soFar?.inches ?? 0;
      // The forecast grid reaches about a week ahead, so early in a month it does not cover the rest of it.
      const soFarWords = soFar ? `${soFar.trace && fallen === 0 ? "a trace" : `${fallen.toFixed(2)} inches`} through ${soFar.through} by the Weather Service climate report${soFar.final ? "" : " (preliminary until the next morning's report)"}` : `no ${month} climate report yet`;
      card.ours = `${place}: ${soFarWords}. The Weather Service grid adds about ${extra.toFixed(2)} inches over the next week or to the end of ${month}, whichever comes first, which would put the month near ${(fallen + extra).toFixed(2)} inches.`;
      const { rainChallenger } = await import("@/lib/weak4/rain-month");
      const rain = rainChallenger(card.rows.filter((r): r is typeof r & { ticker: string } => !!r.ticker), soFar ? { soFar: fallen, through: soFar.through, extra, nextMonth: next } : null);
      card.rain = { byTicker: Object.fromEntries(rain.byTicker), why: rain.why };
      // weak7 (register 2026-12-24-weak7-rain-month-normals-forward): v2 adds NOAA's normal rain for the days past the
      // grid, so it speaks before the month's last week too. v1 above is unchanged. Ledger only; no page shows it.
      try {
        const [{ rainChallengerV2 }, { readRainNormals }, { getSql }] = await Promise.all([import("@/lib/weak7/rain-month-v2"), import("@/lib/weak7/rain-normals.server"), import("@/lib/db")]);
        const normals = (await readRainNormals(await getSql()))[station] ?? null;
        const rain2 = rainChallengerV2(card.rows.filter((r): r is typeof r & { ticker: string } => !!r.ticker), soFar ? { soFar: fallen, through: soFar.through, extra, gridLast: grid.lastDay, nextMonth: next } : null, normals);
        // Merged into card.rain's entries, so the ledger's existing spread writes them beside v1's fields: a contract
        // v1 is silent on keeps oursRain null, exactly as before.
        for (const [ticker, v2] of rain2.byTicker) card.rain.byTicker[ticker] = { ...(card.rain.byTicker[ticker] ?? { oursRain: null }), ...v2 };
        card.rain.why2 = rain2.why;
      } catch { /* v2 silent; v1 stands */ }
      out.push(card);
    } catch { /* skip */ }
  }
  try {
    const own = await soonest?.("KXGTEMP");
    const eventId = own ? own.event : (await openEvents("KXGTEMP"))[0];
    const markets = own ? own.markets : eventId ? await kalshiMarkets(`event_ticker=${eventId}`) : [];
    const card = eventId ? cardFromMarkets(eventId, "Climate", markets, null) : null;
    if (card && eventId) {
      // models9 (register 2026-12-26-models9-gtemp-ytd-forward): the year so far from the kept NASA GISTEMP months and
      // the kept Copernicus ERA5 days (no outside request of its own), in words on the card and as a chance per
      // contract in the ledger only. A failure leaves the card as it was, the percent only the crowd's.
      try {
        const g = await gtempForEvent(eventId, markets, Date.now());
        card.ours = g.line;
        card.gtemp = { byTicker: g.byTicker };
      } catch {
        card.ours = "Our year-to-date reading could not be made on this read. The percent is only the crowd.";
      }
      out.push(card);
    }
  } catch { /* skip */ }
  return out;
}

/** models9: the global temperature card's line and per-contract fields from the two kept copies (storeOnly reads). */
async function gtempForEvent(eventId: string, markets: KalshiMarket[], now: number): Promise<{ line: string; byTicker: Record<string, GtempFields & Gtemp2Fields>; fig: GtempYear | string }> {
  const [{ loadGistemp, loadEra5 }, G, { gtempRuleFields }] = await Promise.all([import("@/lib/sources4.server"), import("@/lib/models9/gtemp-ytd"), import("@/lib/models10/gtemp-rule")]);
  const [gv, ev] = await Promise.all([loadGistemp({ storeOnly: true }), loadEra5({ storeOnly: true })]);
  const year = G.gtempYear(eventId);
  const gistemp = gv.data?.rows ?? [];
  const fig: GtempYear | string = year == null ? "the question names no year" : G.gtempYearFigure(year, gistemp, (ev.data?.rows ?? []).map((r) => ({ date: r.date, anomaly: r.anomaly })), now);
  const byTicker: Record<string, GtempFields & Gtemp2Fields> = {};
  for (const m of markets) if (m.ticker) byTicker[m.ticker] = { ...G.gtempFields(m, fig), ...gtempRuleFields(m, fig, gistemp) };
  return { line: G.gtempLine(fig), byTicker, fig };
}

/**
 * models9 dry check (GET /api/jobs?mode=models9-gtemp, handed to the integrator): the open KXGTEMP event's contracts
 * with their rule text and the series' settlement sources, read through the site's paced Kalshi queue (three requests),
 * and what gtemp-ytd-v1 makes of them from the kept copies. Writes nothing.
 */
export async function gtempDryRead(now = Date.now()): Promise<Record<string, unknown>> {
  const events = await openEventsRead("KXGTEMP");
  if (events == null) return { ok: false, note: "the Kalshi events read failed (or the queue is cooling off)" };
  const eventId = events[0] ?? null;
  if (!eventId) return { ok: true, eventId: null, note: "no open KXGTEMP event" };
  const markets = (await kalshiMarketsRead(`event_ticker=${eventId}`)) ?? [];
  const series = await getJson("https://api.elections.kalshi.com/trade-api/v2/series/KXGTEMP", 8000).catch(() => null);
  const { parseSettlementSources } = await import("@/lib/bets-board");
  const { firstSource, contractLine } = await import("@/lib/models9/gtemp-ytd");
  const g = await gtempForEvent(eventId, markets, now);
  return {
    ok: true,
    eventId,
    events,
    settlementSources: series ? parseSettlementSources(series) : null,
    contracts: markets.map((m) => ({
      ticker: m.ticker ?? null,
      title: m.title ?? null,
      sub: m.yes_sub_title ?? null,
      strikeType: m.strike_type ?? null,
      floor: m.floor_strike ?? null,
      cap: m.cap_strike ?? null,
      closes: m.close_time ?? null,
      bid: m.yes_bid_dollars ?? null,
      ask: m.yes_ask_dollars ?? null,
      firstSource: firstSource(m),
      line: contractLine(m),
      rules: [m.rules_primary, m.rules_secondary].filter((x) => typeof x === "string" && x).join(" | ").slice(0, 3000),
      v1: m.ticker ? g.byTicker[m.ticker] : null,
    })),
    cardLine: g.line,
    figure: g.fig,
  };
}

async function predictItCards(): Promise<BoardCard[]> {
  const res = await fetch("https://www.predictit.org/api/marketdata/all/", {
    headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0 (research)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    markets?: Array<{
      id: number;
      shortName?: string;
      name?: string;
      contracts?: Array<{ status?: string; shortName?: string; name?: string; bestBuyYesCost?: number | null; bestSellYesCost?: number | null }>;
    }>;
  };
  const cards: BoardCard[] = [];
  for (const market of data.markets ?? []) {
    const rows: BoardRow[] = [];
    for (const contract of market.contracts ?? []) {
      if (contract.status !== "Open") continue;
      const buy = contract.bestBuyYesCost;
      const sell = contract.bestSellYesCost;
      if (typeof buy !== "number" || typeof sell !== "number") continue;
      if (buy < sell || buy - sell > 0.1 || sell < 0) continue;
      const label = contract.shortName || contract.name || "Contract";
      rows.push({
        label: `${label} · ${Math.round(sell * 100)}–${Math.round(buy * 100)}¢`,
        crowd: (buy + sell) / 2,
        volume: 0,
      });
    }
    if (!rows.length) continue;
    rows.sort((a, b) => b.crowd - a.crowd);
    const top = rows[0].crowd;
    cards.push({
      id: `pi-${market.id}`,
      group: "PredictIt",
      title: market.shortName || market.name || "PredictIt",
      when: "",
      rows: rows.slice(0, 3),
      ours: top > 0.9 ? "Tight quote, already lopsided. Contracts with a spread wider than 10 cents are hidden." : "The percent is the middle of the yes sell and yes buy. Contracts with a spread wider than 10 cents are hidden.",
      players: null,
      forecastF: null,
    });
  }
  cards.sort((a, b) => Math.abs(a.rows[0].crowd - 0.5) - Math.abs(b.rows[0].crowd - 0.5));
  return cards.slice(0, 8);
}

/** The sports cards' team names once came from ESPN's scoreboard; ESPN refuses this site (refused-hosts.ts, 2026-12-08), so none is read. */
async function espnGames(_path: string): Promise<Array<{ home: string[]; away: string[]; players: string }>> {
  return [];
}

export type Catalyst = { when: string; name: string; detail: string };

const WATCH = new Set([...NAMES, ...MORE, ...MORE2].map(([symbol]) => symbol));

function nyDate(offsetDays: number): { iso: string; weekday: string } {
  const now = new Date(Date.now() + offsetDays * 86400000);
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(now);
  return { iso, weekday };
}

async function earningsOn(iso: string): Promise<Catalyst[]> {
  const res = await fetch(`https://finance.yahoo.com/calendar/earnings?day=${iso}`, {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" },
    signal: AbortSignal.timeout(12000),
  });
  // A refused or failed day is a failure, not "no earnings that day" (debugall C1): readCatalysts names it.
  if (!res.ok) throw new Error(`earnings calendar answered ${res.status}`);
  const html = await res.text();
  const body = html.split("<tbody>")[1]?.split("</tbody>")[0] ?? "";
  const out: Catalyst[] = [];
  for (const row of body.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const cells = [...row.matchAll(/<td[\s\S]*?>([\s\S]*?)<\/td>/g)].map((cell) =>
      cell[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(),
    );
    const symbol = cells[0];
    if (!symbol || !WATCH.has(symbol)) continue;
    const when = cells[3] === "BMO" ? "before the open" : cells[3] === "AMC" ? "after the close" : cells[3] || "time not listed";
    const estimate = cells[4] && cells[4] !== "-" ? `Published EPS estimate ${cells[4]}.` : "No published EPS estimate on this page.";
    out.push({
      when: iso,
      name: `${symbol} earnings`,
      detail: `${cells[1] || symbol}, ${when}. ${estimate} No beat or miss call. This page does not include the old surprises needed to test one.`,
    });
  }
  return out;
}

async function nextFomc(): Promise<Catalyst | null> {
  const res = await fetch("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", {
    headers: { "User-Agent": "PulseDesk/1.0 (research; pulse-desk@example.com)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  const text = (await res.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const today = nyDate(0).iso;
  const thisYear = Number(today.slice(0, 4));
  for (const y of [thisYear, thisYear + 1]) {
    const section = text.split(`${y} FOMC Meetings`)[1]?.split(/\d{4} FOMC Meetings/)[0] ?? "";
    for (const match of section.matchAll(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:-(\d{1,2}))?/g)) {
      const month = MONTH_NAMES.indexOf(match[1]) + 1;
      const day = match[3] ?? match[2];
      const iso = `${y}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
      if (iso < today) continue;
      const projections = section.slice(match.index ?? 0, (match.index ?? 0) + 80).includes("*");
      return {
        when: iso,
        name: "FOMC decision",
        detail: `${match[1]} ${match[2]}${match[3] ? `-${match[3]}` : ""}, ${y}${projections ? ", with projections" : ""}. The crowd price is on the Rates card. This desk does not predict the decision.`,
      };
    }
  }
  return null;
}

/**
 * Upcoming catalysts from a stored copy kept thirty minutes (latency round 2026-12-07; about 1.5 s inline): dated
 * events, no prices. A date that has passed by the time a copy is served is dropped.
 */
export const catalystsAnswer = {
  name: "catalysts",
  refreshMs: 30 * 60 * 1000,
  compute: () => readCatalysts(),
  // A read that is only the "not read" note is not stored over a good copy (debugall C1).
  keep: (rows: Catalyst[]) => rows.some((row) => row.when !== ""),
};

export const loadCatalysts = createServerFn({ method: "GET" }).handler(async (): Promise<Catalyst[]> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  const today = nyDate(0).iso;
  return (await storedAnswer(catalystsAnswer)).filter((row) => !(/^\d{4}-\d{2}-\d{2}/.test(row.when) && row.when.slice(0, 10) < today));
});

async function readCatalysts(): Promise<Catalyst[]> {
  const days: string[] = [];
  for (let i = 0; i < 16 && days.length < 8; i++) {
    const { iso, weekday } = nyDate(i);
    if (weekday !== "Sat" && weekday !== "Sun") days.push(iso);
  }
  const rows: Catalyst[] = [];
  const fomc = await nextFomc().catch(() => null);
  if (fomc) rows.push(fomc);
  const read: Array<{ day: string; rows: Catalyst[] | null }> = [];
  for (let i = 0; i < days.length; i += 4) {
    read.push(...(await Promise.all(days.slice(i, i + 4).map(async (iso) => ({ day: iso, rows: await earningsOn(iso).catch(() => null) })))));
  }
  // The days whose calendar could not be read are named in one undated row (debugall C1).
  rows.push(...withCalendarGaps(read));
  return rows;
}

/**
 * The event-contract board. `climate: false` leaves out the Climate cards (apiaudit 2026-12-08): the collector's
 * crowd step skipped every Climate card, yet each run built them all first, about 60 requests to the exchange, the
 * weather service and Open-Meteo that were thrown away. `climate: "no-temps"` (weak3, owner 2026-12-24: log Climate
 * again) builds only the monthly rain and global-temperature cards, about 10 requests: the temperature cards' contracts
 * are the Weather rows the weather reader writes.
 */
export async function buildBoard(opts: { climate: boolean | "no-temps" }): Promise<BoardCard[]> {
  return (await buildBoardRead(opts)).cards;
}

/** kpm194: only the half-hourly run's board reads this way. Any fault here means the board asks as it always did. */
async function runAsks() {
  try {
    const [{ getSql }, { openAsks }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm194/asks.server")]);
    return await openAsks<KalshiMarket>(await getSql(), { events: openEventsOrThrow, markets: kalshiMarketsOrThrow });
  } catch {
    return null;
  }
}

/**
 * The board and the Kalshi groups whose read failed (betsnext2, debugall C1): a refused or timed-out read used to come
 * back as "no markets", so the board quietly lost the group and the collector's note could not say why.
 */
export async function buildBoardRead(opts: { climate: boolean | "no-temps" }): Promise<{ cards: BoardCard[]; unread: string[]; /** audit18: each unread read's own reason. */ unreadWhy: Map<string, string> }> {
  const { gatherReads } = await import("@/lib/board-reads");
  const asks = opts.climate === "no-temps" ? await runAsks() : null, soonest: Soonest = asks && ((series) => asks.soonest(series));
  const cards: BoardCard[] = [...(opts.climate ? await climateCards({ temps: opts.climate === true }, soonest) : []), ...(await predictItCards().catch(() => []))];
  const macro: Array<[string, string, string | null]> = [
    ["KXFEDDECISION", "Rates", "Crowd price for the next decision. Not a rate path we fit."],
    ["KXCPIYOY", "Inflation", null],
    ["KXU3", "Jobs", "Crowd price for the next unemployment print."],
    ["KXAAAGASW", "Fuel", "Crowd price for the next weekly pump average."],
  ];
  const macroReads = await gatherReads(macro.map(([series, group, ours]) => ({
    name: group,
    read: async () => {
      // audit18: a failed read throws its own error, kept by gatherReads, so the crowd note can say a wait from a fault.
      const own = await soonest?.(series);
      if (own) return [own.event ? cardFromMarkets(own.event, group, own.markets, ours) : null].filter((c) => c != null);
      const events = await openEventsOrThrow(series);
      const eventId = events[0];
      // No open event in the series is an answer: nothing to show, nothing failed.
      if (!eventId) return [];
      const markets = await kalshiMarketsOrThrow(`event_ticker=${eventId}`);
      const card = cardFromMarkets(eventId, group, markets, ours);
      return card ? [card] : [];
    },
  })));
  for (const [, got] of macroReads.got) cards.push(...got);
  await asks?.close();
  const [nba, nfl, sportReads] = await Promise.all([
    espnGames("basketball/nba"),
    espnGames("football/nfl"),
    gatherReads<KalshiMarket>([
      { name: "NBA", read: () => kalshiMarketsOrThrow("series_ticker=KXNBAGAME") },
      { name: "NFL", read: () => kalshiMarketsOrThrow("series_ticker=KXNFLGAME") },
    ]),
  ]);
  const nbaM = sportReads.got.get("NBA") ?? [];
  const nflM = sportReads.got.get("NFL") ?? [];
  function sport(group: string, markets: KalshiMarket[], games: Array<{ home: string[]; away: string[] }>) {
    const by = new Map<string, KalshiMarket[]>();
    const soon = Date.now() + 1000 * 60 * 60 * 24 * 12;
    for (const m of markets) {
      const close = m.close_time ? Date.parse(m.close_time) : 0;
      if (!m.event_ticker || !close || close > soon) continue;
      by.set(m.event_ticker, [...(by.get(m.event_ticker) ?? []), m]);
    }
    const built: BoardCard[] = [];
    for (const [id, list] of by) {
      const card = cardFromMarkets(id, group, list, null);
      if (!card) continue;
      card.rows.sort((a, b) => b.crowd - a.crowd);
      const fav = card.rows[0];
      const hit = fav ? games.find((g) => [...g.home, ...g.away].some((name) => fav.label.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(fav.label.toLowerCase()))) : undefined;
      if (hit && fav) card.ours = `Season record is on the scoreboard feed. Crowd favorite is ${fav.label}. This is not a tested win model.`;
      card.title = card.rows.slice(0, 2).map((r) => r.label).join(" vs ");
      built.push(card);
    }
    return built.slice(0, 4);
  }
  cards.push(...sport("NFL", nflM, nfl), ...sport("NBA", nbaM, nba));
  return { cards, unread: [...macroReads.unread, ...sportReads.unread], unreadWhy: new Map([...macroReads.why, ...sportReads.why]) };
}

export const loadBoard = createServerFn({ method: "GET" }).handler(async (): Promise<BoardCard[]> => buildBoard({ climate: true }));

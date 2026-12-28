// Server functions behind the Live page (src/components/live-monitor.tsx):
//   loadMonitorList    which markets the page watches, each with a name and a kind;
//   loadLiveSnapshot   a batched price poll from Yahoo's spark endpoint, for first paint and for symbols with no tick;
//   loadCoinProducts   the Coinbase USD products worth watching, ranked by the last day's dollar volume;
//   loadCoinSnapshot   Coinbase's 24-hour summary for every product in one request, the coins' fallback.
// No key is used anywhere. Both are free, unofficial feeds; a 403 or 429 from either stops this server instance
// from asking that host again for a cooling-off period instead of retrying.

import { createServerFn } from "@tanstack/react-start";
import type { LiveKind, Window } from "@/lib/live-hub";
import { BOARD_COIN_IDS } from "./market-lists.ts";
import { HourBudget } from "./fast-lane.ts";
import { restKeyOf, restUntil } from "./src21/exchange-rest.ts";

export type MonitorItem = {
  /** The symbol the feed knows the market by: Yahoo's ("AAPL", "GC=F", "EURUSD=X") or Coinbase's ("BTC-USD"). */
  id: string;
  /** What the page shows. */
  symbol: string;
  name: string;
  kind: LiveKind;
  feed: "yahoo" | "coinbase";
};

export type SnapshotQuote = {
  id: string;
  price: number;
  /** The previous close the day's change is measured from. */
  prevClose: number | null;
  /** Time of the price, ms. */
  asOf: number | null;
  /** Yahoo's instrumentType, e.g. EQUITY, ETF, FUTURE, CURRENCY. */
  type: string | null;
  name: string | null;
  /** Pre-market, regular and after-hours windows for the current trading day, ms. */
  windows: Window[];
};

/** missing: Yahoo answered but does not know these symbols. failed: no answer came back for these (asked again later). */
/** viaAlpaca: how many of these prices came from Alpaca's IEX feed because Yahoo gave no answer. */
/**
 * bases: a day-change base for a symbol whose live source sends none (spot gold and silver from Pyth): the price at the
 * last 5 PM ET close and that close's own time (metal-base.ts). Never a price to show, only what the change is from.
 */
export type Snapshot = { quotes: SnapshotQuote[]; fetchedAt: number; missing: string[]; failed: string[]; refused: boolean; viaAlpaca?: number; bases?: Array<{ id: string; base: number; at: number }> };

export type CoinProduct = { id: string; symbol: string; name: string; volumeUsd24h: number };
export type CoinProducts = { products: CoinProduct[]; fetchedAt: number | null; refused: boolean; error: string | null };
export type CoinSnapshot = { quotes: Array<{ id: string; price: number; open24h: number | null }>; fetchedAt: number | null; refused: boolean };

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const SYMBOL = /^[A-Za-z0-9.^=-]{1,24}$/;
/** The most symbols one list or snapshot call accepts. */
export const MAX_SYMBOLS = 1_600;
/** How many of the universe's largest stocks the monitor watches. */
export const UNIVERSE_TOP = 1_000;
/** Yahoo spark symbols per request, as sparkMap in market.functions.ts uses. */
const SPARK_BATCH = 20;
/** Spark requests in flight at once from one server instance. */
const SPARK_PARALLEL = 3;
/**
 * How long a polled price is reused for every page that asks. Longer than the page's 15-second poll tick, so two open
 * tabs polling out of step share one upstream request; shorter than the 30-second re-ask, so one tab never gets a
 * stale answer it did not need. The quote keeps its own trade time either way, so this never makes a price look newer.
 */
const SNAPSHOT_TTL_MS = 20_000;
const COOL_OFF_MS = 30 * 60_000;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------------------------------------------
// The board's own markets. These lists are copied from src/lib/market.functions.ts (NAMES, MORE, MORE2, FUTURES, FX,
// COINS), where they are not exported; when this file is wired in, export them there and import them here instead.
// ---------------------------------------------------------------------------------------------------------------
const BOARD_EQUITY: Array<[string, string]> = [
  ["SPY", "S&P 500"], ["QQQ", "Nasdaq 100"], ["IWM", "Russell 2000"], ["DIA", "Dow"], ["GLD", "Gold"],
  ["SLV", "Silver"], ["USO", "Oil"], ["TLT", "Long Treasuries"], ["XLF", "Financials"], ["XLE", "Energy"],
  ["XLK", "Technology"], ["XLV", "Health care"], ["SMH", "Semiconductors"], ["HYG", "High yield"],
  ["LQD", "Investment grade"], ["UNG", "Natural gas fund"], ["AAPL", "Apple"], ["MSFT", "Microsoft"],
  ["NVDA", "NVIDIA"], ["AMZN", "Amazon"], ["META", "Meta"], ["GOOGL", "Alphabet"], ["AVGO", "Broadcom"],
  ["TSLA", "Tesla"], ["AMD", "AMD"], ["JPM", "JPMorgan"], ["LLY", "Eli Lilly"], ["JNJ", "Johnson & Johnson"],
  ["XOM", "Exxon"], ["UNH", "UnitedHealth"], ["COST", "Costco"], ["WMT", "Walmart"], ["ABBV", "AbbVie"],
  ["ZTS", "Zoetis"], ["ITW", "Illinois Tool"], ["PEP", "Pepsi"], ["MA", "Mastercard"], ["TMUS", "T-Mobile"],
  ["ORCL", "Oracle"], ["PLTR", "Palantir"], ["CAT", "Caterpillar"], ["HD", "Home Depot"], ["GS", "Goldman Sachs"],
  ["BAC", "Bank of America"], ["NFLX", "Netflix"], ["CRM", "Salesforce"], ["DIS", "Disney"], ["BA", "Boeing"],
  ["NKE", "Nike"], ["MU", "Micron"], ["PANW", "Palo Alto"], ["TSM", "TSMC"], ["ASML", "ASML"], ["LMT", "Lockheed"],
  ["GE", "GE Aerospace"], ["COP", "ConocoPhillips"], ["VLO", "Valero"], ["KO", "Coca-Cola"], ["MCD", "McDonald's"],
  ["HON", "Honeywell"], ["UNP", "Union Pacific"], ["LOW", "Lowe's"], ["AMAT", "Applied Materials"],
  ["QCOM", "Qualcomm"], ["INTU", "Intuit"], ["BKNG", "Booking"], ["NEE", "NextEra"], ["IBIT", "Bitcoin ETF"],
  ["EEM", "Emerging markets"], ["FXI", "China"], ["DBC", "Commodities"], ["FCX", "Freeport"], ["VTI", "Total market"],
  ["EFA", "Developed markets"], ["EWJ", "Japan"], ["EWZ", "Brazil"], ["VNQ", "Real estate"], ["XBI", "Biotech"],
  ["XOP", "Oil producers"], ["KRE", "Regional banks"], ["GDX", "Gold miners"], ["BITO", "Bitcoin futures"],
  ["ETHA", "Ether ETF"], ["UUP", "US dollar"], ["XLY", "Discretionary"], ["XLP", "Staples"], ["XLU", "Utilities"],
  ["XLB", "Materials"], ["PG", "Procter & Gamble"], ["MRK", "Merck"], ["CVX", "Chevron"], ["WFC", "Wells Fargo"],
  ["AXP", "American Express"], ["SBUX", "Starbucks"], ["LIN", "Linde"], ["ACN", "Accenture"], ["BLK", "BlackRock"],
  ["NOW", "ServiceNow"], ["ADBE", "Adobe"], ["CSCO", "Cisco"], ["IBM", "IBM"], ["INTC", "Intel"], ["PFE", "Pfizer"],
  ["ABT", "Abbott"], ["BRK-B", "Berkshire"], ["V", "Visa"], ["PYPL", "PayPal"], ["UBER", "Uber"], ["ABNB", "Airbnb"],
  ["CRWD", "CrowdStrike"], ["DDOG", "Datadog"], ["SNOW", "Snowflake"], ["NET", "Cloudflare"], ["ANET", "Arista"],
  ["TXN", "Texas Instruments"], ["KLAC", "KLA"], ["LRCX", "Lam Research"], ["SNPS", "Synopsys"], ["CDNS", "Cadence"],
  ["AMGN", "Amgen"], ["GILD", "Gilead"], ["REGN", "Regeneron"], ["VRTX", "Vertex"], ["TMO", "Thermo Fisher"],
  ["DHR", "Danaher"], ["ISRG", "Intuitive Surgical"], ["SYK", "Stryker"], ["CVS", "CVS"], ["CI", "Cigna"],
  ["DE", "Deere"], ["ETN", "Eaton"], ["UPS", "UPS"], ["FDX", "FedEx"], ["NUE", "Nucor"], ["SHW", "Sherwin-Williams"],
  ["APD", "Air Products"], ["EOG", "EOG"], ["SLB", "SLB"], ["MPC", "Marathon Petroleum"], ["NEM", "Newmont"],
  ["SO", "Southern"], ["DUK", "Duke Energy"], ["PLD", "Prologis"], ["AMT", "American Tower"], ["EQIX", "Equinix"],
  ["SPG", "Simon"], ["MS", "Morgan Stanley"], ["C", "Citigroup"], ["SCHW", "Schwab"], ["SPGI", "S&P Global"],
  ["CME", "CME"], ["CB", "Chubb"], ["PGR", "Progressive"], ["PM", "Philip Morris"], ["MO", "Altria"],
  ["CL", "Colgate"], ["MDLZ", "Mondelez"], ["TGT", "Target"], ["TJX", "TJX"], ["CMG", "Chipotle"], ["MAR", "Marriott"],
  ["DAL", "Delta"], ["LULU", "Lululemon"], ["BMY", "Bristol-Myers"], ["MDT", "Medtronic"],
  ["SOXX", "Semiconductor ETF"], ["IGV", "Software ETF"], ["XLC", "Communication"], ["XLRE", "Real estate sector"],
  ["KWEB", "China internet"], ["ARKK", "ARK Innovation"], ["SCHD", "Dividend ETF"], ["VEA", "Developed ex-US"],
  ["VWO", "Emerging ETF"], ["IEF", "7-10y Treasuries"], ["SHY", "Short Treasuries"], ["TIP", "Inflation bonds"],
  ["EMB", "EM bonds"], ["DBA", "Agriculture"], ["CPER", "Copper"], ["WEAT", "Wheat"], ["CORN", "Corn"],
  ["PPLT", "Platinum"], ["TAN", "Solar"], ["OIH", "Oil services"], ["JETS", "Airlines"], ["XRT", "Retail"],
  ["XHB", "Homebuilders"], ["IEMG", "Core emerging"], ["BABA", "Alibaba"], ["TM", "Toyota"], ["SHEL", "Shell"],
  ["BP", "BP"], ["RIO", "Rio Tinto"], ["BHP", "BHP"], ["AZN", "AstraZeneca"], ["NVS", "Novartis"], ["SAP", "SAP"],
  ["MELI", "Mercado Libre"], ["SHOP", "Shopify"], ["ARM", "Arm"], ["FTNT", "Fortinet"], ["ZS", "Zscaler"],
  ["ITB", "Home construction"], ["XLI", "Industrials"], ["XME", "Metals miners"], ["VIG", "Dividend growth"],
  ["SONY", "Sony"],
];
const BOARD_FUTURES: Array<[string, string]> = [
  ["GC=F", "Gold futures"], ["SI=F", "Silver futures"], ["CL=F", "Crude oil"], ["NG=F", "Natural gas"],
  ["HG=F", "Copper"], ["ZC=F", "Corn futures"], ["ZW=F", "Wheat futures"], ["ZS=F", "Soybean futures"],
  ["ES=F", "S&P futures"], ["NQ=F", "Nasdaq futures"], ["RB=F", "Gasoline futures"], ["HO=F", "Heating oil"],
  ["ZN=F", "10-year note"], ["ZB=F", "Treasury bond"],
];
const BOARD_FX: Array<[string, string, string]> = [
  ["EURUSD=X", "EUR/USD", "Euro"], ["JPY=X", "USD/JPY", "Yen"], ["GBPUSD=X", "GBP/USD", "Pound"], ["AUDUSD=X", "AUD/USD", "Aussie"],
  ["USDCHF=X", "USD/CHF", "Swiss franc"], ["USDCAD=X", "USD/CAD", "Canadian dollar"], ["NZDUSD=X", "NZD/USD", "New Zealand dollar"],
];
/** Every coin on the board (the original 18, then the 44 added on 2026-12-05); always kept in the coin list. */
export const BOARD_COINS: string[] = BOARD_COIN_IDS;

export type Extra = { symbol: string; name?: string; kind?: LiveKind };
const KINDS = new Set<LiveKind>(["stock", "fund", "future", "fx", "coin"]);

function cleanExtra(input: unknown): Extra[] {
  const list = (input as { extra?: unknown } | null)?.extra;
  if (!Array.isArray(list)) return [];
  const out: Extra[] = [];
  for (const raw of list.slice(0, MAX_SYMBOLS)) {
    const item = raw as { symbol?: unknown; name?: unknown; kind?: unknown };
    if (typeof item?.symbol !== "string" || !SYMBOL.test(item.symbol)) continue;
    out.push({
      symbol: item.symbol.toUpperCase(),
      name: typeof item.name === "string" ? item.name.slice(0, 120) : undefined,
      kind: typeof item.kind === "string" && KINDS.has(item.kind as LiveKind) ? (item.kind as LiveKind) : undefined,
    });
  }
  return out;
}

/**
 * The monitor's markets in watch order, which is also the order sockets are handed out in: the board's own symbols,
 * then the caller's (the cheap-stock list, later), then the universe's largest stocks, largest first. Repeats keep
 * their first place; nothing past MAX_SYMBOLS is kept. Board equities not in the stock universe are funds (the universe
 * lists companies only); the page corrects any kind from the feed's own instrument type once a price arrives.
 */
export function monitorItems(markets: ReadonlyArray<{ s: string; n: string }>, extra: Extra[], top = UNIVERSE_TOP): MonitorItem[] {
  const inUniverse = new Map(markets.map((m) => [m.s, m.n]));
  const items: MonitorItem[] = [];
  const seen = new Set<string>();
  const add = (item: MonitorItem) => {
    if (seen.has(item.id) || items.length >= MAX_SYMBOLS) return;
    seen.add(item.id);
    items.push(item);
  };
  for (const [symbol, name] of BOARD_EQUITY) add({ id: symbol, symbol, name, kind: inUniverse.has(symbol) ? "stock" : "fund", feed: "yahoo" });
  for (const [symbol, name] of BOARD_FUTURES) add({ id: symbol, symbol: symbol.replace(/=F$/, ""), name, kind: "future", feed: "yahoo" });
  for (const [id, symbol, name] of BOARD_FX) add({ id, symbol, name, kind: "fx", feed: "yahoo" });
  for (const one of extra) {
    const kind = one.kind ?? (one.symbol.endsWith("=X") ? "fx" : one.symbol.endsWith("=F") ? "future" : "stock");
    if (kind === "coin") continue;
    add({ id: one.symbol, symbol: one.symbol, name: one.name ?? inUniverse.get(one.symbol) ?? one.symbol, kind, feed: "yahoo" });
  }
  for (const market of markets.slice(0, top)) add({ id: market.s, symbol: market.s, name: market.n, kind: "stock", feed: "yahoo" });
  return items;
}

/** (a) The monitor's markets; see monitorItems. Coins are listed separately by loadCoinProducts. */
export const loadMonitorList = createServerFn({ method: "POST" })
  .validator((input: { extra?: Extra[] } | undefined) => ({ extra: cleanExtra(input) }))
  .handler(async ({ data }): Promise<{ items: MonitorItem[]; universeBuiltAt: string }> => {
    const { universe } = await import("@/lib/universe-data");
    return { items: monitorItems(universe.markets, data.extra), universeBuiltAt: universe.builtAt };
  });

// ---------------------------------------------------------------------------------------------------------------
// (b) Batched snapshot poll.
// ---------------------------------------------------------------------------------------------------------------
type Held = { at: number; quote: SnapshotQuote | null };
const held = new Map<string, Held>();
const inflight = new Map<string, Promise<void>>();
const refusedUntil = new Map<string, number>();

function hostRefused(host: string, now = Date.now()): boolean {
  const until = refusedUntil.get(host);
  return until != null && until > now;
}

async function getJson(url: string, ms = 12_000): Promise<unknown> {
  const host = new URL(url).host;
  if (hostRefused(host)) throw new Error(`Cooling off after a refusal from ${host}`);
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(ms) });
  if (res.status === 403 || res.status === 429) {
    refusedUntil.set(host, Date.now() + COOL_OFF_MS);
    throw new Error(`Upstream ${res.status}`);
  }
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json();
}

type SparkMeta = {
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  regularMarketTime?: number;
  instrumentType?: string;
  shortName?: string;
  longName?: string;
  currentTradingPeriod?: Record<string, { start?: number; end?: number } | undefined>;
};

/** Reads Yahoo's spark answer into quotes. Exported for tests with a saved answer. */
export function readSpark(raw: unknown): SnapshotQuote[] {
  const rows = (raw as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: SparkMeta }> }> } })?.spark?.result ?? [];
  const out: SnapshotQuote[] = [];
  for (const row of rows) {
    const meta = row.response?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (!row.symbol || price == null || !Number.isFinite(price) || price <= 0) continue;
    const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? null;
    const windows: Window[] = [];
    for (const part of ["pre", "regular", "post"]) {
      const w = meta?.currentTradingPeriod?.[part];
      if (w?.start != null && w.end != null && w.end > w.start) windows.push({ start: w.start * 1000, end: w.end * 1000 });
    }
    out.push({
      id: row.symbol,
      price,
      prevClose: prev != null && Number.isFinite(prev) && prev > 0 ? prev : null,
      asOf: meta?.regularMarketTime ? meta.regularMarketTime * 1000 : null,
      type: meta?.instrumentType ?? null,
      name: meta?.longName ?? meta?.shortName ?? null,
      windows,
    });
  }
  return out;
}

async function fetchSparkBatch(symbols: string[]): Promise<void> {
  const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map((s) => encodeURIComponent(s)).join(",")}&range=1d&interval=1m`;
  const at = Date.now();
  try {
    const quotes = readSpark(await getJson(url));
    const got = new Map(quotes.map((q) => [q.id, q]));
    for (const symbol of symbols) {
      held.set(symbol, { at, quote: got.get(symbol) ?? null });
      fromAlpaca.delete(symbol);
    }
  } catch {
    // Leave older held prices in place; a failed batch is simply not refreshed.
  }
}

/**
 * Runs the tasks `parallel` at a time. Never rejects: a task that throws is skipped and the worker moves on. Before
 * 2026-12-06 one failed batch rejected the pool (started with `void`, so an unhandled rejection) and stopped that
 * worker, so batches queued behind it never ran and the visitors waiting on them waited for the host's time limit.
 */
export async function pool(tasks: Array<() => Promise<void>>, parallel: number): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++];
      try {
        await task();
      } catch {
        /* that batch's symbols go unanswered; the rest still run */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, tasks.length) }, worker));
}

function cleanSymbols(input: unknown): string[] {
  const list = (input as { symbols?: unknown } | null)?.symbols;
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const s of list) if (typeof s === "string" && SYMBOL.test(s)) out.add(s.toUpperCase());
  return [...out].slice(0, MAX_SYMBOLS);
}

/**
 * (b) Prices for up to MAX_SYMBOLS symbols. Each symbol's answer is kept for SNAPSHOT_TTL_MS and shared by every page,
 * and a symbol already being fetched is waited for rather than asked twice. Requests go SPARK_BATCH symbols at a time,
 * SPARK_PARALLEL at once.
 */
export const loadLiveSnapshot = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: cleanSymbols(input) }))
  .handler(async ({ data }): Promise<Snapshot> => snapshotFor(data.symbols, { bases: true }));

/** Outside requests the fast lane (/api/quotes) has made this hour, per host, against its ceilings (fast-lane.ts). */
export const laneBudget = new HourBudget();
const YAHOO = "query1.finance.yahoo.com";

/**
 * How much longer (ms) a held price may stand because its exchange is shut (src21/exchange-rest.ts). A US stock's whole
 * 4:00 to 20:00 day counts as open here: these answers carry the pre-market and post-market windows the page reads.
 */
function restLeft(symbol: string, h: Held, now: number): number {
  const key = h.quote && !fromAlpaca.has(symbol) ? restKeyOf(symbol) : null;
  const until = key ? restUntil(key === "US" ? "US-EXT" : key, h.at) : null;
  return until == null ? 0 : until - now;
}
/** Whole seconds the edge may keep an answer for these symbols because every one of them is at rest; 0 otherwise. */
export function restSeconds(symbols: readonly string[], now: number): number {
  let left = REST_EDGE_MS;
  for (const s of symbols) {
    const h = held.get(s);
    left = Math.min(left, h ? restLeft(s, h, now) : 0);
  }
  return Math.max(0, Math.floor(left / 1000));
}
const REST_EDGE_MS = 10 * 60_000;

/**
 * The snapshot itself, shared by the POST above and the fast lane's GET route (src/routes/api/quotes.ts). With
 * `bases: false` nothing touches the database (the metals' 5 PM ET closes are left to the POST); with `budget`, each
 * Yahoo request is counted against that hour's ceiling and a batch past it is not asked (its symbols come back as
 * failed, or as the older held price).
 */
export async function snapshotFor(symbols: string[], opts: { bases: boolean; budget?: HourBudget; origin?: string; rest?: boolean }): Promise<Snapshot> {
  const now = Date.now();
  const refused = hostRefused(YAHOO, now);
  const waits: Promise<void>[] = [];
  const need: string[] = [];
  for (const symbol of symbols) {
    const h = held.get(symbol);
    if (h && now - h.at < SNAPSHOT_TTL_MS) continue;
    // src21-c (the pages' price lane only): a price read after its exchange closed stands until it opens.
    if (opts.rest && h && restLeft(symbol, h, now) > 0) continue;
    const pending = inflight.get(symbol);
    if (pending) waits.push(pending);
    else need.push(symbol);
  }
  if (!refused && need.length) {
    const tasks = [];
    for (let i = 0; i < need.length; i += SPARK_BATCH) {
      const batch = need.slice(i, i + SPARK_BATCH);
      if (opts.budget && !opts.budget.allows(YAHOO, 1, now)) {
        opts.budget.holdBack(YAHOO, now);
        continue;
      }
      opts.budget?.spend(YAHOO, 1, now);
      let release!: () => void;
      const done = new Promise<void>((resolve) => (release = resolve));
      for (const s of batch) inflight.set(s, done);
      waits.push(done);
      tasks.push(async () => {
        try {
          if (!hostRefused(YAHOO)) await fetchSparkBatch(batch);
        } finally {
          for (const s of batch) if (inflight.get(s) === done) inflight.delete(s);
          release();
        }
      });
    }
    void pool(tasks, SPARK_PARALLEL);
  }
  // e2e14: a server that has just started asks for the futures' kept settlements beside the prices. Never waited for.
  const futures = symbols.filter((s) => s.endsWith("=F"));
  if (futures.length) (await import("@/lib/futures-session-prev.server")).primeSessionPrevs(futures, now, { db: opts.bases, origin: opts.origin });
  await Promise.all(waits);
  const [viaAlpaca, bases] = await Promise.all([alpacaFallback(symbols, now), opts.bases ? metalBases(symbols, now) : Promise.resolve([])]);
  // Forget answers no page has asked for in a while, so the memory stays bounded.
  if (held.size > MAX_SYMBOLS * 3) for (const [k, v] of held) if (now - v.at > 10 * 60_000) held.delete(k);
  const answers = answersFor(symbols, held);
  if (answers.quotes.some((q) => q.id.endsWith("=F"))) answers.quotes = await withFuturesBases(answers.quotes, now, opts.bases);
  return { ...answers, fetchedAt: Date.now(), refused: hostRefused(YAHOO), viaAlpaca, ...(bases.length ? { bases } : {}) };
}

/**
 * e2e2: a finished future's previous close is the kept settlement (futures-prior.ts pollFuturesBase), the base the
 * Futures board uses, not Yahoo's figure (then the same session's last trade); null while it is not known (e2e14). Notes each trading future's previous
 * close in the shared store first. `db`: whether the store may sync with kv (inside the database window only, at most
 * every ten minutes; the fast lane's GET passes false). Asks no outside host.
 */
async function withFuturesBases(quotes: SnapshotQuote[], now: number, db: boolean): Promise<SnapshotQuote[]> {
  try {
    const [{ pollFuturesBase }, store] = await Promise.all([import("@/lib/futures-prior"), import("@/lib/futures-session-prev.server")]);
    const read = quotes.map((q) => ({ q, got: pollFuturesBase(q, store.heldSessionPrevs(), now) }));
    store.noteSessionPrevs(read.filter((r) => r.got.note).map((r) => [r.q.id, r.got.note] as const), now);
    void store.syncSessionPrevs(now, { db });
    const kept = store.heldSessionPrevs();
    return quotes.map((q) => {
      const base = pollFuturesBase(q, kept, now).base;
      return base !== q.prevClose ? { ...q, prevClose: base } : q;
    });
  } catch {
    return quotes;
  }
}

/** What the fast lane's status view shows: held symbols, the hour's requests per host, and which hosts are cooling off. */
export function laneStatus(now = Date.now()): { held: number; inflight: number; hosts: ReturnType<HourBudget["snapshot"]>; coolingOff: Array<{ host: string; until: string }> } {
  const coolingOff = [...refusedUntil].filter(([, until]) => until > now).map(([host, until]) => ({ host, until: new Date(until).toISOString() }));
  return { held: held.size, inflight: inflight.size, hosts: laneBudget.snapshot(now), coolingOff };
}

/** The 5 PM ET close of each asked metal (spot gold, silver), from kv; empty when none is asked or none is kept. */
async function metalBases(symbols: readonly string[], now: number): Promise<Array<{ id: string; base: number; at: number }>> {
  const { METAL_SYMBOL, baseFor } = await import("@/lib/metal-base");
  const asked = symbols.filter((s) => METAL_SYMBOL[s]);
  if (!asked.length) return [];
  try {
    const { getSql } = await import("@/lib/db");
    const { metalBasesForSnapshot } = await import("@/lib/metal-base.server");
    const kept = await metalBasesForSnapshot(await getSql(), now);
    return asked.flatMap((id) => {
      const b = baseFor(kept, id, now);
      return b ? [{ id, base: b.base, at: b.at }] : [];
    });
  } catch {
    return [];
  }
}

/** Symbols whose held price is Alpaca's, and when each symbol was last asked of Alpaca. */
const fromAlpaca = new Set<string>();
const alpacaAsked = new Map<string, number>();
const ALPACA_FALLBACK_MAX = 300;

/**
 * When Yahoo gave no fresh answer for a plain stock symbol (refused, timed out or errored), its price is read from
 * Alpaca's IEX feed instead, if the two keys are set: at most ALPACA_FALLBACK_MAX symbols a call, 100 a request, each
 * symbol at most once a minute. The quote keeps the name and trading windows Yahoo last gave, if any. Returns how many
 * of the asked symbols are held from Alpaca.
 */
async function alpacaFallback(symbols: readonly string[], now: number): Promise<number> {
  const need = symbols
    .filter((s) => /^[A-Z]{1,5}$/.test(s) && now - (held.get(s)?.at ?? 0) >= SNAPSHOT_TTL_MS && now - (alpacaAsked.get(s) ?? 0) >= 60_000)
    .slice(0, ALPACA_FALLBACK_MAX);
  if (need.length) {
    const { ALPACA_HOST, AlpacaRefused, alpacaKeys, fetchStockSnapshots } = await import("@/lib/outside/alpaca");
    const keys = alpacaKeys();
    if (keys && !hostRefused(ALPACA_HOST, now)) {
      try {
        for (let i = 0; i < need.length; i += 100) {
          const batch = need.slice(i, i + 100);
          for (const s of batch) alpacaAsked.set(s, now);
          for (const q of await fetchStockSnapshots(batch, keys)) {
            const before = held.get(q.id)?.quote;
            held.set(q.id, { at: Date.now(), quote: { id: q.id, price: q.price, prevClose: q.prevClose ?? before?.prevClose ?? null, asOf: q.asOf, type: before?.type ?? null, name: before?.name ?? null, windows: before?.windows ?? [] } });
            fromAlpaca.add(q.id);
          }
        }
      } catch (error) {
        if (error instanceof AlpacaRefused) refusedUntil.set(ALPACA_HOST, Date.now() + COOL_OFF_MS);
      }
    }
    if (alpacaAsked.size > MAX_SYMBOLS * 3) for (const [k, at] of alpacaAsked) if (now - at > 10 * 60_000) alpacaAsked.delete(k);
  }
  return symbols.filter((s) => fromAlpaca.has(s)).length;
}

/**
 * Sorts the asked symbols by what is held for them: a quote; missing (Yahoo answered and did not know the symbol); or
 * failed (no answer at all: the request timed out, errored or was refused). Only missing symbols may be set aside by
 * the page; a failed one is asked again. Exported for tests.
 */
export function answersFor(symbols: readonly string[], heldNow: ReadonlyMap<string, { quote: SnapshotQuote | null }>): { quotes: SnapshotQuote[]; missing: string[]; failed: string[] } {
  const quotes: SnapshotQuote[] = [];
  const missing: string[] = [];
  const failed: string[] = [];
  for (const symbol of symbols) {
    const h = heldNow.get(symbol);
    if (!h) failed.push(symbol);
    else if (h.quote) quotes.push(h.quote);
    else missing.push(symbol);
  }
  return { quotes, missing, failed };
}

// ---------------------------------------------------------------------------------------------------------------
// (c) Coinbase products.
// ---------------------------------------------------------------------------------------------------------------
const COINBASE = "https://api.exchange.coinbase.com";
let coinList: { at: number; value: CoinProducts } | null = null;
/** Every online Coinbase USD product from the same day's read (no 300 limit), for search and single pages. */
let coinAll: CoinProduct[] = [];
let coinListPending: Promise<CoinProducts> | null = null;

type CbProduct = { id?: string; base_currency?: string; quote_currency?: string; status?: string; trading_disabled?: boolean; cancel_only?: boolean; auction_mode?: boolean; fx_stablecoin?: boolean };
type CbStats = Record<string, { stats_24hour?: { open?: string; last?: string; volume?: string } } | undefined>;
type CbCurrency = { id?: string; name?: string };

/** Picks the USD products worth watching, ranked by the last day's dollar volume. Exported for tests. */
export function rankCoinProducts(products: CbProduct[], stats: CbStats, currencies: CbCurrency[], limit: number): CoinProduct[] {
  const names = new Map(currencies.filter((c) => c.id && c.name).map((c) => [c.id as string, c.name as string]));
  const out: CoinProduct[] = [];
  for (const p of products) {
    if (!p.id || p.quote_currency !== "USD" || p.status !== "online" || p.trading_disabled || p.cancel_only || p.auction_mode || p.fx_stablecoin) continue;
    const day = stats[p.id]?.stats_24hour;
    const last = Number(day?.last);
    const volume = Number(day?.volume);
    const volumeUsd24h = Number.isFinite(last) && Number.isFinite(volume) ? last * volume : 0;
    const base = p.base_currency ?? p.id.replace(/-USD$/, "");
    out.push({ id: p.id, symbol: base, name: names.get(base) ?? base, volumeUsd24h });
  }
  out.sort((a, b) => b.volumeUsd24h - a.volumeUsd24h || a.id.localeCompare(b.id));
  const board = new Set(BOARD_COINS);
  const kept = out.slice(0, limit);
  const keptIds = new Set(kept.map((p) => p.id));
  for (const p of out) if (board.has(p.id) && !keptIds.has(p.id)) kept.push(p);
  return kept;
}

/** The most Coinbase products the coin socket follows. */
export const COIN_LIMIT = 300;

/** (c) Coinbase USD products worth watching, kept for a day. Products, stats and names are three public requests. */
export const loadCoinProducts = createServerFn({ method: "GET" }).handler(async (): Promise<CoinProducts> => readCoinProducts());

async function readCoinProducts(): Promise<CoinProducts> {
  const now = Date.now();
  if (coinList && now - coinList.at < DAY_MS && coinList.value.products.length) return coinList.value;
  if (coinListPending) return coinListPending;
  coinListPending = (async (): Promise<CoinProducts> => {
    try {
      const products = (await getJson(`${COINBASE}/products`, 20_000)) as CbProduct[];
      const stats = (await getJson(`${COINBASE}/products/stats`, 20_000)) as CbStats;
      let currencies: CbCurrency[] = [];
      try {
        currencies = (await getJson(`${COINBASE}/currencies`, 20_000)) as CbCurrency[];
      } catch {
        currencies = [];
      }
      const every = rankCoinProducts(Array.isArray(products) ? products : [], stats ?? {}, Array.isArray(currencies) ? currencies : [], Number.MAX_SAFE_INTEGER);
      const value: CoinProducts = { products: rankCoinProducts(Array.isArray(products) ? products : [], stats ?? {}, Array.isArray(currencies) ? currencies : [], COIN_LIMIT), fetchedAt: Date.now(), refused: false, error: null };
      if (every.length) coinAll = every;
      coinList = { at: Date.now(), value };
      return value;
    } catch (error) {
      const refused = hostRefused("api.exchange.coinbase.com");
      if (coinList) return { ...coinList.value, refused };
      // Without the list, fall back to the board's own coins so the socket still has something to follow.
      return { products: BOARD_COINS.map((id) => ({ id, symbol: id.replace(/-USD$/, ""), name: id.replace(/-USD$/, ""), volumeUsd24h: 0 })), fetchedAt: null, refused, error: error instanceof Error ? error.message : "Coinbase product list unavailable" };
    } finally {
      coinListPending = null;
    }
  })();
  return coinListPending;
}

/**
 * Every coin Coinbase trades against the dollar (name, ticker, product id), most traded first, from the day's product
 * read above: no extra request when the list is already in memory. Server-side only (the search box reads it).
 */
export async function everyCoinbaseCoin(): Promise<CoinProduct[]> {
  if (!coinAll.length || !coinList || Date.now() - coinList.at >= DAY_MS) await readCoinProducts().catch(() => null);
  return coinAll.length ? coinAll : coinList?.value.products ?? [];
}

let coinStats: { at: number; value: CoinSnapshot } | null = null;
let coinStatsPending: Promise<CoinSnapshot> | null = null;

/**
 * Coinbase's 24-hour summary (last trade and the price 24 hours ago) for every product in one request, kept for 30
 * seconds. It carries no trade time, so the page never counts these prices as live.
 */
export const loadCoinSnapshot = createServerFn({ method: "GET" }).handler(async (): Promise<CoinSnapshot> => {
  const now = Date.now();
  if (coinStats && now - coinStats.at < 30_000) return coinStats.value;
  if (coinStatsPending) return coinStatsPending;
  coinStatsPending = (async (): Promise<CoinSnapshot> => {
    try {
      const stats = (await getJson(`${COINBASE}/products/stats`, 20_000)) as CbStats;
      const quotes: CoinSnapshot["quotes"] = [];
      for (const [id, row] of Object.entries(stats ?? {})) {
        if (!id.endsWith("-USD")) continue;
        const price = Number(row?.stats_24hour?.last);
        const open = Number(row?.stats_24hour?.open);
        if (Number.isFinite(price) && price > 0) quotes.push({ id, price, open24h: Number.isFinite(open) && open > 0 ? open : null });
      }
      const value = { quotes, fetchedAt: Date.now(), refused: false };
      coinStats = { at: Date.now(), value };
      return value;
    } catch {
      return { quotes: coinStats?.value.quotes ?? [], fetchedAt: coinStats?.value.fetchedAt ?? null, refused: hostRefused("api.exchange.coinbase.com") };
    } finally {
      coinStatsPending = null;
    }
  })();
  return coinStatsPending;
});

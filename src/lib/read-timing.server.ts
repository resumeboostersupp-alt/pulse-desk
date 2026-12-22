// tabs26: the pages a timing read can measure (GET /api/jobs?timing=stock|calendar|kalshi|polymarket|today|congress|market, cron
// secret, database window only). Each stage is the page's own loader; outside requests are refused and nothing is written.
import type { Sql } from "./db.ts";
import { withoutOutside } from "./no-outside.ts";
import { timeStages, type StageNote } from "./read-timing.ts";

export const TIMING_PAGES = ["stock", "calendar", "kalshi", "polymarket", "today", "congress", "market"] as const;
export type TimingPage = (typeof TIMING_PAGES)[number];
type Stage = { stage: string; run: (sql: Sql) => Promise<unknown> };

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function stockStages(symbol: string, now: number): Stage[] {
  return [
    { stage: "evidence", run: async (sql) => (await import("./evidence.server.ts")).evidenceFor(sql, symbol, now) },
    { stage: "evidence again (shared parts in memory)", run: async (sql) => (await import("./evidence.server.ts")).evidenceFor(sql, symbol, now) },
    { stage: "growth card", run: async (sql) => (await import("./growth-card.server.ts")).growthCardFor(symbol, { sql: sql as never }) },
    { stage: "politicians' trades", run: async (sql) => (await import("./congress-trades.server.ts")).loadCongressPageFrom(sql, { ticker: symbol, limit: 100 }, now) },
    { stage: "chart events", run: async (sql) => (await import("./chart-catalysts.server.ts")).chartCatalysts(sql, symbol, day(now - 3653 * 86_400_000), day(now + 366 * 86_400_000), { kind: "equity" }) },
  ];
}

function betStages(venue: "kalshi" | "polymarket"): Stage[] {
  return [
    { stage: "questions", run: async (sql) => (await import("./bets.server.ts")).searchQuestions(sql, { venue }) },
    { stage: "record", run: async (sql) => (await import("./bets.server.ts")).betRecord(sql, venue) },
    { stage: "picks, built", run: async (sql) => (await import("./outside-ledger.server.ts")).picksBoard(sql, venue) },
    { stage: "prices checked against each other", run: async (sql) => (await import("./mispriced.server.ts")).wrongBoard(sql, venue) },
    { stage: "market board", run: async (sql) => (await import("./bets-board.server.ts")).marketBoard(sql, { venue }) },
  ];
}

/** tabs29: Today's two "what changed" reads: since the last session (kept ten minutes) and since a visitor's look a day and a week ago. */
function todayStages(now: number, noteRows: (r: Array<{ kind: string; rows: number; days: number }>) => void): Stage[] {
  const since = (days: number) => async (sql: Sql) => (await import("./what-changed.server.ts")).changedSince(sql as never, now - days * 86_400_000, [], now);
  return [
    { stage: "changed since a look a day ago", run: since(1) },
    { stage: "changed since a look a week ago", run: since(7) },
    { stage: "changed since the last session, built", run: async (sql) => (await import("./what-changed.server.ts")).whatChanged(sql as never, now, true) },
    { stage: "how many rows the growing lists hold (not a page's read)", run: async (sql) => noteRows(await (await import("./what-changed.server.ts")).slotListRows(sql as never)) },
  ];
}

/** tabs29: the Politicians' trades tab: its kept answers, then the same answers built. */
function congressStages(now: number): Stage[] {
  const S = () => import("./congress-trades.server.ts");
  return [
    { stage: "the tab's first answers, as kept", run: async (sql) => sql`select key, value from kv where key = any(${["page:congress-page", "page:congress-lean"]}::text[])` },
    { stage: "trades, built", run: async (sql) => (await S()).loadCongressPageFrom(sql, { limit: 40, offset: 0 }, now) },
    { stage: "what trades point to, built (the record in memory)", run: async (sql) => (await S()).loadCongressLeanFrom(sql, {}, now) },
    { stage: "summary, built (the record in memory)", run: async (sql) => (await S()).loadCongressSummaryFrom(sql, { days: 90, now }) },
  ];
}

/**
 * tabs31: the Markets pages' slowest stored reads in the live check after tabs29 (index, coin, future and stock pages
 * settled at 5 to 6 s): "What people are saying" for each kind of market (0.9 s median, 4.3 s at worst), the coin
 * page's desk and drivers (1.6 s each) and the asset context (2.6 s on the coin page). The symbol is the stock's.
 */
function marketStages(symbol: string, now: number): Stage[] {
  const s3 = (sym: string, kind: string) => async (sql: Sql) => (await import("./sentiment3.server.ts")).sentiment3For(sql, { symbol: sym, kind: kind as never, name: null, reader: "rules-v4" }, now);
  return [
    { stage: `what people are saying, ${symbol}`, run: s3(symbol, "equity") },
    { stage: `what people are saying, ${symbol} again (shared parts in memory)`, run: s3(symbol, "equity") },
    { stage: "what people are saying, the S&P 500", run: s3("^GSPC", "equity") },
    { stage: "what people are saying, bitcoin", run: s3("BTC-USD", "crypto") },
    { stage: "what people are saying, crude oil", run: s3("CL=F", "futures") },
    { stage: "coin desk, bitcoin", run: async (sql) => (await import("./coin-desk.server.ts")).loadCoinDesk("BTC-USD", { sql: sql as never, now }) },
    { stage: "coin drivers, bitcoin", run: async (sql) => (await import("./crypto-drivers.server.ts")).loadCoinDrivers("BTC-USD", { sql: sql as never, now }) },
    { stage: `asset context, ${symbol} (outside sources refused here)`, run: async () => (await import("./asset-context.server.ts")).loadAssetContext({ symbol, kind: "equity", name: symbol, price: null }, now) },
  ];
}

export type CalendarSection = { section: string; readAt: string | null; ageMinutes: number | null; everyMinutes: number; stale: boolean; bytes: number; /** tabs29: the newest period the kept figures cover, where the section has one. */ newest?: string; /** tabs30: why a stale section was not read: its host's pause, and the collector's last failed read with its status. */ pausedUntil?: string | null; pauseWhy?: string | null; failedAt?: string | null; failedStatus?: number | null };

/** The Economy calendar's kept sections: how old each is and whether the next visit would ask its source again. */
async function calendarSections(sql: Sql, now: number): Promise<CalendarSection[]> {
  const M = await import("./macro-extra.server.ts");
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like 'macro-extra:%'`;
  const by = new Map(rows.map((r) => [r.key, typeof r.value === "string" ? (JSON.parse(r.value) as unknown) : r.value]));
  const newestOf = (d: unknown): string | null => {
    const x = d as { weeks?: Array<{ weekEnded?: string }>; newest?: string | null } | null | undefined;
    return x?.weeks?.[0]?.weekEnded ?? x?.newest ?? null;
  };
  return M.SECTION_KEYS.map((section) => {
    const v = by.get(M.storeKey(section)) as { readAt?: unknown; data?: unknown } | undefined;
    const newest = newestOf(v?.data);
    const readAt = typeof v?.readAt === "string" ? v.readAt : null;
    const age = readAt ? now - Date.parse(readAt) : null;
    const host = M.SECTION_HOST[section];
    const pause = host ? (by.get(M.pauseKey(host)) as { until?: unknown; why?: unknown } | undefined) : undefined;
    const tried = by.get(M.triedKey(section)) as { at?: unknown; status?: unknown } | undefined;
    const why = {
      ...(typeof pause?.until === "string" && Date.parse(pause.until) > now ? { pausedUntil: pause.until, pauseWhy: typeof pause.why === "string" ? pause.why : null } : {}),
      ...(typeof tried?.at === "string" ? { failedAt: tried.at, failedStatus: typeof tried.status === "number" ? tried.status : null } : {}),
    };
    return { section, readAt, ageMinutes: age == null ? null : Math.round(age / 60_000), everyMinutes: Math.round(M.FRESH_MS[section] / 60_000), stale: age == null || age >= M.FRESH_MS[section], bytes: v ? JSON.stringify(v).length : 0, ...(newest ? { newest } : {}), ...why };
  });
}

async function keptBisRates(sql: Sql, now: number): Promise<Array<{ ccy: string; rate: number; date: string }>> {
  const [{ loadMarketWide }, { bisRates }] = await Promise.all([import("./market-wide.server.ts"), import("./tab-extras.ts")]);
  return Object.values(bisRates((await loadMarketWide({ sql: sql as never, now })).rates)).flatMap((r) => (r ? [{ ccy: r.ccy, rate: r.rate, date: String(r.date) }] : []));
}

export type TimingRead = { ok: true; page: TimingPage; symbol: string | null; at: string; stages: StageNote[]; sections?: CalendarSection[]; lists?: Array<{ kind: string; rows: number; days: number }>; /** tabs29: the kept central-bank rates the Currencies tab takes from the BIS table (JPY, NZD). */ rates?: Array<{ ccy: string; rate: number; date: string }>; outsideRefused: number };

export async function readTiming(sql: Sql, page: TimingPage, symbolIn: string, now = Date.now()): Promise<TimingRead> {
  const symbol = /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbolIn.trim().toUpperCase()) ? symbolIn.trim().toUpperCase() : "AAPL";
  let sections: CalendarSection[] | undefined;
  let lists: TimingRead["lists"];
  let rates: TimingRead["rates"];
  const stages: Stage[] =
    page === "stock" ? stockStages(symbol, now)
    : page === "calendar" ? [{ stage: "kept sections", run: async (s) => void (sections = await calendarSections(s, now)) }, { stage: "kept central-bank rates", run: async (s) => void (rates = await keptBisRates(s, now)) }]
    : page === "today" ? todayStages(now, (r) => void (lists = r))
    : page === "congress" ? congressStages(now)
    : page === "market" ? marketStages(symbol, now)
    : betStages(page);
  const r = await withoutOutside(() => timeStages(sql, stages));
  if (!r.ok) throw r.error;
  return { ok: true, page, symbol: page === "stock" || page === "market" ? symbol : null, at: new Date(now).toISOString(), stages: r.value, ...(sections ? { sections } : {}), ...(lists ? { lists } : {}), ...(rates ? { rates } : {}), outsideRefused: r.refused };
}

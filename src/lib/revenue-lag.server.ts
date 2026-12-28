// "Revenue jumped, price did not": for a fixed list of large companies, the newest quarter's revenue from the
// company's own SEC filing beside the share price over the last 63 sessions. A company is flagged when revenue rose
// at least 10% on the quarter before and the price rose by less than that. Every company read is shown, flagged or
// not, with every figure the flag is made from.
//
// This is an untested screen: no history test on this site has shown that a flagged stock goes on to do better.
// It is a list of facts, shown so a reader can look further; the page says so.
//
// Requests: the SEC's ticker list once a month, one facts file per company a day (data.sec.gov), and one Yahoo price
// history per company a day. Each company's row is kept a day in the site's store, and a page view reads only what
// is missing or stale, a few at a time within a short budget, so a first view fills in over a few loads.
// A 403 or 429 from the SEC stops all reads for a day. Without the SEC contact header nothing is asked of the SEC.
import { daysBetween } from "./feed-math.ts";
import { SecRefused, fetchCompanyFacts, fetchTickers, type SecFacts, type SecQuarter } from "./outside/sec-facts.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const LAG_COMPANIES: Array<[string, string]> = [
  ["NVDA", "NVIDIA"], ["AAPL", "Apple"], ["MSFT", "Microsoft"], ["AMZN", "Amazon"], ["META", "Meta"], ["GOOGL", "Alphabet"],
  ["LLY", "Eli Lilly"], ["AVGO", "Broadcom"], ["TSLA", "Tesla"], ["NFLX", "Netflix"], ["AMD", "AMD"], ["ORCL", "Oracle"],
  ["CRM", "Salesforce"], ["ADBE", "Adobe"], ["COST", "Costco"], ["WMT", "Walmart"], ["HD", "Home Depot"], ["PG", "Procter & Gamble"],
  ["KO", "Coca-Cola"], ["PEP", "PepsiCo"], ["MCD", "McDonald's"], ["NKE", "Nike"], ["DIS", "Disney"], ["JNJ", "Johnson & Johnson"],
  ["UNH", "UnitedHealth"], ["MRK", "Merck"], ["ABBV", "AbbVie"], ["PFE", "Pfizer"], ["XOM", "Exxon Mobil"], ["CVX", "Chevron"],
  ["CAT", "Caterpillar"], ["BA", "Boeing"], ["GE", "GE Aerospace"], ["UBER", "Uber"], ["PLTR", "Palantir"], ["NOW", "ServiceNow"],
  ["INTC", "Intel"], ["QCOM", "Qualcomm"], ["MU", "Micron"], ["CSCO", "Cisco"], ["IBM", "IBM"], ["V", "Visa"], ["MA", "Mastercard"],
  ["PYPL", "PayPal"], ["SBUX", "Starbucks"], ["TGT", "Target"], ["LOW", "Lowe's"], ["SHOP", "Shopify"],
];
export const LAG_RULE = { revenueUp: 0.1, sessions: 63, maxQuarterAgeDays: 200 };

export type LagRow = {
  symbol: string;
  name: string;
  form: string;
  /** The last day of the newest quarter on file, and the day its filing reached the SEC. */
  period: string;
  filed: string | null;
  revenue: number;
  prev: number;
  /** Change on the quarter before, and on the same quarter a year earlier. */
  qoq: number;
  yearAgo: number | null;
  yoy: number | null;
  /** Up to the last eight quarters, oldest first. */
  quarters: SecQuarter[];
  price: number;
  /** Price change over the last 63 sessions, and since the filing day when that day is in the price history. */
  priceChange: number;
  sinceFiled: number | null;
  /** Revenue change minus price change: how far the price trails the revenue step. */
  lag: number;
  hit: boolean;
};
export type RevenueLagView = { rows: LagRow[]; hits: number; total: number; read: number; unreadable: string[]; waiting: number; note: string | null; readAt: string | null };

export type DayClose = { day: string; close: number };

/** One company's row from its filed quarters and its daily closes. Null when the figures cannot support a comparison. Pure. */
export function lagRow(symbol: string, name: string, facts: SecFacts, closes: DayClose[], today: string): LagRow | null {
  const qs = facts.quarters;
  const last = qs[qs.length - 1];
  const prev = qs[qs.length - 2];
  if (!last || !prev || !(prev.val > 0) || !(last.val > 0)) return null;
  const gap = daysBetween(prev.end, last.end);
  if (gap < 80 || gap > 100) return null;
  if (daysBetween(last.end, today) > LAG_RULE.maxQuarterAgeDays) return null;
  if (closes.length <= LAG_RULE.sessions) return null;
  const price = closes[closes.length - 1].close;
  const before = closes[closes.length - 1 - LAG_RULE.sessions].close;
  if (!(price > 0) || !(before > 0)) return null;
  const ya = qs.find((q) => {
    const d = daysBetween(q.end, last.end);
    return d >= 345 && d <= 385;
  });
  const qoq = last.val / prev.val - 1;
  const priceChange = price / before - 1;
  const atFiling = facts.filed ? [...closes].reverse().find((c) => c.day <= (facts.filed as string)) : undefined;
  const filedInRange = !!facts.filed && closes[0].day <= facts.filed;
  return {
    symbol, name, form: last.form, period: last.end, filed: facts.filed, revenue: last.val, prev: prev.val, qoq,
    yearAgo: ya ? ya.val : null, yoy: ya && ya.val > 0 ? last.val / ya.val - 1 : null, quarters: qs.slice(-8),
    price, priceChange, sinceFiled: filedInRange && atFiling && atFiling.close > 0 ? price / atFiling.close - 1 : null,
    lag: qoq - priceChange, hit: qoq >= LAG_RULE.revenueUp && priceChange < qoq,
  };
}

/** Yahoo's daily chart answer as day and close, oldest first. Pure. */
export function parseCloses(json: unknown): DayClose[] {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } } | null)?.chart?.result?.[0];
  const stamps = r?.timestamp ?? [];
  const closes = r?.indicators?.quote?.[0]?.close ?? [];
  const out: DayClose[] = [];
  for (let i = 0; i < stamps.length; i++) {
    const c = closes[i];
    if (c == null || !Number.isFinite(c) || c <= 0) continue;
    out.push({ day: new Date(stamps[i] * 1000).toISOString().slice(0, 10), close: c });
  }
  return out;
}

type Kept = { at: number; row: LagRow | null };
type Store = { ciks?: { at: number; map: Record<string, string> }; rows?: Record<string, Kept>; pausedAt?: number };
const KEY = "revenue-lag";
const DAY = 86400_000;
const PAUSED_NOTE = "The SEC turned a request down, so the site is not asking it again for a day. The figures below are the last ones read.";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type LagDeps = {
  sql?: Sql;
  tickers?: (only: ReadonlySet<string>) => Promise<Record<string, string> | null>;
  facts?: (cik: string) => Promise<SecFacts | null>;
  closes?: (symbol: string) => Promise<DayClose[]>;
  companies?: Array<[string, string]>;
  budgetMs?: number;
  clock?: () => number;
  /**
   * tabs39: the stored copy only. The page asks for this first so it draws the last figures read at once (one
   * database read, no SEC or price request), then asks the normal read, which fills in anything due. setups/revenue
   * settled at 12.9 to 15.3 s in the live checks because the first read waited on up to 48 companies' filings.
   */
  storedOnly?: boolean;
};

const yahooCloses = async (symbol: string): Promise<DayClose[]> => {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(9000) });
  if (res.status !== 200) return [];
  return parseCloses(await res.json());
};

/** Everything for the page: what is stored, plus as many missing or stale companies as fit in the budget. */
export async function loadRevenueLag(now: number = Date.now(), deps: LagDeps = {}): Promise<RevenueLagView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const companies = deps.companies ?? LAG_COMPANIES;
  const tickers = deps.tickers ?? ((only) => fetchTickers(only));
  const facts = deps.facts ?? ((cik) => fetchCompanyFacts(cik));
  const closes = deps.closes ?? yahooCloses;
  const clock = deps.clock ?? (() => Date.now());
  const started = clock();
  const budget = deps.budgetMs ?? 14_000;
  const today = new Date(now).toISOString().slice(0, 10);
  const [got] = await sql<{ value: unknown }>`select value from kv where key = ${KEY}`;
  const store: Store = got ? asJson<Store>(got.value) : {};
  store.rows ??= {};
  let note: string | null = null;
  let changed = false;
  const paused = store.pausedAt != null && now - store.pausedAt < DAY;
  // sig19: a company whose kept revenue is set aside (it is only a part of its sales) is not compared.
  const { revenueHeld } = await import("./sig19/revenue.server.ts");
  const held = await revenueHeld(sql, companies.map(([s]) => s)).catch(() => new Set<string>());
  if (deps.storedOnly) return viewOf(store, companies, paused ? PAUSED_NOTE : null, held);
  if (paused) note = PAUSED_NOTE;
  try {
    if (!paused) {
      const want = new Set(companies.map(([s]) => s));
      if (!store.ciks || now - store.ciks.at > 30 * DAY || [...want].some((s) => !(s in store.ciks!.map))) {
        const map = await tickers(want);
        if (map) {
          store.ciks = { at: now, map: { ...(store.ciks?.map ?? {}), ...map } };
          changed = true;
        } else if (!store.ciks) note = "The SEC's company list could not be read (the site sends the SEC a contact header, and reads nothing without one).";
      }
      const due = companies.filter(([s]) => store.ciks?.map[s] && !(store.rows![s] && now - store.rows![s].at < DAY));
      for (let i = 0; i < due.length && clock() - started < budget; i += 4) {
        await Promise.all(due.slice(i, i + 4).map(async ([symbol, name]) => {
          const f = await facts(store.ciks!.map[symbol]);
          if (!f) return;
          const c = f.quarters.length >= 2 ? await closes(symbol).catch(() => [] as DayClose[]) : [];
          store.rows![symbol] = { at: now, row: lagRow(symbol, name, f, c, today) };
          changed = true;
        }));
      }
    }
  } catch (e) {
    if (e instanceof SecRefused) {
      store.pausedAt = now;
      changed = true;
      note = "The SEC turned a request down just now, so the site is not asking it again for a day.";
    } else note ??= "Some companies could not be read just now.";
  }
  if (changed) await sql`insert into kv (key, value, at) values (${KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  return viewOf(store, companies, note, held);
}


/** The page's view of what the store holds (no request of any kind). */
function viewOf(store: Store, companies: Array<[string, string]>, note: string | null, held: ReadonlySet<string> = new Set()): RevenueLagView {
  const rowsOf = store.rows ?? {};
  const known = companies.filter(([s]) => rowsOf[s]);
  const rows = known.map(([s]) => rowsOf[s].row).filter((r): r is LagRow => r != null && !held.has(r.symbol)).sort((a, b) => Number(b.hit) - Number(a.hit) || b.lag - a.lag);
  const newest = known.reduce((m, [s]) => Math.max(m, rowsOf[s].at), 0);
  return {
    rows, hits: rows.filter((r) => r.hit).length, total: companies.length, read: known.length,
    unreadable: known.filter(([s]) => rowsOf[s].row == null || held.has(s)).map(([s]) => s),
    waiting: companies.length - known.length, note, readAt: newest ? new Date(newest).toISOString() : null,
  };
}

// The Strategic materials tab's one collector step and its page read.
//
// The step ("strategic materials" in the /api/collect rotation) runs at most once a day and costs one price read plus twelve small searches:
//  - one Yahoo spark read (the Explosive board's reader, query1.finance.yahoo.com /v7/finance/spark, 5 years of daily
//    closes for the listed tickers, at most 20 a request), so each row can show its close on the day of the first
//    government action. It honours the shared Yahoo refusal records (yahooStop) and keeps its own for a day after a
//    refusal; it never switches host or client.
//  - USAspending searches (api.usaspending.gov, keyless; three award groups, each asked in searches of at most 8
//    recipient names because a longer one answers 503, the same feed-cache reader and refusal rule as the
//    Stocks tab's award card): contracts, grants and loans to the listed recipients with any action since the list
//    was checked. An award not already on its row shows as "new award found since the list was checked". The
//    hand-checked table (strategic-data.ts) is never edited by this step.
// A page view reads the kept copies only; it never asks an outside host. Live prices come from the page's shared
// stream (useLivePrices), never from a stored copy.

import type { Sql } from "./db.ts";
import { STRATEGIC, STRATEGIC_CHECKED } from "./strategic-data.ts";
import { AWARD_GROUPS, closeOnOrAfter, newAwardBodies, newAwardsFrom, type NewAward } from "./strategic.ts";
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { USASPENDING_URL } from "./outside/stocks-sweep2.ts";

export const PRICES_KEY = "strategic:prices";
export const YAHOO_REFUSAL_KEY = "strategic:yahoo-refusal";
export const AWARDS_KEY = "strategic:usaspending";
const DAY_MS = 86_400_000;

export type StoredPrices = {
  /** The UTC day of the read. */
  day: string;
  readAt: string;
  /** Per ticker: the close on (or just after) the first action's day, and the newest close read. */
  rows: Record<string, { base: { day: string; close: number } | null; firstDate: string | null; historyFrom: string | null; last: { day: string; close: number } | null }>;
};

export type AwardsStore = { byTicker: Record<string, NewAward[]>; asked: number };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Tickers in the table, in chunks the spark feed takes in one request. */
export const TICKERS = STRATEGIC.map((r) => r.ticker);
const chunks = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

type SparkFn = (symbols: readonly string[]) => Promise<Map<string, { days: string[]; closes: number[] }>>;

/** Builds the stored price rows from spark series. Pure. */
export function priceRows(series: Map<string, { days: string[]; closes: number[] }>): StoredPrices["rows"] {
  const out: StoredPrices["rows"] = {};
  for (const r of STRATEGIC) {
    const s = series.get(r.ticker);
    const firstDate = r.actions.reduce<string | null>((m, a) => (m == null || a.date < m ? a.date : m), null);
    if (!s || !s.days.length) {
      out[r.ticker] = { base: null, firstDate, historyFrom: null, last: null };
      continue;
    }
    const n = s.days.length - 1;
    out[r.ticker] = { base: firstDate ? closeOnOrAfter(s.days, s.closes, firstDate) : null, firstDate, historyFrom: s.days[0], last: { day: s.days[n], close: s.closes[n] } };
  }
  return out;
}

async function readPrices(sql: Sql, now: number, spark: SparkFn | undefined, until: number): Promise<string> {
  const kept = await kvGet<StoredPrices>(sql, PRICES_KEY).catch(() => null);
  const today = new Date(now).toISOString().slice(0, 10);
  if (kept?.day === today) return "prices up to date";
  const mine = await kvGet<{ at?: string; status?: number }>(sql, YAHOO_REFUSAL_KEY).catch(() => null);
  if (mine?.at && now - Date.parse(mine.at) < DAY_MS) return `prices paused: Yahoo refused this step (${mine.status ?? "?"}) within the last day`;
  const eb = await import("./explosive-board.server.ts");
  const stop = await eb.yahooStop(sql, now);
  if (stop) return `prices paused: ${stop}`;
  const read: SparkFn = spark ?? ((symbols) => eb.spark((url, init) => fetch(url, init), symbols, "5y"));
  const series = new Map<string, { days: string[]; closes: number[] }>();
  for (const part of chunks(TICKERS, 20)) {
    if (Date.now() > until) break;
    try {
      for (const [k, v] of await read(part)) series.set(k, v);
    } catch (e) {
      if (e instanceof eb.Refused) {
        await kvSet(sql, YAHOO_REFUSAL_KEY, { at: new Date(now).toISOString(), status: e.status });
        return `prices refused by Yahoo (${e.status}); paused for a day`;
      }
      return `prices could not be read: ${e instanceof Error ? e.message : "unknown"}`;
    }
  }
  if (!series.size) return "prices could not be read: no series came back";
  await kvSet(sql, PRICES_KEY, { day: today, readAt: new Date(now).toISOString(), rows: priceRows(series) } satisfies StoredPrices);
  return `prices for ${series.size} of ${TICKERS.length} tickers`;
}

/** The new-award check through the shared feed reader (kept a day; a refusal pauses it a day). */
export function loadNewAwards(deps: FeedDeps = {}): Promise<FeedView<AwardsStore>> {
  const now = deps.now ?? Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  return loadFeed<AwardsStore>(
    {
      key: AWARDS_KEY,
      source: "USAspending.gov",
      refreshMs: DAY_MS - 30 * 60_000,
      budgetMs: 40_000,
      timeoutMs: 15_000,
      read: async (get) => {
        const answers: unknown[] = [];
        // Three award groups, each in searches of at most AWARD_NAMES_PER_SEARCH recipients (a longer one answers 503).
        for (const g of AWARD_GROUPS) {
          for (const body of newAwardBodies(g, today)) {
            const a = await get(USASPENDING_URL, { method: "POST", body });
            if (a == null) return null;
            answers.push(a);
          }
        }
        return { byTicker: newAwardsFrom(answers), asked: answers.length };
      },
    },
    deps,
  );
}

/** The collector step: at most once a day, a price read and twelve small award searches (three groups, four name groups). Never throws. */
export async function collectStrategic(sql: Sql, opts: { now?: number; budgetMs?: number; spark?: SparkFn; fetch?: typeof fetch } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 20_000);
  const notes: string[] = [];
  try {
    notes.push(await readPrices(sql, now, opts.spark, until));
  } catch (e) {
    notes.push(`prices could not be read: ${e instanceof Error ? e.message : "unknown"}`);
  }
  try {
    const v = await loadNewAwards({ sql, now, fetch: opts.fetch });
    const n = Object.values(v.data?.byTicker ?? {}).reduce((s, xs) => s + xs.length, 0);
    notes.push(v.note ? `awards: ${v.note}` : `awards checked${v.readAt ? ` ${v.readAt.slice(0, 10)}` : ""}: ${n} new since ${STRATEGIC_CHECKED}`);
  } catch (e) {
    notes.push(`awards could not be read: ${e instanceof Error ? e.message : "unknown"}`);
  }
  return `strategic materials: ${notes.join("; ")}`;
}

// ------------------------------------------------------------------ the page's read (store only)

export type StrategicView = {
  prices: StoredPrices | null;
  awards: { byTicker: Record<string, NewAward[]>; readAt: string | null; note: string | null };
  /** Market value at the list's build (cheap list, else the main list), $ millions, with the last price then. */
  caps: Record<string, { capM: number; last: number | null; builtAt: string }>;
};

export async function loadStrategicView(sqlIn?: Sql): Promise<StrategicView> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const [prices, awardsRaw] = await Promise.all([
    kvGet<StoredPrices>(sql, PRICES_KEY).catch(() => null),
    kvGet<{ at?: number; data?: AwardsStore | null; pausedAt?: number; status?: number }>(sql, AWARDS_KEY).catch(() => null),
  ]);
  const paused = awardsRaw?.pausedAt != null && Date.now() - awardsRaw.pausedAt < DAY_MS;
  const awards = {
    byTicker: awardsRaw?.data?.byTicker ?? {},
    readAt: awardsRaw?.at ? new Date(awardsRaw.at).toISOString() : null,
    note: paused ? `USAspending turned a request down (answer ${awardsRaw?.status ?? "refused"}); the check waits a day.` : awardsRaw?.at ? null : "The daily award check has not run yet.",
  };
  const [{ cheapUniverse }, { universe }] = await Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts")]);
  const want = new Set(TICKERS);
  const caps: StrategicView["caps"] = {};
  for (const m of cheapUniverse.markets) if (want.has(m.s) && m.cap > 0) caps[m.s] = { capM: m.cap, last: m.last > 0 ? m.last : null, builtAt: cheapUniverse.builtAt };
  for (const m of universe.markets) if (want.has(m.s) && !caps[m.s] && m.cap > 0) caps[m.s] = { capM: m.cap, last: null, builtAt: universe.builtAt };
  return { prices, awards, caps };
}

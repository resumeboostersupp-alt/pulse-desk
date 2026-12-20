// media7 coverage audit: the store reads behind coverage.ts. Store only: never asks an outside host.
//   coverageAudit(sql)   the audit /api/sentiment3?part=gaps serves (kept in kv "media7-coverage" for 6 hours)
//   gapQueueFor(sql)     the per-ticker news reader's gap-first order (kv "media7-gap-queue", rebuilt once a day)
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node tests run this file.
import type { Sql } from "../db.ts";
import { auditCoverage, gapQueue, type CoverageAudit, type Listing, type NewsTally } from "./coverage.ts";

export const COVERAGE_KEY = "media7-coverage";
export const GAP_QUEUE_KEY = "media7-gap-queue";
const COVERAGE_EVERY_MS = 6 * 3_600_000;
const QUEUE_EVERY_MS = 24 * 3_600_000;
const DAY = 86_400_000;

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : Date.parse(String(v)));

async function kvRow<T>(sql: Sql, key: string): Promise<{ value: T | null; at: number } | null> {
  const [r] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = ${key}`.catch(() => []);
  return r ? { value: asJson<T>(r.value), at: ms(r.at) } : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Every US listing in the Screener's store with a stored close. */
export async function listingsOf(sql: Sql): Promise<Listing[]> {
  const rows = await sql<{ symbol: string; cap: number | null; dollar_vol: number | null; verdict: number | null; close: number | null }>`select symbol, cap, dollar_vol, verdict, close from screener_rows where close is not null`;
  return rows.map((r) => ({ symbol: r.symbol, cap: r.cap == null ? null : Number(r.cap), dollarVol: r.dollar_vol == null ? null : Number(r.dollar_vol), buy: Number(r.verdict) > 0, under10: r.close != null && Number(r.close) > 0 && Number(r.close) < 10 }));
}

type Tallied = { news: Map<string, NewsTally>; bySource: Array<{ source: string; stories: number; tickers: number }> };

/** Each ticker's tagged stories over 37 days (and 7), the newest one's time, and the outlets that carried them. */
export async function newsTallies(sql: Sql, nowMs: number): Promise<Tallied> {
  const since = new Date(nowMs - 37 * DAY).toISOString();
  const rows = await sql<{ source: string; url: string; title: string; snippet: string | null; tickers: string[] | null; fetched: unknown }>`select source, url, title, left(snippet, 200) as snippet, tickers, fetched from news_items where fetched > ${since}::timestamptz and cardinality(tickers) > 0`;
  const [{ outletOf }, { NEWS_SOURCE_NAMES }] = await Promise.all([import("../sentiment-core/index.ts"), import("../news-pipeline.ts")]);
  const week = nowMs - 7 * DAY;
  const acc = new Map<string, { s7: number; s37: number; ind: number; newest: number; sources: Set<string> }>();
  const src = new Map<string, { stories: number; tickers: Set<string> }>();
  for (const r of rows) {
    const at = ms(r.fetched);
    const o = outletOf(NEWS_SOURCE_NAMES.get(r.source) ?? r.source, r.source, r.url, r.title, r.snippet ?? "");
    const independent = o.voice === "media" && o.tier > 0;
    const s = src.get(r.source) ?? { stories: 0, tickers: new Set<string>() };
    s.stories++;
    for (const t of r.tickers ?? []) {
      s.tickers.add(t);
      const a = acc.get(t) ?? { s7: 0, s37: 0, ind: 0, newest: 0, sources: new Set<string>() };
      a.s37++;
      if (at >= week) a.s7++;
      if (independent) a.ind++;
      if (at > a.newest) a.newest = at;
      a.sources.add(r.source);
      acc.set(t, a);
    }
    src.set(r.source, s);
  }
  const news = new Map<string, NewsTally>([...acc].map(([t, a]) => [t, { stories7: a.s7, stories37: a.s37, independent37: a.ind, newest: a.newest || null, sources: [...a.sources].sort() }]));
  return { news, bySource: [...src].map(([source, s]) => ({ source, stories: s.stories, tickers: s.tickers.size })) };
}

/** Stocks whose newest media6 row (2 days or newer) has a level. */
async function levelsOf(sql: Sql, nowMs: number): Promise<Set<string>> {
  const since = new Date(nowMs - 2 * DAY).toISOString();
  const rows = await sql<{ entity: string }>`select distinct entity from entity_sentiment_features where kind = 'equity' and as_of > ${since}::timestamptz and level is not null`.catch(() => []);
  return new Set(rows.map((r) => r.entity));
}

/** Stocks with a company date on the stored Catalysts calendar. */
async function catalystsOf(sql: Sql): Promise<Set<string>> {
  const view = await kvRow<{ rows?: Array<{ symbol: string }> }>(sql, "catalysts5-calendar");
  return new Set((view?.value?.rows ?? []).map((r) => r.symbol));
}

/** The audit, from the stores (kept for 6 hours; `fresh` rebuilds it). */
export async function coverageAudit(sql: Sql, nowMs = Date.now(), fresh = false): Promise<CoverageAudit> {
  if (!fresh) {
    const kept = await kvRow<CoverageAudit>(sql, COVERAGE_KEY);
    if (kept?.value && nowMs - kept.at < COVERAGE_EVERY_MS) return kept.value;
  }
  const [listings, tallies, levels, catalysts] = await Promise.all([listingsOf(sql), newsTallies(sql, nowMs), levelsOf(sql, nowMs), catalystsOf(sql)]);
  const audit = auditCoverage(listings, tallies.news, levels, catalysts, tallies.bySource, nowMs);
  await kvPut(sql, COVERAGE_KEY, audit).catch(() => undefined);
  return audit;
}

/** The gap-first order for the per-ticker news reader; null when the Screener store is empty (the caller keeps its own list). */
export async function gapQueueFor(sql: Sql, nowMs = Date.now()): Promise<string[] | null> {
  const kept = await kvRow<{ queue: string[] }>(sql, GAP_QUEUE_KEY);
  if (kept?.value?.queue?.length && nowMs - kept.at < QUEUE_EVERY_MS) return kept.value.queue;
  const [listings, tallies] = await Promise.all([listingsOf(sql), newsTallies(sql, nowMs)]);
  const queue = gapQueue(listings, tallies.news);
  if (!queue.length) return null;
  await kvPut(sql, GAP_QUEUE_KEY, { queue, builtAt: new Date(nowMs).toISOString() });
  return queue;
}

// sentiment5: the sentiment sources' state from the site's own stores, for the audit (GET /api/sentiment3?part=sources,
// database window only). READ ONLY: no write, no outside host. Each figure says its window; nothing is
// filled in where a store has no row.
//   news_items (37 days)   per source: items, stories (clusters), undated items (published null: their time is the
//                          site's first sight, never later than the story, so no lookahead, but decay starts late),
//                          stock- and coin-tagged items, newest publish and first-sight times, median first-sight lag
//   bet_news (7 days)      the same per source for the bet cards' reader
//   Yahoo company feed     kv sentiment-news:*: stored reads by age, and of the 300 largest stocks how many were read
//                          within a day (the freshness tail's target)
//   bet_media / bet_mood   readings by age (Best bets' divergence reason now needs one under 2 hours)
//   kept copies            the kv time of each sentiment feed the pages read
import type { Sql } from "@/lib/db";
import { TAIL_RULE } from "../sentiment.server.ts";

const HOUR = 3_600_000;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());
const safe = <T,>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

export const AUDIT_FEEDS = ["feed:sentiment-vix", "feed:sentiment-sce", "feed:sentiment-mastodon", "sentiment-putcall", "feed:crypto-mood-fng", "feed:crypto-mood-flows", "feed:tftc-etf-flows", "feed:coin-drivers-fng", "feed:deribit-vol", "feed:macro-cftc-tff", "feed:commod-cftc", "news-sources-state", "bet-media-summary", "sentiment-today", "coverage-spikes"] as const;

type SourceRow = { source: string; items: number; stories: number; undated: number; stockTagged: number; coinTagged: number; newestPublished: string | null; newestSeen: string | null; lagP50Hours: number | null;
  /** sentiment6: items published more than a day before the source's first item of the window was seen (a backlog stored on a read that found the feed's older entries), and the median lag of the rest. */
  backlog?: number; lagNewP50Hours?: number | null };
/** sentiment6: the news step's own state per source (kv news-sources-state) and any host pause it keeps (news-sources-refusals; a pause there is for good until cleared). */
type NewsState = { source: string; lastTry: string | null; lastOk: string | null; note: string | null; paused: { host: string; at: string | null; status: number | null; why: string | null } | null };

export type SentimentAudit = {
  at: string;
  news: SourceRow[];
  betNews: Array<Omit<SourceRow, "stories" | "stockTagged" | "coinTagged">>;
  yahoo: { stored: number; within24h: number; within48h: number; within7d: number; largest: number; largestWithin24h: number };
  betMedia: { stored: number; within2h: number; newest: string | null };
  betMood: { stored: number; within1d: number; newest: string | null };
  links7d: number | null;
  features: { newestAsOf: string | null; rows1d: number | null };
  kept: Array<{ key: string; at: string | null; ageHours: number | null }>;
  /** sentiment6 */
  newsState?: NewsState[];
};

export async function sentimentAudit(sql: Sql, now: number = Date.now(), largest?: readonly string[]): Promise<SentimentAudit> {
  const since37 = new Date(now - 37 * 24 * HOUR).toISOString();
  const since7 = new Date(now - 7 * 24 * HOUR).toISOString();
  const [news, bet, yahoo, media, mood, links, feat, kept, fresh, state] = await Promise.all([
    safe(sql<{ source: string; items: number; stories: number; undated: number; stock: number; coin: number; np: unknown; ns: unknown; lag: number | null }>`
      select source, count(*)::int as items, count(distinct cluster)::int as stories, count(*) filter (where published is null)::int as undated,
        count(*) filter (where cardinality(tickers) > 0)::int as stock, count(*) filter (where cardinality(coins) > 0)::int as coin,
        max(published) as np, max(fetched) as ns,
        percentile_cont(0.5) within group (order by extract(epoch from (fetched - published)) / 3600) filter (where published is not null) as lag
      from news_items where fetched > ${since37}::timestamptz group by source order by 2 desc`, []),
    safe(sql<{ source: string; items: number; undated: number; np: unknown; ns: unknown; lag: number | null }>`
      select source, count(*)::int as items, count(*) filter (where published is null)::int as undated, max(published) as np, max(fetched) as ns,
        percentile_cont(0.5) within group (order by extract(epoch from (fetched - published)) / 3600) filter (where published is not null) as lag
      from bet_news where fetched > ${since7}::timestamptz group by source order by 2 desc`, []),
    safe(sql<{ key: string; read_at: string | null }>`select key, value->>'readAt' as read_at from kv where key like 'sentiment-news:%'`, []),
    safe(sql<{ n: number; fresh: number; newest: unknown }>`select count(*)::int as n, count(*) filter (where at > ${new Date(now - 2 * HOUR).toISOString()}::timestamptz)::int as fresh, max(at) as newest from bet_media`, []),
    safe(sql<{ n: number; fresh: number; newest: unknown }>`select count(*)::int as n, count(*) filter (where at > ${new Date(now - 24 * HOUR).toISOString()}::timestamptz)::int as fresh, max(at) as newest from bet_mood`, []),
    safe(sql<{ n: number }>`select count(*)::int as n from sent_links where first_seen > ${since7}::timestamptz`, []),
    safe(sql<{ newest: unknown; n: number }>`select max(as_of) as newest, count(*) filter (where as_of > ${new Date(now - 24 * HOUR).toISOString()}::timestamptz)::int as n from entity_sentiment_features`, []),
    safe(sql<{ key: string; at: unknown; value: unknown }>`select key, at, case when jsonb_typeof(value) = 'object' then jsonb_build_object('at', value->'at') else null end as value from kv where key = any(${[...AUDIT_FEEDS]}::text[])`, []),
    // sentiment6: the lag without the backlog a read finds the first time (cfpb's p50 of 3,064 hours is its archive).
    safe(sql<{ source: string; backlog: number; lag: number | null }>`
      with w as (select source, published, fetched, min(fetched) over (partition by source) as first from news_items where fetched > ${since37}::timestamptz)
      select source, count(*) filter (where published < first - interval '1 day')::int as backlog,
        percentile_cont(0.5) within group (order by extract(epoch from (fetched - published)) / 3600) filter (where published >= first - interval '1 day') as lag
      from w group by source`, []),
    safe(sql<{ key: string; value: unknown }>`select key, value from kv where key in ('news-sources-state', 'news-sources-refusals')`, []),
  ]);
  const age = (t: string | null) => {
    const ms = Date.parse(t ?? "");
    return Number.isFinite(ms) ? now - ms : Infinity;
  };
  const readAt = new Map(yahoo.map((r) => [r.key.slice("sentiment-news:".length), r.read_at]));
  const big = largest ?? (await import("../universe-data.ts")).universe.markets.filter((m) => Number.isFinite(m.cap)).sort((a, b) => b.cap - a.cap).slice(0, TAIL_RULE.size).map((m) => m.s.toUpperCase());
  const keptAt = (r: { at: unknown; value: unknown }) => {
    const v = asJson<{ at?: unknown } | null>(r.value);
    const inner = v && typeof v.at === "number" ? new Date(v.at).toISOString() : v && typeof v.at === "string" ? iso(v.at) : null;
    return inner ?? iso(r.at);
  };
  const freshBy = new Map(fresh.map((r) => [r.source, r]));
  const round1 = (x: unknown) => (x == null ? null : Math.round(Number(x) * 10) / 10);
  const stateOf = asJson<Record<string, { lastTry?: string; lastOk?: string; note?: string }> | null>(state.find((r) => r.key === "news-sources-state")?.value ?? null) ?? {};
  const pauses = asJson<Record<string, { status?: number; at?: string; why?: string; source?: string }> | null>(state.find((r) => r.key === "news-sources-refusals")?.value ?? null) ?? {};
  const { NEWS_SOURCES } = await import("../news-pipeline.ts");
  const newsState: NewsState[] = NEWS_SOURCES.map((src) => {
    const st = stateOf[src.id] ?? {};
    const p = pauses[src.host];
    return { source: src.id, lastTry: st.lastTry ?? null, lastOk: st.lastOk ?? null, note: st.note ?? null, paused: p ? { host: src.host, at: p.at ?? null, status: p.status ?? null, why: p.why ?? null } : null };
  });
  return {
    at: new Date(now).toISOString(),
    news: news.map((r) => ({ source: r.source, items: r.items, stories: r.stories, undated: r.undated, stockTagged: r.stock, coinTagged: r.coin, newestPublished: iso(r.np), newestSeen: iso(r.ns), lagP50Hours: round1(r.lag), backlog: freshBy.get(r.source)?.backlog ?? 0, lagNewP50Hours: round1(freshBy.get(r.source)?.lag ?? null) })),
    betNews: bet.map((r) => ({ source: r.source, items: r.items, undated: r.undated, newestPublished: iso(r.np), newestSeen: iso(r.ns), lagP50Hours: r.lag == null ? null : Math.round(Number(r.lag) * 10) / 10 })),
    yahoo: {
      stored: yahoo.length,
      within24h: yahoo.filter((r) => age(r.read_at) <= 24 * HOUR).length,
      within48h: yahoo.filter((r) => age(r.read_at) <= 48 * HOUR).length,
      within7d: yahoo.filter((r) => age(r.read_at) <= 168 * HOUR).length,
      largest: big.length,
      largestWithin24h: big.filter((s) => age(readAt.get(s) ?? null) <= 24 * HOUR).length,
    },
    betMedia: { stored: media[0]?.n ?? 0, within2h: media[0]?.fresh ?? 0, newest: iso(media[0]?.newest ?? null) },
    betMood: { stored: mood[0]?.n ?? 0, within1d: mood[0]?.fresh ?? 0, newest: iso(mood[0]?.newest ?? null) },
    links7d: links[0]?.n ?? null,
    features: { newestAsOf: iso(feat[0]?.newest ?? null), rows1d: feat[0]?.n ?? null },
    kept: AUDIT_FEEDS.map((key) => {
      const r = kept.find((k) => k.key === key);
      const at = r ? keptAt(r) : null;
      return { key, at, ageHours: at ? Math.round((age(at) / HOUR) * 10) / 10 : null };
    }),
    newsState,
  };
}

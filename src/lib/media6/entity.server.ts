// The media6 features job and its readers (2026-12-14). STORE ONLY: nothing here asks an outside host.
//
//   runMedia6Features   once a session before the open (media6-features.yml, inside the database window): reads the
//                       last 38 days of news_items, computes every asset's features as of now (entity.ts) and writes
//                       one row per asset into entity_sentiment_features. Never rewrites a row.
//   latestFeatures      the newest row for one asset (the page's News and sentiment block).
//   featuresKnownBy     every asset's newest row whose known_at is at or before a time: what a model may use then
//                       (learn1; /api/jobs?media6=features). No look-ahead by construction.
// Not a collector step: the grade lane is full (RELAUNCH-COMMON), so it runs as its own job like bets-grade.
import { COINS, MACRO, coinEntity, companyEntity, macroEntity, macroId, macroWords, type AssetClass, type EntityProfile } from "../sentiment-core/index.ts";
import { M6F_VERSION, READER, featuresAt, isAdverse8k, readStories, type M6Driver, type M6Story } from "./entity.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const M6_STATE_KEY = "media6-features-state";
const DAY = 86_400_000;

export type M6Kind = "equity" | "crypto" | "futures" | "fx";
export type M6Row = {
  kind: M6Kind;
  entity: string;
  as_of: string;
  known_at: string;
  reader: string;
  version: string;
  level: number | null;
  level_prev: number | null;
  change: number | null;
  surprise: number | null;
  buzz: number;
  novel_24h: number;
  usual_per_day: number;
  stories_7d: number;
  sources_7d: number;
  adverse_8k_30d: number | null;
  drivers: M6Driver[];
};

type NewsDb = { id: string; source: string; url: string; title: string; snippet: string | null; published: string | null; fetched: string; tickers: string[]; coins: string[]; cluster: string | null };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());

/** The kind a macro row's page uses. */
const macroKind = (cls: AssetClass): M6Kind => (cls === "fx" ? "fx" : "futures");

export type M6Run = { ok: boolean; note: string; asOf: string | null; rows: number; entities: number; ms: number };

export async function runMedia6Features(sql: Sql, opts: { now?: number; budgetMs?: number; force?: boolean } = {}): Promise<M6Run> {
  const started = Date.now();
  const now = opts.now ?? started;
  const budget = opts.budgetMs ?? 40_000;
  const asOf = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
  const day = asOf.slice(0, 10);
  const [state] = await sql<{ value: unknown }>`select value from kv where key = ${M6_STATE_KEY}`;
  if (!opts.force && asJson<{ day?: string } | null>(state?.value ?? null)?.day === day) return { ok: true, note: `media6 features up to date (${day})`, asOf: null, rows: 0, entities: 0, ms: Date.now() - started };
  const since = new Date(now - 38 * DAY).toISOString();
  const news = await sql<NewsDb>`
    select id, source, url, title, left(snippet, 300) as snippet, published::text as published, fetched::text as fetched, tickers, coins, cluster
    from news_items where fetched > ${since}::timestamptz and fetched <= ${asOf}::timestamptz`;
  const { NEWS_SOURCE_NAMES } = await import("../news-pipeline.ts");
  const { rowOutlet } = await import("../sentiment3.server.ts");
  const clusterOf = new Map(news.map((n) => [n.id, n.cluster ?? n.id]));
  const story = (n: NewsDb): M6Story => ({ id: n.id, title: n.title, snippet: n.source === "google-news" ? null : n.snippet, url: n.url, source: n.source, outlet: rowOutlet(n, NEWS_SOURCE_NAMES), fetched: iso(n.fetched)!, published: iso(n.published), cluster: n.cluster });

  // Who to score: every ticker and coin the store tagged in the window, and every macro row the site names.
  const byTicker = new Map<string, NewsDb[]>();
  const byCoin = new Map<string, NewsDb[]>();
  for (const n of news) {
    for (const t of n.tickers ?? []) (byTicker.get(t) ?? byTicker.set(t, []).get(t)!).push(n);
    for (const c of n.coins ?? []) (byCoin.get(c) ?? byCoin.set(c, []).get(c)!).push(n);
  }
  const listing = await import("../news-pipeline.server.ts").then((m) => m.listingIndex()).catch(() => null);
  const adverse = await adverse8k(sql, asOf);
  const jobs: Array<{ kind: M6Kind; id: string; entity: EntityProfile | null; cls: AssetClass; rows: NewsDb[] }> = [];
  for (const [t, rows] of byTicker) jobs.push({ kind: "equity", id: t, entity: companyEntity(t, listing?.index.info.get(t)?.name ?? t), cls: "equity", rows });
  for (const [c, rows] of byCoin) if (COINS[c]) jobs.push({ kind: "crypto", id: c, entity: coinEntity(c), cls: "crypto", rows });
  for (const id of Object.keys(MACRO)) {
    const e = macroEntity(id);
    // The same first cut the page makes in its query (title contains one of the asset's words), then the full rule.
    const words = macroWords(id).slice(0, 24);
    if (e && words.length) jobs.push({ kind: macroKind(e.cls), id, entity: e, cls: e.cls, rows: news.filter((n) => { const t = n.title.toLowerCase(); return words.some((w) => t.includes(w)); }) });
  }
  const out: M6Row[] = [];
  const t = Date.parse(asOf);
  for (const j of jobs) {
    if (Date.now() - started > budget) break;
    if (!j.entity) continue;
    const reads = readStories(j.rows.map(story), j.entity, j.cls);
    if (!reads.length) continue;
    const f = featuresAt(reads, clusterOf, t);
    if (f.stories7d === 0 && f.novel24h === 0 && f.usualPerDay === 0) continue;
    out.push({ kind: j.kind, entity: j.id, as_of: asOf, known_at: asOf, reader: READER, version: M6F_VERSION, level: f.level, level_prev: f.levelPrev, change: f.change, surprise: f.surprise, buzz: f.buzz, novel_24h: f.novel24h, usual_per_day: f.usualPerDay, stories_7d: f.stories7d, sources_7d: f.sources7d, adverse_8k_30d: j.kind === "equity" ? (adverse ? (adverse.get(j.id) ?? 0) : null) : null, drivers: f.drivers });
  }
  const skipped = jobs.length - out.length;
  let written = 0;
  for (let i = 0; i < out.length; i += 500) {
    const part = out.slice(i, i + 500);
    const got = await sql<{ entity: string }>`
      insert into entity_sentiment_features (kind, entity, as_of, reader, version, level, level_prev, change, surprise, buzz, novel_24h, usual_per_day, stories_7d, sources_7d, adverse_8k_30d, drivers)
      select x.kind, x.entity, x.as_of::timestamptz, x.reader, x.version, x.level, x.level_prev, x.change, x.surprise, x.buzz, x.novel_24h, x.usual_per_day, x.stories_7d, x.sources_7d, x.adverse_8k_30d, x.drivers
      from jsonb_to_recordset(${JSON.stringify(part)}::jsonb) as x(kind text, entity text, as_of text, reader text, version text, level double precision, level_prev double precision, change double precision, surprise double precision, buzz double precision, novel_24h int, usual_per_day double precision, stories_7d int, sources_7d int, adverse_8k_30d int, drivers jsonb)
      on conflict (kind, entity, as_of) do nothing
      returning entity`;
    written += got.length;
  }
  const finished = Date.now() - started <= budget;
  const note = `media6 features: ${written} asset${written === 1 ? "" : "s"} as of ${asOf} (${news.length} stored stories read; ${skipped} with nothing about them${finished ? "" : "; stopped at the time budget"})`;
  if (finished) await sql`insert into kv (key, value, at) values (${M6_STATE_KEY}, ${JSON.stringify({ day, asOf, rows: written, entities: jobs.length, stories: news.length })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, note, asOf, rows: written, entities: jobs.length, ms: Date.now() - started };
}

/** Adverse 8-K items a stock filed in the 30 days before the as-of time, known by then; null when the store holds no 8-K in that time. */
async function adverse8k(sql: Sql, asOf: string): Promise<Map<string, number> | null> {
  try {
    const rows = await sql<{ cik: string; items: string }>`select cik, items from sec_filings where form in ('8-K', '8-K/A') and filed > (${asOf}::timestamptz - interval '30 days')::date and first_seen <= ${asOf}::timestamptz`;
    if (!rows.length) return null;
    const [map] = await sql<{ value: unknown }>`select value from kv where key = 'sec-tickers'`;
    const byCik = new Map<string, string>();
    for (const [sym, cik] of Object.entries(asJson<{ map?: Record<string, string> } | null>(map?.value ?? null)?.map ?? {})) byCik.set(String(Number(cik)), sym);
    const out = new Map<string, number>();
    for (const r of rows) {
      const sym = byCik.get(String(Number(r.cik)));
      if (sym && isAdverse8k(r.items)) out.set(sym, (out.get(sym) ?? 0) + 1);
    }
    return out;
  } catch {
    return null;
  }
}

const SELECT = `kind, entity, as_of::text as as_of, known_at::text as known_at, reader, version, level, level_prev, change, surprise, buzz, novel_24h, usual_per_day, stories_7d, sources_7d, adverse_8k_30d, drivers`;
const tidyRow = (r: M6Row): M6Row => ({ ...r, as_of: iso(r.as_of)!, known_at: iso(r.known_at)!, drivers: asJson<M6Driver[]>(r.drivers) ?? [] });

/** Where the page's asset (sentiment3's kind and symbol) is stored: equity ticker, coin, or macro id. */
export function featureKey(kind: string, symbol: string): { kind: M6Kind; entity: string } | null {
  const s = String(symbol ?? "").trim().toUpperCase();
  if (kind === "equity") return s ? { kind: "equity", entity: s } : null;
  if (kind === "crypto") {
    const coin = s.replace(/^X:/, "").replace(/[-/]?(USD|USDT|USDC)$/, "");
    return COINS[coin] ? { kind: "crypto", entity: coin } : null;
  }
  const id = macroId(s);
  const e = id ? macroEntity(id) : null;
  return id && e ? { kind: macroKind(e.cls), entity: id } : null;
}

/** The newest stored row for one asset, or null. */
export async function latestFeatures(sql: Sql, kind: M6Kind, entity: string): Promise<M6Row | null> {
  const rows = await sql.query<M6Row>(`select ${SELECT} from entity_sentiment_features where kind = $1 and entity = $2 order by as_of desc limit 1`, [kind, entity]).catch(() => [] as M6Row[]);
  return rows[0] ? tidyRow(rows[0]) : null;
}

/** Each asset's newest row that was KNOWN (written) at or before `at`, optionally one kind: what a model may use at `at`. */
export async function featuresKnownBy(sql: Sql, at: string, kind?: M6Kind): Promise<M6Row[]> {
  const rows = await sql.query<M6Row>(
    `select distinct on (kind, entity) ${SELECT} from entity_sentiment_features where known_at <= $1::timestamptz and as_of <= $1::timestamptz and ($2::text is null or kind = $2) order by kind, entity, as_of desc`,
    [at, kind ?? null],
  );
  return rows.map(tidyRow);
}

// The news pipeline's reading, storing and serving (pure parts in news-pipeline.ts).
//
// COLLECTOR STEP "news sources": each run reads the feeds that are due (each its own interval), at most one per host and
// eight in all, four at a time, ten seconds each, inside the step's budget. Items are tagged, grouped with syndicated
// copies already stored, and inserted once (a re-read is a no-op). A refusal (403, 418, 429, 451, a redirect, or a web
// page where a feed was expected) writes the host into kv "news-sources-refusals" and the host is never asked again by
// this file until a person removes it: no retry, no other client, header set or host. Other failures are only noted.
// Rows older than 180 days are removed once a day. kv "news-sources-state" keeps each source's last read and items per
// day; kv "feed:news-<group>" rows give the source watch a max age per group.
//
// FORWARD RECORD 2026-12-07-news-press-events-forward (steps "news events record" and "grade news events"): after each
// session's close, every high-confidence ticker on a press-release or regulator item of kind contract, fda or offering
// seen that session is written to kv "news-events-forward" before any later price exists; graded 1, 5 and 20 sessions
// later from the site's own stored closes (screen_days), against the stock's own average move over its prior sessions.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so news-pipeline.server.test.ts runs this file under plain Node.
import type { Sql } from "./db.ts";
import {
  NEWS_SOURCES,
  NEWS_SOURCE_NAMES,
  NEWS_REFUSED,
  STREAM_NOTE,
  assignClusters,
  bumpDay,
  buildNameIndex,
  dueSources,
  normalise,
  parseFedReg,
  parseRss,
  refusalOf,
  rotate,
  sourceRow,
  type DailyNewsCount,
  type EventKind,
  type ListedCompany,
  type NameIndex,
  type NewsLane,
  type NewsRow,
  type NewsSource,
  type NewsStream,
  type RecentNewsEvent,
  type Refusals,
  type SourceState,
  type StreamItem,
  type TickerTag,
  type ToneSeamItem,
} from "./news-pipeline.ts";
import { lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { eventTally, EVENT_RECORD_RULE, type EventRecordRow, type EventTally } from "./news-events.ts";
import { toneV2 } from "./headline-tone-v2.ts";
import { accelOf, type Accel } from "./attention-accel.ts";
import { pauseSample } from "./audit21/pause-sample.ts";
import { isHostPaused, onlySlowDown } from "./ingest/stored-pauses.ts";

export const STATE_KEY = "news-sources-state";
export const REFUSALS_KEY = "news-sources-refusals";
export const RECORD_KEY = "news-events-forward";
const UA = "PulseDesk/1.0";
const FETCH_MS = 10_000;
const MAX_BYTES = 3_000_000;
const KEEP_DAYS = 180;
/** The source watch's kept-copy rows, one per group (max ages in source-watch.ts FEED_MAX_AGE_HOURS). */
const GROUP_FEED_KEY: Record<NewsLane, string> = { press: "feed:news-press", regulator: "feed:news-regulator", markets: "feed:news-markets", crypto: "feed:news-crypto" };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function kvMerge(sql: Sql, key: string, patch: Record<string, unknown>): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(patch)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ the listing files

let indexMemo: { index: NameIndex; under10: Set<string>; rotation: string[] } | null = null;
/** The site's listing files as a name index (built once per server instance). */
export async function listingIndex(): Promise<{ index: NameIndex; under10: Set<string>; rotation: string[] }> {
  if (indexMemo) return indexMemo;
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]);
  const list: ListedCompany[] = [...universe.markets.map((m) => ({ symbol: m.s, name: m.n, sector: m.sec })), ...cheapUniverse.markets.map((m) => ({ symbol: m.s, name: m.n, sector: m.sec, last: m.last }))];
  const under10 = new Set(cheapUniverse.markets.filter((m) => m.last > 0 && m.last < 10).map((m) => m.s.toUpperCase()));
  // The per-ticker feed walks the 150 largest listed companies.
  const rotation = universe.markets.slice(0, 150).map((m) => m.s).filter((s) => /^[A-Z]{1,5}$/.test(s));
  indexMemo = { index: buildNameIndex(list), under10, rotation };
  return indexMemo;
}

// ------------------------------------------------------------------ the collector step

export type CollectDeps = { fetch?: typeof fetch; now?: number; budgetMs?: number; listing?: { index: NameIndex; under10: Set<string>; rotation: string[] } };

type Read = { source: NewsSource; ok: boolean; refused: string | null; status: number | null; rows: NewsRow[]; note: string; symbol?: string; /** audit21: the refused answer's type and text sample. */ sample?: { type?: string; sample?: string } };

async function readSource(f: typeof fetch, source: NewsSource, url: string, index: NameIndex, nowMs: number): Promise<Read> {
  let status: number | null = null;
  try {
    const r = await f(url, { headers: { "User-Agent": UA, Accept: source.format === "fedreg" ? "application/json" : "application/rss+xml, application/atom+xml, application/xml, text/xml" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_MS) });
    status = r.status;
    const ct = r.headers.get("content-type");
    if (r.status !== 200) {
      const head = await r.text().catch(() => "");
      const refused = refusalOf(r.status, ct, head, source.format);
      return { source, ok: false, refused, status, rows: [], note: refused ?? `answered ${r.status}`, ...(refused ? { sample: pauseSample(ct, head) } : {}) };
    }
    const text = (await r.text()).slice(0, MAX_BYTES);
    const refused = refusalOf(200, ct, text.slice(0, 600), source.format);
    if (refused) return { source, ok: false, refused, status, rows: [], note: refused, sample: pauseSample(ct, text) };
    const raws = source.format === "fedreg" ? parseFedReg(JSON.parse(text)) : parseRss(text);
    if (!raws.length) return { source, ok: false, refused: null, status, rows: [], note: "answered with no items it could read" };
    const rows = raws.map((x) => normalise(x, source, index, nowMs)).filter((x): x is NewsRow => x != null);
    return { source, ok: true, refused: null, status, rows, note: `${raws.length} items read` };
  } catch (e) {
    return { source, ok: false, refused: null, status, rows: [], note: isHostPaused(e) ? (e as Error).message : `did not answer (${e instanceof Error ? e.name : "error"})` };
  }
}

/** Inserts rows once each (an item already stored is left alone), grouping copies with stored rows. Returns the new ids. */
export async function storeRows(sql: Sql, rows: NewsRow[]): Promise<string[]> {
  if (!rows.length) return [];
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const norms = [...new Set(unique.map((r) => r.titleNorm))];
  // Copies are looked for in the three days before these rows were fetched (their own time, not the clock: the same
  // rows group the same way whenever they are stored; live rows are fetched now, so nothing changes there).
  const times = unique.map((r) => Date.parse(r.fetched)).filter((t) => Number.isFinite(t));
  const since = new Date(times.length ? Math.min(...times) : Date.now()).toISOString();
  const existing = await sql<{ id: string; title_norm: string; cluster: string; at: string }>`select id, title_norm, cluster, coalesce(published, fetched) as at from news_items where title_norm = any(${norms}::text[]) and fetched > ${since}::timestamptz - interval '3 days'`;
  const stored = new Set(existing.map((e) => e.id));
  const fresh = unique.filter((r) => !stored.has(r.id));
  if (!fresh.length) return [];
  const clusters = assignClusters(fresh, existing.map((e) => ({ id: e.id, titleNorm: e.title_norm, cluster: e.cluster, at: new Date(e.at).toISOString() })));
  const payload = fresh.map((r) => ({ ...r, cluster: clusters.get(r.id) ?? r.id }));
  const inserted = await sql<{ id: string }>`
    insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, tags, coins, sectors, kinds, dilutive, cluster)
    select x.id, x.source, x.lane, x.url, x.title, x."titleNorm", x.snippet, x.published::timestamptz, x.fetched::timestamptz,
      array(select jsonb_array_elements_text(x.tickers)), x.tags, array(select jsonb_array_elements_text(x.coins)),
      array(select jsonb_array_elements_text(x.sectors)), array(select jsonb_array_elements_text(x.kinds)), x.dilutive, x.cluster
    from jsonb_to_recordset(${JSON.stringify(payload)}::jsonb) as x(id text, source text, lane text, url text, title text, "titleNorm" text, snippet text, published text, fetched text, tickers jsonb, tags jsonb, coins jsonb, sectors jsonb, kinds jsonb, dilutive boolean, cluster text)
    on conflict (id) do nothing
    returning id`;
  return inserted.map((r) => r.id);
}

/** The collector step. Never throws; the note says what was read. */
export async function collectNewsSources(sql: Sql, deps: CollectDeps = {}): Promise<string> {
  const started = Date.now();
  const nowMs = deps.now ?? started;
  const budget = Math.max(0, deps.budgetMs ?? 20_000);
  const f = deps.fetch ?? fetch;
  try {
    const state = (await kvGet<Record<string, SourceState>>(sql, STATE_KEY)) ?? {};
    const refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
    const due = dueSources(NEWS_SOURCES, state, refusals, nowMs, budget >= 12_000 ? 8 : 4);
    if (!due.length) return `news sources: nothing due (${Object.keys(refusals).length} host${Object.keys(refusals).length === 1 ? "" : "s"} paused)`;
    const listing = deps.listing ?? (await listingIndex());
    // Claim the reads first, so a second run at the same moment finds them not due.
    const claim: Record<string, SourceState> = {};
    for (const s of due) claim[s.id] = { ...state[s.id], lastTry: new Date(nowMs).toISOString() };
    await kvMerge(sql, STATE_KEY, claim);
    const reads: Read[] = [];
    // media7: the per-ticker feed reads the listings with no stored story in 7 days first (BUY verdicts, then the most
    // traded; media7/coverage.ts gapQueue), three for each one of its own large-company list. Same feed, same pace.
    let rotation = listing.rotation;
    if (due.some((s) => s.perTicker)) {
      const { gapQueueFor } = await import("./media7/coverage.server.ts");
      const { mixRotation } = await import("./media7/coverage.ts");
      const gaps = await gapQueueFor(sql, nowMs).catch(() => null);
      if (gaps?.length) rotation = mixRotation(gaps, listing.rotation);
    }
    const queue = [...due];
    const worker = async () => {
      while (queue.length && Date.now() - started < budget - FETCH_MS) {
        const s = queue.shift()!;
        let url = s.url;
        let symbol: string | undefined;
        if (s.perTicker) {
          const r = rotate(rotation, state[s.id]?.cursor);
          if (!r.pick) continue;
          symbol = r.pick;
          url = s.url.replace("{symbol}", encodeURIComponent(r.pick));
          claim[s.id] = { ...claim[s.id], cursor: r.next };
        }
        reads.push({ ...(await readSource(f, s, url, listing.index, nowMs)), symbol });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    let added = 0;
    const patch: Record<string, SourceState> = {};
    const newRefusals: Refusals = {};
    for (const r of reads) {
      let fresh: string[] = [];
      if (r.ok) fresh = await storeRows(sql, r.rows).catch(() => []);
      added += fresh.length;
      const was = claim[r.source.id];
      patch[r.source.id] = {
        ...was,
        fails: r.ok ? 0 : (was?.fails ?? 0) + (isHostPaused(r.note) ? 0 : 1),
        ...(r.ok ? { lastOk: new Date(nowMs).toISOString(), lastCount: r.rows.length, lastNew: fresh.length, days: bumpDay(was?.days, nowMs, fresh.length) } : {}),
        note: `${r.ok ? `${r.rows.length} items, ${fresh.length} new` : r.note}${r.symbol ? ` (${r.symbol})` : ""}`,
      };
      // audit21: the pause keeps the answer that caused it (audit21/pause-sample.ts).
      // weak48: a plain rate limit is the gate's to wait out, not a week's hold.
      if (r.refused && !onlySlowDown(r.source.host, r.status, r.sample?.sample, !deps.fetch)) newRefusals[r.source.host] = { status: r.status, at: new Date(nowMs).toISOString(), why: r.refused, source: r.source.id, ...(r.sample ?? {}) };
    }
    await kvMerge(sql, STATE_KEY, patch);
    if (Object.keys(newRefusals).length) await kvMerge(sql, REFUSALS_KEY, newRefusals);
    // The source watch's max age per group: a group's row moves only when one of its sources read something.
    const groups = new Set(reads.filter((r) => r.ok && r.rows.length).map((r) => r.source.lane));
    for (const g of groups) await kvSet(sql, GROUP_FEED_KEY[g], { at: new Date(nowMs).toISOString() });
    await pruneOnceADay(sql, nowMs);
    const failed = reads.filter((r) => !r.ok);
    return `news sources: read ${reads.length} of ${due.length} due, ${added} new item${added === 1 ? "" : "s"}${failed.length ? `; ${failed.map((r) => `${r.source.id} ${r.note}`).join("; ")}` : ""}${Object.keys(newRefusals).length ? `; paused ${Object.keys(newRefusals).join(", ")}` : ""}`;
  } catch (e) {
    return `news sources failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

async function pruneOnceADay(sql: Sql, nowMs: number): Promise<void> {
  const turn = await sql.query(`insert into kv (key, value, at) values ('news-items-prune', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '1 day' returning key`);
  if (turn.length) await sql`delete from news_items where fetched < ${new Date(nowMs - KEEP_DAYS * 86400_000).toISOString()}::timestamptz`;
}

// ------------------------------------------------------------------ what pages read

type DbRow = { id: string; source: string; lane: string; url: string; title: string; snippet: string; at: string; tags: unknown; coins: string[]; sectors: string[]; kinds: string[]; dilutive: boolean; cluster: string };

const sourceName = NEWS_SOURCE_NAMES;

function toItems(rows: DbRow[], also: Map<string, string[]>, under10: Set<string>): StreamItem[] {
  const seen = new Set<string>();
  const out: StreamItem[] = [];
  for (const r of rows) {
    // One row per story: the first (newest) copy shown stands for the group, the rest are "also on".
    if (seen.has(r.cluster)) continue;
    seen.add(r.cluster);
    const tags = (asJson<TickerTag[]>(r.tags) ?? []).filter((t) => t && typeof t.symbol === "string");
    out.push({
      id: r.id,
      source: r.source,
      sourceName: sourceName.get(r.source) ?? r.source,
      lane: r.lane as StreamItem["lane"],
      url: r.url,
      title: r.title,
      snippet: r.snippet,
      at: new Date(r.at).toISOString(),
      tags,
      coins: r.coins ?? [],
      sectors: r.sectors ?? [],
      kinds: (r.kinds ?? []) as EventKind[],
      dilutive: r.dilutive === true,
      alsoOn: (also.get(r.cluster) ?? []).filter((s) => s !== r.source).map((s) => sourceName.get(s) ?? s),
      under10: tags.map((t) => t.symbol).filter((s) => under10.has(s)),
    });
  }
  return out;
}

async function alsoOn(sql: Sql, clusters: string[]): Promise<Map<string, string[]>> {
  if (!clusters.length) return new Map();
  const rows = await sql<{ cluster: string; sources: string[] }>`select cluster, array_agg(distinct source) as sources from news_items where cluster = any(${clusters}::text[]) group by cluster having count(*) > 1`;
  return new Map(rows.map((r) => [r.cluster, r.sources]));
}

const SELECT = `select id, source, lane, url, title, snippet, coalesce(published, fetched) as at, tags, coins, sectors, kinds, dilutive, cluster from news_items`;

/** The News tab's stream: the newest 500 stories of the last seven days, and the sources table. */
export async function loadNewsStream(sqlIn?: Sql, nowMs = Date.now()): Promise<NewsStream> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const since = new Date(nowMs - 7 * 86400_000).toISOString();
  const rows = await sql.query<DbRow>(`${SELECT} where fetched > $1::timestamptz order by coalesce(published, fetched) desc limit 700`, [since]);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from news_items where fetched > ${since}::timestamptz`;
  const { under10 } = await listingIndex();
  const items = toItems(rows, await alsoOn(sql, [...new Set(rows.map((r) => r.cluster))]), under10).slice(0, 500);
  const state = (await kvGet<Record<string, SourceState>>(sql, STATE_KEY)) ?? {};
  const refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
  return { at: new Date(nowMs).toISOString(), items, sources: NEWS_SOURCES.map((s) => sourceRow(s, state[s.id], refusals[s.host], nowMs)), refused: NEWS_REFUSED, total: Number(n) || 0, note: STREAM_NOTE };
}

/** Coin ids on the site ("BTC-USD", "bitcoin") to the pipeline's coin codes. */
export function coinCode(symbol: string): string {
  return String(symbol ?? "").toUpperCase().replace(/[-/]?(USD|USDT|USDC)$/, "").replace(/^X:/, "");
}

/** One asset's stored news, newest first: 30 days, at most 60 stories. Equity by ticker tag, crypto by coin tag. */
export async function loadAssetNews(symbol: string, kind: string, sqlIn?: Sql, nowMs = Date.now()): Promise<StreamItem[]> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const since = new Date(nowMs - 30 * 86400_000).toISOString();
  const s = kind === "crypto" ? coinCode(symbol) : String(symbol ?? "").toUpperCase();
  if (!/^[A-Z0-9.-]{1,12}$/.test(s)) return [];
  const rows = kind === "crypto"
    ? await sql.query<DbRow>(`${SELECT} where coins @> array[$1]::text[] and fetched > $2::timestamptz order by coalesce(published, fetched) desc limit 120`, [s, since])
    : await sql.query<DbRow>(`${SELECT} where tickers @> array[$1]::text[] and fetched > $2::timestamptz order by coalesce(published, fetched) desc limit 120`, [s, since]);
  const { under10 } = await listingIndex();
  return toItems(rows, await alsoOn(sql, [...new Set(rows.map((r) => r.cluster))]), under10).slice(0, 60);
}

/**
 * The asset panel's news with the sentiment builder's own arithmetic applied to it: headline tone v2 (14 days of the
 * pipeline's distinct headlines) and attention acceleration (distinct stories in the last 24 hours against earlier
 * days' story counts). Context only and untested in this form: the registered tone and attention records read the
 * Yahoo feed the sentiment collector stores, not this store, so these figures are never written into either record.
 */
export type AssetNewsContext = {
  items: StreamItem[];
  tone: { count: number; mean: number | null; good: number; bad: number; label: string } | null;
  attention: Pick<Accel, "label" | "z" | "usual" | "today" | "days" | "why"> | null;
};

export async function loadAssetNewsContext(symbol: string, kind: string, sqlIn?: Sql, nowMs = Date.now()): Promise<AssetNewsContext> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const items = await loadAssetNews(symbol, kind, sql, nowMs);
  if (kind !== "equity" || !items.length) return { items, tone: null, attention: null };
  const s = String(symbol).toUpperCase();
  const t = toneV2(items.map((i) => ({ title: i.title, url: i.url, date: i.at })), new Date(nowMs).toISOString(), 14);
  const counts = await dailyNewsCounts(sql, s, 31, nowMs);
  const [{ n }] = await sql<{ n: number }>`select count(distinct cluster)::int as n from news_items where tickers @> array[${s}]::text[] and coalesce(published, fetched) > ${new Date(nowMs - 86400_000).toISOString()}::timestamptz`;
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const a = accelOf(counts.filter((c) => c.day < today).map((c) => ({ day: c.day, n24: c.stories })), today, Number(n) || 0);
  return { items, tone: { count: t.count, mean: t.mean, good: t.good, bad: t.bad, label: t.label }, attention: { label: a.label, z: a.z, usual: a.usual, today: a.today, days: a.days, why: a.why } };
}

// ------------------------------------------------------------------ seams for the other builders

/** For the sentiment builder's headline tone: a symbol's stored headlines since a time, newest first. */
export async function headlinesForTone(sql: Sql, symbol: string, sinceMs: number): Promise<ToneSeamItem[]> {
  const rows = await sql<{ title: string; snippet: string; at: string; source: string; lane: string; tags: unknown }>`select title, snippet, coalesce(published, fetched) as at, source, lane, tags from news_items where tickers @> array[${symbol.toUpperCase()}]::text[] and fetched > ${new Date(sinceMs).toISOString()}::timestamptz order by coalesce(published, fetched) desc limit 200`;
  return rows.map((r) => ({ title: r.title, snippet: r.snippet, at: new Date(r.at).toISOString(), source: r.source, lane: r.lane as ToneSeamItem["lane"], confidence: (asJson<TickerTag[]>(r.tags) ?? []).find((t) => t.symbol === symbol.toUpperCase())?.confidence ?? "medium" }));
}

/** For the sentiment builder's attention acceleration: items and distinct stories per New York day for a symbol. */
export async function dailyNewsCounts(sql: Sql, symbol: string, days = 40, nowMs = Date.now()): Promise<DailyNewsCount[]> {
  const rows = await sql<{ day: string; items: number; stories: number }>`select to_char(coalesce(published, fetched) at time zone 'America/New_York', 'YYYY-MM-DD') as day, count(*)::int as items, count(distinct cluster)::int as stories from news_items where tickers @> array[${symbol.toUpperCase()}]::text[] and fetched > ${new Date(nowMs - days * 86400_000).toISOString()}::timestamptz group by 1 order by 1`;
  return rows.map((r) => ({ day: r.day, items: Number(r.items), stories: Number(r.stories) }));
}

/** For catalysts: a symbol's recent event-kind items (past events; catalysts' own kinds are upcoming dates). */
export async function recentNewsEvents(sql: Sql, symbol: string, days = 14, nowMs = Date.now()): Promise<RecentNewsEvent[]> {
  const s = symbol.toUpperCase();
  const rows = await sql<{ kinds: string[]; at: string; title: string; url: string; source: string; tags: unknown }>`select kinds, coalesce(published, fetched) as at, title, url, source, tags from news_items where tickers @> array[${s}]::text[] and cardinality(kinds) > 0 and fetched > ${new Date(nowMs - days * 86400_000).toISOString()}::timestamptz order by coalesce(published, fetched) desc limit 50`;
  return rows.flatMap((r) => r.kinds.map((k) => ({ symbol: s, kind: k as EventKind, at: new Date(r.at).toISOString(), title: r.title, url: r.url, source: r.source, confidence: (asJson<TickerTag[]>(r.tags) ?? []).find((t) => t.symbol === s)?.confidence ?? "medium" })));
}

// ------------------------------------------------------------------ the forward record

type Store = { rows: EventRecordRow[]; days: string[] };

/** The session an item belongs to: the first whose close is after the item's time (published if believable, else first seen). */
export const eventSession = (ms: number): string => nextSession(lastClosedSession(ms, 0));

/** Writes session S's rows once, after S has closed and settled, before S+1 opens. */
export async function collectNewsEventsRecord(sql: Sql, nowMs = Date.now()): Promise<string> {
  const day = lastClosedSession(nowMs);
  if (day < EVENT_RECORD_RULE.firstSession) return `news events record: starts with the ${EVENT_RECORD_RULE.firstSession} session`;
  const store = (await kvGet<Store>(sql, RECORD_KEY)) ?? { rows: [], days: [] };
  if (store.days.includes(day)) return `news events record: ${day} already written (${store.rows.length} rows)`;
  // Items first seen up to now whose time falls in session `day`: from four days back to be safe across weekends.
  const items = await sql<{ id: string; source: string; lane: string; at: string; fetched: string; tags: unknown; kinds: string[] }>`select id, source, lane, coalesce(published, fetched) as at, fetched, tags, kinds from news_items where lane in ('press', 'regulator') and kinds && ${EVENT_RECORD_RULE.kinds as unknown as string[]}::text[] and fetched > ${new Date(nowMs - 5 * 86400_000).toISOString()}::timestamptz`;
  const rows: EventRecordRow[] = [];
  const have = new Set(store.rows.map((r) => `${r.day}|${r.symbol}|${r.kind}`));
  for (const it of items) {
    const t = Date.parse(new Date(it.at).toISOString());
    if (eventSession(t) !== day) continue;
    for (const tag of asJson<TickerTag[]>(it.tags) ?? []) {
      if (tag?.confidence !== "high" || !/^[A-Z]{1,5}$/.test(tag.symbol)) continue;
      for (const kind of it.kinds) {
        if (!(EVENT_RECORD_RULE.kinds as readonly string[]).includes(kind)) continue;
        const key = `${day}|${tag.symbol}|${kind}`;
        if (have.has(key)) continue;
        have.add(key);
        rows.push({ day, symbol: tag.symbol, kind: kind as EventRecordRow["kind"], item: it.id, source: it.source, at: new Date(it.at).toISOString(), writtenAt: new Date(nowMs).toISOString() });
      }
    }
  }
  await kvSet(sql, RECORD_KEY, { rows: [...store.rows, ...rows], days: [...store.days, day] });
  return `news events record: wrote ${rows.length} rows for ${day} (${EVENT_RECORD_RULE.kinds.map((k) => `${k} ${rows.filter((r) => r.kind === k).length}`).join(", ")})`;
}

const addSessions = (day: string, n: number): string => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};

/** Grades rows whose 20-session exit has a stored close (1 and 5 sessions fill on the way). Closes from screen_days only. */
export async function gradeNewsEventsRecord(sql: Sql, nowMs = Date.now()): Promise<string> {
  const store = await kvGet<Store>(sql, RECORD_KEY);
  if (!store?.rows.length) return "grade news events: nothing written yet";
  const closed = lastClosedSession(nowMs);
  const due = store.rows.filter((r) => !r.done && addSessions(r.day, 1) <= closed);
  if (!due.length) return `grade news events: nothing due (${store.rows.length} rows)`;
  const symbols = [...new Set(due.map((r) => r.symbol))].slice(0, 400);
  const minDay = due.reduce((m, r) => (r.day < m ? r.day : m), due[0].day);
  const from = new Date(Date.parse(`${minDay}T00:00:00Z`) - 400 * 86400_000).toISOString().slice(0, 10);
  const px = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${symbols}::text[]) and day >= ${from}::date order by symbol, day`;
  const bySym = new Map<string, Array<{ day: string; close: number }>>();
  for (const p of px) {
    const list = bySym.get(p.symbol) ?? [];
    list.push({ day: p.day, close: Number(p.close) });
    bySym.set(p.symbol, list);
  }
  let graded = 0;
  for (const r of due) {
    const series = bySym.get(r.symbol) ?? [];
    const at = new Map(series.map((s) => [s.day, s.close]));
    const entry = at.get(r.day);
    if (!entry) {
      // No stored close on the session: wait five sessions for a late scan, then mark it as having no price.
      if (closed >= addSessions(r.day, 5)) {
        r.noPrice = true;
        r.done = true;
      }
      continue;
    }
    const prior = series.filter((s) => s.day <= r.day).slice(-(EVENT_RECORD_RULE.baseSessions + 1));
    for (const h of EVENT_RECORD_RULE.horizons) {
      const key = `r${h}` as const;
      if (r[key] != null) continue;
      const exitDay = addSessions(r.day, h);
      if (exitDay > closed) continue;
      const exit = at.get(exitDay);
      if (exit) {
        r[key] = exit / entry - 1;
        const rets: number[] = [];
        for (let i = 0; i + h < prior.length; i++) rets.push(prior[i + h].close / prior[i].close - 1);
        if (rets.length >= EVENT_RECORD_RULE.minBaseReturns) r[`b${h}` as const] = rets.reduce((a, b) => a + b, 0) / rets.length;
        graded++;
      } else if (closed >= addSessions(exitDay, 5)) r[`m${h}` as const] = true;
    }
    if (EVENT_RECORD_RULE.horizons.every((h) => r[`r${h}` as const] != null || r[`m${h}` as const])) r.done = true;
  }
  await kvSet(sql, RECORD_KEY, store);
  return `grade news events: ${graded} horizon grades from ${due.length} open rows`;
}

export async function loadNewsEventsTally(sqlIn?: Sql): Promise<EventTally | null> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const store = await kvGet<Store>(sql, RECORD_KEY);
  return store ? eventTally(store.rows, store.days.length) : null;
}

// The database side of "What the media is saying" and "Market sentiment" (rules in relevance.ts, quality.ts, read.ts,
// sentiment.ts).
//
// BETS-RUN STEP "bet media" (runBetMedia; never throws; one note):
//   1. reads the general-news feeds that are switched on and due (sources.ts; at most one per host and three a run, ten
//      seconds each, through the server's metered fetch, so the refused-host gate applies). A refusal (403, 418, 429,
//      451, a redirect, a web page where a feed was expected) writes the host into kv "bet-news-refusals" and it is
//      never asked again until a person removes the entry. Headline, outlet, time and link are stored (bet_news);
//   2. at most every 30 minutes, matches every open event's profile against the stored headlines of the last 60 days
//      (bet_news, and news_items' markets, crypto and regulator lanes: press-release lanes are left out) and rewrites
//      bet_media. Retrieval is by an index of headline words, so an event is only scored against headlines that name
//      one of its subjects. kv "bet-media-summary" keeps the counts the page and the report show;
//   3. once per UTC day, at the first run at or after 12:00 UTC, writes the forward record bet_media_marks
//      (2026-12-08-bet-media-forward): never rewritten.
// It asks neither exchange anything.
//
// ROUND 2 (betsmedia2, 2026-12-09). The step now runs in this order, each part inside the time it is given: (a) the
// readings (matcher version 2; every event's first forty outcomes, not the card's six; a second tier of labelled
// background; what was searched, for the empty state); (b) "bet outside" (bet-outside/outside.server.ts: the same
// question on other venues); (c) the feeds, a research-only licensed feed and at most two per-event searches
// (search.server.ts); (d) once a day, the forward record and the review sample (bet_media_log). kv "bet-media-summary"
// also keeps coverage by kind of question, which sources are read, and how many events have background only.
//
// PAGE VIEW (cardReadings): reads bet_media for the cards on screen, the leading outcomes' daily marks of a week ago
// (bet_marks) and the event's last forward record, and works out the market sentiment from those and the price paths
// the page already holds. No outside request.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test can run this file.
import type { Sql } from "../db.ts";
import { onlySlowDown } from "../ingest/stored-pauses.ts";
import { parseRss, refusalOf } from "../news-pipeline.ts";
import { pauseSample } from "../audit21/pause-sample.ts";
import { MATCH_VERSION, indexWords, profileOf, retrievalWords, type EventIn } from "./relevance.ts";
import { QUALITY_VERSION } from "./quality.ts";
import { COMPANY_NEWS_DAYS, COMPANY_NEWS_PREFIXES, companiesOf } from "./company-news.ts";
import { TONE_VERSION, readMedia, stanceFromListed, type Article, type MediaRead, type Searched } from "./read.ts";
import { stanceOf, type StanceBalance } from "./stance.ts";
import { sentimentPort } from "./sentiment-port.ts";
import { voicesOf, type Voices } from "../bet-outside/voices.ts";
import { focusOf, outsideView, type OutsideView } from "../bet-outside/outside-view.ts";
import { juxtapose, marketSentiment, type MarketSentiment, type SentimentOutcome } from "./sentiment.ts";
import { BET_NEWS_READERS, BET_NEWS_SOURCES, enabledSources, offSourcesFor, type BetNewsSource } from "./sources.ts";
import type { OutsideSummary } from "../bet-outside/outside-read.ts";

/** Version 1's marks belong to 2026-12-08-bet-media-forward; marks written under matcher version 2 to the entry below (each row carries its versions). */
export const BET_MEDIA_TEST_ID = "2026-12-13-bet-media-forward-v3";
export const BET_MEDIA_TEST_ID_V2 = "2026-12-09-bet-media-forward-v2";
export const BET_MEDIA_TEST_ID_V1 = "2026-12-08-bet-media-forward";
/**
 * The labelled check behind what is shown, for the health page (the regression tests assert these are what the
 * fixtures give). Version 1 out of sample: 0.61. Version 2's figures are in-sample for both sets; the next
 * out-of-sample record is bet_media_log.
 */
export const LABELLED_CHECK = Object.freeze({
  date: "2026-12-09",
  media: { pairs: 1216, shown: 282, shownRight: 280, precision: 0.993, recall: 0.727, holdoutV1: { shown: 297, right: 181, precision: 0.609 } },
  outside: { pairs: 483, sameShown: 92, sameRight: 92, precision: 1, recall: 0.836, holdoutV1: { shown: 6, right: 6, found: 6, of: 22 } },
});
export const STATE_KEY = "bet-news-state";
export const REFUSALS_KEY = "bet-news-refusals";
export const SUMMARY_KEY = "bet-media-summary";
const UA = "PulseDesk/1.0";
const FETCH_MS = 10_000;
const MAX_BYTES = 3_000_000;
const KEEP_DAYS = 90;
const READS_PER_RUN = 2;
const MATCH_EVERY_MS = 30 * 60_000;
export const VERSIONS = `match ${MATCH_VERSION} quality ${QUALITY_VERSION} tone ${TONE_VERSION}`;

type State = Record<string, { lastTry?: string; lastOk?: string; note?: string }>;
type Refusals = Record<string, { status: number | null; at: string; why: string; source: string; type?: string; sample?: string }>;

const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
async function kvMerge(sql: Sql, key: string, patch: Record<string, unknown>): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`, [key, JSON.stringify(patch)]);
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}

/** FNV-1a of the link's host and path: the same item read twice has the same id. */
export function newsId(url: string): string {
  let key = url;
  try {
    const u = new URL(url);
    key = `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    /* keep the raw link */
  }
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < key.length; i++) {
    h ^= BigInt(key.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `bn${h.toString(16).padStart(16, "0")}`;
}

// ------------------------------------------------------------------ 1. the feeds

export type NewsDeps = { fetch?: typeof fetch; now?: number; env?: string; sources?: readonly BetNewsSource[] };

/** Reads the due, switched-on feeds into bet_news. Never throws. */
export async function collectBetNews(sql: Sql, deps: NewsDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const f = deps.fetch ?? fetch;
  try {
    const on = deps.sources ?? enabledSources(deps.env ?? (typeof process !== "undefined" ? process.env?.BET_NEWS_ON : undefined), { off: typeof process !== "undefined" ? process.env?.BET_NEWS_OFF : undefined });
    const state = (await kvGet<State>(sql, STATE_KEY)) ?? {};
    const refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
    const hosts = new Set<string>();
    const due = on
      .filter((s) => !refusals[s.host])
      .map((s) => ({ s, last: Date.parse(state[s.id]?.lastTry ?? "") }))
      .filter(({ s, last }) => !Number.isFinite(last) || now - last >= s.everyMin * 60_000 - 30_000)
      .sort((a, b) => (Number.isFinite(a.last) ? a.last : 0) - (Number.isFinite(b.last) ? b.last : 0))
      .map((x) => x.s)
      .filter((s) => (hosts.has(s.host) ? false : (hosts.add(s.host), true)))
      .slice(0, READS_PER_RUN);
    if (!due.length) return `bet news: nothing due (${on.length} on)`;
    const claim: State = {};
    for (const s of due) claim[s.id] = { ...state[s.id], lastTry: new Date(now).toISOString() };
    await kvMerge(sql, STATE_KEY, claim);
    let added = 0;
    const notes: string[] = [];
    for (const s of due) {
      let status: number | null = null;
      try {
        const r = await f(s.url, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_MS) });
        status = r.status;
        const text = (await r.text().catch(() => "")).slice(0, MAX_BYTES);
        const refused = refusalOf(r.status, r.headers.get("content-type"), text.slice(0, 600), "rss");
        if (refused) {
          // audit21: the pause keeps the answer that caused it (audit21/pause-sample.ts).
          // weak48: a plain rate limit is the gate's to wait out, not a hold a person clears.
          if (!onlySlowDown(s.host, status, text, !deps.fetch)) await kvMerge(sql, REFUSALS_KEY, { [s.host]: { status, at: new Date(now).toISOString(), why: refused, source: s.id, ...pauseSample(r.headers.get("content-type"), text) } });
          await kvMerge(sql, STATE_KEY, { [s.id]: { ...claim[s.id], note: refused } });
          notes.push(`${s.id} paused: ${refused}`);
          continue;
        }
        if (r.status !== 200) {
          await kvMerge(sql, STATE_KEY, { [s.id]: { ...claim[s.id], note: `answered ${r.status}` } });
          notes.push(`${s.id} answered ${r.status}`);
          continue;
        }
        const rows = parseRss(text)
          .filter((x) => x.title && /^https?:\/\//.test(x.url))
          .slice(0, 200)
          .map((x) => ({ id: newsId(x.url), source: s.id, outlet: s.outlet, lane: s.official ? "official" : "feed", url: x.url, title: x.title.slice(0, 400), published: x.published && Number.isFinite(Date.parse(x.published)) && Date.parse(x.published) <= now + 3600_000 ? x.published : null }));
        const unique = [...new Map(rows.map((r2) => [r2.id, r2])).values()];
        const inserted = unique.length
          ? ((await sql.query(
              `insert into bet_news (id, source, outlet, url, title, published, fetched, lane)
               select x.id, x.source, x.outlet, x.url, x.title, x.published::timestamptz, $2::timestamptz, x.lane
               from jsonb_to_recordset($1::jsonb) as x(id text, source text, outlet text, url text, title text, published text, lane text)
               on conflict (id) do nothing returning id`,
              [JSON.stringify(unique), new Date(now).toISOString()],
            )) as unknown[])
          : [];
        added += inserted.length;
        await kvMerge(sql, STATE_KEY, { [s.id]: { ...claim[s.id], lastOk: new Date(now).toISOString(), note: `${unique.length} items, ${inserted.length} new` } });
      } catch (e) {
        await kvMerge(sql, STATE_KEY, { [s.id]: { ...claim[s.id], note: `did not answer (${e instanceof Error ? e.name : "error"})` } }).catch(() => undefined);
        notes.push(`${s.id} did not answer`);
      }
    }
    // Pruned by the run's own clock, the one `fetched` was written with (ops1 2026-12-19: the database's now() against an
    // injected time deleted a test run's fresh rows once the real date passed it by KEEP_DAYS).
    await sql.query(`delete from bet_news where fetched < $1::timestamptz - interval '${KEEP_DAYS} days'`, [new Date(now).toISOString()]).catch(() => undefined);
    return `bet news: read ${due.length}, ${added} new${notes.length ? `; ${notes.join("; ")}` : ""}`;
  } catch (e) {
    return `bet news failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

// ------------------------------------------------------------------ 2. the readings

/** news_items' outlet names for its source ids (the lanes the matcher reads). */
const STORE_OUTLET: Record<string, string> = { benzinga: "Benzinga", "nasdaq-ticker": "Nasdaq.com", "cnbc-earnings": "CNBC", coindesk: "CoinDesk", theblock: "The Block", decrypt: "Decrypt", "fda-press": "FDA", "fda-medwatch": "FDA", "doj-press": "Justice Department", "war-contracts": "Department of War", "nasa-releases": "NASA", "federal-register": "Federal Register", "ecb-press": "European Central Bank" };

/** The stored headlines the matcher may use: the last 60 days, newest first. Reads only. */
export async function storedArticles(sql: Sql, now = Date.now()): Promise<Article[]> {
  const since = new Date(now - 60 * 86400_000).toISOString();
  const out: Article[] = [];
  const own = (await sql.query(`select id, source, outlet, url, title, lane, coalesce(published, fetched) as at from bet_news where fetched > $1::timestamptz order by coalesce(published, fetched) desc limit 30000`, [since]).catch(() => [])) as Array<{ id: string; source: string; outlet: string; url: string; title: string; lane: string; at: string }>;
  // A research-only row is matched and counted and never listed (read.ts `hidden`).
  for (const r of own) out.push({ id: r.id, title: r.title, outlet: r.outlet, source: r.source, url: r.url, at: new Date(r.at).toISOString(), ...(r.lane === "research" ? { hidden: true } : {}) });
  // One row per story: news_items groups syndicated copies in a cluster; the first seen stands for it.
  const kept = (await sql.query(`select distinct on (cluster) id, source, url, title, coalesce(published, fetched) as at from news_items where fetched > $1::timestamptz and lane <> 'press' order by cluster, coalesce(published, fetched) asc limit 40000`, [since]).catch(() => [])) as Array<{ id: string; source: string; url: string; title: string; at: string }>;
  for (const r of kept) out.push({ id: r.id, title: r.title, outlet: STORE_OUTLET[r.source] ?? r.source, source: r.source, url: r.url, at: new Date(r.at).toISOString() });
  return out;
}

export type EventForMedia = EventIn & { venue: string; eventId: string; lead: Array<{ id: string; label: string }>; /** Dollars traded in the last day, for the search queue's order. */ dollarsDay?: number };
type ReadRow = { venue: string; eventId: string; subject: string; read: MediaRead };

/** Every event's reading from the stored headlines, using an index of headline words for retrieval. Pure but for time. */
export function readAll(events: readonly EventForMedia[], articles: readonly Article[], now: number, deadline = Infinity): { reads: ReadRow[]; done: number } {
  const index = new Map<string, number[]>();
  articles.forEach((a, i) => {
    for (const w of indexWords(a.title)) {
      const list = index.get(w);
      if (list) list.push(i);
      else index.set(w, [i]);
    }
  });
  const reads: ReadRow[] = [];
  let done = 0;
  for (const e of events) {
    if (Date.now() > deadline) break;
    done++;
    const p = profileOf(e);
    // Retrieval is by the first word of every spelling of every name, which serves both tiers: an on-question story
    // and a background story each name one of them. An event that is not a news question may still have background.
    const ids = new Set<number>();
    for (const w of retrievalWords(p)) for (const i of index.get(w) ?? []) ids.add(i);
    const cand = [...ids].sort((a, b) => a - b).map((i) => articles[i]);
    reads.push({ venue: e.venue, eventId: e.eventId, subject: e.subject, read: readMedia(e, cand, now, e.lead, p) });
  }
  return { reads, done };
}

export type SubjectCounts = { events: number; covered: number; background: number };
export type MediaSummary = {
  at: string;
  events: number;
  done: number;
  covered: number;
  older: number;
  notNews: number;
  articles: number;
  bySubject: Record<string, SubjectCounts>;
  tiers: { official: number; tier1: number; tier2: number; tier3: number };
  versions: string;
  /** Round 2: events with labelled background and no on-question story; headlines that may not be shown; the sources read. */
  backgroundOnly?: number;
  hidden?: number;
  sourcesOn?: string[];
  readersOn?: string[];
  /** The most traded open events with no on-question story (state "none"), most traded first: at most fifty (betsmedia3). */
  uncoveredTop?: Array<{ venue: string; eventId: string; title: string; subject: string }>;
  /**
   * betsmedia4: how many open events have 0, 1-2, 3-5 and 6+ good stories in their window (14 days; 30 for a question
   * closing more than 30 days out), over all events, over the news questions at or above the median dollars a day, and
   * by subject. The before/after measure of coverage, on the deployed store.
   */
  coverage?: { median: number; all: Buckets; newsAboveMedian: Buckets; bySubject: Record<string, Buckets> };
  /** betsmedia4: events waiting in the question-search queue, and when it was written. */
  queue?: { n: number; at: string };
};
export type Buckets = { events: number; zero: number; few: number; some: number; many: number };
const bucketsOf = (ns: readonly number[]): Buckets => ({ events: ns.length, zero: ns.filter((n) => n === 0).length, few: ns.filter((n) => n >= 1 && n <= 2).length, some: ns.filter((n) => n >= 3 && n <= 5).length, many: ns.filter((n) => n >= 6).length });
/** The good stories a reading counts in its window (0 unless it has coverage). */
export const countOf = (r: MediaRead): number => (r.state === "coverage" ? (r.nWindow ?? r.n14) : 0);
/** Coverage by bucket for the summary (pure). */
export function coverageOf(reads: ReadonlyArray<{ venue: string; eventId: string; subject: string; read: MediaRead }>, dollars: ReadonlyMap<string, number>): NonNullable<MediaSummary["coverage"]> {
  const ds = reads.map((r) => dollars.get(`${r.venue}|${r.eventId}`) ?? 0).sort((a, b) => a - b);
  const median = ds.length ? ds[Math.floor((ds.length - 1) / 2)] : 0;
  const bySubject: Record<string, number[]> = {};
  for (const r of reads) (bySubject[r.subject] ??= []).push(countOf(r.read));
  const news = reads.filter((r) => r.read.state !== "not-news" && (dollars.get(`${r.venue}|${r.eventId}`) ?? 0) >= median);
  return { median: Math.round(median), all: bucketsOf(reads.map((r) => countOf(r.read))), newsAboveMedian: bucketsOf(news.map((r) => countOf(r.read))), bySubject: Object.fromEntries(Object.entries(bySubject).map(([k, v]) => [k, bucketsOf(v)])) };
}

/**
 * betsmedia4: the question-search queue. The search used to run only on the bets run that took the 30-minute matching
 * turn, with whatever seconds that run had left (on 2026-12-14 the deployed cards showed searches for 6 of 3,971
 * events in 14 days). The matching turn now writes the queue here and every bets run asks from it. One entry per
 * search (a game's spread, totals and player events share one), events with nothing first, then those with fewer than
 * three stories, in the board's order within each. At most QUEUE_MAX entries with four outcomes each: about 60 KB, one kv row rewritten each turn (measured on the 2026-12-14 cards: 240 entries with six outcomes were 90 KB).
 */
export const QUEUE_KEY = "bet-media-queue";
export const QUEUE_MAX = 200;
/**
 * Stage b (betsread): the POPULAR_FIRST most traded events, across both exchanges, are searched before any other,
 * busiest first; then the rest, events with nothing before thin ones, busiest first. Board order put every
 * Kalshi event (side markets included) before Polymarket's, so Polymarket's popular events were rarely searched.
 */
export const POPULAR_FIRST = 200;
export type QueueEntry = { venue: string; eventId: string; title: string; subject: string; closesAt: string | null; outcomes: Array<{ id: string; label: string }> };
export function searchQueue(events: readonly EventForMedia[], reads: ReadonlyArray<{ venue: string; eventId: string; read: MediaRead }>, queryOf: (e: EventIn) => string | null): QueueEntry[] {
  const byKey = new Map(reads.map((r) => [`${r.venue}|${r.eventId}`, r.read]));
  const busy = (e: EventForMedia) => (Number.isFinite(e.dollarsDay) ? (e.dollarsDay as number) : 0);
  const popular = new Set([...events].sort((a, b) => busy(b) - busy(a)).slice(0, POPULAR_FIRST));
  const want: Array<{ e: EventForMedia; rank: number }> = [];
  for (const e of events) {
    const r = byKey.get(`${e.venue}|${e.eventId}`);
    if (!r || r.state === "not-news") continue;
    const n = countOf(r);
    if (n >= 3) continue;
    // Among the popular: busiest first, thin or bare alike (a popular event with one story still needs three).
    want.push({ e, rank: popular.has(e) ? 0 : n === 0 ? 1 : 2 });
  }
  // Stable: equal rank and equal dollars keep the board's order.
  want.sort((a, b) => a.rank - b.rank || busy(b.e) - busy(a.e));
  const out: QueueEntry[] = [];
  const asked = new Set<string>();
  for (const { e } of want) {
    if (out.length >= QUEUE_MAX) break;
    const q = queryOf(e);
    if (!q || asked.has(q)) continue;
    asked.add(q);
    out.push({ venue: e.venue, eventId: e.eventId, title: e.title.slice(0, 200), subject: e.subject, closesAt: e.closesAt, outcomes: e.outcomes.slice(0, 4).map((o) => ({ id: o.id, label: String(o.label).slice(0, 80) })) });
  }
  return out;
}

type CardRow = { venue: string; eventId: string; subject: string; dollarsDay: number; openInterest: number | null; lead: { id: string; price: number | null; bid: number | null; ask: number | null; feeRate: number | null } | null };

/**
 * The open events as the cards group them, most traded first: each with its first forty outcomes (the matcher reads
 * every candidate of a field, not the six a card shows) and its three leading ones.
 */
export async function openEvents(sql: Sql, now: number): Promise<{ events: EventForMedia[]; cards: CardRow[] }> {
  const [{ storedBoard }, { buildCards }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-value.ts")]);
  const s = await storedBoard(sql, now);
  const rows = s.rows as Parameters<typeof buildCards>[0];
  const fee = new Map(rows.map((r) => [`${r.venue}|${r.id}`, r.feeRate]));
  const all = new Map<string, Array<{ id: string; label: string; price: number }>>();
  for (const r of rows) {
    if (r.price == null || (r.closesAt && Date.parse(r.closesAt) <= now)) continue;
    const k = `${r.venue}|${r.eventId || r.id}`;
    const list = all.get(k);
    const o = { id: r.id, label: r.outcome || r.event, price: r.price };
    if (list) list.push(o);
    else all.set(k, [o]);
  }
  const events: EventForMedia[] = [];
  const cards: CardRow[] = [];
  for (const venue of ["kalshi", "polymarket"] as const) {
    for (const c of buildCards(rows, { venue, matched: s.matched, cells: [], rules: [], locks: [], now })) {
      const lead = c.outcomes.slice(0, 3).map((o) => ({ id: o.id, label: o.label }));
      const shown = new Set(c.outcomes.map((o) => o.id));
      const rest = (all.get(`${c.venue}|${c.eventId}`) ?? []).filter((o) => !shown.has(o.id)).sort((a, b) => b.price - a.price).slice(0, 40 - c.outcomes.length);
      events.push({ venue: c.venue, eventId: c.eventId, title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: [...c.outcomes.map((o) => ({ id: o.id, label: o.label })), ...rest.map((o) => ({ id: o.id, label: o.label }))], lead, dollarsDay: c.dollarsDay });
      const o = c.outcomes[0];
      cards.push({ venue: c.venue, eventId: c.eventId, subject: c.subject, dollarsDay: c.dollarsDay, openInterest: c.openInterest, lead: o ? { id: o.id, price: o.price, bid: o.bid, ask: o.ask, feeRate: fee.get(`${c.venue}|${o.id}`) ?? null } : null });
    }
  }
  return { events, cards };
}

/** The feeds and keyed readers that are read now, by name: for the summary, the empty card and the health page. */
export function sourcesNow(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): { on: BetNewsSource[]; readersOn: string[] } {
  const on = enabledSources(env.BET_NEWS_ON, { off: env.BET_NEWS_OFF, noncommercial: env.SITE_NONCOMMERCIAL !== "0" });
  const has = (names: string[]) => names.some((n) => Object.keys(env).some((k) => k.toLowerCase() === n.toLowerCase() && String(env[k] ?? "").trim().length >= 8));
  const nc = env.SITE_NONCOMMERCIAL !== "0";
  // A keyed reader is on the moment its key is present; the keyless search readers while the site is non-commercial;
  // one marked "off" never. (A host held after a refusal is not known here: the health page's reader list says so.)
  const readersOn = BET_NEWS_READERS.filter((r) => (r.needs === "key" ? has(r.env) : r.needs === "noncommercial+key" ? nc && has(r.env) : r.needs === "noncommercial" && nc)).map((r) => r.id);
  return { on, readersOn };
}
/**
 * betsmedia4: the company-feed headlines the stock pages keep in kv, for the open events that name a listed company
 * (company-news.ts). One query for at most three companies an event, three keys a company, headlines of the last 30
 * days; a story already among `have` (same link) is not added twice. Outlet "Yahoo Finance", source "yahoo-company".
 */
export async function companyArticles(sql: Sql, events: readonly EventIn[], have: readonly Article[], now = Date.now()): Promise<Article[]> {
  const syms = new Set<string>();
  for (const e of events) for (const s of companiesOf(profileOf(e), e.subject)) syms.add(s);
  if (!syms.size) return [];
  const keys = [...syms].flatMap((s) => COMPANY_NEWS_PREFIXES.map((p) => `${p}${s}`));
  const rows = (await sql.query(`select value from kv where key = any($1::text[]) and at > $2::timestamptz`, [keys, new Date(now - COMPANY_NEWS_DAYS * 86400_000).toISOString()]).catch(() => [])) as Array<{ value: unknown }>;
  const seen = new Set(have.map((a) => a.id));
  const out: Article[] = [];
  const since = now - COMPANY_NEWS_DAYS * 86400_000;
  for (const r of rows) {
    const rec = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as { items?: Array<{ title?: string; url?: string; date?: string }> } | null;
    for (const i of rec?.items ?? []) {
      if (!i?.title || !i.url || !i.date) continue;
      const t = Date.parse(i.date);
      if (!Number.isFinite(t) || t < since || t > now + 3600_000) continue;
      const id = newsId(i.url);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, title: i.title, outlet: "Yahoo Finance", source: "yahoo-company", url: i.url, at: new Date(t).toISOString() });
    }
  }
  return out;
}

/** Outlets of the stored lanes (news_items), as the empty card names them. */
const STORED_NAMES = ["Benzinga", "Nasdaq.com", "CNBC earnings", "CoinDesk", "The Block", "Decrypt", "FDA", "Justice Department", "NASA", "European Central Bank"];

/** What was searched for one event, for the empty state. */
export function searchedFor(e: EventIn, summary: Pick<MediaSummary, "articles" | "sourcesOn" | "readersOn"> | null): Searched {
  const p = profileOf(e);
  const names = [...new Set(p.entities.filter((x) => x.kind !== "party").map((x) => x.name))].slice(0, 6);
  const onIds = new Set(summary?.sourcesOn ?? []);
  const readersOn = new Set(summary?.readersOn ?? []);
  const on = [...BET_NEWS_SOURCES.filter((x) => onIds.has(x.id)).map((x) => x.outlet), ...BET_NEWS_READERS.filter((r) => readersOn.has(r.id) && r.show).map((r) => r.outlet), ...STORED_NAMES];
  return { names, question: p.none ? "" : p.askLabel, days: 14, headlines: summary?.articles ?? 0, on, off: offSourcesFor(e.subject, onIds, readersOn) };
}

const ASK_READER: Record<string, string> = { gnews: "GNews", "event:bing": "Bing News", "event:hn": "Hacker News", "event:guardian": "The Guardian", "event:nyt": "The New York Times", "event:google": "Google News" };

/** The searches made for these questions in the 14 days to `now` (UTC days; the caller's clock, ops1), by "venue|eventId", newest first. Reads only. */
export async function searchAsksFor(sql: Sql, events: ReadonlyArray<{ venue: string; eventId: string }>, now: number = Date.now()): Promise<Record<string, import("./read.ts").SearchAsk[]>> {
  const out: Record<string, import("./read.ts").SearchAsk[]> = {};
  if (!events.length) return out;
  const rows = (await sql.query(`select a.source, a.venue, a.event_id, a.day::text as day, a.query, a.status, a.items from bet_news_asks a join unnest($1::text[], $2::text[]) as k(venue, event_id) on a.venue = k.venue and a.event_id = k.event_id where a.day > ($3::timestamptz at time zone 'UTC')::date - 14 order by a.day desc, a.source`, [events.map((e) => e.venue), events.map((e) => e.eventId), new Date(now).toISOString()]).catch(() => [])) as Array<{ source: string; venue: string; event_id: string; day: string; query: string; status: unknown; items: unknown }>;
  for (const r of rows) (out[`${r.venue}|${r.event_id}`] ??= []).push({ reader: ASK_READER[r.source] ?? r.source, day: r.day, query: String(r.query ?? "").slice(0, 200), found: Number(r.items) || 0, status: r.status == null ? null : Number(r.status) });
  return out;
}

/** Step 2 and 3. Never throws. `out.uncovered` is filled with the events that have no on-question story, most traded first, for the per-event search. */
export async function matchBetMedia(sql: Sql, deps: { now?: number; deadline?: number; force?: boolean; open?: typeof openEvents; out?: { uncovered: EventForMedia[] } } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    // One caller in thirty minutes does the matching; a forced run takes the turn too.
    const turn = (await sql.query(`insert into kv (key, value, at) values ('bet-media-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where $1::boolean or kv.at < now() - interval '${Math.round(MATCH_EVERY_MS / 60_000)} minutes' returning key`, [deps.force === true])) as unknown[];
    if (!turn.length) return "bet media: matched recently";
    const [{ events, cards }, stored] = await Promise.all([(deps.open ?? openEvents)(sql, now), storedArticles(sql, now)]);
    // betsmedia4: a company question also reads the company's own stored headlines (nothing new fetched or stored).
    const articles = [...stored, ...(await companyArticles(sql, events, stored, now))];
    const { reads, done } = readAll(events, articles, now, deps.deadline ?? Date.now() + 12_000);
    const hasBackground = (r: MediaRead) => (r.background?.length ?? 0) > 0;
    const keep = reads.filter((r) => r.read.state === "coverage" || r.read.state === "older" || hasBackground(r.read));
    const payload = keep.map((r) => ({ venue: r.venue, event_id: r.eventId, read: r.read, background: r.read.state !== "coverage" && r.read.state !== "older" }));
    for (let i = 0; i < payload.length; i += 300) {
      await sql.query(
        `insert into bet_media (venue, event_id, at, read, background)
         select x.venue, x.event_id, $2::timestamptz, x.read, x.background from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, read jsonb, background boolean)
         on conflict (venue, event_id) do update set at = excluded.at, read = excluded.read, background = excluded.background`,
        [JSON.stringify(payload.slice(i, i + 300)), new Date(now).toISOString()],
      );
    }
    // A reading not rewritten on a complete pass is stale: its event closed or its stories aged out.
    if (done === events.length) await sql.query(`delete from bet_media where at < $1::timestamptz`, [new Date(now).toISOString()]);
    const bySubject: MediaSummary["bySubject"] = {};
    const tiers = { official: 0, tier1: 0, tier2: 0, tier3: 0 };
    for (const r of reads) {
      const c = (bySubject[r.subject] ??= { events: 0, covered: 0, background: 0 });
      c.events++;
      if (r.read.state === "coverage") {
        c.covered++;
        for (const a of r.read.shown) tiers[a.official ? "official" : a.tier === 1 ? "tier1" : a.tier === 2 ? "tier2" : "tier3"]++;
      } else if (hasBackground(r.read)) c.background++;
    }
    const src = sourcesNow();
    // A search reader held after a refusal is not "read now": the empty card must not name it as read.
    const heldOff = await import("./search.server.ts").then((m) => m.eventReadersNow(sql, { now })).then((l) => new Set(l.filter((x) => !x.on).map((x) => x.listId))).catch(() => new Set<string>());
    src.readersOn = src.readersOn.filter((id) => !heldOff.has(id));
    const summary: MediaSummary = { at: new Date(now).toISOString(), events: events.length, done, covered: reads.filter((r) => r.read.state === "coverage").length, older: reads.filter((r) => r.read.state === "older").length, notNews: reads.filter((r) => r.read.state === "not-news").length, articles: articles.length, bySubject, tiers, versions: VERSIONS, backgroundOnly: reads.filter((r) => r.read.state !== "coverage" && hasBackground(r.read)).length, hidden: articles.filter((a) => a.hidden).length, sourcesOn: src.on.map((x) => x.id), readersOn: src.readersOn, uncoveredTop: done === events.length ? (() => { const state = new Map(reads.map((r) => [`${r.venue}|${r.eventId}`, r.read.state])); return events.filter((e) => state.get(`${e.venue}|${e.eventId}`) === "none").slice(0, 50).map((e) => ({ venue: e.venue, eventId: e.eventId, title: e.title.slice(0, 160), subject: e.subject })); })() : undefined };
    const dollars = new Map(cards.map((c) => [`${c.venue}|${c.eventId}`, c.dollarsDay]));
    if (done === events.length) summary.coverage = coverageOf(reads, dollars);
    const { searchQueryFor } = await import("./search.server.ts");
    const queue = done === events.length ? searchQueue(events, reads, (e) => searchQueryFor(e)) : null;
    if (queue) {
      await kvSet(sql, QUEUE_KEY, { at: new Date(now).toISOString(), events: queue });
      summary.queue = { n: queue.length, at: new Date(now).toISOString() };
    }
    await kvSet(sql, SUMMARY_KEY, summary);
    if (deps.out) {
      const byKey = new Map(reads.map((r) => [`${r.venue}|${r.eventId}`, r.read.state]));
      deps.out.uncovered = events.filter((e) => byKey.get(`${e.venue}|${e.eventId}`) === "none");
    }
    const marks = await writeMarks(sql, reads, cards, now).catch((e) => `marks failed: ${e instanceof Error ? e.message : "unknown"}`);
    const sample = await writeSample(sql, reads, now).catch((e) => `sample failed: ${e instanceof Error ? e.message : "unknown"}`);
    return `bet media: ${summary.covered} of ${done} events with coverage, ${summary.backgroundOnly} more with background only (${articles.length} headlines${done < events.length ? `; ${events.length - done} left for the next run` : ""}); ${marks}; ${sample}`;
  } catch (e) {
    return `bet media failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** A stable pseudo-random order for a day's sample: FNV-1a of the day and the key. */
function sampleRank(day: string, key: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${day}|${key}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
export const SAMPLE_RULE = Object.freeze({ media: 30, background: 10, outside: 20 });

/**
 * The nightly review sample (part D): once a UTC day, at the first run at or after 12:00, up to 30 shown (event,
 * headline) pairs, 10 background pairs and 20 shown outside pairs are written to bet_media_log, picked by a hash of
 * the day so the choice does not favour any subject. Rows are never rewritten; a person labels them later, and that is
 * the matchers' out-of-sample record.
 */
export async function writeSample(sql: Sql, reads: readonly ReadRow[], now: number): Promise<string> {
  const d = new Date(now);
  if (d.getUTCHours() < 12) return "sample waits for 12:00 UTC";
  const day = d.toISOString().slice(0, 10);
  const [{ n }] = (await sql.query(`select count(*)::int as n from bet_media_log where day = $1::date`, [day])) as Array<{ n: number }>;
  if (n > 0) return "sample written today";
  type Row = { kind: string; venue: string; event_id: string; item: string; subject: string; family: string; payload: unknown };
  const media: Row[] = [];
  const background: Row[] = [];
  for (const r of reads) {
    if (r.read.state === "coverage") for (const a of r.read.shown) media.push({ kind: "media", venue: r.venue, event_id: r.eventId, item: a.url.slice(0, 400), subject: r.subject, family: r.read.kind, payload: { title: a.title, outlet: a.outlet, at: a.at, tier: a.tier, official: a.official, reason: a.reason } });
    for (const b of r.read.background ?? []) background.push({ kind: "background", venue: r.venue, event_id: r.eventId, item: b.url.slice(0, 400), subject: r.subject, family: r.read.kind, payload: { title: b.title, outlet: b.outlet, at: b.at, entity: b.entity } });
  }
  const outsideRows = (await sql.query(`select venue, event_id, read from bet_outside`).catch(() => [])) as Array<{ venue: string; event_id: string; read: unknown }>;
  const outside: Row[] = [];
  for (const o of outsideRows) {
    const read = asJson<OutsideSummary>(o.read);
    for (const x of read?.rows ?? []) if (x.kind === "crowd") outside.push({ kind: "outside", venue: o.venue, event_id: o.event_id, item: x.url.slice(0, 400), subject: "", family: read?.family ?? "", payload: { source: x.source, relation: x.relation, question: x.question, why: x.why, pairs: x.pairs.slice(0, 4) } });
  }
  const pick = (rows: Row[], k: number) => [...rows].sort((a, b) => sampleRank(day, `${a.venue}|${a.event_id}|${a.item}`) - sampleRank(day, `${b.venue}|${b.event_id}|${b.item}`)).slice(0, k);
  const rows = [...pick(media, SAMPLE_RULE.media), ...pick(background, SAMPLE_RULE.background), ...pick(outside, SAMPLE_RULE.outside)];
  if (!rows.length) return "nothing to sample";
  // The event's own wording is not in the reading: it is read from the stored list so a label can be given later.
  const titles = new Map(((await sql.query(`select distinct on (b.venue, b.event_id) b.venue, b.event_id, b.event from bets b join unnest($1::text[], $2::text[]) as k(venue, event_id) on b.venue = k.venue and b.event_id = k.event_id`, [rows.map((r) => r.venue), rows.map((r) => r.event_id)]).catch(() => [])) as Array<{ venue: string; event_id: string; event: string }>).map((t) => [`${t.venue}|${t.event_id}`, t.event]));
  const inserted = (await sql.query(
    `insert into bet_media_log (day, kind, venue, event_id, item, subject, family, payload, versions)
     select $2::date, x.kind, x.venue, x.event_id, x.item, x.subject, x.family, x.payload, $3
     from jsonb_to_recordset($1::jsonb) as x(kind text, venue text, event_id text, item text, subject text, family text, payload jsonb)
     on conflict do nothing returning item`,
    [JSON.stringify(rows.map((r) => ({ ...r, payload: { event: titles.get(`${r.venue}|${r.event_id}`) ?? null, ...(r.payload as object) } }))), day, VERSIONS],
  )) as unknown[];
  return `${inserted.length} pairs logged for review`;
}

/** Step 3: the day's forward record, once, at the first run at or after 12:00 UTC. Rows are never rewritten. */
export async function writeMarks(sql: Sql, reads: ReadonlyArray<{ venue: string; eventId: string; subject: string; read: MediaRead }>, cards: Awaited<ReturnType<typeof openEvents>>["cards"], now: number): Promise<string> {
  const d = new Date(now);
  if (d.getUTCHours() < 12) return "marks wait for 12:00 UTC";
  const day = d.toISOString().slice(0, 10);
  const card = new Map(cards.map((c) => [`${c.venue}|${c.eventId}`, c]));
  const rows = reads.flatMap((r) => {
    const c = card.get(`${r.venue}|${r.eventId}`);
    // A mark needs a story in 14 days: a 30-day window (betsmedia4) widens the card, not the forward record.
    if (r.read.state !== "coverage" || r.read.n14 < 1 || !c?.lead || c.lead.bid == null || c.lead.ask == null) return [];
    const tone = r.read.tone.find((t) => t.outcomeId === c.lead!.id) ?? null;
    return [{ venue: r.venue, event_id: r.eventId, subject: r.subject, outcome_id: c.lead.id, price: c.lead.price, bid: c.lead.bid, ask: c.lead.ask, fee_rate: c.lead.feeRate, dollars_day: c.dollarsDay, open_interest: c.openInterest, n1: r.read.n1, n7: r.read.n7, n14: r.read.n14, usual: r.read.usual, tone: tone && tone.n >= 3 ? tone.score : null, tone_n: tone?.n ?? 0, tiers: r.read.tiers }];
  });
  if (!rows.length) return "no marks to write";
  const inserted = (await sql.query(
    `insert into bet_media_marks (venue, event_id, day, subject, outcome_id, price, bid, ask, fee_rate, dollars_day, open_interest, n1, n7, n14, usual, tone, tone_n, tiers, versions)
     select x.venue, x.event_id, $2::date, x.subject, x.outcome_id, x.price, x.bid, x.ask, x.fee_rate, x.dollars_day, x.open_interest, x.n1, x.n7, x.n14, x.usual, x.tone, x.tone_n, x.tiers, $3
     from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, subject text, outcome_id text, price double precision, bid double precision, ask double precision, fee_rate double precision, dollars_day double precision, open_interest double precision, n1 integer, n7 integer, n14 integer, usual double precision, tone double precision, tone_n integer, tiers jsonb)
     on conflict (venue, event_id, day) do nothing returning event_id`,
    [JSON.stringify(rows), day, VERSIONS],
  )) as unknown[];
  return `${inserted.length} forward marks for ${day}`;
}

/**
 * The bets run's step. Never throws. Order: the readings and the outside readings from stored rows first (the cards
 * need them), then whatever reading of outside hosts the remaining time allows.
 */
export async function runBetMedia(sql: Sql, deadline = Date.now() + 15_000): Promise<string> {
  const failed = (what: string) => (e: unknown) => `${what} failed: ${e instanceof Error ? e.message : "unknown"}`;
  const left = () => deadline - Date.now();
  const out = { uncovered: [] as EventForMedia[] };
  const media = await matchBetMedia(sql, { deadline: Date.now() + Math.min(8000, Math.max(1000, left() - 4000)), out }).catch(failed("bet media"));
  const outside = left() < 3000 ? "bet outside skipped: out of time" : await import("../bet-outside/outside.server.ts").then((m) => m.runBetOutside(sql, Date.now() + Math.min(6000, left() - 1500))).catch(failed("bet outside"));
  const news = left() < 4000 ? "bet news skipped: out of time" : await collectBetNews(sql).catch(failed("bet news"));
  const more = left() < 4000 ? "" : await import("./search.server.ts").then(async (m) => {
    const licensed = await m.collectAlpacaNews(sql).catch(failed("licensed news"));
    // The queue the last matching turn wrote (betsmedia4): every run asks from it, not only the run that matched.
    const queued = out.uncovered.length ? null : await kvGet<{ at: string; events: QueueEntry[] }>(sql, QUEUE_KEY).catch(() => null);
    const ask: import("./search.server.ts").SearchEvent[] = out.uncovered.length ? out.uncovered : (queued?.events ?? []);
    const search = left() < 3000 || !ask.length ? "event search: nothing to ask this run" : await m.searchEvents(sql, ask.slice(0, 400)).catch(failed("event search"));
    // Every other allowed per-question reader (Bing News, Hacker News, the keyed ones once their key is set).
    const wide = left() < 3500 || !ask.length ? "question search: nothing to ask this run" : await m.searchEventsWide(sql, ask.slice(0, 600), { deadline: Date.now() + Math.min(11_000, left() - 1500) }).catch(failed("question search"));
    return `; ${licensed}; ${search}; ${wide}${queued ? ` (from the queue of ${queued.events.length})` : ""}`;
  }).catch(failed("bet news readers"));
  // The outside view per event, for the boards' sort, filters and header (betsmedia3): from the rows just written.
  const views = left() < 1500 ? "outside views skipped: out of time" : await import("../bet-outside/view.server.ts").then((m) => m.writeOutsideViews(sql)).catch(failed("outside views"));
  // The registered judgements of the outside view (betsmedia3 stage C): once each, on or after their dates.
  const judged = left() < 1000 ? "" : `; ${await import("../bet-outside/view.server.ts").then((m) => m.judgeViewTests(sql)).catch(failed("view tests"))}`;
  return `${media}; ${outside}; ${news}${more}; ${views}${judged}`;
}

// ------------------------------------------------------------------ the page

export type CardReading = { media: MediaRead; market: MarketSentiment; beside: string; /** "What outside sources say", from stored rows (bet-outside). */ outside?: OutsideSummary; /** The outside view of the card's focus outcome and whether it matches the market (bet-outside/outside-view.ts). */ view?: OutsideView; /** The same evidence split by who is speaking: experts beside public and media (bet-outside/voices.ts). */ voices?: Voices };

/** Experts beside public and media for one card, about the outside view's focus outcome. Pure. */
export function voicesFor(c: Parameters<typeof viewFor>[0], media: MediaRead | null | undefined, view: OutsideView | undefined, now: number): Voices | undefined {
  if (!view) return undefined;
  const focus = c.outcomes.find((o) => o.id === view.outcomeId);
  if (!focus) return undefined;
  const e = { title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })) };
  const p = profileOf(e);
  const listed = media && media.state === "coverage" ? [...media.shown, ...media.more].filter((a) => a.label !== "older background") : [];
  const stories = listed.map((a) => {
    const kept = a.stance?.find((x) => x.o === focus.id);
    const st = kept ? { stance: kept.s, cue: kept.cue, why: kept.why } : stanceOf(e, { id: focus.id, label: focus.label }, a.title, p);
    return { title: a.title, outlet: a.outlet, url: a.url, at: a.at, tier: a.tier, official: a.official, opinion: a.label === "opinion", stance: st.stance, cue: st.cue, why: st.why };
  });
  return voicesOf(c.venue, { id: focus.id, label: focus.label, price: focus.price, bid: focus.bid, ask: focus.ask }, view, stories, view.media, now, sentimentPort);
}

/**
 * The outside view for one card from its two stored readings: the focus outcome (the first of the card's outcomes an
 * outside source prices, else its leading one), the stance balance toward that outcome, and the comparison with the
 * market. Pure.
 */
export function viewFor(c: { venue: string; title: string; subject: string; closesAt: string | null; outcomes: ReadonlyArray<{ id: string; label: string; price: number | null; bid: number | null; ask: number | null }> }, media: MediaRead | null | undefined, outside: OutsideSummary | null | undefined, now: number): OutsideView | undefined {
  const focus = focusOf(c.outcomes, outside);
  if (!focus) return undefined;
  let balance: StanceBalance | null = null;
  if (media && media.state === "coverage") {
    balance = media.stance?.find((x) => x.outcomeId === focus.id)?.balance ?? (c.outcomes.length <= 1 ? media.stance?.find((x) => x.outcomeId == null)?.balance : undefined) ?? stanceFromListed({ title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })) }, { id: focus.id, label: focus.label }, media, now);
  }
  return outsideView(c.venue, { id: focus.id, label: focus.label, price: focus.price, bid: focus.bid, ask: focus.ask }, outside, balance, now);
}
export type CardForReading = { key: string; venue: string; eventId: string; title: string; subject: string; closesAt: string | null; dollarsDay: number; openInterest: number | null; outcomes: ReadonlyArray<SentimentOutcome> };

/** Both indicators for the cards on screen, from stored rows only. A card with no stored reading gets the empty state its profile gives. */
export async function cardReadings(sql: Sql, cards: readonly CardForReading[], paths: Record<string, ReadonlyArray<readonly [number, number]>>, sizes: ReadonlyMap<string, { bidSize: number | null; askSize: number | null }>, now = Date.now()): Promise<{ readings: Record<string, CardReading>; summary: MediaSummary | null }> {
  const readings: Record<string, CardReading> = {};
  if (!cards.length) return { readings, summary: null };
  const venues = cards.map((c) => c.venue);
  const eventIds = cards.map((c) => c.eventId);
  const today = new Date(now).toISOString().slice(0, 10);
  // The event's own usual day of trading: its earlier daily records, up to 14 (betsmedia3, "volume vs usual").
  const usualRows = (await sql.query(`select m.venue, m.event_id, avg(m.dollars_day) as mean, count(*)::int as days from bet_media_marks m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id where m.day < $3::date and m.day >= $3::date - 14 and m.dollars_day is not null group by m.venue, m.event_id`, [venues, eventIds, today]).catch(() => [])) as Array<{ venue: string; event_id: string; mean: unknown; days: unknown }>;
  const usualOf = new Map(usualRows.map((r) => [`${r.venue}|${r.event_id}`, { dollarsDay: Number(r.mean), days: Number(r.days) }]));
  const [stored, before, week, summary] = await Promise.all([
    sql.query(`select m.venue, m.event_id, m.read from bet_media m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id`, [venues, eventIds]).catch(() => []) as Promise<Array<{ venue: string; event_id: string; read: unknown }>>,
    sql.query(`select distinct on (m.venue, m.event_id) m.venue, m.event_id, m.day::text as day, m.dollars_day, m.open_interest from bet_media_marks m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id where m.day < $3::date order by m.venue, m.event_id, m.day desc`, [venues, eventIds, new Date(now).toISOString().slice(0, 10)]).catch(() => []) as Promise<Array<{ venue: string; event_id: string; day: string; dollars_day: unknown; open_interest: unknown }>>,
    (() => {
      const ids = cards.flatMap((c) => c.outcomes.slice(0, 3).map((o) => [c.venue, o.id] as const));
      return sql.query(`select distinct on (m.venue, m.id) m.venue, m.id, m.price from bet_marks m join unnest($1::text[], $2::text[]) as k(venue, id) on m.venue = k.venue and m.id = k.id where m.day between $3::date - 9 and $3::date - 5 order by m.venue, m.id, abs(m.day - ($3::date - 7))`, [ids.map((x) => x[0]), ids.map((x) => x[1]), new Date(now).toISOString().slice(0, 10)]).catch(() => []) as Promise<Array<{ venue: string; id: string; price: unknown }>>;
    })(),
    kvGet<MediaSummary>(sql, SUMMARY_KEY).catch(() => null),
  ]);
  const readOf = new Map(stored.map((r) => [`${r.venue}|${r.event_id}`, asJson<MediaRead>(r.read)]));
  const outsideOf = await import("../bet-outside/outside.server.ts")
    .then((m) => m.outsideForEvents(sql, cards.map((c) => ({ venue: c.venue, eventId: c.eventId, title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })) })), now))
    .catch(() => ({}) as Record<string, OutsideSummary>);
  const asksOf = await searchAsksFor(sql, cards.filter((c) => readOf.get(`${c.venue}|${c.eventId}`)?.state !== "coverage").map((c) => ({ venue: c.venue, eventId: c.eventId })), now);
  // The coverage mood of each card (sentiment4): one read of bet_media; a page view never computes one.
  const [moodOf, { cardMood }] = await Promise.all([import("../sentiment4/bets.server.ts").then((m) => m.moodsFor(sql, cards.map((c) => ({ venue: c.venue, eventId: c.eventId })))).catch(() => ({}) as Record<string, never>), import("../sentiment4/card.ts")]);
  const [marksOf, { moodMoves }] = await Promise.all([moodMarksFor(sql, cards.map((c) => ({ venue: c.venue, eventId: c.eventId })), now), import("../media5/bet-moves.ts")]);
  const beforeOf = new Map(before.map((r) => [`${r.venue}|${r.event_id}`, r]));
  const weekOf = new Map(week.map((r) => [`${r.venue}|${r.id}`, Number(r.price)]));
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  for (const c of cards) {
    const kept = readOf.get(`${c.venue}|${c.eventId}`);
    const event = { title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })) };
    const base = kept && kept.v === 1 ? kept : readMedia(event, [], now);
    // An empty reading says what was searched and which sources would cover it (the stored one has no need to).
    const media = base.state === "coverage" ? base : { ...base, searched: { ...searchedFor(event, summary), asks: (asksOf[`${c.venue}|${c.eventId}`] ?? []).slice(0, 6) } };
    const weekAgo: Record<string, number> = {};
    for (const o of c.outcomes.slice(0, 3)) {
      const p = weekOf.get(`${c.venue}|${o.id}`);
      if (p != null && Number.isFinite(p)) weekAgo[o.id] = p;
    }
    const b = beforeOf.get(`${c.venue}|${c.eventId}`);
    const market = marketSentiment({ venue: c.venue, outcomes: c.outcomes.map((o) => ({ ...o, ...(sizes.get(`${c.venue}|${o.id}`) ?? {}) })), dollarsDay: c.dollarsDay, openInterest: c.openInterest, paths, weekAgo, before: b ? { day: b.day, dollarsDay: num(b.dollars_day), openInterest: num(b.open_interest) } : null, usual: usualOf.get(`${c.venue}|${c.eventId}`) ?? null, now }, media);
    const outside = outsideOf[`${c.venue}|${c.eventId}`];
    const view = viewFor(c, media, outside, now);
    const mood0 = media.state === "coverage" ? cardMood(moodOf[`${c.venue}|${c.eventId}`], [...media.shown, ...media.more], newsId, view?.outcomeId) : null;
    // media5: the mood's change since the UTC day before and seven days before, from its own forward marks.
    const mood = mood0 ? { ...mood0, moves: moodMoves(mood0.score ?? null, mood0.outcomeId, marksOf.get(`${c.venue}|${c.eventId}`) ?? [], now) } : null;
    readings[c.key] = { media: { ...media, mood }, market, beside: juxtapose(media, market), outside, view, voices: voicesFor(c, media, view, now) };
  }
  return { readings, summary };
}

/**
 * The stored media readings of the given events, by "venue|eventId": for a compact chip on a bet row elsewhere (the
 * picks page). An event with no stored reading is absent, which a chip reads as "no media". Reads only.
 */
export async function storedReads(sql: Sql, events: ReadonlyArray<{ venue: string; eventId: string }>): Promise<Record<string, MediaRead>> {
  const out: Record<string, MediaRead> = {};
  if (!events.length) return out;
  const rows = (await sql.query(`select m.venue, m.event_id, m.read from bet_media m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id`, [events.map((e) => e.venue), events.map((e) => e.eventId)]).catch(() => [])) as Array<{ venue: string; event_id: string; read: unknown }>;
  for (const r of rows) {
    const read = asJson<MediaRead>(r.read);
    if (read && read.v === 1) out[`${r.venue}|${r.event_id}`] = read;
  }
  return out;
}

/**
 * What the health page says about the media step (part D): coverage by subject, the labelled check behind what is
 * shown, each source's last good read, and any source gone QUIET (no good read in three of its intervals, or two days).
 */
export async function mediaHealth(sql: Sql, now = Date.now()): Promise<{ summary: MediaSummary | null; check: typeof LABELLED_CHECK; sources: Array<{ id: string; outlet: string; state: string; lastOk: string | null; note: string | null; quiet: boolean }>; refusals: string[]; logged: { days: number; pairs: number; last: string | null } }> {
  const [summary, state, refusals, log] = await Promise.all([
    kvGet<MediaSummary>(sql, SUMMARY_KEY).catch(() => null),
    kvGet<State>(sql, STATE_KEY).catch(() => null),
    kvGet<Refusals>(sql, REFUSALS_KEY).catch(() => null),
    sql.query(`select count(distinct day)::int as days, count(*)::int as pairs, max(day)::text as last from bet_media_log`).catch(() => []) as Promise<Array<{ days: number; pairs: number; last: string | null }>>,
  ]);
  const on = new Set(sourcesNow().on.map((x) => x.id));
  const sources = BET_NEWS_SOURCES.map((x) => {
    const st = state?.[x.id];
    const ok = Date.parse(st?.lastOk ?? "");
    const tried = Number.isFinite(Date.parse(st?.lastTry ?? ""));
    const quiet = on.has(x.id) && tried && (!Number.isFinite(ok) || now - ok > Math.max(3 * x.everyMin * 60_000, 48 * 3600_000));
    return { id: x.id, outlet: x.outlet, state: on.has(x.id) ? "on" : x.state === "noncommercial" ? "off (commercial setting)" : "off", lastOk: st?.lastOk ?? null, note: st?.note ?? null, quiet };
  });
  return { summary, check: LABELLED_CHECK, sources, refusals: Object.keys(refusals ?? {}), logged: log[0] ?? { days: 0, pairs: 0, last: null } };
}

/**
 * media5: each event's forward mood marks of the UTC day before and seven days before (bet_mood_marks, written once a
 * day by sentiment4 and never edited), by "venue|eventId". Reads only; an unreachable table reads as no marks.
 */
export async function moodMarksFor(sql: Sql, events: ReadonlyArray<{ venue: string; eventId: string }>, now: number): Promise<Map<string, Array<{ day: string; outcomeId: string | null; score: number | null }>>> {
  const out = new Map<string, Array<{ day: string; outcomeId: string | null; score: number | null }>>();
  if (!events.length) return out;
  const days = [1, 7].map((d) => new Date(now - d * 86_400_000).toISOString().slice(0, 10));
  const rows = (await sql
    .query(`select m.venue, m.event_id, m.outcome_id, m.day::text as day, m.mood->>'score' as score from bet_mood_marks m join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = m.venue and k.event_id = m.event_id where m.day = any($3::date[])`, [events.map((e) => e.venue), events.map((e) => e.eventId), days])
    .catch(() => [])) as Array<{ venue: string; event_id: string; outcome_id: string; day: string; score: string | null }>;
  for (const r of rows) {
    const k = `${r.venue}|${r.event_id}`;
    const n = r.score == null || r.score === "" ? null : Number(r.score);
    out.set(k, [...(out.get(k) ?? []), { day: String(r.day).slice(0, 10), outcomeId: r.outcome_id === "" ? null : r.outcome_id, score: n != null && Number.isFinite(n) ? n : null }]);
  }
  return out;
}

/**
 * media5: the question page's coverage mood, the same one its card shows (bet_mood, written by sentiment4's scoring
 * job), with its 24-hour and 7-day change from the forward marks. Reads only; null when no mood is stored.
 */
export async function questionMood(sql: Sql, venue: string, key: string, articles: ReadonlyArray<{ title: string; outlet: string; url: string; at: string }>, now = Date.now()): Promise<import("../sentiment4/card.ts").CardMood | null> {
  const [row] = (await sql.query(`select coalesce(nullif(event_id, ''), id) as event_id from bets where venue = $1 and (id = $2 or event_id = $2) limit 1`, [venue, key]).catch(() => [])) as Array<{ event_id: string }>;
  if (!row?.event_id) return null;
  const k = { venue, eventId: String(row.event_id) };
  const [moods, marks, { cardMood }, { moodMoves }] = await Promise.all([import("../sentiment4/bets.server.ts").then((m) => m.moodsFor(sql, [k])), moodMarksFor(sql, [k], now), import("../sentiment4/card.ts"), import("../media5/bet-moves.ts")]);
  const mood = cardMood(moods[`${venue}|${k.eventId}`], articles, newsId);
  return mood ? { ...mood, moves: moodMoves(mood.score ?? null, mood.outcomeId, marks.get(`${venue}|${k.eventId}`) ?? [], now) } : null;
}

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
// PAGE VIEW (cardReadings): reads bet_media for the cards on screen, the leading outcomes' daily marks of a week ago
// (bet_marks) and the event's last forward record, and works out the market sentiment from those and the price paths
// the page already holds. No outside request.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test can run this file.
import type { Sql } from "../db.ts";
import { parseRss, refusalOf } from "../news-pipeline.ts";
import { MATCH_VERSION, indexWords, profileOf, retrievalWords, type EventIn } from "./relevance.ts";
import { QUALITY_VERSION } from "./quality.ts";
import { TONE_VERSION, readMedia, type Article, type MediaRead } from "./read.ts";
import { juxtapose, marketSentiment, type MarketSentiment, type SentimentOutcome } from "./sentiment.ts";
import { enabledSources, type BetNewsSource } from "./sources.ts";

export const BET_MEDIA_TEST_ID = "2026-12-08-bet-media-forward";
export const STATE_KEY = "bet-news-state";
export const REFUSALS_KEY = "bet-news-refusals";
export const SUMMARY_KEY = "bet-media-summary";
const UA = "PulseDesk/1.0";
const FETCH_MS = 10_000;
const MAX_BYTES = 3_000_000;
const KEEP_DAYS = 90;
const READS_PER_RUN = 3;
const MATCH_EVERY_MS = 30 * 60_000;
export const VERSIONS = `match ${MATCH_VERSION} quality ${QUALITY_VERSION} tone ${TONE_VERSION}`;

type State = Record<string, { lastTry?: string; lastOk?: string; note?: string }>;
type Refusals = Record<string, { status: number | null; at: string; why: string; source: string }>;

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
    const on = deps.sources ?? enabledSources(deps.env ?? (typeof process !== "undefined" ? process.env?.BET_NEWS_ON : undefined));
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
          await kvMerge(sql, REFUSALS_KEY, { [s.host]: { status, at: new Date(now).toISOString(), why: refused, source: s.id } });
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
          .map((x) => ({ id: newsId(x.url), source: s.id, outlet: s.outlet, url: x.url, title: x.title.slice(0, 400), published: x.published && Number.isFinite(Date.parse(x.published)) && Date.parse(x.published) <= now + 3600_000 ? x.published : null }));
        const unique = [...new Map(rows.map((r2) => [r2.id, r2])).values()];
        const inserted = unique.length
          ? ((await sql.query(
              `insert into bet_news (id, source, outlet, url, title, published, fetched)
               select x.id, x.source, x.outlet, x.url, x.title, x.published::timestamptz, $2::timestamptz
               from jsonb_to_recordset($1::jsonb) as x(id text, source text, outlet text, url text, title text, published text)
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
    await sql.query(`delete from bet_news where fetched < now() - interval '${KEEP_DAYS} days'`).catch(() => undefined);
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
  const own = (await sql.query(`select id, source, outlet, url, title, coalesce(published, fetched) as at from bet_news where fetched > $1::timestamptz order by coalesce(published, fetched) desc limit 20000`, [since]).catch(() => [])) as Array<{ id: string; source: string; outlet: string; url: string; title: string; at: string }>;
  for (const r of own) out.push({ id: r.id, title: r.title, outlet: r.outlet, source: r.source, url: r.url, at: new Date(r.at).toISOString() });
  // One row per story: news_items groups syndicated copies in a cluster; the first seen stands for it.
  const kept = (await sql.query(`select distinct on (cluster) id, source, url, title, coalesce(published, fetched) as at from news_items where fetched > $1::timestamptz and lane in ('markets', 'crypto', 'regulator') order by cluster, coalesce(published, fetched) asc limit 40000`, [since]).catch(() => [])) as Array<{ id: string; source: string; url: string; title: string; at: string }>;
  for (const r of kept) out.push({ id: r.id, title: r.title, outlet: STORE_OUTLET[r.source] ?? r.source, source: r.source, url: r.url, at: new Date(r.at).toISOString() });
  return out;
}

export type EventForMedia = EventIn & { venue: string; eventId: string; lead: Array<{ id: string; label: string }> };

/** Every event's reading from the stored headlines, using an index of headline words for retrieval. Pure but for time. */
export function readAll(events: readonly EventForMedia[], articles: readonly Article[], now: number, deadline = Infinity): { reads: Array<{ venue: string; eventId: string; subject: string; read: MediaRead }>; done: number } {
  const index = new Map<string, number[]>();
  articles.forEach((a, i) => {
    for (const w of indexWords(a.title)) {
      const list = index.get(w);
      if (list) list.push(i);
      else index.set(w, [i]);
    }
  });
  const reads: Array<{ venue: string; eventId: string; subject: string; read: MediaRead }> = [];
  let done = 0;
  for (const e of events) {
    if (Date.now() > deadline) break;
    done++;
    const p = profileOf(e);
    if (p.none) {
      reads.push({ venue: e.venue, eventId: e.eventId, subject: e.subject, read: readMedia(e, [], now, e.lead, p) });
      continue;
    }
    const ids = new Set<number>();
    for (const w of retrievalWords(p)) for (const i of index.get(w) ?? []) ids.add(i);
    const cand = [...ids].sort((a, b) => a - b).map((i) => articles[i]);
    reads.push({ venue: e.venue, eventId: e.eventId, subject: e.subject, read: readMedia(e, cand, now, e.lead, p) });
  }
  return { reads, done };
}

export type MediaSummary = { at: string; events: number; done: number; covered: number; older: number; notNews: number; articles: number; bySubject: Record<string, { events: number; covered: number }>; tiers: { official: number; tier1: number; tier2: number; tier3: number }; versions: string };

/** The open events as the cards group them, most traded first, with their leading outcomes. */
export async function openEvents(sql: Sql, now: number): Promise<{ events: EventForMedia[]; cards: Array<{ venue: string; eventId: string; subject: string; dollarsDay: number; openInterest: number | null; lead: { id: string; price: number | null; bid: number | null; ask: number | null; feeRate: number | null } | null }> }> {
  const [{ storedBoard }, { buildCards }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-value.ts")]);
  const s = await storedBoard(sql, now);
  const rows = s.rows as Parameters<typeof buildCards>[0];
  const fee = new Map(rows.map((r) => [`${r.venue}|${r.id}`, r.feeRate]));
  const events: EventForMedia[] = [];
  const cards: Awaited<ReturnType<typeof openEvents>>["cards"] = [];
  for (const venue of ["kalshi", "polymarket"] as const) {
    for (const c of buildCards(rows, { venue, matched: s.matched, cells: [], rules: [], locks: [], now })) {
      const lead = c.outcomes.slice(0, 3).map((o) => ({ id: o.id, label: o.label }));
      events.push({ venue: c.venue, eventId: c.eventId, title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })), lead });
      const o = c.outcomes[0];
      cards.push({ venue: c.venue, eventId: c.eventId, subject: c.subject, dollarsDay: c.dollarsDay, openInterest: c.openInterest, lead: o ? { id: o.id, price: o.price, bid: o.bid, ask: o.ask, feeRate: fee.get(`${c.venue}|${o.id}`) ?? null } : null });
    }
  }
  return { events, cards };
}

/** Step 2 and 3. Never throws. */
export async function matchBetMedia(sql: Sql, deps: { now?: number; deadline?: number; force?: boolean; open?: typeof openEvents } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    // One caller in thirty minutes does the matching; a forced run takes the turn too.
    const turn = (await sql.query(`insert into kv (key, value, at) values ('bet-media-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where $1::boolean or kv.at < now() - interval '${Math.round(MATCH_EVERY_MS / 60_000)} minutes' returning key`, [deps.force === true])) as unknown[];
    if (!turn.length) return "bet media: matched recently";
    const [{ events, cards }, articles] = await Promise.all([(deps.open ?? openEvents)(sql, now), storedArticles(sql, now)]);
    const { reads, done } = readAll(events, articles, now, deps.deadline ?? Date.now() + 12_000);
    const keep = reads.filter((r) => r.read.state === "coverage" || r.read.state === "older");
    const payload = keep.map((r) => ({ venue: r.venue, event_id: r.eventId, read: r.read }));
    for (let i = 0; i < payload.length; i += 300) {
      await sql.query(
        `insert into bet_media (venue, event_id, at, read)
         select x.venue, x.event_id, $2::timestamptz, x.read from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, read jsonb)
         on conflict (venue, event_id) do update set at = excluded.at, read = excluded.read`,
        [JSON.stringify(payload.slice(i, i + 300)), new Date(now).toISOString()],
      );
    }
    // A reading not rewritten on a complete pass is stale: its event closed or its stories aged out.
    if (done === events.length) await sql.query(`delete from bet_media where at < $1::timestamptz`, [new Date(now).toISOString()]);
    const bySubject: MediaSummary["bySubject"] = {};
    const tiers = { official: 0, tier1: 0, tier2: 0, tier3: 0 };
    for (const r of reads) {
      const s = (bySubject[r.subject] ??= { events: 0, covered: 0 });
      s.events++;
      if (r.read.state === "coverage") {
        s.covered++;
        for (const a of r.read.shown) tiers[a.official ? "official" : a.tier === 1 ? "tier1" : a.tier === 2 ? "tier2" : "tier3"]++;
      }
    }
    const summary: MediaSummary = { at: new Date(now).toISOString(), events: events.length, done, covered: reads.filter((r) => r.read.state === "coverage").length, older: reads.filter((r) => r.read.state === "older").length, notNews: reads.filter((r) => r.read.state === "not-news").length, articles: articles.length, bySubject, tiers, versions: VERSIONS };
    await kvSet(sql, SUMMARY_KEY, summary);
    const marks = await writeMarks(sql, reads, cards, now).catch((e) => `marks failed: ${e instanceof Error ? e.message : "unknown"}`);
    return `bet media: ${summary.covered} of ${done} events with coverage (${articles.length} headlines${done < events.length ? `; ${events.length - done} left for the next run` : ""}); ${marks}`;
  } catch (e) {
    return `bet media failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** Step 3: the day's forward record, once, at the first run at or after 12:00 UTC. Rows are never rewritten. */
export async function writeMarks(sql: Sql, reads: ReadonlyArray<{ venue: string; eventId: string; subject: string; read: MediaRead }>, cards: Awaited<ReturnType<typeof openEvents>>["cards"], now: number): Promise<string> {
  const d = new Date(now);
  if (d.getUTCHours() < 12) return "marks wait for 12:00 UTC";
  const day = d.toISOString().slice(0, 10);
  const card = new Map(cards.map((c) => [`${c.venue}|${c.eventId}`, c]));
  const rows = reads.flatMap((r) => {
    const c = card.get(`${r.venue}|${r.eventId}`);
    if (r.read.state !== "coverage" || !c?.lead || c.lead.bid == null || c.lead.ask == null) return [];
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

/** The bets run's step: feeds, then readings and the day's marks. Never throws. */
export async function runBetMedia(sql: Sql, deadline = Date.now() + 15_000): Promise<string> {
  const news = await collectBetNews(sql).catch((e) => `bet news failed: ${e instanceof Error ? e.message : "unknown"}`);
  const media = await matchBetMedia(sql, { deadline }).catch((e) => `bet media failed: ${e instanceof Error ? e.message : "unknown"}`);
  return `${news}; ${media}`;
}

// ------------------------------------------------------------------ the page

export type CardReading = { media: MediaRead; market: MarketSentiment; beside: string };
export type CardForReading = { key: string; venue: string; eventId: string; title: string; subject: string; closesAt: string | null; dollarsDay: number; openInterest: number | null; outcomes: ReadonlyArray<SentimentOutcome> };

/** Both indicators for the cards on screen, from stored rows only. A card with no stored reading gets the empty state its profile gives. */
export async function cardReadings(sql: Sql, cards: readonly CardForReading[], paths: Record<string, ReadonlyArray<readonly [number, number]>>, sizes: ReadonlyMap<string, { bidSize: number | null; askSize: number | null }>, now = Date.now()): Promise<{ readings: Record<string, CardReading>; summary: MediaSummary | null }> {
  const readings: Record<string, CardReading> = {};
  if (!cards.length) return { readings, summary: null };
  const venues = cards.map((c) => c.venue);
  const eventIds = cards.map((c) => c.eventId);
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
  const beforeOf = new Map(before.map((r) => [`${r.venue}|${r.event_id}`, r]));
  const weekOf = new Map(week.map((r) => [`${r.venue}|${r.id}`, Number(r.price)]));
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  for (const c of cards) {
    const kept = readOf.get(`${c.venue}|${c.eventId}`);
    const media = kept && kept.v === 1 ? kept : readMedia({ title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label })) }, [], now);
    const weekAgo: Record<string, number> = {};
    for (const o of c.outcomes.slice(0, 3)) {
      const p = weekOf.get(`${c.venue}|${o.id}`);
      if (p != null && Number.isFinite(p)) weekAgo[o.id] = p;
    }
    const b = beforeOf.get(`${c.venue}|${c.eventId}`);
    const market = marketSentiment({ venue: c.venue, outcomes: c.outcomes.map((o) => ({ ...o, ...(sizes.get(`${c.venue}|${o.id}`) ?? {}) })), dollarsDay: c.dollarsDay, openInterest: c.openInterest, paths, weekAgo, before: b ? { day: b.day, dollarsDay: num(b.dollars_day), openInterest: num(b.open_interest) } : null, now }, media);
    readings[c.key] = { media, market, beside: juxtapose(media, market) };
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

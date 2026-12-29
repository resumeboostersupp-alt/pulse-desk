// Two keyed readers that widen what the event cards can match (betsmedia2, 2026-12-09). Both write bet_news; neither
// is asked on a page view; both do nothing without their key.
//
// 1. GNEWS, ONE SEARCH PER EVENT (searchEvents). Behind the non-commercial switch (site-terms.ts): the free plan is
//    "for personal, academic, evaluation, and other non-commercial projects", 100 requests a day, articles 12 hours
//    late. The step searches for the most traded events that have NO on-question story: one query built from the
//    event's main name and its kind of question, at most TWO searches a run and SIXTY a UTC day, counted in the
//    database (bet_news_asks) because the server's instances share no memory; an event, and any other event with the
//    same query, is not searched again for three days. A 401, 403 or 429 stops the reader until the next UTC day (GNews
//    answers 403 when the day's allowance is spent). What comes back is stored as headline, outlet, time and link and
//    then passes the SAME relevance and quality rules as every other headline: a search result is not shown because it
//    was searched for. The key travels in a header and is never logged, stored or returned.
//
// 2. ALPACA NEWS, RESEARCH ONLY (collectAlpacaNews). The owner's market-data keys also read Alpaca's news feed
//    (sourced from Benzinga). Its terms for showing that news to the public could not be read from the builder's
//    machine, so every row is stored with lane 'research': matched and counted, never listed. One request every 20
//    minutes, the newest 50 items; a 401, 403 or 429 pauses it for six hours.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test can run this file.
import type { Sql } from "../db.ts";
import { ensureEnvAliases } from "../outside/env-alias.ts";
import { takeGnews, type QuotaTake } from "../outside/gnews-quota.ts";
import { waitFor } from "../ingest/stored-pauses.ts";
import { SITE_NONCOMMERCIAL } from "../site-terms.ts";
import { bare, norm, profileOf, type EventIn, type Profile } from "./relevance.ts";

export const GNEWS_EVENT_RULE = Object.freeze({ perRun: 2, perDay: 60, againDays: 3, max: 10, days: 14 });
export const SEARCH_HOLD_KEY = "bet-news-search-hold";
const GNEWS_ENDPOINT = "https://gnews.io/api/v4/search";
const ALPACA_NEWS = "https://data.alpaca.markets/v1beta1/news?limit=50&sort=desc&include_content=false";
const ALPACA_EVERY_MS = 20 * 60_000;
const UA = "PulseDesk/1.0";

const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};
type Hold = Record<string, { until: string; status: number | null; lastTry?: string; lastOk?: string; note?: string; /** Rate limits in a row. */ n?: number }>;
async function holds(sql: Sql): Promise<Hold> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [SEARCH_HOLD_KEY])) as Array<{ value: unknown }>;
  return (row ? asJson<Hold>(row.value) : null) ?? {};
}
async function setHold(sql: Sql, patch: Hold): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`, [SEARCH_HOLD_KEY, JSON.stringify(patch)]);
}

/** FNV-1a of the link's host and path (the same id media.server.ts gives a feed item). */
function newsId(url: string): string {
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

// ------------------------------------------------------------------ the query

/** Words a search should also hold, by kind of question: the matcher still decides what is shown. */
const KIND_WORDS: Record<string, string[]> = {
  "presidential-nomination": ["2028", "presidential", "president", "campaign"],
  "presidential-election": ["2028", "presidential", "election"],
  "state-primary": ["primary", "2028"],
  "running-mate": ["running mate", "vice president"],
  "office-race": ["race", "election", "primary", "campaign"],
  departure: ["resign", "fired", "ousted", "step down", "replaced"],
  appointment: ["named", "appointed", "pick", "nominee", "hire"],
  "company-results": ["earnings", "results", "revenue", "quarter"],
  "stock-price": ["stock", "shares"],
  "box-office": ["box office", "opening weekend"],
};

/**
 * The search for one event, or null when a search could not help: no name to search for (a threshold on a figure, a
 * count of posts, tomorrow's temperature), or a coin price (the crypto feeds already cover those).
 */
export function searchQueryFor(e: EventIn, p: Profile = profileOf(e)): string | null {
  if (p.none || p.kind === "weather" || p.kind === "asset-price") return null;
  const quote = (s: string) => `"${s.replace(/["()]/g, " ").replace(/\s+/g, " ").trim()}"`;
  const title = p.entities.filter((x) => x.from === "title" && x.kind !== "party" && x.kind !== "asset");
  if (p.kind === "game") return title.length >= 2 ? `${quote(title[0].alts[title[0].alts.length > 1 ? 1 : 0])} AND ${quote(title[1].alts[title[1].alts.length > 1 ? 1 : 0])}` : null;
  if (p.kind === "rate-decision") return title[0] ? `${quote(title[0].alts.find((a) => a.includes(" ")) ?? title[0].alts[0])} AND (rate OR rates OR decision)` : null;
  if (p.kind === "award") return title[0] ? quote(norm(title[0].name).replace(/^the /, "")) : null;
  // Version 4 kinds (betsmedia4): the countries and the conflict word; else the question's own words, cleaned.
  if (p.kind === "conflict") return `${title.slice(0, 2).map((x) => quote(x.name)).join(" AND ")} AND (${(p.askLabel.split(" ").pop() ?? "").replace(/[^a-z]/gi, "") || "war"})`;
  if (p.kind === "season" || p.kind === "topic" || p.kind === "macro-data") {
    const words = bare(e.title).replace(/^will\s+/i, "").replace(/\bby\b\s*(\.\.\.|_+)?\s*\??$/i, "").replace(/_+|\?|\.\.\./g, " ").replace(/\b(19|20)\d\d(-\d\d)?\b/g, " ").replace(/^(pro (football|basketball|hockey|baseball)|college (football|basketball)(?: \(m\))?)\s*:\s*/i, "").replace(/\s+/g, " ").trim();
    return words.length >= 6 ? quote(words.slice(0, 80)) : null;
  }
  const people = p.entities.filter((x) => x.kind === "person");
  // The name the question is about: a person or body in the title, else its leading named outcome.
  const main = title.find((x) => x.kind === "person") ?? title[0] ?? people[0];
  if (!main) return null;
  const name = norm(main.name).replace(/^the /, "");
  if (name.length < 4) return null;
  const second = title.find((x) => x !== main && norm(x.name).length >= 4);
  const words = KIND_WORDS[p.kind] ?? (p.kind === "generic" ? p.askLabel.split(", ").filter((w) => w.length >= 4).slice(0, 3) : []);
  const tail = second ? ` AND ${quote(norm(second.name))}` : words.length ? ` AND (${words.map((w) => (w.includes(" ") ? quote(w) : w)).join(" OR ")})` : "";
  const q = `${quote(name)}${tail}`;
  return q.length <= 200 ? q : quote(name);
}

export type SearchItem = { id: string; source: string; outlet: string; url: string; title: string; published: string | null };

/** The documented GNews answer, as rows for bet_news. A link that holds the key (it never should) is dropped. */
export function parseGnewsEvent(body: unknown, key: string, now: number): SearchItem[] {
  const b = body as { articles?: unknown } | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.articles)) return [];
  const out: SearchItem[] = [];
  for (const a of b.articles as Array<Record<string, unknown>>) {
    if (!a || typeof a !== "object") continue;
    const title = typeof a.title === "string" ? a.title.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const url = typeof a.url === "string" && /^https?:\/\//.test(a.url) ? a.url : "";
    if (!title || !url || (key && url.includes(key))) continue;
    const t = typeof a.publishedAt === "string" ? Date.parse(a.publishedAt) : NaN;
    const src = a.source as { name?: unknown } | undefined;
    const outlet = typeof src?.name === "string" && src.name.trim() ? src.name.trim().slice(0, 80) : "Unknown outlet";
    out.push({ id: newsId(url), source: "gnews", outlet, url, title, published: Number.isFinite(t) && t <= now + 3600_000 ? new Date(t).toISOString() : null });
  }
  return [...new Map(out.map((x) => [x.id, x])).values()];
}

async function storeItems(sql: Sql, items: SearchItem[], lane: string, now: number): Promise<number> {
  if (!items.length) return 0;
  const rows = (await sql.query(
    `insert into bet_news (id, source, outlet, url, title, published, fetched, lane)
     select x.id, x.source, x.outlet, x.url, x.title, x.published::timestamptz, $2::timestamptz, $3
     from jsonb_to_recordset($1::jsonb) as x(id text, source text, outlet text, url text, title text, published text)
     on conflict (id) do nothing returning id`,
    [JSON.stringify(items), new Date(now).toISOString(), lane],
  )) as unknown[];
  return rows.length;
}

export type SearchEvent = EventIn & { venue: string; eventId: string };
export type SearchDeps = { fetch?: typeof fetch; now?: number; env?: Record<string, string | undefined>; noncommercial?: boolean; /** The shared GNews count (gnews-quota.ts); default the database quota "gnews". */ quota?: QuotaTake };

/**
 * Step: search GNews for up to two of the given events (already ordered: most traded first, none with an on-question
 * story). Never throws; one note.
 */
export async function searchEvents(sql: Sql, events: readonly SearchEvent[], deps: SearchDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    if (!(deps.noncommercial ?? SITE_NONCOMMERCIAL)) return "event search off: the site is set as commercial";
    if (!deps.env) ensureEnvAliases();
    const key = ((deps.env ?? process.env).GNEWS_API_KEY ?? "").trim();
    if (!key || !/^[A-Za-z0-9_.-]{8,200}$/.test(key)) return "event search waits for its key (GNEWS_API_KEY)";
    const day = new Date(now).toISOString().slice(0, 10);
    const hold = (await holds(sql)).gnews;
    if (hold && Date.parse(hold.until) > now) return `event search paused until ${hold.until.slice(0, 16)}Z (answered ${hold.status ?? "nothing"})`;
    const [{ n }] = (await sql.query(`select count(*)::int as n from bet_news_asks where source = 'gnews' and day = $1::date`, [day])) as Array<{ n: number }>;
    if (n >= GNEWS_EVENT_RULE.perDay) return `event search: the day's ${GNEWS_EVENT_RULE.perDay} searches are used`;
    const since = new Date(now - GNEWS_EVENT_RULE.againDays * 86400_000).toISOString().slice(0, 10);
    const recent = (await sql.query(`select venue, event_id, query from bet_news_asks where source = 'gnews' and day > $1::date`, [since])) as Array<{ venue: string; event_id: string; query: string }>;
    const askedEvents = new Set(recent.map((r) => `${r.venue}|${r.event_id}`));
    const askedQueries = new Set(recent.map((r) => r.query));
    const f = deps.fetch ?? fetch;
    let asked = 0;
    let added = 0;
    const notes: string[] = [];
    for (const e of events) {
      if (asked >= GNEWS_EVENT_RULE.perRun || n + asked >= GNEWS_EVENT_RULE.perDay) break;
      if (askedEvents.has(`${e.venue}|${e.eventId}`)) continue;
      const q = searchQueryFor(e);
      if (!q || askedQueries.has(q)) continue;
      // The site-wide GNews count, shared with the headline helper (gnews-quota.ts), before this step's own row.
      if (!(await (deps.quota ?? ((t: number) => takeGnews(t, sql)))(now))) {
        notes.push("the site-wide GNews count for today is used");
        break;
      }
      // The row is written BEFORE the request: two instances cannot both spend the same search, and a search that
      // dies still counts against the day.
      const claimed = (await sql.query(`insert into bet_news_asks (source, day, venue, event_id, query) values ('gnews', $1::date, $2, $3, $4) on conflict do nothing returning event_id`, [day, e.venue, e.eventId, q])) as unknown[];
      if (!claimed.length) continue;
      askedQueries.add(q);
      asked++;
      const from = new Date(now - GNEWS_EVENT_RULE.days * 86400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
      const params = new URLSearchParams({ q, lang: "en", max: String(GNEWS_EVENT_RULE.max), sortby: "publishedAt", from });
      let status: number | null = null;
      let items: SearchItem[] = [];
      try {
        const res = await f(`${GNEWS_ENDPOINT}?${params.toString()}`, { headers: { Accept: "application/json", "User-Agent": UA, "X-Api-Key": key }, redirect: "manual", signal: AbortSignal.timeout(8000) });
        status = res.status;
        if (res.status === 200) items = parseGnewsEvent(await res.json().catch(() => null), key, now);
        else await res.body?.cancel().catch(() => undefined);
      } catch {
        status = null;
      }
      const stored = await storeItems(sql, items, "search", now);
      added += stored;
      await sql.query(`update bet_news_asks set status = $5, items = $6 where source = 'gnews' and day = $1::date and venue = $2 and event_id = $3 and query = $4`, [day, e.venue, e.eventId, q, status, items.length]);
      if (status === 401 || status === 403 || status === 429) {
        // The next UTC midnight: GNews resets the allowance then. A 429 is its limit per second (its own words): an hour,
        // as the site's one gate waits (weak48; the day's allowance answers 403).
        const until = status === 429 ? new Date(now + waitFor(1)).toISOString() : new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1, 0, 5)).toISOString();
        await setHold(sql, { gnews: { until, status } });
        notes.push(`answered ${status}: paused until ${until.slice(0, 16)}Z`);
        break;
      }
      if (status !== 200) notes.push(`answered ${status ?? "nothing"}`);
    }
    return `event search: ${asked} asked (${n + asked} of ${GNEWS_EVENT_RULE.perDay} today), ${added} new headlines${notes.length ? `; ${notes.join("; ")}` : ""}`;
  } catch (e) {
    return `event search failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** Alpaca's news answer as rows: headline, time and link only. The outlet is not kept: nothing of it is ever shown. */
export function parseAlpacaNews(body: unknown, now: number): SearchItem[] {
  const b = body as { news?: unknown } | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.news)) return [];
  const out: SearchItem[] = [];
  for (const a of b.news as Array<Record<string, unknown>>) {
    if (!a || typeof a !== "object") continue;
    const title = typeof a.headline === "string" ? a.headline.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const url = typeof a.url === "string" && /^https?:\/\//.test(a.url) ? a.url : "";
    if (!title || !url) continue;
    const t = typeof a.created_at === "string" ? Date.parse(a.created_at) : NaN;
    out.push({ id: newsId(url), source: "alpaca-news", outlet: "Licensed feed (not shown)", url, title, published: Number.isFinite(t) && t <= now + 3600_000 ? new Date(t).toISOString() : null });
  }
  return [...new Map(out.map((x) => [x.id, x])).values()];
}

/** Step: one read of Alpaca's news when due. Research only. Never throws; one note. */
export async function collectAlpacaNews(sql: Sql, deps: SearchDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    if (!deps.env) ensureEnvAliases();
    const env = deps.env ?? process.env;
    const id = (env.ALPACA_KEY_ID ?? env.Alpaca_Key_Marketdata ?? "").trim();
    const secret = (env.ALPACA_SECRET_KEY ?? env.Alpaca_secret_key ?? "").trim();
    if (!id || !secret) return "licensed news waits for its keys";
    const all = await holds(sql);
    const state = all.alpaca;
    if (state && Date.parse(state.until) > now) return `licensed news paused until ${state.until.slice(0, 16)}Z`;
    const last = Date.parse(state?.lastTry ?? "");
    if (Number.isFinite(last) && now - last < ALPACA_EVERY_MS - 30_000) return "licensed news: not due";
    const stamp = { until: new Date(0).toISOString(), status: null, lastTry: new Date(now).toISOString(), lastOk: state?.lastOk };
    await setHold(sql, { alpaca: stamp });
    const res = await (deps.fetch ?? fetch)(ALPACA_NEWS, { headers: { Accept: "application/json", "User-Agent": UA, "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret }, redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      await res.body?.cancel().catch(() => undefined);
      await setHold(sql, { alpaca: { ...stamp, until: new Date(now + (res.status === 429 ? 1 : 6) * 3600_000).toISOString(), status: res.status } });
      return `licensed news answered ${res.status}: paused ${res.status === 429 ? "an hour" : "six hours"}`;
    }
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return `licensed news answered ${res.status}`;
    }
    const items = parseAlpacaNews(await res.json().catch(() => null), now);
    const added = await storeItems(sql, items, "research", now);
    await setHold(sql, { alpaca: { ...stamp, lastOk: new Date(now).toISOString(), note: `${items.length} items` } });
    return `licensed news (research only): ${items.length} read, ${added} new`;
  } catch (e) {
    return `licensed news failed: ${e instanceof Error ? e.name : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the per-question readers (betsmedia3, 2026-12-12)
//
// Owner, 2026-12-12: "There's no media on any of the bets and these are popular topics as they are bets." The shared
// store is mostly company releases and finance wires, so most questions match nothing. A shared feed cannot fix that:
// a question about one person, one game or one award needs a search for THAT question. This is the same idea as the
// GNews search above, run through every search reader the site is allowed and already has:
//
//   bing     Bing News search RSS (keyless; the question page has read it on page views since round 1). Any event.
//   hn       Hacker News story search (keyless, hn.algolia.com; already read by the outside readers). Technology,
//            crypto and company questions only; a story is kept only when it links to an article, and the outlet is
//            that article's site.
//   guardian The Guardian Open Platform (GUARDIAN_API_KEY). Waits for its key; the day the key is set it reads.
//            Its rows are removed after 24 hours (the Open Platform terms are quoted as "you must not keep any OP
//            Content for longer than 24 hours").
//   nyt      The New York Times Article Search (NYT_API_KEY). Waits for its key.
//   google   Google News search RSS. NOT ASKED since weak48 (2026-12-29): the host refused the third ask in 65 minutes on
//            2026-12-22, so its few searches go to the two forward records that read only it. The readers above search
//            the same questions.
//
// Rules, the same for all: only events with NO on-question story are searched, the ones whose price jumped 5 points
// in a day first and then the most traded; one host is asked by one reader, one request at a time; each reader has a
// per-run and a per-day allowance counted in the database (bet_news_asks); an event is not searched again by the same
// reader for three days (one day after a price jump); a 403 or 451, or a challenge page, holds the reader
// for 30 days and is written down (a person clears it; no other host or client is tried); a 429 or 418 holds it for an
// hour, doubling to a day (weak48). What comes back is stored as
// headline, outlet, time and link (lane 'search') and then passes the SAME relevance and quality rules as every other
// headline: a result is never shown because it was searched for, and a card with nothing keeps saying so.

export type EventReaderId = "bing" | "hn" | "guardian" | "nyt" | "google";
export const EVENT_READER_RULE: Readonly<Record<EventReaderId, { perRun: number; perDay: number; againDays: number; jumpDays: number }>> = Object.freeze({
  bing: { perRun: 5, perDay: 400, againDays: 3, jumpDays: 1 },
  hn: { perRun: 1, perDay: 40, againDays: 3, jumpDays: 1 },
  guardian: { perRun: 2, perDay: 100, againDays: 3, jumpDays: 1 },
  nyt: { perRun: 1, perDay: 50, againDays: 3, jumpDays: 1 },
  google: { perRun: 0, perDay: 0, againDays: 3, jumpDays: 1 },
});
export const EVENT_JUMP = 0.05;
const REFUSALS = new Set([403, 418, 429, 451]);
const REFUSAL_HOLD_MS = 30 * 86400_000;
/**
 * weak48: a rate limit (429, 418) is not a refusal for a month: the reader waits an hour, doubling to a day while it
 * keeps answering so. When a hold ends; a 30-day hold written for a rate limit before this rule ends by it too.
 */
const heldUntil = (h: Hold[string]): number => ((h.status === 429 || h.status === 418) && h.lastTry ? Date.parse(h.lastTry) + waitFor(h.n ?? 1) : Date.parse(h.until));

/** The search as plain words for a reader with no AND/OR: the main name in quotes, then one more name or word. */
export function plainEventQuery(e: EventIn, p: Profile = profileOf(e)): string | null {
  const q = searchQueryFor(e, p);
  if (!q) return null;
  return q.replace(/ AND \(([^)]+)\)/g, (_m, g: string) => ` ${g.split(" OR ")[0]}`).replace(/ AND /g, " ").replace(/\s+/g, " ").trim();
}

const feedText = (s: string) => s.replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const tag = (block: string, name: string) => feedText(block.match(new RegExp(`<${name.replace(/:/g, "\\:")}(?:\\s[^>]*)?>(.*?)</${name.replace(/:/g, "\\:")}>`, "s"))?.[1] ?? "");
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** A Bing News search feed as rows. The link is unwrapped from Bing's redirect; the outlet is the feed's own <News:Source>. */
export function parseBingEvent(xml: string, now: number): SearchItem[] {
  const out: SearchItem[] = [];
  for (const m of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const title = tag(m[1], "title").slice(0, 400);
    let url = tag(m[1], "link");
    try {
      const u = new URL(url);
      const real = /(^|\.)bing\.com$/i.test(u.hostname) ? u.searchParams.get("url") : null;
      if (real && /^https?:\/\//i.test(real)) url = real;
    } catch {
      url = "";
    }
    const t = Date.parse(tag(m[1], "pubDate"));
    const outlet = tag(m[1], "News:Source").slice(0, 80);
    // Without the outlet's name or an article link of its own, the quality rules have nothing to judge: dropped.
    if (!title || !outlet || !/^https?:\/\//.test(url) || /(^|\.)bing\.com$/i.test(hostOf(url)) || !Number.isFinite(t)) continue;
    out.push({ id: newsId(url), source: "bing", outlet, url: url.replace(/^http:\/\//, "https://"), title, published: t <= now + 3600_000 ? new Date(t).toISOString() : null });
  }
  return [...new Map(out.map((x) => [x.id, x])).values()];
}

/** A Google News search feed as rows: the title loses its " - Outlet" tail; the outlet is <source>. The link is Google's own redirect to the article. */
export function parseGoogleEvent(xml: string, now: number): SearchItem[] {
  const out: SearchItem[] = [];
  for (const m of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const outlet = tag(m[1], "source").slice(0, 80);
    let title = tag(m[1], "title");
    if (outlet && title.endsWith(` - ${outlet}`)) title = title.slice(0, -(outlet.length + 3));
    const url = tag(m[1], "link");
    const t = Date.parse(tag(m[1], "pubDate"));
    if (!title || !outlet || !/^https:\/\//.test(url) || !Number.isFinite(t)) continue;
    out.push({ id: newsId(url), source: "google-news", outlet, url, title: title.slice(0, 400), published: t <= now + 3600_000 ? new Date(t).toISOString() : null });
  }
  return [...new Map(out.map((x) => [x.id, x])).values()];
}

/** Hacker News stories as rows: only a story that links to an article, under that article's site. */
export function parseHnEvent(body: unknown, now: number): SearchItem[] {
  const hits = (body as { hits?: unknown } | null)?.hits;
  if (!Array.isArray(hits)) return [];
  const out: SearchItem[] = [];
  for (const h of hits as Array<Record<string, unknown>>) {
    const title = typeof h?.title === "string" ? h.title.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const url = typeof h?.url === "string" && /^https:\/\//.test(h.url) ? h.url : "";
    const t = typeof h?.created_at === "string" ? Date.parse(h.created_at) : NaN;
    const host = hostOf(url);
    if (!title || !url || !host || /(^|\.)ycombinator\.com$/.test(host) || !Number.isFinite(t) || /^(show|ask|tell) hn\b/i.test(title)) continue;
    out.push({ id: newsId(url), source: "hn", outlet: host, url, title, published: t <= now + 3600_000 ? new Date(t).toISOString() : null });
  }
  return [...new Map(out.map((x) => [x.id, x])).values()];
}

const TECH = /\b(ai|openai|anthropic|gpt|llm|model|nvidia|gpu|h100|chip|semiconductor|spacex|tesla|apple|google|microsoft|meta|amazon|bitcoin|btc|ethereum|crypto|quantum|software|startup|ipo|launch|arena|benchmark)\b/i;

type ReaderAnswer = { status: number | null; items: SearchItem[] };
type EventReader = {
  id: EventReaderId;
  /** The id of this reader in BET_NEWS_READERS, for the sources line. */
  listId: string;
  host: string;
  applies: (e: SearchEvent) => boolean;
  query: (e: SearchEvent) => string | null;
  /** Null when it may read now; else why not, in a few words. */
  blocked: (env: Record<string, string | undefined>, now: number) => string | null;
  /** `fetch` is given by tests only. Without it each reader asks through the site's ONE reader for its host. */
  read: (q: string, ctx: { fetch?: typeof fetch; env: Record<string, string | undefined>; now: number }) => Promise<ReaderAnswer>;
};

const rss = async (f: typeof fetch, url: string, parse: (xml: string, now: number) => SearchItem[], now: number): Promise<ReaderAnswer> => {
  const res = await f(url, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
  if (res.headers.get("cf-mitigated") === "challenge") return { status: 403, items: [] };
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return { status: res.status, items: [] };
  }
  return { status: 200, items: parse(await res.text(), now) };
};

export const EVENT_READERS: readonly EventReader[] = [
  {
    id: "bing",
    listId: "bing-events",
    host: "www.bing.com",
    applies: () => true,
    query: (e) => plainEventQuery(e),
    blocked: () => null,
    read: async (q, c) => {
      if (c.fetch) return rss(c.fetch, `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`, parseBingEvent, c.now);
      // The site's one Bing reader (outside/news-feeds.ts): the same polite fetch, turn and hold as the page reader.
      const a = await (await import("../outside/news-feeds.ts")).bingNewsSearch(q);
      return { status: a.status, items: a.status === 200 ? parseBingEvent(a.xml, c.now) : [] };
    },
  },
  {
    id: "hn",
    listId: "hn-events",
    host: "hn.algolia.com",
    applies: (e) => (e.subject === "Economy" || e.subject === "Crypto" || e.subject === "Other") && TECH.test(e.title),
    query: (e) => plainEventQuery(e)?.replace(/"/g, "") ?? null,
    blocked: () => null,
    read: async (q, c) => {
      if (c.fetch) {
        const res = await c.fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=30`, { headers: { "User-Agent": UA, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
        return { status: res.status, items: res.status === 200 ? parseHnEvent(await res.json().catch(() => null), c.now) : [] };
      }
      // The site's one Hacker News reader (outside/hackernews.ts).
      const a = await (await import("../outside/hackernews.ts")).hnStorySearch(q, c.now);
      return { status: a.status, items: a.status === 200 ? parseHnEvent(a.body, c.now) : [] };
    },
  },
  {
    id: "guardian",
    listId: "guardian",
    host: "content.guardianapis.com",
    applies: (e) => e.subject !== "Crypto" && e.subject !== "Weather",
    query: (e) => plainEventQuery(e),
    blocked: (env) => ((env.GUARDIAN_API_KEY ?? "").trim() ? null : "waiting for a key (GUARDIAN_API_KEY)"),
    read: async (q, c) => {
      const { guardianHeadlines, guardianGate } = await import("../outside/guardian-news.ts");
      const items = await guardianHeadlines(q.replace(/"/g, ""), c.now, { fetch: c.fetch ?? fetch, env: c.env });
      return { status: guardianGate.state(c.now).refused ?? 200, items: items.map((i) => ({ id: newsId(i.url), source: "guardian", outlet: "The Guardian", url: i.url, title: i.title.slice(0, 400), published: i.date })) };
    },
  },
  {
    id: "nyt",
    listId: "nyt",
    host: "api.nytimes.com",
    applies: (e) => e.subject === "Politics" || e.subject === "Economy" || e.subject === "Culture",
    query: (e) => plainEventQuery(e),
    blocked: (env) => ((env.NYT_API_KEY ?? "").trim() ? null : "waiting for a key (NYT_API_KEY)"),
    read: async (q, c) => {
      const { nytHeadlines, nytGate } = await import("../outside/nyt-news.ts");
      const items = await nytHeadlines(q.replace(/"/g, ""), c.now, { fetch: c.fetch ?? fetch, env: c.env });
      return { status: nytGate.state(c.now).refused ?? 200, items: items.map((i) => ({ id: newsId(i.url), source: "nyt", outlet: "The New York Times", url: i.url, title: i.title.slice(0, 400), published: i.date })) };
    },
  },
  {
    id: "google",
    listId: "google-news-events",
    host: "news.google.com",
    applies: () => true,
    query: (e) => plainEventQuery(e),
    blocked: () => "not asked: its few searches a day go to the commodity watch and the NFL role news",
    read: async (q, c) => {
      if (c.fetch) return rss(c.fetch, `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:14d`)}&hl=en-US&gl=US&ceid=US:en`, parseGoogleEvent, c.now);
      // The site's one Google News reader (outside/google-news.server.ts: shared budget, cache and pause).
      const res = await (await import("@/lib/bet-media.server")).googleNewsSearch(q, 14, { caller: "events" });
      if (!res) return { status: null, items: [] };
      if (res.status !== 200 || res.headers.get("cf-mitigated") === "challenge") {
        await res.body?.cancel().catch(() => undefined);
        return { status: res.status === 200 ? 403 : res.status, items: [] };
      }
      return { status: 200, items: parseGoogleEvent(await res.text(), c.now) };
    },
  },
];

/** Which per-question readers can read now, and why each of the others cannot: for the sources line and the health page. */
export async function eventReadersNow(sql: Sql, deps: SearchDeps = {}): Promise<Array<{ id: EventReaderId; listId: string; on: boolean; why: string | null }>> {
  const now = deps.now ?? Date.now();
  if (!deps.env) ensureEnvAliases();
  const env = deps.env ?? process.env;
  const held = await holds(sql).catch(() => ({}) as Hold);
  return EVENT_READERS.map((r) => {
    const h = held[`event:${r.id}`];
    const why = !(deps.noncommercial ?? SITE_NONCOMMERCIAL) ? "off: the site is set as commercial" : h && heldUntil(h) > now ? `held after it answered ${h.status ?? "a refusal"} on ${String(h.lastTry ?? "").slice(0, 10)}; ${h.status === 429 || h.status === 418 ? `asked again after ${new Date(heldUntil(h)).toISOString().slice(0, 16).replace("T", " ")} UTC` : "a person clears it"}` : r.blocked(env, now);
    return { id: r.id, listId: r.listId, on: !why, why };
  });
}

/**
 * Step: every allowed per-question reader searches for a few of the given events (those with no on-question story,
 * most traded first; the caller's order). One reader per host, the readers side by side. Never throws; one note.
 */
export async function searchEventsWide(sql: Sql, events: readonly SearchEvent[], deps: SearchDeps & { deadline?: number } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    if (!(deps.noncommercial ?? SITE_NONCOMMERCIAL)) return "question search off: the site is set as commercial";
    if (!events.length) return "question search: nothing to ask";
    if (!deps.env) ensureEnvAliases();
    const env = deps.env ?? process.env;
    const f = deps.fetch;
    const day = new Date(now).toISOString().slice(0, 10);
    const ids = EVENT_READERS.map((r) => `event:${r.id}`);
    const [held, used, recent, jumps] = await Promise.all([
      holds(sql),
      sql.query(`select source, count(*)::int as n from bet_news_asks where source = any($1::text[]) and day = $2::date group by source`, [ids, day]) as Promise<Array<{ source: string; n: number }>>,
      sql.query(`select source, venue, event_id, query, day::text as day from bet_news_asks where source = any($1::text[]) and day > $2::date - 3`, [ids, day]) as Promise<Array<{ source: string; venue: string; event_id: string; query: string; day: string }>>,
      sql.query(`select distinct venue, coalesce(nullif(event_id, ''), id) as event_id from bets where abs(change_day) >= $1`, [EVENT_JUMP]).catch(() => []) as Promise<Array<{ venue: string; event_id: string }>>,
    ]);
    const jumped = new Set(jumps.map((j) => `${j.venue}|${j.event_id}`));
    // The events whose price jumped come first; within each group the caller's order (most traded first) is kept.
    const order = [...events.filter((e) => jumped.has(`${e.venue}|${e.eventId}`)), ...events.filter((e) => !jumped.has(`${e.venue}|${e.eventId}`))];
    const usedOf = new Map(used.map((u) => [u.source, u.n]));
    // Guardian content is not kept past a day (its terms, as quoted in outside/guardian-news.ts).
    await sql.query(`delete from bet_news where source = 'guardian' and fetched < $1::timestamptz`, [new Date(now - 86400_000).toISOString()]).catch(() => undefined);
    const notes = await Promise.all(
      EVENT_READERS.map(async (r) => {
        const src = `event:${r.id}`;
        const rule = EVENT_READER_RULE[r.id];
        const h = held[src];
        if (h && heldUntil(h) > now) return `${r.id} held (answered ${h.status ?? "a refusal"})`;
        const why = r.blocked(env, now);
        if (why) return `${r.id} ${why}`;
        let n = usedOf.get(src) ?? 0;
        if (n >= rule.perDay) return `${r.id}: the day's ${rule.perDay} are used`;
        const mine = recent.filter((x) => x.source === src);
        const lastAsk = new Map<string, string>();
        for (const x of mine) if (!lastAsk.has(`${x.venue}|${x.event_id}`) || x.day > lastAsk.get(`${x.venue}|${x.event_id}`)!) lastAsk.set(`${x.venue}|${x.event_id}`, x.day);
        const askedQueries = new Set(mine.map((x) => x.query));
        let asked = 0;
        let added = 0;
        for (const e of order) {
          if (asked >= rule.perRun || n >= rule.perDay || (deps.deadline != null && Date.now() > deps.deadline)) break;
          if (!r.applies(e)) continue;
          const k = `${e.venue}|${e.eventId}`;
          const last = lastAsk.get(k);
          const wait = jumped.has(k) ? rule.jumpDays : rule.againDays;
          if (last && (Date.parse(day) - Date.parse(last)) / 86400_000 < wait) continue;
          const q = r.query(e);
          if (!q || (askedQueries.has(q) && !jumped.has(k))) continue;
          // Written BEFORE the request: two instances cannot both spend the same search.
          const claimed = (await sql.query(`insert into bet_news_asks (source, day, venue, event_id, query) values ($1, $2::date, $3, $4, $5) on conflict do nothing returning event_id`, [src, day, e.venue, e.eventId, q])) as unknown[];
          if (!claimed.length) continue;
          askedQueries.add(q);
          asked++;
          n++;
          let ans: ReaderAnswer = { status: null, items: [] };
          try {
            ans = await r.read(q, { fetch: f, env, now });
          } catch {
            ans = { status: null, items: [] };
          }
          // A good answer ends the run of rate limits.
          if (ans.status === 200 && h?.n) await setHold(sql, { [src]: { until: new Date(now).toISOString(), status: 200, lastTry: new Date(now).toISOString() } });
          const stored = await storeItems(sql, ans.items.slice(0, 30), "search", now);
          added += stored;
          await sql.query(`update bet_news_asks set status = $5, items = $6 where source = $1 and day = $2::date and venue = $3 and event_id = $4`, [src, day, e.venue, e.eventId, ans.status, ans.items.length]);
          if (ans.status != null && REFUSALS.has(ans.status)) {
            const limit = ans.status === 429 || ans.status === 418;
            const runs = limit ? (h?.n ?? 0) + 1 : undefined;
            await setHold(sql, { [src]: { until: new Date(now + (runs ? waitFor(runs) : REFUSAL_HOLD_MS)).toISOString(), status: ans.status, lastTry: new Date(now).toISOString(), note: runs ? `${r.host} asked for fewer requests` : `${r.host} refused; not asked again until a person clears this`, ...(runs ? { n: runs } : {}) } });
            return `${r.id} refused (${ans.status}): held, ${asked} asked`;
          }
        }
        return `${r.id} ${asked} asked, ${added} new`;
      }),
    );
    return `question search: ${notes.join("; ")}`;
  } catch (e) {
    return `question search failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

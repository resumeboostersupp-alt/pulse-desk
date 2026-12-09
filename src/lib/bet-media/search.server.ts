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
import { SITE_NONCOMMERCIAL } from "../site-terms.ts";
import { norm, profileOf, type EventIn, type Profile } from "./relevance.ts";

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
type Hold = Record<string, { until: string; status: number | null; lastTry?: string; lastOk?: string; note?: string }>;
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
export type SearchDeps = { fetch?: typeof fetch; now?: number; env?: Record<string, string | undefined>; noncommercial?: boolean };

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
        // The next UTC midnight: GNews resets the allowance then.
        const until = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1, 0, 5)).toISOString();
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
      await setHold(sql, { alpaca: { ...stamp, until: new Date(now + 6 * 3600_000).toISOString(), status: res.status } });
      return `licensed news answered ${res.status}: paused six hours`;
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

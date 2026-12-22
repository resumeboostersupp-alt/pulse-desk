// The News tab: every headline reader the site already has, asked once for a general board rather than one question.
// Readers and hosts (no new host):
//   BBC Business RSS (feeds.bbci.co.uk)            no key, the feed the old News tab showed
//   CNBC top news RSS (search.cnbc.com)            no key, news-feeds.ts
//   Bing News search RSS (www.bing.com)            no key, news-feeds.ts, one search per topic
//   Hacker News via Algolia (hn.algolia.com)       no key, hackernews.ts, popular stories of the last two days
//   The Guardian, New York Times, GNews            keyed (GUARDIAN_API_KEY, NYT_API_KEY, GNEWS_API_KEY), through
//                                                  their own helpers, so each spends only what news-budget.ts allows
//                                                  (calls a day, pace, six-hour memory, off after a refusal)
// Headlines are grouped by topic, de-duplicated and put newest first. They are for reading only: nothing here
// scores them or feeds them into a pick, a chance or a ranking.
//
// This module imports only relative files at load time, so its test runs with fakes; "@/" modules load lazily.
import type { MediaItem } from "./bet-media.ts";
import { parseBing, parseCnbc, feedText } from "./outside/news-feeds.ts";
import { parseHn } from "./outside/hackernews.ts";
import { guardianHeadlines, GUARDIAN_ENV } from "./outside/guardian-news.ts";
import { nytHeadlines, NYT_ENV } from "./outside/nyt-news.ts";
import { gnewsHeadlines, GNEWS_ENV } from "./outside/gnews-news.ts";
import type { NewsDeps } from "./outside/news-budget.ts";
import { ensureEnvAliases } from "./outside/env-alias.ts";

export type Topic = "markets" | "economy" | "politics" | "technology" | "company" | "other";
export const TOPICS: Array<[Topic, string]> = [
  ["markets", "Markets"],
  ["economy", "Economy"],
  ["politics", "Politics"],
  ["technology", "Technology"],
  ["company", "Company news"],
  ["other", "Other"],
];

export type NewsItem = {
  title: string;
  url: string;
  /** The outlet that printed it (for Bing, the outlet Bing names). */
  outlet: string;
  /** The reader it came through, e.g. "Bing News search". */
  via: string;
  /** ISO time, or null when the feed gave none that parses. */
  date: string | null;
  topic: Topic;
  /** Symbols from the site's lists the headline names. */
  symbols: string[];
};

export type SourceStatus = { id: string; name: string; host: string; status: "read" | "empty" | "failed" | "no-key"; count: number; note: string; at: string };

export type NewsBoard = { at: string; items: NewsItem[]; sources: SourceStatus[]; companies: number };

export const NOT_A_SIGNAL = "Headlines are here for reading only. They are never scored, counted or used as a signal for any pick, chance or ranking on this site.";

// ------------------------------------------------------------------ pure helpers

/** The words of a title, lower case, for comparing two headlines. The outlet tail "… - Reuters" is dropped. */
export function normTitle(title: string): string {
  return String(title ?? "")
    .replace(/\s+[-|–—]\s+[^-|–—]{2,40}$/u, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function normUrl(u: string): string {
  try {
    const url = new URL(u);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return String(u ?? "").toLowerCase();
  }
}

/** True when two headlines are the same story worded almost the same: equal words, or nine in ten shared on long titles. */
export function nearSame(a: string, b: string): boolean {
  const x = normTitle(a);
  const y = normTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const wa = new Set(x.split(" "));
  const wb = new Set(y.split(" "));
  if (wa.size < 6 || wb.size < 6) return false;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return both / Math.max(wa.size, wb.size) >= 0.9;
}

/** Newest first; an item with no time goes last. Same link or near-identical title: the first seen (the newest) stays. */
export function dedupe(items: NewsItem[]): NewsItem[] {
  const sorted = [...items].sort((a, b) => (b.date ? Date.parse(b.date) : -Infinity) - (a.date ? Date.parse(a.date) : -Infinity));
  const out: NewsItem[] = [];
  const urls = new Set<string>();
  for (const item of sorted) {
    const u = normUrl(item.url);
    if (urls.has(u)) continue;
    if (out.some((o) => nearSame(o.title, item.title))) continue;
    urls.add(u);
    out.push(item);
  }
  return out;
}

const RULES: Array<[Exclude<Topic, "company" | "other">, RegExp]> = [
  ["politics", /\b(election|elections|vote|voters|senate|congress|house speaker|republicans?|democrats?|white house|president|prime minister|parliament|governor|campaign|supreme court|legislation|bill|lawmakers?|trump|biden|harris|starmer|tariffs?|sanctions?|minister)\b/i],
  ["economy", /\b(inflation|cpi|jobs report|payrolls?|unemployment|jobless|gdp|recession|economy|economic|fed|federal reserve|interest rates?|rate cut|rate hike|central bank|ecb|bank of england|bank of japan|consumer spending|retail sales|housing starts|mortgage rates?|wages?|budget deficit|treasury yields?)\b/i],
  ["markets", /\b(stocks?|shares|markets?|wall street|dow|s&p|nasdaq|index|indexes|indices|bonds?|yields?|oil prices?|crude|gold|bitcoin|crypto|dollar|currency|currencies|futures|investors?|rally|selloff|sell-off|earnings|ipo|traders?)\b/i],
  ["technology", /\b(ai|artificial intelligence|openai|chatgpt|anthropic|claude|gemini|chip|chips|semiconductor|software|app|apps|startup|startups|tech|technology|cyber|hack|hackers|data breach|robot|robots|smartphone|iphone|android|cloud|quantum|spacex|satellite|github|linux|programming|open source|llm)\b/i],
];

/** A topic from the headline's own words, in a fixed order of rules; "other" when none applies. */
export function topicOf(title: string, hint?: Exclude<Topic, "company" | "other">): Topic {
  if (hint) return hint;
  for (const [topic, re] of RULES) if (re.test(title)) return topic;
  return "other";
}

export type ListedName = { symbol: string; name: string | null };

const SUFFIX = /\s*,?\s*\b(inc|incorporated|corp|corporation|co|company|plc|ltd|limited|holdings?|group|class [a-c]|the)\b\.?/gi;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Patterns for a listed company: its name (case kept, so "Apple" is not "apple pie") and its ticker in "(AAPL)" or "$AAPL" form. */
export function namePatterns(list: ListedName[]): Array<{ symbol: string; re: RegExp }> {
  const out: Array<{ symbol: string; re: RegExp }> = [];
  for (const { symbol, name } of list) {
    const sym = String(symbol ?? "").toUpperCase().replace(/[^A-Z0-9.-]/g, "");
    if (!sym) continue;
    const parts = [`\\(${esc(sym)}\\)`, `\\$${esc(sym)}\\b`];
    const clean = String(name ?? "").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
    if (clean.length >= 3) parts.push(`\\b${esc(clean)}\\b`);
    out.push({ symbol: sym, re: new RegExp(parts.join("|"), "u") });
  }
  return out;
}

/** The listed symbols a headline names. */
export function symbolsIn(title: string, patterns: Array<{ symbol: string; re: RegExp }>): string[] {
  return [...new Set(patterns.filter((p) => p.re.test(title)).map((p) => p.symbol))];
}

/** The items a text filter keeps: every word must appear in the title, the outlet or a named symbol. */
export function filterItems(items: NewsItem[], text: string): NewsItem[] {
  const words = String(text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((i) => {
    const hay = `${i.title} ${i.outlet} ${i.via} ${i.symbols.join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Items in topic order, each topic newest first. Empty topics are left out. */
export function groupByTopic(items: NewsItem[]): Array<{ topic: Topic; label: string; items: NewsItem[] }> {
  return TOPICS.map(([topic, label]) => ({ topic, label, items: items.filter((i) => i.topic === topic) })).filter((g) => g.items.length > 0);
}

function iso(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** A BBC RSS feed's items. */
export function parseBbc(xml: string): MediaItem[] {
  const out: MediaItem[] = [];
  for (const m of String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const title = feedText(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").replace(/\s+/g, " ").trim();
    const url = feedText(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "").trim();
    const date = iso(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim());
    if (!title || !/^https:\/\//.test(url)) continue;
    out.push({ title, outlet: "BBC", url, date: date ?? "" });
  }
  return out;
}

// ------------------------------------------------------------------ the loader

/** One Bing search per topic. The keyed helpers are asked the same words. */
export const TOPIC_QUERIES: Array<[Exclude<Topic, "company" | "other">, string]> = [
  ["markets", "stock market"],
  ["economy", "economy inflation"],
  ["politics", "politics"],
  ["technology", "technology"],
];

const RSS_HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/rss+xml, application/xml, text/xml" };
const BBC = "https://feeds.bbci.co.uk/news/business/rss.xml";
const CNBC = "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114";
const bingUrl = (q: string) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`;
const HN_DAYS = 2;
const hnUrl = (now: number) =>
  `https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=${encodeURIComponent(`created_at_i>${Math.floor(now / 1000) - HN_DAYS * 86400},points>100`)}&hitsPerPage=40`;

export type NewsBoardDeps = {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  /** The site's listed companies; by default read from the store (Picks, model portfolio, spikes). */
  listed?: () => Promise<ListedName[]>;
  now?: number;
  /** For tests: the keyed helpers (they keep their own allowance per process). */
  keyed?: { guardian?: typeof guardianHeadlines; nyt?: typeof nytHeadlines; gnews?: typeof gnewsHeadlines };
  /**
   * sentiment6: which readers to ask. "keyless" (the collector's kept copy: BBC, CNBC, Bing, Hacker News), "keyed" (the
   * Guardian, NYT and GNews searches, which keep their own daily allowance and are asked by the page view only), or
   * "all" (the default, as before).
   */
  only?: "all" | "keyless" | "keyed";
};

async function getText(f: typeof fetch, url: string, headers: Record<string, string>): Promise<string | null> {
  try {
    const r = await f(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      await r.body?.cancel().catch(() => undefined);
      return null;
    }
    return await r.text();
  } catch {
    return null;
  }
}

async function defaultListed(): Promise<ListedName[]> {
  const { getSql } = await import("@/lib/db");
  const { loadListStores } = await import("@/lib/stock-lists.server");
  const s = await loadListStores(await getSql());
  const rows = [...(s.picks?.buy ?? []), ...(s.picks?.avoid ?? []), ...(s.portfolio?.holdings ?? []), ...(s.spikes?.rows ?? [])] as Array<{ symbol: string; name?: unknown }>;
  const by = new Map<string, ListedName>();
  for (const r of rows) {
    const sym = String(r.symbol ?? "").toUpperCase();
    if (!sym) continue;
    const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : null;
    if (!by.has(sym) || (!by.get(sym)?.name && name)) by.set(sym, { symbol: sym, name });
  }
  return [...by.values()];
}

/** The whole board. Never throws: a reader that fails is listed as failed and the rest still show. */
export async function loadNewsBoardData(deps: NewsBoardDeps = {}): Promise<NewsBoard> {
  const now = deps.now ?? Date.now();
  const at = new Date(now).toISOString();
  const f = deps.fetch ?? fetch;
  // Keys the owner saved under names of their own are copied to the names the readers look for, as every key reader does.
  if (!deps.env) ensureEnvAliases();
  const env = deps.env ?? (typeof process !== "undefined" ? process.env : {});
  const newsDeps: NewsDeps = { env, fetch: f };
  const keyed = { guardian: deps.keyed?.guardian ?? guardianHeadlines, nyt: deps.keyed?.nyt ?? nytHeadlines, gnews: deps.keyed?.gnews ?? gnewsHeadlines };
  const raw: Array<{ item: MediaItem; via: string; hint?: Exclude<Topic, "company" | "other"> }> = [];
  const sources: SourceStatus[] = [];
  const status = (id: string, name: string, host: string, got: number | null, okNote = ""): void => {
    sources.push({ id, name, host, status: got == null ? "failed" : got > 0 ? "read" : "empty", count: got ?? 0, note: got == null ? "did not answer" : got > 0 ? `${got} headline${got === 1 ? "" : "s"}${okNote}` : "answered with no headlines", at });
  };

  const only = deps.only ?? "all";
  const keyless = only !== "keyed";
  const [listed, bbc, cnbc, bing, hn] = await Promise.all([
    (deps.listed ?? defaultListed)().catch(() => [] as ListedName[]),
    keyless ? getText(f, BBC, { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }) : null,
    keyless ? getText(f, CNBC, RSS_HEADERS) : null,
    keyless ? Promise.all(TOPIC_QUERIES.map(async ([topic, q]) => ({ topic, xml: await getText(f, bingUrl(q), RSS_HEADERS) }))) : [],
    keyless ? getText(f, hnUrl(now), { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }) : null,
  ]);
  if (keyless) {

  const bbcItems = bbc == null ? null : safe(() => parseBbc(bbc));
  for (const item of bbcItems ?? []) raw.push({ item, via: "BBC Business" });
  status("bbc", "BBC Business", "feeds.bbci.co.uk", bbcItems ? bbcItems.length : null);

  const cnbcItems = cnbc == null ? null : safe(() => parseCnbc(cnbc));
  for (const item of cnbcItems ?? []) raw.push({ item, via: "CNBC top news" });
  status("cnbc", "CNBC top news", "search.cnbc.com", cnbcItems ? cnbcItems.length : null);

  let bingCount = 0;
  let bingAnswered = 0;
  for (const { topic, xml } of bing) {
    if (xml == null) continue;
    bingAnswered++;
    const items = safe(() => parseBing(xml));
    bingCount += items.length;
    for (const item of items) raw.push({ item, via: "Bing News search", hint: topic });
  }
  status("bing", "Bing News search", "www.bing.com", bingAnswered ? bingCount : null, ` from ${bingAnswered} of ${TOPIC_QUERIES.length} topic searches`);

  let hnItems: MediaItem[] | null = null;
  if (hn != null) {
    try {
      const parsed = parseHn(JSON.parse(hn));
      hnItems = parsed ? parsed.hits.map((h) => ({ title: h.title, outlet: "Hacker News", url: `https://news.ycombinator.com/item?id=${h.id}`, date: h.createdAt })) : null;
    } catch {
      hnItems = null;
    }
  }
  for (const item of hnItems ?? []) raw.push({ item, via: "Hacker News", hint: "technology" });
  status("hn", "Hacker News (stories over 100 points, last two days)", "hn.algolia.com", hnItems ? hnItems.length : null);
  }

  // The keyed searches: one topic after another, so each provider's own pace rule decides how many go out now.
  const keyedList: Array<[string, string, string, string, typeof guardianHeadlines]> = [
    ["guardian", "The Guardian", "content.guardianapis.com", GUARDIAN_ENV, keyed.guardian],
    ["nyt", "New York Times", "api.nytimes.com", NYT_ENV, keyed.nyt],
    ["gnews", "GNews", "gnews.io", GNEWS_ENV, keyed.gnews],
  ];
  await Promise.all(
    (only === "keyless" ? [] : keyedList).map(async ([id, name, host, envName, read]) => {
      if (!String(env[envName] ?? "").trim()) {
        sources.push({ id, name, host, status: "no-key", count: 0, note: `not read: ${envName} is not set`, at });
        return;
      }
      let count = 0;
      for (const [topic, q] of TOPIC_QUERIES) {
        const items = await read(q, now, newsDeps).catch(() => [] as MediaItem[]);
        count += items.length;
        for (const item of items) raw.push({ item, via: name, hint: topic });
      }
      sources.push({ id, name, host, status: count ? "read" : "empty", count, note: count ? `${count} headline${count === 1 ? "" : "s"}` : "no headlines this time (its daily allowance and pace may hold some searches back)", at });
    }),
  );

  const patterns = namePatterns(listed);
  const items: NewsItem[] = raw
    .filter((r) => r.item && typeof r.item.title === "string" && r.item.title.trim() && typeof r.item.url === "string" && /^https:\/\//.test(r.item.url))
    .map((r) => {
      const title = r.item.title.replace(/\s+/g, " ").trim();
      const symbols = symbolsIn(title, patterns);
      return { title, url: r.item.url, outlet: r.item.outlet || r.via, via: r.via, date: iso(r.item.date), topic: symbols.length ? "company" : topicOf(title, r.hint), symbols };
    });
  return { at, items: dedupe(items).slice(0, 400), sources, companies: patterns.length };
}

/** sentiment6: the collector's kept copy of the keyless readers and the page's keyed searches, as one board. */
export function mergeBoards(kept: NewsBoard, live: NewsBoard): NewsBoard {
  return { at: kept.at, items: dedupe([...kept.items, ...live.items]).slice(0, 400), sources: [...kept.sources, ...live.sources], companies: Math.max(kept.companies, live.companies) };
}

/** The News tab board's kept copy: written by the collector's warm step, read by page views from the store only. */
export const NEWS_BOARD_KEY = "feed:news-board";
export const NEWS_BOARD_EVERY_MS = 30 * 60_000;

/**
 * A fetch for loadNewsBoardData that goes through a kept feed's getter. The board's own reader swallows errors, so a
 * refusal is kept in `refused` and rethrown by the caller once the board is read: the feed then pauses as every kept
 * feed does after a refusal, and no host is asked again on the next run.
 */
export function fetchVia(get: (url: string, init?: { headers?: Record<string, string>; as?: "text" }) => Promise<unknown | null>, refused: { first: unknown }, isRefusal: (e: unknown) => boolean): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    try {
      const text = await get(url, { headers: (init?.headers ?? {}) as Record<string, string>, as: "text" });
      return typeof text === "string" ? new Response(text, { status: 200 }) : new Response(null, { status: 502 });
    } catch (e) {
      if (refused.first == null && isRefusal(e)) refused.first = e;
      throw e;
    }
  }) as typeof fetch;
}

/**
 * The keyless half of the board, kept in kv for NEWS_BOARD_EVERY_MS. The collector reads it (warm step "news board");
 * a page view passes storeOnly and never asks these hosts itself while a copy is kept.
 */
export async function loadNewsBoardKept(deps: { now?: number; storeOnly?: boolean; sql?: unknown; fetch?: typeof fetch } = {}): Promise<{ data: NewsBoard | null; readAt: string | null; note: string | null }> {
  const { loadFeed, FeedRefused } = await import("./feed-cache.server.ts");
  const now = deps.now ?? Date.now();
  const v = await loadFeed<NewsBoard>(
    {
      key: NEWS_BOARD_KEY, source: "The News tab's headline readers", refreshMs: NEWS_BOARD_EVERY_MS, budgetMs: 25_000, timeoutMs: 8000,
      read: async (get) => {
        const refused: { first: unknown } = { first: null };
        const b = await loadNewsBoardData({ now, only: "keyless", fetch: fetchVia(get as never, refused, (e) => e instanceof FeedRefused) });
        if (refused.first) throw refused.first;
        return b.items.length ? b : null;
      },
    },
    { now, ...(deps.storeOnly ? { storeOnly: true } : {}), ...(deps.sql ? { sql: deps.sql as never } : {}), ...(deps.fetch ? { fetch: deps.fetch } : {}) },
  );
  return { data: v.data, readAt: v.readAt, note: v.note };
}

/** A kept copy older than this is not shown by a page view: the page reads every reader itself, as before. */
export const NEWS_BOARD_STALE_MS = 2 * NEWS_BOARD_EVERY_MS + 15 * 60_000;

function safe<T>(f: () => T[]): T[] {
  try {
    return f();
  } catch {
    return [];
  }
}

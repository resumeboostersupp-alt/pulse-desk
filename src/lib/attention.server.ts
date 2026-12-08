// "Attention and news tone" for one stock's page: how many people read the company's Wikipedia article, and how
// much news the site's own pipeline kept about it and how that news was worded (sources round 3, 2026-12-08: GDELT
// refused this site and is no longer asked at all; the count and lean now come from news_items, house-news.ts, with
// no outside request). Display only: nothing here feeds a prediction, a
// pick or a ranking, and no test on this site has shown that either figure predicts the price.
//
// NO LIVE ANSWER WAS SEEN HERE: the machine this was written on is refused by both hosts. The response shapes are
// the documented ones (see src/lib/outside/attention.ts) and need checking against the first real read.
//
// Requests, asked only when a person opens a stock:
//   en.wikipedia.org        one search for the article title, kept 90 days per stock (kv "attention-title:<SYM>");
//   wikimedia.org           one page-view read (60 days);
//   api.gdeltproject.org    NEVER asked since 2026-12-08 (it refused this site); the parsers stay for the record.
// Each part is kept 6 hours per stock (kv "attention:<SYM>"); a part that did not answer is tried again after 15
// minutes. A 403 or 429 (or a web page where data was asked for) pauses that host for a day (kv "attention-pause");
// the card says so and still shows the other source. No other client or host is tried.
//
// Before this file the site had no reader with a pause for any of these hosts: src/lib/outside/wikipedia-polls.ts
// reads en.wikipedia.org for election polls and keeps no pause, and GDELT and the page-view feed were only read by
// a research script. So the pause key here is new, and any later reader of these hosts should share it.
import type { HouseNews } from "./house-news.ts";
import {
  WIKI_SEARCH_HOST,
  WIKI_VIEWS_HOST,
  getJson,
  pageviewsUrl,
  parsePageviews,
  parseWikiSearch,
  viewStats,
  wikiArticleUrl,
  wikiSearchUrl,
  type DayCount,
  type Headline,
  type NewsStats,
  type ViewStats,
} from "./outside/attention.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Wikimedia (wikimedia.org and wikipedia.org) refused this site; see ingest/refused-hosts.ts. */
export const WIKIMEDIA_REFUSED = true;

export type AttentionView = {
  symbol: string;
  name: string;
  /** The article the name was matched to, shown so a wrong match is visible. Null when the search found nothing. */
  article: { title: string; url: string } | null;
  views: ViewStats | null;
  wikiNote: string | null;
  wikiPausedUntil: string | null;
  news: NewsStats | null;
  headlines: Headline[];
  /** The headlines have not been read yet; the next view reads them. */
  headlinesPending: boolean;
  newsNote: string | null;
  newsPausedUntil: string | null;
  readAt: string | null;
  /** The site's own count and lean of kept headlines (house-news.ts); no outside request. */
  house: HouseNews | null;
  /** The news coverage engine's reading for this company (coverage.ts), when above its usual; store only. */
  coverage: { at: string; spike: boolean; line: string } | null;
};

export const ATTENTION_PAUSE_KEY = "attention-pause";
const DAY = 86400_000;
const KEEP_MS = 6 * 3600_000;
const RETRY_MS = 15 * 60_000;
const TITLE_KEEP_MS = 90 * DAY;
const NO_TITLE_KEEP_MS = 7 * DAY;
const SYMBOL = /^[A-Z]{1,5}([.-][A-Z])?$/;

type Part<T> = { at: number; data: T | null };
type Stored = {
  views?: Part<DayCount[]>;
  tone?: Part<DayCount[]>;
  volume?: Part<DayCount[]>;
  headlines?: Part<Headline[]>;
};
type Title = { at: number; name: string; title: string | null };
type Pauses = Record<string, { status: number; at: string }>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const due = <T,>(p: Part<T> | undefined, now: number) => !p || now - p.at >= (p.data != null ? KEEP_MS : RETRY_MS);

export type AttentionDeps = {
  sql?: Sql | null;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
  budgetMs?: number;
  gate?: { last: number };
};

/** The card's data for one stock. Never throws. Without the site's store nothing is asked, since no pause could be kept. */
export async function loadAttention(symbolIn: string, nameIn: string, now: number = Date.now(), deps: AttentionDeps = {}): Promise<AttentionView> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const name = String(nameIn ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const view: AttentionView = { symbol, name, article: null, views: null, wikiNote: null, wikiPausedUntil: null, news: null, headlines: [], headlinesPending: false, newsNote: null, newsPausedUntil: null, readAt: null, house: null, coverage: null };
  if (!SYMBOL.test(symbol) || name.length < 2) return { ...view, wikiNote: "Not shown: this needs a company's symbol and name.", newsNote: "Not shown: this needs a company's symbol and name." };
  let sql: Sql | null = deps.sql ?? null;
  if (deps.sql === undefined) {
    try {
      sql = await (await import("@/lib/db")).getSql();
    } catch {
      sql = null;
    }
  }
  if (!sql) return { ...view, wikiNote: "Not read: the site's store did not answer, so nothing was asked.", newsNote: "Not read: the site's store did not answer, so nothing was asked." };
  const db = sql;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const clock = deps.clock ?? (() => Date.now());
  const budget = deps.budgetMs ?? 12_000;
  const started = clock();
  const left = () => budget - (clock() - started);

  const key = `attention:${symbol}`;
  const titleKey = `attention-title:${symbol}`;
  let stored: Stored = {};
  let title: Title | null = null;
  let pauses: Pauses = {};
  try {
    stored = (await readKv<Stored>(db, key)) ?? {};
    title = await readKv<Title>(db, titleKey);
    pauses = (await readKv<Pauses>(db, ATTENTION_PAUSE_KEY)) ?? {};
  } catch {
    return { ...view, wikiNote: "Not read: the site's store did not answer, so nothing was asked.", newsNote: "Not read: the site's store did not answer, so nothing was asked." };
  }
  const pausedUntil = (host: string): string | null => {
    const at = pauses[host] ? Date.parse(pauses[host].at) : NaN;
    return Number.isFinite(at) && now - at < DAY ? new Date(at + DAY).toISOString() : null;
  };
  let changed = false;
  const refuse = async (host: string, status: number) => {
    pauses = { ...pauses, [host]: { status, at: new Date(now).toISOString() } };
    // Read again before writing so a pause another page view just recorded for a different host is kept.
    const latest = (await readKv<Pauses>(db, ATTENTION_PAUSE_KEY).catch(() => null)) ?? {};
    await writeKv(db, ATTENTION_PAUSE_KEY, { ...latest, [host]: pauses[host] }).catch(() => undefined);
  };

  // ---------------------------------------------------------------- Wikipedia: at most one request to each host
  const wiki = async () => {
    // Wikimedia is on the refused-host list (2026-12-08): a refused host is never asked again by any route, so neither
    // Wikipedia's search nor the page-view feed is read. The card keeps the site's own news count.
    if (WIKIMEDIA_REFUSED) {
      view.wikiNote = "Wikipedia page views are not read: Wikimedia refused this site.";
      return;
    }
    const titleFresh = title != null && title.name === name && now - title.at < (title.title ? TITLE_KEEP_MS : NO_TITLE_KEEP_MS);
    if (!titleFresh) {
      if (pausedUntil(WIKI_SEARCH_HOST)) return;
      const got = await getJson(wikiSearchUrl(name), fetchImpl, Math.min(4000, Math.max(500, left() - 500)));
      if (got && "refused" in got) return refuse(WIKI_SEARCH_HOST, got.refused);
      if (!got) {
        view.wikiNote = "Wikipedia's search did not answer just now.";
        title = null;
        return;
      }
      title = { at: now, name, title: parseWikiSearch(got.json) };
      // A new match means the stored views belong to another article.
      stored.views = undefined;
      changed = true;
      await writeKv(db, titleKey, title).catch(() => undefined);
    }
    if (!title?.title || !due(stored.views, now) || pausedUntil(WIKI_VIEWS_HOST) || left() < 1500) return;
    const got = await getJson(pageviewsUrl(title.title, now), fetchImpl, Math.min(4000, left() - 500));
    if (got && "refused" in got) return refuse(WIKI_VIEWS_HOST, got.refused);
    const days = got ? parsePageviews(got.json) : [];
    stored.views = { at: now, data: days.length ? days : null };
    changed = true;
  };

  // ---------------------------------------------------------------- the site's own news count (no request)
  const house = async () => {
    try {
      view.house = await (await import("./sources3.server.ts")).houseNewsFor(symbol, db, now);
    } catch {
      view.house = null;
    }
  };

  const coverage = async () => {
    try {
      const [{ coverageFor }, { coverageLine }] = await Promise.all([import("./coverage.server.ts"), import("./coverage.ts")]);
      const got = await coverageFor(db, `t:${symbol}`);
      view.coverage = got ? { at: got.at, spike: got.c.spike, line: coverageLine(got.c) } : null;
    } catch {
      view.coverage = null;
    }
  };

  await Promise.all([wiki().catch(() => undefined), house(), coverage()]);
  if (changed) await writeKv(db, key, stored).catch(() => undefined);

  // ---------------------------------------------------------------- the view
  const shownTitle = title && title.name === name ? title.title : null;
  view.article = shownTitle ? { title: shownTitle, url: wikiArticleUrl(shownTitle) } : null;
  view.views = shownTitle && stored.views?.data ? viewStats(stored.views.data) : null;
  view.wikiPausedUntil = pausedUntil(WIKI_VIEWS_HOST) ?? (!shownTitle ? pausedUntil(WIKI_SEARCH_HOST) : null);
  if (view.wikiPausedUntil) view.wikiNote = `Wikipedia turned a request down, so the site is not asking it again for a day.${view.views ? " The figures below are the last ones read." : ""}`;
  else if (title && title.name === name && !title.title) view.wikiNote = `Wikipedia's search found no article for "${name}", so no page views are shown rather than a guess.`;
  else if (shownTitle && !view.views) view.wikiNote ??= "Wikipedia's page-view count did not answer just now.";

  // GDELT is not asked (it refused this site); its old figures are not shown.
  view.news = null;
  view.headlines = [];
  view.newsPausedUntil = null;
  if (!view.house) view.newsNote = "The site's own news count could not be read just now.";
  else if (view.house.perDay30 == null) view.newsNote = "Too few days of the site's own news pipeline are kept yet to count this company's headlines.";

  const newest = stored.views?.at ?? 0;
  view.readAt = newest ? new Date(newest).toISOString() : null;
  return view;
}

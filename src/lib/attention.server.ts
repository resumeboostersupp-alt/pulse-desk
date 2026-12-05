// "Attention and news tone" for one stock's page: how many people read the company's Wikipedia article, and how
// much news GDELT counted about it and how that news was worded. Display only: nothing here feeds a prediction, a
// pick or a ranking, and no test on this site has shown that either figure predicts the price.
//
// NO LIVE ANSWER WAS SEEN HERE: the machine this was written on is refused by both hosts. The response shapes are
// the documented ones (see src/lib/outside/attention.ts) and need checking against the first real read.
//
// Requests, asked only when a person opens a stock:
//   en.wikipedia.org        one search for the article title, kept 90 days per stock (kv "attention-title:<SYM>");
//   wikimedia.org           one page-view read (60 days);
//   api.gdeltproject.org    at most three (tone, article count, headlines), one after another with five seconds
//                           between them. The whole call stays under 12 seconds, so a first view reads tone and the
//                           count, and the headlines are read on the next view.
// Each part is kept 6 hours per stock (kv "attention:<SYM>"); a part that did not answer is tried again after 15
// minutes. A 403 or 429 (or a web page where data was asked for) pauses that host for a day (kv "attention-pause");
// the card says so and still shows the other source. No other client or host is tried.
//
// Before this file the site had no reader with a pause for any of these hosts: src/lib/outside/wikipedia-polls.ts
// reads en.wikipedia.org for election polls and keeps no pause, and GDELT and the page-view feed were only read by
// a research script. So the pause key here is new, and any later reader of these hosts should share it.
import {
  GDELT_GAP_MS,
  GDELT_HOST,
  WIKI_SEARCH_HOST,
  WIKI_VIEWS_HOST,
  getJson,
  gdeltUrl,
  newsStats,
  pageviewsUrl,
  parseGdeltArticles,
  parseGdeltTone,
  parseGdeltVolume,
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

/** When GDELT was last asked by this server process, so two stock pages opened together still keep the gap. */
const gdeltGate = { last: 0 };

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
  const view: AttentionView = { symbol, name, article: null, views: null, wikiNote: null, wikiPausedUntil: null, news: null, headlines: [], headlinesPending: false, newsNote: null, newsPausedUntil: null, readAt: null };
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
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = deps.clock ?? (() => Date.now());
  const budget = deps.budgetMs ?? 12_000;
  const gate = deps.gate ?? gdeltGate;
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

  // ---------------------------------------------------------------- GDELT: one request at a time, five seconds apart
  const gdelt = async () => {
    if (pausedUntil(GDELT_HOST)) return;
    /** One GDELT read, after the gap, when it fits in what is left of the budget. "skipped" means not asked. */
    const ask = async (mode: "timelinetone" | "timelinevolraw" | "artlist"): Promise<unknown | "skipped" | "refused" | null> => {
      const url = gdeltUrl(name, mode);
      if (!url) return "skipped";
      const wait = Math.max(0, gate.last + GDELT_GAP_MS - clock());
      if (left() - wait < 1500) return "skipped";
      // Claim the slot before waiting, so another page view opened at the same moment queues behind this one.
      gate.last = clock() + wait;
      if (wait > 0) await sleep(wait);
      const got = await getJson(url, fetchImpl, Math.min(4000, Math.max(500, left() - 300)));
      gate.last = clock();
      if (got && "refused" in got) {
        await refuse(GDELT_HOST, got.refused);
        return "refused";
      }
      return got ? got.json : null;
    };
    let askedSeries = false;
    for (const [part, mode, parse] of [["tone", "timelinetone", parseGdeltTone], ["volume", "timelinevolraw", parseGdeltVolume]] as const) {
      if (!due(stored[part], now)) continue;
      const got = await ask(mode);
      if (got === "refused") return;
      if (got === "skipped") continue;
      askedSeries = true;
      const days = got == null ? [] : parse(got);
      stored[part] = { at: now, data: days.length ? days : null };
      changed = true;
    }
    if (!due(stored.headlines, now)) return;
    const got = await ask("artlist");
    if (got === "refused") return;
    if (got === "skipped") {
      // Left for the next view: the tone and count reads used the time there was.
      if (askedSeries || stored.tone || stored.volume) view.headlinesPending = true;
      return;
    }
    const list = got == null ? null : parseGdeltArticles(got);
    stored.headlines = { at: now, data: list };
    changed = true;
  };

  await Promise.all([wiki().catch(() => undefined), gdelt().catch(() => undefined)]);
  if (changed) await writeKv(db, key, stored).catch(() => undefined);

  // ---------------------------------------------------------------- the view
  const shownTitle = title && title.name === name ? title.title : null;
  view.article = shownTitle ? { title: shownTitle, url: wikiArticleUrl(shownTitle) } : null;
  view.views = shownTitle && stored.views?.data ? viewStats(stored.views.data) : null;
  view.wikiPausedUntil = pausedUntil(WIKI_VIEWS_HOST) ?? (!shownTitle ? pausedUntil(WIKI_SEARCH_HOST) : null);
  if (view.wikiPausedUntil) view.wikiNote = `Wikipedia turned a request down, so the site is not asking it again for a day.${view.views ? " The figures below are the last ones read." : ""}`;
  else if (title && title.name === name && !title.title) view.wikiNote = `Wikipedia's search found no article for "${name}", so no page views are shown rather than a guess.`;
  else if (shownTitle && !view.views) view.wikiNote ??= "Wikipedia's page-view count did not answer just now.";

  view.news = newsStats(stored.volume?.data ?? [], stored.tone?.data ?? [], now);
  view.headlines = stored.headlines?.data ?? [];
  view.newsPausedUntil = pausedUntil(GDELT_HOST);
  if (view.newsPausedUntil) {
    view.headlinesPending = false;
    view.newsNote = `GDELT turned a request down, so the site is not asking it again for a day.${view.news || view.headlines.length ? " What is below is the last read." : ""}`;
  } else if (!gdeltUrl(name, "artlist")) view.newsNote = `Not read: "${name}" is too short for GDELT to search as an exact phrase.`;
  else if (!view.news && !view.headlines.length && !view.headlinesPending) view.newsNote = "GDELT did not answer just now, or has no news under this exact name.";
  else if (stored.headlines && stored.headlines.data == null && !view.headlinesPending) view.newsNote = "GDELT's headline list did not answer just now.";

  const newest = Math.max(stored.views?.at ?? 0, stored.tone?.at ?? 0, stored.volume?.at ?? 0, stored.headlines?.at ?? 0);
  view.readAt = newest ? new Date(newest).toISOString() : null;
  return view;
}

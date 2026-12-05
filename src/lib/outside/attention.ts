// Attention and news tone for one company, from two free sources:
//   (1) Wikipedia page views (Wikimedia's REST "pageviews per article" feed, people only, daily), after the article
//       title has been looked up once from the company name with MediaWiki's search;
//   (2) GDELT DOC 2.0: a daily article count, GDELT's automated tone score, and the newest headlines.
//
// NO LIVE ANSWER WAS SEEN HERE. This file was written on a machine that both wikimedia.org and
// api.gdeltproject.org refuse, so nothing below was checked against a real response. The parsers follow the
// documented shapes and return empty on anything else:
//   MediaWiki search   { query: { search: [ { title, pageid, snippet } ] } }
//   Wikimedia views    { items: [ { article, timestamp: "YYYYMMDD00", views } ] }
//   GDELT timelines    { timeline: [ { series, data: [ { date: "YYYYMMDDTHHMMSSZ", value, norm? } ] } ] }
//   GDELT artlist      { articles: [ { url, title, seendate: "YYYYMMDDTHHMMSSZ", domain, language, sourcecountry } ] }
// GDELT may answer a 30-day span in steps finer than a day; the parsers fold every step into its UTC day.
// GDELT answers a query it will not run (a phrase that is too short, for one) with a line of plain text and a 200;
// that reads here as "no answer", not as a refusal.
//
// Google Trends has no official feed, so nothing is read from it.
//
// Pure parts first (no network); the three fetchers at the bottom take the fetch to use, so tests pass a fake.

export const ATTENTION_UA = "PulseDesk/1.0 (personal research)";
export const WIKI_SEARCH_HOST = "en.wikipedia.org";
export const WIKI_VIEWS_HOST = "wikimedia.org";
export const GDELT_HOST = "api.gdeltproject.org";
/** GDELT asks for no more than one request every five seconds. */
export const GDELT_GAP_MS = 5000;

const DAY = 86400_000;
const num = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ------------------------------------------------------------------ Wikipedia

export function wikiSearchUrl(name: string): string {
  const q = new URLSearchParams({ action: "query", list: "search", srsearch: `${name} company`, srlimit: "1", format: "json", origin: "*" });
  return `https://${WIKI_SEARCH_HOST}/w/api.php?${q}`;
}

/** The first search result's article title, or null when there is none. Never a guess. */
export function parseWikiSearch(json: unknown): string | null {
  const first = (json as { query?: { search?: Array<{ title?: unknown }> } } | null)?.query?.search?.[0];
  const title = typeof first?.title === "string" ? first.title.trim() : "";
  return title ? title.slice(0, 200) : null;
}

export const wikiArticleUrl = (title: string) => `https://${WIKI_SEARCH_HOST}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

/** The page-view request for the 60 full days ending yesterday (UTC). */
export function pageviewsUrl(title: string, now: number): string {
  const stamp = (ms: number) => `${isoDay(ms).replace(/-/g, "")}00`;
  return `https://${WIKI_VIEWS_HOST}/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(title.replace(/ /g, "_"))}/daily/${stamp(now - 60 * DAY)}/${stamp(now - DAY)}`;
}

export type DayCount = { day: string; n: number };

/** Daily views, oldest first. Rows that do not read are left out. */
export function parsePageviews(json: unknown): DayCount[] {
  const items = (json as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: DayCount[] = [];
  for (const raw of items) {
    const it = raw as { timestamp?: unknown; views?: unknown } | null;
    const m = typeof it?.timestamp === "string" ? /^(\d{4})(\d{2})(\d{2})/.exec(it.timestamp) : null;
    const views = num(it?.views);
    if (!m || views == null || views < 0) continue;
    out.push({ day: `${m[1]}-${m[2]}-${m[3]}`, n: views });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

export type ViewStats = {
  /** The newest full day on file and its views. */
  latest: DayCount;
  avg7: number | null;
  /** The 30 days before those 7. */
  avg30: number | null;
  /** avg7 / avg30: "x times its usual". */
  times: number | null;
  busiest: DayCount;
  series: DayCount[];
};

/** Null when no day read. The 7-day average needs 7 days and the usual needs at least 20 of the 30 before them. */
export function viewStats(days: DayCount[]): ViewStats | null {
  if (!days.length) return null;
  const series = days.slice(-60);
  const last7 = series.slice(-7);
  const prior = series.slice(-37, -7);
  const avg7 = last7.length === 7 ? mean(last7.map((d) => d.n)) : null;
  const avg30 = prior.length >= 20 ? mean(prior.map((d) => d.n)) : null;
  const busiest = series.reduce((m, d) => (d.n > m.n ? d : m), series[0]);
  return { latest: series[series.length - 1], avg7, avg30, times: avg7 != null && avg30 != null && avg30 > 0 ? avg7 / avg30 : null, busiest, series };
}

// ------------------------------------------------------------------ GDELT

export type GdeltMode = "timelinetone" | "timelinevolraw" | "artlist";

/** The company name as an exact phrase. Null when the name is too short for GDELT to search as a phrase. */
export function gdeltUrl(name: string, mode: GdeltMode): string | null {
  const phrase = name.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
  if (phrase.length < 4) return null;
  const q = new URLSearchParams({ query: `"${phrase}"`, mode, timespan: "30d", format: "json" });
  if (mode === "artlist") {
    q.set("maxrecords", "10");
    q.set("sort", "datedesc");
  }
  return `https://${GDELT_HOST}/api/v2/doc/doc?${q}`;
}

const gdeltStamp = (v: unknown): number | null => {
  const m = typeof v === "string" ? /^(\d{4})-?(\d{2})-?(\d{2})(?:T?(\d{2}):?(\d{2}):?(\d{2}))?/.exec(v.trim()) : null;
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return Number.isFinite(t) ? t : null;
};

function timelinePoints(json: unknown): Array<{ t: number; value: number }> {
  const timeline = (json as { timeline?: unknown } | null)?.timeline;
  const data = Array.isArray(timeline) ? (timeline[0] as { data?: unknown } | null)?.data : null;
  if (!Array.isArray(data)) return [];
  const out: Array<{ t: number; value: number }> = [];
  for (const raw of data) {
    const p = raw as { date?: unknown; value?: unknown } | null;
    const t = gdeltStamp(p?.date);
    const value = num(p?.value);
    if (t != null && value != null) out.push({ t, value });
  }
  return out;
}

function byDay(points: Array<{ t: number; value: number }>, fold: (xs: number[]) => number): DayCount[] {
  const days = new Map<string, number[]>();
  for (const p of points) {
    const d = isoDay(p.t);
    days.set(d, [...(days.get(d) ?? []), p.value]);
  }
  return [...days].map(([day, xs]) => ({ day, n: fold(xs) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Articles a day (every step in a day added up), oldest first. */
export const parseGdeltVolume = (json: unknown): DayCount[] => byDay(timelinePoints(json).filter((p) => p.value >= 0), (xs) => xs.reduce((a, x) => a + x, 0));
/** Tone a day (the plain average of the day's steps), oldest first. */
export const parseGdeltTone = (json: unknown): DayCount[] => byDay(timelinePoints(json), (xs) => xs.reduce((a, x) => a + x, 0) / xs.length);

export type Headline = { title: string; url: string; source: string | null; seen: string | null };

/** The newest headlines. Only http and https links are kept. */
export function parseGdeltArticles(json: unknown, max = 10): Headline[] {
  const list = (json as { articles?: unknown } | null)?.articles;
  if (!Array.isArray(list)) return [];
  const out: Headline[] = [];
  for (const raw of list) {
    const a = raw as { url?: unknown; title?: unknown; domain?: unknown; seendate?: unknown } | null;
    const title = typeof a?.title === "string" ? a.title.replace(/\s+/g, " ").trim() : "";
    const url = typeof a?.url === "string" ? a.url.trim() : "";
    if (!title || !/^https?:\/\/[^\s"'<>]+$/i.test(url)) continue;
    let host: string | null = null;
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    const seen = gdeltStamp(a?.seendate);
    const domain = typeof a?.domain === "string" && /^[a-z0-9.-]{3,80}$/i.test(a.domain.trim()) ? a.domain.trim() : host;
    out.push({ title: title.slice(0, 220), url, source: domain, seen: seen != null ? new Date(seen).toISOString() : null });
    if (out.length >= max) break;
  }
  return out;
}

export type NewsStats = {
  /** Articles a day over the last 7 full days and over the last 30. */
  perDay7: number | null;
  perDay30: number | null;
  /** Average tone over the same days. */
  tone7: number | null;
  tone30: number | null;
  /** Full days counted, and the newest of them. */
  days: number;
  through: string | null;
};

/** Today's unfinished UTC day is left out. A 7-day figure needs at least 5 of the 7 days, a 30-day figure at least 15. */
export function newsStats(volume: DayCount[], tone: DayCount[], now: number): NewsStats | null {
  const today = isoDay(now);
  const within = (rows: DayCount[], n: number) => rows.filter((r) => r.day < today && r.day >= isoDay(now - n * DAY));
  const avg = (rows: DayCount[], n: number, need: number) => {
    const xs = within(rows, n);
    return xs.length >= need ? mean(xs.map((r) => r.n)) : null;
  };
  const full = within(volume.length ? volume : tone, 30);
  if (!full.length) return null;
  return { perDay7: avg(volume, 7, 5), perDay30: avg(volume, 30, 15), tone7: avg(tone, 7, 5), tone30: avg(tone, 30, 15), days: full.length, through: full[full.length - 1].day };
}

// ------------------------------------------------------------------ fetching

/** `refused` for a 403, a 429 or a web page where data was asked for; null for no usable answer. */
export type Got = { json: unknown } | { refused: number } | null;

export async function getJson(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<Got> {
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": ATTENTION_UA, "Api-User-Agent": ATTENTION_UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 403 || res.status === 429) {
      await res.body?.cancel().catch(() => undefined);
      return { refused: res.status };
    }
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const text = await res.text();
    if (/^\s*<(!doctype|html)/i.test(text)) return { refused: res.status };
    try {
      return { json: JSON.parse(text) as unknown };
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

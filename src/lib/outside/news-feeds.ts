// More headline feeds beside Google News: Bing News search RSS and CNBC's top-news RSS. Neither needs a key.
// Bing answers a query; CNBC's feed takes no query (a "keywords" parameter is accepted and ignored), so its items are
// kept only when they name the question's own words. Pure parsing is kept apart from the fetching so it can be tested.
// This is not an OutsideReader: the items are merged into the existing headline box, which does its own counting.
import { politeFetch } from "../polite-fetch.ts";

export type FeedItem = { title: string; outlet: string; url: string; date: string };

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/rss+xml, application/xml, text/xml" };

/** Undo the XML escapes and CDATA wrapping a feed uses, and drop any markup. */
export function feedText(s: string): string {
  return s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function pick(block: string, tag: string): string {
  const esc = tag.replace(/:/g, "\\:");
  return feedText(block.match(new RegExp(`<${esc}(?:\\s[^>]*)?>(.*?)</${esc}>`, "s"))?.[1] ?? "");
}

/** Bing wraps each article link in a click-tracking redirect that carries the real address in its url= parameter. */
export function unwrapBing(link: string): string {
  try {
    const u = new URL(link);
    if (/(^|\.)bing\.com$/i.test(u.hostname)) {
      const real = u.searchParams.get("url");
      if (real && /^https?:\/\//i.test(real)) return real;
    }
  } catch {
    /* fall through */
  }
  return link;
}

function iso(s: string): string | null {
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Items of a Bing News search feed: title, link (a redirect), pubDate and the outlet in <News:Source>. */
export function parseBing(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const title = pick(m[1], "title");
    const url = unwrapBing(pick(m[1], "link"));
    const date = iso(pick(m[1], "pubDate"));
    const outlet = pick(m[1], "News:Source") || "Unknown outlet";
    if (!title || !/^https?:\/\//.test(url) || !date) continue;
    out.push({ title, outlet, url: url.replace(/^http:\/\//, "https://"), date });
  }
  return out;
}

/** Items of a CNBC feed. Every item is CNBC's own story. */
export function parseCnbc(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const title = pick(m[1], "title");
    const url = pick(m[1], "link");
    const date = iso(pick(m[1], "pubDate"));
    if (!title || !/^https:\/\//.test(url) || !date) continue;
    out.push({ title, outlet: "CNBC", url, date });
  }
  return out;
}

const STOP = new Set(
  "will the a an of in on at by to for be is are was who what which when where how and or than from with before after next this that does do did have has its it as win wins new up down over under more less above below end year price".split(" "),
);

/** The words of a query worth matching against a headline (three letters or more, no scaffolding). */
export function queryWords(query: string): string[] {
  const words = query
    .replace(/[^\p{L}\p{N}\s'’&.-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, "").replace(/['’]s$/i, ""))
    .filter((w) => w.length >= 3 && !STOP.has(w.toLowerCase()));
  return [...new Set(words.map((w) => w.toLowerCase()))].map((lw) => words.find((w) => w.toLowerCase() === lw)!);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text: string, word: string) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(word)}(?:['’]s)?(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * Whether a headline from an unqueried feed is about the query: it must name at least two of the query's words (or
 * its only word), and when the query has a capitalised name, at least one of those names.
 */
export function aboutQuery(title: string, query: string): boolean {
  const words = queryWords(query);
  if (!words.length) return false;
  const hits = words.filter((w) => has(title, w));
  if (hits.length < Math.min(2, words.length)) return false;
  // A query about one country ("November Inflation US") is not answered by a headline about another ("Inflation in
  // Canada eases in November"). Two-letter codes are too short to count as query words, so places are checked here.
  const asked = PLACES.filter(([, re]) => re.test(query)).map(([p]) => p);
  const named = PLACES.filter(([, re]) => re.test(title)).map(([p]) => p);
  if (asked.length && named.length && !named.some((p) => asked.includes(p))) return false;
  const names = words.filter((w) => /^\p{Lu}/u.test(w));
  return !names.length || hits.some((w) => names.includes(w));
}

/** Countries and blocs a headline or query may name. Two-letter codes only in capitals, so "us" the word does not count. */
const PLACES: Array<[string, RegExp]> = [
  ["US", /\b(US|U\.S\.|USA)(?![\p{L}])|\bUnited States\b|\bAmerica(n)?\b/u],
  ["UK", /\b(UK|U\.K\.)(?![\p{L}])|\bBritain\b|\bBritish\b|\bEngland\b/u],
  ["EU", /\bEU\b|\beuro ?zone\b|\beuro area\b|\bEurope(an)?\b|\bECB\b/iu],
  ["Canada", /\bCanad(a|ian)\b/i],
  ["China", /\bChin(a|ese)\b/i],
  ["Japan", /\bJapan(ese)?\b/i],
  ["Germany", /\bGerman(y)?\b/i],
  ["France", /\bFrance\b|\bFrench\b/i],
  ["India", /\bIndia(n)?\b/i],
  ["Mexico", /\bMexic(o|an)\b/i],
  ["Brazil", /\bBrazil(ian)?\b/i],
  ["Australia", /\bAustralia(n)?\b/i],
  ["Russia", /\bRussia(n)?\b/i],
];

async function get(url: string): Promise<string | null> {
  try {
    const r = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  }
}

/** Headlines from Bing News (searched) and CNBC top news (filtered to the query's words). Never throws. */
export async function moreHeadlines(query: string): Promise<FeedItem[]> {
  try {
    const q = query.trim();
    if (!q) return [];
    const [bing, cnbc] = await Promise.all([
      get(`https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`),
      get("https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114"),
    ]);
    const items = [...(bing ? safe(() => parseBing(bing)) : []), ...(cnbc ? safe(() => parseCnbc(cnbc)).filter((i) => aboutQuery(i.title, q)) : [])];
    const seen = new Set<string>();
    return items.filter((i) => {
      const k = i.title.toLowerCase().replace(/\W+/g, " ").trim();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  } catch {
    return [];
  }
}

function safe<T>(f: () => T[]): T[] {
  try {
    return f();
  } catch {
    return [];
  }
}

/**
 * One Bing News search, for the per-question search of the event cards (bet-media/search.server.ts). It goes through
 * the same polite fetch as moreHeadlines above, so this host has one reader: one request at a time, and a refusal is
 * shared. The answer's status and feed text; a refusal's status comes back for the caller's own hold. Never throws.
 */
export async function bingNewsSearch(query: string): Promise<{ status: number | null; xml: string }> {
  try {
    const r = await politeFetch(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
    return { status: r.status, xml: r.status === 200 ? await r.text() : "" };
  } catch {
    return { status: null, xml: "" };
  }
}

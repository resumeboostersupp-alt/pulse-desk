// Rotten Tomatoes (rottentomatoes.com, public pages, no key): a film's Tomatometer (the share of critics' reviews
// counted as positive) and how many reviews it rests on, or its Popcornmeter (the share of verified ticket buyers who
// rated it 3.5 stars or more). Polymarket's '"<film>" Rotten Tomatoes Score?' and '"<film>" Popcornmeter Score?'
// questions, and Kalshi's KXRT... series ("<film> Rotten Tomatoes score?"), settle on the score shown on the film's
// page at a stated time, so this reader reads that page: the score now, the review count, and which of the
// question's ranges the score is in.
//
// Context only: a score moves as reviews arrive, most in the first days after reviews open and after release, and
// the question takes the score at its own check time. No chance is set.
//
// Two requests per film, each kept for 30 minutes: the site's search page (to find the film's page among films of
// the same name, by year) and the film's page, which embeds its scores as JSON ("media-scorecard-json"). Both answered
// a plain script request on 2026-12-02 with no challenge. Rotten Tomatoes' Terms and Policies (linked in its footer)
// should be assumed to restrict automated collection; this reads two pages per question for one person's own use.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { parseBand, inBand } from "./gas-prices.ts";

const SITE = "https://www.rottentomatoes.com";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const CACHE_MS = 30 * 60_000;

export type Meter = "critics" | "audience-verified" | "audience-all";
export type RtQuestion = { film: string; meter: Meter };
export type SearchHit = { href: string; name: string; year: number | null; score: number | null };
export type RtScores = {
  name: string;
  href: string;
  /** Release date shown on the page (the cinema window, or when the film was created on the site). */
  released: string | null;
  critics: { score: number | null; reviews: number; liked: number; notLiked: number } | null;
  audienceVerified: { score: number | null; count: string | null } | null;
  audienceAll: { score: number | null; count: string | null } | null;
};

/** Plain text from an HTML fragment. */
export function htmlText(s: string): string {
  return (s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A film title for comparing: lowercase, no accents, "&" as "and", punctuation dropped, a leading "the" dropped. */
export function filmKey(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

const TV = /\bseason\b|\bseries\b|\bepisode\b|\bS\d+\b|\bTV\b|\bshow\b/i;

/**
 * Whether a question asks for one film's Rotten Tomatoes score, and which meter. The film is the quoted name before
 * "Rotten Tomatoes" (or "Tomatometer", "Popcornmeter"), or the words before it when nothing is quoted. Refused: a
 * comparison between films, a TV season, Top Critics (a different score), anything but the score itself.
 */
export function matchRtQuestion(q: Pick<OutsideQuestion, "title" | "rules">): RtQuestion | null {
  const title = (q.title ?? "").replace(/[“”]/g, '"').trim();
  const rules = q.rules ?? "";
  const m = title.match(/^(?:will\s+)?(?:"([^"]{1,120})"|(.{1,120}?))\s+(?:on\s+)?(?:rotten tomatoes(?: \(?(?:tomatometer|popcornmeter)\)?)?|tomatometer|popcornmeter)\s+score\b\s*\??\s*(?::\s*(.{1,40}))?$/i);
  if (!m) return null;
  const film = (m[1] ?? m[2] ?? "").trim();
  if (!film || film.length < 2) return null;
  if (/\bvs\.?\b|\bversus\b|\bhigher\b|\blower\b|\bor\b.*\?|\bbetter\b|\bwhich\b|\bwhat\b|\bhow\b/i.test(film)) return null;
  if (TV.test(film) || /\b(?:season|tv series|episode)\b/i.test(rules)) return null;
  if (/top critics/i.test(`${title}\n${rules}`)) return null;
  const pop = /popcornmeter|audience score/i.test(title) || /popcornmeter|audience/i.test(rules) && !/tomatometer/i.test(rules);
  let meter: Meter = "critics";
  if (pop) meter = /all audiences/i.test(rules) && !/verified/i.test(rules) ? "audience-all" : "audience-verified";
  if (meter === "critics" && /popcornmeter|audience score/i.test(rules) && !/tomatometer/i.test(rules)) return null;
  return { film, meter };
}

/** The movies on a search page (the "Movies" group only; TV shows and people are left out). */
export function parseSearch(html: string): SearchHit[] {
  if (typeof html !== "string") return [];
  const start = html.search(/<search-page-result[^>]*type="movie"/);
  if (start < 0) return [];
  const end = html.indexOf("</search-page-result>", start);
  const seg = html.slice(start, end > 0 ? end : start + 60000);
  const out: SearchHit[] = [];
  for (const row of seg.split(/<search-page-media-row/).slice(1)) {
    const href = row.match(/href="https:\/\/www\.rottentomatoes\.com(\/m\/[a-z0-9_-]+)"[^>]*data-qa="info-name"/i)?.[1];
    const name = htmlText(row.match(/data-qa="info-name"[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? "");
    if (!href || !name) continue;
    const year = Number(row.match(/release-?year="(\d{4})"/)?.[1]);
    const score = row.match(/tomatometer-?score="(\d{1,3})"/)?.[1];
    out.push({ href, name, year: Number.isFinite(year) && year > 1900 ? year : null, score: score != null ? Number(score) : null });
  }
  return out;
}

/**
 * The one film a question means: the search hits whose title is the question's film, and of those the one released
 * in the question's closing year or the year before. Null when none or more than one is left.
 */
export function pickFilm(hits: SearchHit[], film: string, closesAt: string | null, now: number): SearchHit | null {
  const close = closesAt ? new Date(closesAt).getUTCFullYear() : new Date(now).getUTCFullYear();
  const isNear = (h: SearchHit) => h.year != null && (h.year === close || h.year === close - 1);
  // First the title word for word (a leading "The" counts: "Behemoth!" is not "The Behemoth"), then without it.
  const strict = (s: string) => (/^\s*the\b/i.test(s) ? "the " : "") + filmKey(s);
  for (const keyOf of [strict, filmKey]) {
    const key = keyOf(film);
    const near = hits.filter((h) => keyOf(h.name) === key && isNear(h));
    if (near.length === 1) return near[0];
    if (near.length > 1) return null;
  }
  return null;
}

const pctOf = (s: unknown): number | null => {
  const m = typeof s === "string" ? s.match(/^(\d{1,3})%$/) : null;
  return m ? Number(m[1]) : null;
};
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : Number(x) || 0);

/** The film page's scores, from its embedded scorecard JSON. Null when the page has none (a challenge page, say). */
export function parseFilmPage(html: string, href: string): RtScores | null {
  if (typeof html !== "string") return null;
  const raw = html.match(/id="media-scorecard-json"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) return null;
  let card: Record<string, unknown>;
  try {
    card = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!card || typeof card !== "object") return null;
  const overlay = (card.overlay ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const c = (overlay.criticsAll ?? card.criticsScore) as Record<string, unknown> | undefined;
  const critics = c && c.title === "Tomatometer" ? { score: pctOf(c.scorePercent), reviews: num(c.reviewCount), liked: num(c.likedCount), notLiked: num(c.notLikedCount) } : null;
  const aud = (o: Record<string, unknown> | undefined) => (o ? { score: pctOf(o.scorePercent), count: typeof o.bandedRatingCount === "string" ? o.bandedRatingCount : null } : null);
  let name = "";
  let released: string | null = null;
  try {
    const vanity = JSON.parse(html.match(/data-json="vanity"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "null");
    name = typeof vanity?.title === "string" ? vanity.title : "";
    released = typeof vanity?.lifecycleWindow?.date === "string" ? vanity.lifecycleWindow.date : null;
  } catch { /* fall back below */ }
  if (!name) name = htmlText(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").replace(/\s*\|\s*Rotten Tomatoes\s*$/i, "");
  return { name, href, released, critics, audienceVerified: aud(overlay.audienceVerified ?? (card.audienceScore as Record<string, unknown>)), audienceAll: aud(overlay.audienceAll) };
}

/** Which of the question's outcome labels the score is in, and how many labels were ranges at all. */
export function rangesHolding(score: number, outcomes: Array<{ label: string }>): { parsed: number; holding: string[] } {
  let parsed = 0;
  const holding: string[] = [];
  for (const o of outcomes ?? []) {
    const b = parseBand((o.label ?? "").replace(/%/g, ""));
    if (!b) continue;
    parsed++;
    if (inBand(score, b)) holding.push(o.label);
  }
  return { parsed, holding };
}

/** The read for a matched film. Pure. */
export function buildRtRead(q: OutsideQuestion, match: RtQuestion, s: RtScores, now: number): OutsideRead | null {
  const url = `${SITE}${s.href}`;
  const asOf = new Date(now).toISOString();
  const name = s.name || match.film;
  if (match.meter === "critics") {
    const c = s.critics;
    if (!c) return null;
    const base = {
      id: "rotten-tomatoes",
      source: "Rotten Tomatoes (Tomatometer)",
      url,
      label: `Rotten Tomatoes Tomatometer for ${name}${s.released ? ` (release ${s.released})` : ""}`,
      asOf,
    };
    if (c.score == null || c.reviews === 0) {
      return { ...base, value: `No Tomatometer yet (${c.reviews} review${c.reviews === 1 ? "" : "s"})`, detail: `Rotten Tomatoes shows no critics' score for ${name} yet; a score appears once enough reviews are in, usually when the review embargo lifts shortly before release. Until then there is nothing to compare with the question's ranges.` };
    }
    const { parsed, holding } = rangesHolding(c.score, q.outcomes ?? []);
    const where = parsed ? (holding.length ? `The score now is in "${holding.join('", "')}". ` : "The score now is in none of this question's ranges as listed. ") : "";
    const oneMore = c.reviews > 0 ? Math.round((c.liked / c.reviews - c.liked / (c.reviews + 1)) * 1000) / 10 : 0;
    // The page shows the share rounded to a whole number: 74 of 93 is 79.6%, shown as 80%, one negative review from 79%.
    const exact = c.reviews > 0 && c.liked + c.notLiked === c.reviews ? Math.round((c.liked / c.reviews) * 1000) / 10 : null;
    const rounded = exact != null && Math.abs(exact - c.score) >= 0.05 ? `Exactly, ${c.liked} of ${c.reviews} is ${exact}%, which the page shows rounded to ${c.score}%. ` : "";
    return {
      ...base,
      value: `${c.score}% from ${c.reviews} reviews (${c.liked} positive, ${c.notLiked} negative)`,
      detail:
        `The Tomatometer is the share of critics' reviews counted as positive. ${where}${rounded}` +
        `With ${c.reviews} reviews in, one more negative review would take about ${oneMore} points off. ` +
        `Scores move as reviews arrive, most in the first days after reviews open and after release, and the question takes the score at its own check time, so today's figure is a starting point, not the result.`,
    };
  }
  const a = match.meter === "audience-verified" ? s.audienceVerified : s.audienceAll;
  const which = match.meter === "audience-verified" ? "Verified Audiences" : "All Audiences";
  const base = { id: "rotten-tomatoes-popcornmeter", source: "Rotten Tomatoes (Popcornmeter)", url, label: `Rotten Tomatoes Popcornmeter (${which}) for ${name}`, asOf };
  if (!a || a.score == null) {
    return { ...base, value: `No ${which} Popcornmeter yet${a?.count ? ` (${a.count})` : ""}`, detail: `The Popcornmeter is the share of audience ratings of 3.5 stars or more; "Verified" counts only buyers of a ticket. It usually appears only after release, once enough ratings are in.` };
  }
  const { parsed, holding } = rangesHolding(a.score, q.outcomes ?? []);
  const where = parsed ? (holding.length ? `The score now is in "${holding.join('", "')}". ` : "The score now is in none of this question's ranges as listed. ") : "";
  return {
    ...base,
    value: `${a.score}%${a.count ? ` (${a.count})` : ""}`,
    detail: `The Popcornmeter is the share of audience ratings of 3.5 stars or more; "Verified" counts only buyers of a ticket. ${where}It moves most in the first days after release, while ratings are few, and the question takes the score at its own check time.`,
  };
}

const memo = new Map<string, { at: number; value: unknown }>();

async function getHtml(url: string, now: number): Promise<string | null> {
  const hit = memo.get(url);
  if (hit && now - hit.at < CACHE_MS) return hit.value as string;
  try {
    const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) return null;
    const text = await res.text();
    if (memo.size > 200) memo.clear();
    memo.set(url, { at: now, value: text });
    return text;
  } catch {
    return null;
  }
}

export const rottenTomatoesReader: OutsideReader = async (question, now) => {
  try {
    const match = matchRtQuestion(question);
    if (!match) return [];
    const search = await getHtml(`${SITE}/search?search=${encodeURIComponent(match.film)}`, now);
    if (!search) return [];
    const film = pickFilm(parseSearch(search), match.film, question.closesAt, now);
    if (!film) return [];
    const page = await getHtml(`${SITE}${film.href}`, now);
    if (!page) return [];
    const scores = parseFilmPage(page, film.href);
    if (!scores) return [];
    const read = buildRtRead(question, match, scores, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default rottenTomatoesReader;

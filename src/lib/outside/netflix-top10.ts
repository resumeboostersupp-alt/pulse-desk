// Netflix's own weekly Top 10 (netflix.com/tudum/top10, no key): the four worldwide lists (English films, non-English
// films, English TV, non-English TV) for each Monday-to-Sunday week, published on Tuesdays as one tab-separated file
// of every week since 2021 (/tudum/top10/data/all-weeks-global.tsv). For "top Netflix movie / show" and "#1 on
// Netflix" questions it gives the latest published week's ranking and views for each title the question names, and
// the week before.
//
// Context only. Netflix ranks by "views" (hours watched divided by running time) across the whole world; Kalshi's
// daily "Top Netflix movie on <date>?" questions and any question on the US list in the app are a different
// ranking, and a new release can top a list in its first days. The file is about 1 MB; it is read at most once every
// 6 hours. It answered a plain script request on 2026-12-02. Netflix publishes the files for download on the Top 10
// site; no term against reading them was seen there.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const DATA_URL = "https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv";
export const PAGE_URL = "https://www.netflix.com/tudum/top10";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/tab-separated-values, text/plain" };
const CACHE_MS = 6 * 3600_000;

export type Category = "Films (English)" | "Films (Non-English)" | "TV (English)" | "TV (Non-English)";
export type Row = { week: string; category: Category; rank: number; title: string; season: string | null; hours: number; views: number | null; weeks: number };
export type Weeks = { latest: string; previous: string | null; rows: Row[] };

const CATS = new Set<string>(["Films (English)", "Films (Non-English)", "TV (English)", "TV (Non-English)"]);

/** The latest two weeks of the all-weeks file (newest rows come first, but every row is checked). Null on any other shape. */
export function parseTop10(tsv: string): Weeks | null {
  if (typeof tsv !== "string") return null;
  const lines = tsv.split(/\r?\n/);
  const head = (lines[0] ?? "").split("\t");
  const at = (name: string) => head.indexOf(name);
  const iw = at("week"), ic = at("category"), ir = at("weekly_rank"), it = at("show_title"), is = at("season_title"), ih = at("weekly_hours_viewed"), iv = at("weekly_views"), iz = at("cumulative_weeks_in_top_10");
  if ([iw, ic, ir, it, ih].some((i) => i < 0)) return null;
  const all: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split("\t");
    if (c.length < head.length || !/^\d{4}-\d\d-\d\d$/.test(c[iw]) || !CATS.has(c[ic])) continue;
    const rank = Number(c[ir]);
    if (!(rank >= 1 && rank <= 10)) continue;
    const views = iv >= 0 && c[iv] !== "" && c[iv] !== "N/A" ? Number(c[iv]) : null;
    all.push({ week: c[iw], category: c[ic] as Category, rank, title: c[it], season: is >= 0 && c[is] && c[is] !== "N/A" ? c[is] : null, hours: Number(c[ih]) || 0, views: views != null && Number.isFinite(views) ? views : null, weeks: iz >= 0 ? Number(c[iz]) || 0 : 0 });
  }
  if (!all.length) return null;
  const weeks = [...new Set(all.map((r) => r.week))].sort().reverse();
  const latest = weeks[0];
  const previous = weeks[1] ?? null;
  return { latest, previous, rows: all.filter((r) => r.week === latest || r.week === previous) };
}

/** A title for comparing: lowercase, accents and punctuation dropped, "&" as "and", a leading "the" dropped. */
export function titleKey(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

export type NetflixQuestion = { kind: "film" | "tv" | "any"; daily: boolean; englishOnly: boolean | null };

const NOT_RANK = /earnings|subscri|stock|shares?\b|price|revenue|\bsay\b|mention|ad[- ]tier|acquir|\bbuy\b|merger|deal\b|lawsuit|\bban\b|password|outage|\bdown\b|release(?:d)? by|cancel|renew|emmy|oscar|golden globe|award|nominat|\bnew episode|\bceo\b|executive|resign|market cap|valuation|streamer|\bsong|\balbum|spotify/i;
// What a ranking question ranks: a film, a show, a title or the Top 10 itself, or something "on Netflix".
const LIST_WORDS = /\b(?:movies?|films?|shows?|series|tv|titles?|top (?:10|ten))\b|\bon netflix\b|most[- ](?:watched|viewed)/i;

/**
 * Whether a question asks which title ranks at the top of Netflix: the title names Netflix and a top place ("top",
 * "#1", "number one", "most watched"), and not the company (earnings, subscribers, prices) or a release date.
 */
export function matchNetflixQuestion(q: Pick<OutsideQuestion, "title" | "rules">): NetflixQuestion | null {
  const title = q.title ?? "";
  if (!/\bnetflix\b/i.test(title)) return null;
  if (!/\btop\b|#\s?1\b|\bnumber one\b|\bno\.? ?1\b|most[- ]watched|most[- ]viewed|\branks?\b|\branked\b/i.test(title)) return null;
  if (NOT_RANK.test(title) || !LIST_WORDS.test(title)) return null;
  const film = /\b(movie|film)s?\b/i.test(title);
  const tv = /\b(show|series|tv)\b/i.test(title);
  const kind = film && !tv ? "film" : tv && !film ? "tv" : "any";
  const daily = /\b(?:on|for) (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\btoday\b|\bdaily\b/i.test(title);
  const text = `${title}\n${q.rules ?? ""}`;
  const englishOnly = /non-english/i.test(text) ? false : /\benglish\b/i.test(text) ? true : null;
  return { kind, daily, englishOnly };
}

export type Placing = { label: string; now: Row | null; before: Row | null };

/** The title a yes/no question names: the quoted name, or the words in "Will <title> be #1 / top ... on Netflix". */
export function subjectOf(title: string): string | null {
  const t = (title ?? "").replace(/[“”]/g, '"');
  const quoted = t.match(/"([^"]{2,80})"/)?.[1];
  if (quoted) return quoted;
  return t.match(/^will (.{2,80}?) (?:be|rank|finish|top|stay|remain)\b.*\bnetflix\b/i)?.[1] ?? null;
}

/**
 * Each outcome's best row in the latest and previous week, in the question's kind of list. Labels that are not a
 * title ("Yes", "No", "Other") are left out; a yes/no question's title is looked up by the name its title gives.
 */
export function placings(weeks: Weeks, m: NetflixQuestion, outcomesIn: Array<{ label: string }>, title = ""): Placing[] {
  let outcomes = (outcomesIn ?? []).filter((o) => !/^(?:yes|no|other|others|none|any other|field)$/i.test((o.label ?? "").trim()));
  if (!outcomes.length) {
    const subject = subjectOf(title);
    outcomes = subject ? [{ label: subject }] : [];
  }
  const fits = (r: Row) => (m.kind === "any" || (m.kind === "film" ? r.category.startsWith("Films") : r.category.startsWith("TV"))) && (m.englishOnly == null || (m.englishOnly ? !r.category.includes("Non-English") : r.category.includes("Non-English")));
  const best = (week: string | null, key: string) => {
    if (!week || !key) return null;
    const hit = weeks.rows.filter((r) => r.week === week && fits(r) && (titleKey(r.title) === key || (r.season != null && titleKey(r.season) === key)));
    return hit.sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || a.rank - b.rank)[0] ?? null;
  };
  return outcomes.map((o) => {
    const key = titleKey((o.label ?? "").replace(/\s*\(.*\)\s*$/, ""));
    return { label: o.label, now: best(weeks.latest, key), before: best(weeks.previous, key) };
  });
}

const millions = (n: number | null) => (n == null ? "views not given" : `${(n / 1e6).toFixed(1)} million views`);
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The read for a matched question. Pure. */
export function buildNetflixRead(q: OutsideQuestion, weeks: Weeks, m: NetflixQuestion, now: number): OutsideRead {
  const lists = [...new Set(weeks.rows.filter((r) => r.week === weeks.latest).map((r) => r.category))].filter((c) => m.kind === "any" || (m.kind === "film" ? c.startsWith("Films") : c.startsWith("TV"))).filter((c) => m.englishOnly == null || (m.englishOnly ? !c.includes("Non-English") : c.includes("Non-English")));
  const tops = lists.map((c) => {
    const r = weeks.rows.find((x) => x.week === weeks.latest && x.category === c && x.rank === 1);
    return r ? `${c}: ${r.title} (${millions(r.views)})` : null;
  }).filter(Boolean);
  const ps = placings(weeks, m, q.outcomes ?? [], q.title ?? "").slice(0, 8);
  const lines = ps.map((p) => {
    const nowText = p.now ? `#${p.now.rank} in ${p.now.category}${p.now.season && p.now.season !== p.now.title ? ` (${p.now.season})` : ""}, ${millions(p.now.views)}` : "not in this week's lists under that name";
    const beforeText = p.before ? `; the week before #${p.before.rank}, ${millions(p.before.views)}` : "";
    return `${p.label.replace(/\s*\(.*\)\s*$/, "")}: ${nowText}${beforeText}`;
  });
  const weekEnd = dayName(weeks.latest);
  const differs = m.daily
    ? "This question asks about one day; Netflix's own list is for a whole week and the whole world, so a title can lead the week and still lose a single day (or the US list) to a new release. "
    : /tudum|netflix\.com\/tudum|top10/i.test(q.rules ?? "")
      ? "These are the lists the question's rules point to. "
      : "Check the question's rules: if it settles on another list (a country, a single day, or a third-party tracker), the ranking can differ. ";
  return {
    id: "netflix-top10",
    source: "Netflix Top 10 (netflix.com/tudum)",
    url: PAGE_URL,
    label: `Netflix's worldwide Top 10, week to Sunday ${weekEnd}`,
    value: tops.join("; ") || "no list of this kind this week",
    detail:
      `${lines.length ? `${lines.join(". ")}. ` : ""}` +
      `Netflix ranks titles by "views": hours watched worldwide from Monday to Sunday divided by the running time, and publishes each week's lists on the Tuesday after. ${differs}` +
      `Last week's ranking is context, not a forecast: big new releases usually go straight in near the top.`,
    asOf: new Date(now).toISOString(),
  };
}

let cache: { at: number; weeks: Weeks } | null = null;

/** The all-weeks file, read at most once every 6 hours. Never throws: a failure gives null (and is not kept). */
export async function loadTop10(now: number): Promise<Weeks | null> {
  if (cache && now - cache.at < CACHE_MS) return cache.weeks;
  try {
    const res = await politeFetch(DATA_URL, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || /html|json/i.test(res.headers.get("content-type") ?? "")) return null;
    const weeks = parseTop10(await res.text());
    if (weeks) cache = { at: now, weeks };
    return weeks;
  } catch {
    return null;
  }
}

export const netflixTop10Reader: OutsideReader = async (question, now) => {
  try {
    const m = matchNetflixQuestion(question);
    if (!m) return [];
    const weeks = await loadTop10(now);
    if (!weeks) return [];
    return [buildNetflixRead(question, weeks, m, now)];
  } catch {
    return [];
  }
};

export default netflixTop10Reader;

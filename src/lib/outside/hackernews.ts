// Hacker News (a technology news forum run by Y Combinator) through its public Algolia search, no key needed.
// For technology, AI and company questions only: how many stories in the last 14 days name the question's key
// names in their headline, and the three with the most votes. Context only: forum attention is not a forecast.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const DAYS = 14;

/** Categories this reader speaks to. Anything else (politics, sport, weather, economics…) is left alone. */
const CATEGORY = /\b(tech|technology|science\s*(&|and)\s*tech\w*|ai|artificial intelligence|companies|company|business)\b/i;
/** Business questions must also name a technology company or product; technology questions any name below or a product name. */
const TECH = /(?<![\p{L}\p{N}])(OpenAI|Anthropic|Claude|ChatGPT|GPT-?[\d.o]+\w*|Gemini|DeepMind|Google|Alphabet|Apple|iPhone|Microsoft|Meta|Llama|Nvidia|NVIDIA|AMD|Intel|TSMC|Tesla|SpaceX|Starship|Starlink|xAI|Grok|Amazon|AWS|Netflix|Mistral|DeepSeek|Qwen|Perplexity|Cursor|GitHub|Linux|Rust|Python|Bitcoin|Ethereum|Waymo|Neuralink|Samsung|Huawei|ByteDance|TikTok|Oracle|Salesforce|Palantir|Broadcom|Qualcomm|Arm|IBM|Cerebras|CoreWeave|Figma|Stripe|Databricks|Coinbase|Robinhood|Reddit|Twitter|Bluesky|Discord|Valve|Steam|Nintendo|Sony|PlayStation|Xbox|Firefox|Mozilla|Chrome|Android|Windows|macOS|iOS|Vision Pro|Sora|Veo|Midjourney|Hugging Face|AGI|LLM)(?![\p{L}\p{N}])/gu;

const NOT_NAMES = new Set(
  "Will Who What Which When Where How Does Do Did Is Are Can The A An Before After By In On At Of For To And Or Next New Top Best Most More Than Over Under Above Below End Yes No January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec Q1 Q2 Q3 Q4 US USA UK EU AI CEO IPO".split(" "),
);

/** Whether this reader may speak to the question: a technology-type category and a technology name in the title. */
export function hnApplies(q: Pick<OutsideQuestion, "title" | "category">): boolean {
  if (!CATEGORY.test(q.category ?? "")) return false;
  return keyNames(q.title).length > 0;
}

/**
 * The names to search for: technology names from the known list first (in title order), then for technology
 * categories nothing else. Up to two, so the search stays narrow (every name must appear in a headline).
 */
export function keyNames(title: string): string[] {
  const found: string[] = [];
  for (const m of title.matchAll(TECH)) {
    const name = m[1];
    if (NOT_NAMES.has(name)) continue;
    // "Gemini" is also a crypto exchange (listed as GEMI); take it only beside an AI or Google word.
    if (name === "Gemini" && !/\b(Google|DeepMind|Alphabet|AI|model|LLM|chatbot|Ultra|Pro|Flash)\b/.test(title)) continue;
    if (!found.some((f) => f.toLowerCase() === name.toLowerCase())) found.push(name);
  }
  return found.slice(0, 2);
}

export type HnHit = { title: string; points: number; comments: number; id: string; createdAt: string; url: string | null };

/** Stories from an Algolia HN response. */
export function parseHn(json: unknown): { total: number; hits: HnHit[] } | null {
  const j = json as { nbHits?: unknown; hits?: unknown };
  if (!j || typeof j.nbHits !== "number" || !Array.isArray(j.hits)) return null;
  const hits: HnHit[] = [];
  for (const h of j.hits as Array<Record<string, unknown>>) {
    if (!h || typeof h.title !== "string" || typeof h.objectID !== "string" || typeof h.created_at !== "string") continue;
    hits.push({
      title: h.title,
      points: typeof h.points === "number" ? h.points : 0,
      comments: typeof h.num_comments === "number" ? h.num_comments : 0,
      id: h.objectID,
      createdAt: h.created_at,
      url: typeof h.url === "string" ? h.url : null,
    });
  }
  return { total: j.nbHits, hits };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Names that are also ordinary words ("a robot arm", "the meta"): a headline must write them capitalised. */
const COMMON_WORD = new Set(["Arm", "Rust", "Meta", "Steam", "Valve", "Chrome", "Windows", "Cursor", "Oracle", "Apple", "Amazon", "Discord", "Stripe", "Sora", "Veo", "Grok", "Alphabet", "Intel", "Llama", "Python"]);

export function isCommonWord(name: string): boolean {
  return COMMON_WORD.has(name);
}

/** Keep only stories whose headline names every search name as a whole word (capitalised, for names that are also words). */
export function matching(hits: HnHit[], names: string[]): HnHit[] {
  const res = names.map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, COMMON_WORD.has(n) ? "u" : "iu"));
  return hits.filter((h) => res.every((re) => re.test(h.title)));
}

export function topByPoints(hits: HnHit[], n = 3): HnHit[] {
  return [...hits].sort((a, b) => b.points - a.points || b.comments - a.comments).slice(0, n);
}

/** The reads for a parsed search: one count, then each of the top stories. Pure. */
export function hnReads(names: string[], total: number, sampled: number, hits: HnHit[], now: number): OutsideRead[] {
  const kept = matching(hits, names);
  if (!kept.length) return [];
  const asOf = new Date(now).toISOString();
  const query = names.join(" ");
  // Algolia's count can include near spellings; when every fetched story was checked, the checked count is exact.
  // When the search had more stories than were fetched, Algolia's total is used, except for names that are also
  // ordinary words: its total ignores case, so only the checked stories are counted, as a floor.
  const floorOnly = sampled < total && names.some(isCommonWord);
  const count = sampled >= total || floorOnly ? kept.length : total;
  const top = topByPoints(kept);
  const reads: OutsideRead[] = [
    {
      id: "hn-stories",
      source: "Hacker News (tech forum)",
      url:
        `https://hn.algolia.com/?dateRange=custom&dateStart=${Math.floor(now / 1000) - DAYS * 86400}&dateEnd=${Math.floor(now / 1000)}` +
        `&query=${encodeURIComponent(query)}&sort=byPopularity&type=story`,
      label: `Hacker News stories in the last ${DAYS} days naming ${names.join(" and ")}`,
      value: `${floorOnly ? "at least " : ""}${count} ${count === 1 ? "story" : "stories"}${sampled < total && !floorOnly ? " (about)" : ""}`,
      detail:
        `How much the technology crowd on Hacker News has been talking about this. ` +
        `It measures attention, not what will happen, and the forum leans toward programmers and startups.`,
      asOf,
    },
  ];
  for (const h of top) {
    reads.push({
      id: "hn-top-story",
      source: "Hacker News (tech forum)",
      url: `https://news.ycombinator.com/item?id=${h.id}`,
      label: "A most-voted recent story",
      value: h.title,
      detail: `${h.points} ${h.points === 1 ? "vote" : "votes"} and ${h.comments} ${h.comments === 1 ? "comment" : "comments"}, posted ${h.createdAt.slice(0, 10)}. Discussion only, not a forecast.`,
      asOf: h.createdAt,
    });
  }
  return reads;
}

export const hackerNews: OutsideReader = async (question, now) => {
  try {
    if (!hnApplies(question)) return [];
    const all = keyNames(question.title);
    // Both names first (narrowest); when no headline names both, the first name alone. At most two requests.
    for (const names of all.length > 1 ? [all, all.slice(0, 1)] : [all]) {
      const parsed = await search(names, now);
      if (!parsed) return [];
      const reads = hnReads(names, parsed.total, parsed.hits.length, parsed.hits, now);
      if (reads.length) return reads;
    }
    return [];
  } catch {
    return [];
  }
};

async function search(names: string[], now: number): Promise<{ total: number; hits: HnHit[] } | null> {
  const since = Math.floor(now / 1000) - DAYS * 86400;
  const url =
    `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(names.join(" "))}` +
    `&tags=story&numericFilters=${encodeURIComponent(`created_at_i>${since}`)}` +
    `&restrictSearchableAttributes=title&typoTolerance=false&hitsPerPage=200`;
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  return parseHn(await r.json());
}

export default hackerNews;

/**
 * One story search by words, for the per-question search of the event cards (bet-media/search.server.ts): this
 * module is the site's reader for this host. The answer's status and parsed body; never throws.
 */
export async function hnStorySearch(query: string, now: number): Promise<{ status: number | null; body: unknown }> {
  try {
    const since = Math.floor(now / 1000) - DAYS * 86400;
    const r = await fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&numericFilters=${encodeURIComponent(`created_at_i>${since}`)}&restrictSearchableAttributes=title&typoTolerance=false&hitsPerPage=30`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
    if (r.status !== 200) {
      await r.body?.cancel().catch(() => undefined);
      return { status: r.status, body: null };
    }
    return { status: 200, body: await r.json().catch(() => null) };
  } catch {
    return { status: null, body: null };
  }
}

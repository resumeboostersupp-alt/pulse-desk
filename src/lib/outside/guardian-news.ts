// Headlines from The Guardian's Open Platform content search, in the shape the headline box counts (MediaItem). Needs a
// free developer key in GUARDIAN_API_KEY; with none set, it returns [] at once and sends nothing.
//
// Sign-up: https://open-platform.theguardian.com/access/ ("Register developer key"). The developer key is "for any
// non-commercial usage of the content": up to 1 call per second and up to 500 calls a day (that page, read
// 2026-12-02). This helper allows itself 450 calls a UTC day, at least 1.1 seconds apart, and keeps each query's
// answer for 6 hours; past the allowance it returns [] rather than ask.
//
// Endpoint and response, from the published documentation (https://open-platform.theguardian.com/documentation/search,
// source text at github.com/guardian/open-platform-site, documentation/md/content_search.md and common.md):
//   GET https://content.guardianapis.com/search?q=…&from-date=YYYY-MM-DD&order-by=newest&page-size=1..50&api-key=…
//   { "response": { "status": "ok", "userTier": "developer", "total": 1, …, "results": [ { "id": "…",
//     "type": "article", "sectionId": "world", "sectionName": "World news", "webPublicationDate": "2022-10-21T14:06:14Z",
//     "webTitle": "…", "webUrl": "https://www.theguardian.com/…", "apiUrl": "https://content.guardianapis.com/…", … } ] } }
// The documentation names the key only as the "api-key" parameter, so it goes in the query string. That URL is never
// returned, logged or put in an error; the links handed back are the articles' own webUrl pages.
//
// Not confirmed from documentation: the Open Platform terms page (theguardian.com/open-platform/terms-and-conditions)
// refused a plain request (403) and was not read; a secondary source says its section 6(g) bars using content for
// "machine learning, text mining, and data analysis". The headline box counts headlines by wording, which may fall
// under that. Read section 6 before setting the key. The same terms are quoted elsewhere as "you must not keep any OP
// Content for longer than 24 hours"; the 6-hour memory here is inside that.
// REVIEWER VERDICT (2026-12-02): endpoint, parameters and shape confirmed against content_search.md on the gh-pages
// branch; DO NOT WIRE until the owner has read section 6(g), because the headline box sorts headlines by their
// wording ("likely"/"unlikely" counts), which is the kind of data analysis that clause is reported to bar.
import type { MediaItem } from "../bet-media.ts";
import { aboutQuery } from "./news-feeds.ts";
import { isoOf, makeGate, openableUrl, plainQuery, type NewsDeps } from "./news-budget.ts";
import { stampReaderLater } from "../reader-stamp.ts";

export const GUARDIAN_ENV = "GUARDIAN_API_KEY";
const ENDPOINT = "https://content.guardianapis.com/search";
const gate = makeGate({ perDay: 450, minGapMs: 1100, cacheMs: 6 * 3600_000 });

/** Items of a documented /search response that name the query in their headline. [] for any shape not recognised. */
export function parseGuardian(body: unknown, query: string, key = ""): MediaItem[] {
  const r = (body as { response?: { status?: unknown; results?: unknown } } | null)?.response;
  if (!r || r.status !== "ok" || !Array.isArray(r.results)) return [];
  const out: MediaItem[] = [];
  for (const x of r.results as Array<Record<string, unknown>>) {
    if (!x || typeof x !== "object") continue;
    const title = typeof x.webTitle === "string" ? x.webTitle.replace(/\s+/g, " ").trim() : "";
    const url = openableUrl(x.webUrl, key, /(^|\.)theguardian\.com$/i);
    const date = isoOf(x.webPublicationDate);
    if (!title || !url || !date) continue;
    if (query && !aboutQuery(title, query)) continue;
    out.push({ title, outlet: "The Guardian", url, date });
  }
  return out;
}

/** The request address. Holds the key: used only for the fetch, never returned to a caller or logged. */
function requestUrl(q: string, now: number, key: string): string {
  const from = new Date(now - 14 * 86_400_000).toISOString().slice(0, 10);
  const p = new URLSearchParams({ q, "from-date": from, "order-by": "newest", "page-size": "50", "api-key": key });
  return `${ENDPOINT}?${p.toString()}`;
}

/** Recent Guardian headlines about a query (last 14 days). Never throws; [] with no key, past the allowance, or on any failure. */
export async function guardianHeadlines(query: string, now: number = Date.now(), deps: NewsDeps = {}): Promise<MediaItem[]> {
  try {
    const key = ((deps.env ?? process.env)[GUARDIAN_ENV] ?? "").trim();
    if (!key) return [];
    const q = plainQuery(query, 200);
    if (!q) return [];
    const kept = gate.cached(q, now);
    if (kept) return kept;
    if (!gate.take(now)) return [];
    const res = await (deps.fetch ?? fetch)(requestUrl(q, now, key), { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    gate.note(res.status, now);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return [];
    }
    const items = parseGuardian(await res.json().catch(() => null), q, key);
    // A good answer: the source watch reads this stamp's age (reader-stamp.ts).
    stampReaderLater("guardian");
    gate.keep(q, now, items);
    return items;
  } catch {
    return [];
  }
}

export const guardianGate = gate;

import { ensureEnvAliases } from "./env-alias.ts";
// Headlines from the GNews search API, in the shape the headline box counts (MediaItem). Needs a free key in
// GNEWS_API_KEY (https://gnews.io/register); with none set, it returns [] at once and sends nothing.
//
// Free plan (https://gnews.io/pricing, read 2026-12-02): 100 requests a day, up to 10 articles a request, a 12-hour
// delay on articles, "for personal, academic, evaluation, and other non-commercial projects"; "CORS for localhost only"
// limits browsers, not a server. This helper allows itself 90 calls a UTC day, at least 1 second apart, and keeps each
// query's answer for 6 hours. Because of the 12-hour delay it adds nothing for the last half-day.
//
// Endpoint and response, from the published documentation:
//   https://docs.gnews.io/endpoints/search-endpoint — GET https://gnews.io/api/v4/search with q (up to 200
//   characters; AND, OR, NOT and quotes are operators), lang, max, from (ISO 8601), sortby ("publishedAt").
//   https://docs.gnews.io/authentication — the key may go in the "apikey" query parameter or the "X-Api-Key" header;
//   it is sent in the header here, so no URL ever holds it.
//   https://docs.gnews.io/json-response — { "totalArticles": n, "articles": [ { "id", "title", "description",
//   "content", "url", "image", "publishedAt" (UTC ISO 8601), "lang", "source": { "id", "name", "url", "country" } } ],
//   plus "information" and "articlesRemovedFromResponse" on the free plan }.
import type { MediaItem } from "../bet-media.ts";
import { aboutQuery } from "./news-feeds.ts";
import { isoOf, makeGate, openableUrl, plainQuery, type NewsDeps } from "./news-budget.ts";
import { stampReaderLater } from "../reader-stamp.ts";
import { takeGnews, type QuotaTake } from "./gnews-quota.ts";

export const GNEWS_ENV = "GNEWS_API_KEY";
const ENDPOINT = "https://gnews.io/api/v4/search";
const gate = makeGate({ perDay: 90, minGapMs: 1000, cacheMs: 6 * 3600_000 });

/** Items of a documented search response that name the query in their headline. [] for any shape not recognised. */
export function parseGnews(body: unknown, query: string, key = ""): MediaItem[] {
  const b = body as { articles?: unknown } | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.articles)) return [];
  const out: MediaItem[] = [];
  for (const a of b.articles as Array<Record<string, unknown>>) {
    if (!a || typeof a !== "object") continue;
    const title = typeof a.title === "string" ? a.title.replace(/\s+/g, " ").trim() : "";
    const url = openableUrl(a.url, key);
    const date = isoOf(a.publishedAt);
    if (!title || !url || !date) continue;
    if (query && !aboutQuery(title, query)) continue;
    const src = a.source as { name?: unknown } | undefined;
    const outlet = typeof src?.name === "string" && src.name.trim() ? src.name.trim() : "Unknown outlet";
    out.push({ title, outlet, url, date });
  }
  return out;
}

/** Recent GNews headlines about a query (last 14 days). Never throws; [] with no key, past the allowance, or on any failure. */
export async function gnewsHeadlines(query: string, now: number = Date.now(), deps: NewsDeps & { quota?: QuotaTake } = {}): Promise<MediaItem[]> {
  try {
    ensureEnvAliases();
    const key = ((deps.env ?? process.env)[GNEWS_ENV] ?? "").trim();
    if (!key) return [];
    const q = plainQuery(query, 200);
    if (!q) return [];
    const kept = gate.cached(q, now);
    if (kept) return kept;
    if (!gate.take(now)) return [];
    // The shared database count for every caller and instance (gnews-quota.ts); the in-memory gate above is this
    // instance's pace and its fallback when there is no database.
    if (!(await (deps.quota ?? ((t: number) => takeGnews(t)))(now))) return [];
    const from = new Date(now - 14 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const p = new URLSearchParams({ q, lang: "en", max: "10", sortby: "publishedAt", from });
    const res = await (deps.fetch ?? fetch)(`${ENDPOINT}?${p.toString()}`, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0", "X-Api-Key": key }, signal: AbortSignal.timeout(8000) });
    gate.note(res.status, now);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return [];
    }
    const items = parseGnews(await res.json().catch(() => null), q, key);
    // A good answer: the source watch reads this stamp's age (reader-stamp.ts).
    stampReaderLater("gnews");
    gate.keep(q, now, items);
    return items;
  } catch {
    return [];
  }
}

export const gnewsGate = gate;

// Headlines from the New York Times Article Search API, in the shape the headline box counts (MediaItem). Needs a free
// key in NYT_API_KEY (an app with the Article Search API enabled at https://developer.nytimes.com/get-started); with
// none set, it returns [] at once and sends nothing.
//
// Free tier: NYT's developer FAQ (https://developer.nytimes.com/faq) states the call limits; the page is drawn by a
// script and could not be read here. The figures widely quoted from it, 500 calls a day and 5 a minute ("sleep 12
// seconds between calls"), are NOT confirmed. This helper allows itself 400 calls a UTC day, at least 12 seconds
// apart, and keeps each query's answer for 6 hours; a call that would come sooner returns [] rather than wait.
//
// Endpoint and response, from NYT's published OpenAPI description (github.com/nytimes/public_api_specs,
// article_search/article_search_v2.json): host api.nytimes.com, base /svc/search/v2, GET /articlesearch.json with q,
// begin_date (YYYYMMDD), sort ("newest"), page (10 results a page); the key is the "api-key" query parameter (the only
// way the description gives). Each doc carries "web_url", "headline": { "main" }, "pub_date", "source". The envelope
// is { "status": "OK", "copyright": …, "response": { "docs": [ … ], "meta" | "metadata": { … } } } (the description
// itself lists only "response" with "docs" and "meta", checked 2026-12-02 by the reviewer): only "docs" is
// read, since reports differ on the name of the count object. The request URL holds the key and is never returned,
// logged or put in an error.
//
// Terms (developer.nytimes.com/terms, not read here: same script-drawn site). Secondary sources agree the API is for
// non-commercial use only, and NYT's general terms exclude use "in connection with the development of any software
// program" (including model training) from non-commercial use without written consent; showing headlines is not that.
// Attribution to The New York Times is
// expected wherever its content is shown; the headline box names the outlet on every headline.
import type { MediaItem } from "../bet-media.ts";
import { aboutQuery } from "./news-feeds.ts";
import { isoOf, makeGate, openableUrl, plainQuery, type NewsDeps } from "./news-budget.ts";
import { stampReaderLater } from "../reader-stamp.ts";

export const NYT_ENV = "NYT_API_KEY";
const ENDPOINT = "https://api.nytimes.com/svc/search/v2/articlesearch.json";
const gate = makeGate({ perDay: 400, minGapMs: 12_000, cacheMs: 6 * 3600_000 });

/** Items of a documented Article Search response that name the query in their headline. [] for any shape not recognised. */
export function parseNyt(body: unknown, query: string, key = ""): MediaItem[] {
  const b = body as { status?: unknown; response?: { docs?: unknown } } | null;
  // The published OpenAPI description has no top-level "status" (live answers carry "status": "OK"), so a missing status
  // is accepted and only a status other than "OK" is refused.
  if (!b || typeof b !== "object" || (b.status !== undefined && b.status !== "OK") || !Array.isArray(b.response?.docs)) return [];
  const out: MediaItem[] = [];
  for (const d of b.response.docs as Array<Record<string, unknown>>) {
    if (!d || typeof d !== "object") continue;
    const head = d.headline as { main?: unknown } | undefined;
    const title = typeof head?.main === "string" ? head.main.replace(/\s+/g, " ").trim() : "";
    const url = openableUrl(d.web_url, key, /(^|\.)nytimes\.com$/i);
    const date = isoOf(d.pub_date);
    if (!title || !url || !date) continue;
    if (query && !aboutQuery(title, query)) continue;
    const source = typeof d.source === "string" && d.source.trim() ? d.source.trim() : "The New York Times";
    out.push({ title, outlet: source, url, date });
  }
  return out;
}

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");

/** Recent NYT headlines about a query (last 14 days). Never throws; [] with no key, past the allowance, or on any failure. */
export async function nytHeadlines(query: string, now: number = Date.now(), deps: NewsDeps = {}): Promise<MediaItem[]> {
  try {
    const key = ((deps.env ?? process.env)[NYT_ENV] ?? "").trim();
    if (!key) return [];
    const q = plainQuery(query, 200);
    if (!q) return [];
    const kept = gate.cached(q, now);
    if (kept) return kept;
    if (!gate.take(now)) return [];
    const p = new URLSearchParams({ q, begin_date: ymd(now - 14 * 86_400_000), sort: "newest", "api-key": key });
    const res = await (deps.fetch ?? fetch)(`${ENDPOINT}?${p.toString()}`, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    gate.note(res.status, now);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return [];
    }
    const items = parseNyt(await res.json().catch(() => null), q, key);
    // A good answer: the source watch reads this stamp's age (reader-stamp.ts).
    stampReaderLater("nyt");
    gate.keep(q, now, items);
    return items;
  } catch {
    return [];
  }
}

export const nytGate = gate;

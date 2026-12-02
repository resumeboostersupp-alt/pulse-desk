// The keyed headline searches together: The Guardian, the New York Times and GNews, each used only when its key is
// set (GUARDIAN_API_KEY, NYT_API_KEY, GNEWS_API_KEY). With no key set this returns [] and sends nothing. NewsAPI.org is
// left out on purpose: its free Developer plan "may be used for development and testing in a development environment
// only" and "cannot be used in a staging or production environment" (https://newsapi.org/pricing, read 2026-12-02).
// Not an OutsideReader: the items join the existing headline box, which does its own counting.
import type { MediaItem } from "../bet-media.ts";
import { guardianHeadlines } from "./guardian-news.ts";
import { nytHeadlines } from "./nyt-news.ts";
import { gnewsHeadlines } from "./gnews-news.ts";
import type { NewsDeps } from "./news-budget.ts";

/** Headlines from every keyed source that has a key, asked at once, duplicates (same headline) dropped. Never throws. */
export async function keyedHeadlines(query: string, now: number = Date.now(), deps: NewsDeps = {}): Promise<MediaItem[]> {
  try {
    const lists = await Promise.all([guardianHeadlines(query, now, deps), nytHeadlines(query, now, deps), gnewsHeadlines(query, now, deps)].map((p) => p.catch(() => [] as MediaItem[])));
    const seen = new Set<string>();
    return lists.flat().filter((i) => {
      const k = i.title.toLowerCase().replace(/\W+/g, " ").trim();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  } catch {
    return [];
  }
}

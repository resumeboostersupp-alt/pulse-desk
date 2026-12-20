// The stored headlines read for catalyst dates (media7; pure rules in news-dates.ts). Store only: one query on
// news_items (its 180-day window), no outside host.
import type { Sql } from "../db.ts";
import { newsDates, type DatedStory, type NewsDate } from "./news-dates.ts";

const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : Date.parse(String(v)));

/** Future PDUFA dates and S&P index changes the stored stories state, as of `today` (New York day). */
export async function storedNewsDates(sql: Sql, today: string, nowMs = Date.now()): Promise<NewsDate[]> {
  const since = new Date(nowMs - 180 * 86_400_000).toISOString();
  const rows = await sql<{ title: string; snippet: string | null; url: string; at: unknown; source: string; tickers: string[] | null }>`
    select title, snippet, url, coalesce(published, fetched) as at, source, tickers from news_items
    where fetched > ${since}::timestamptz and cardinality(tickers) > 0
      and (title ~* 'pdufa|prescription drug user fee' or snippet ~* 'pdufa|prescription drug user fee' or title ~* 's&p (500|midcap 400|smallcap 600)')
    limit 5000`;
  const stories: DatedStory[] = rows.map((r) => ({ title: r.title, snippet: r.snippet, url: r.url, at: new Date(ms(r.at)).toISOString(), source: r.source, tickers: r.tickers ?? [] }));
  return newsDates(stories, today);
}

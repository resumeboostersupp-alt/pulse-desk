import type { Sql } from "@/lib/db";
import { parseFeed, queryFor, readMedia, type MediaRead } from "@/lib/bet-media";
import { moreHeadlines } from "@/lib/outside/news-feeds";

const HOURS = 6;

/** Recent headlines about one question, from a public news search feed, kept for six hours. null when the feed did not answer. */
export async function betMedia(sql: Sql, venue: string, key: string, title: string, labels: string[]): Promise<MediaRead | null> {
  const id = `media:${venue}:${key}`.slice(0, 200);
  const [kept] = await sql<{ value: MediaRead | string; age: number }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = ${id}`;
  const old = kept ? ((typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as MediaRead) : null;
  if (old && Number(kept.age) < HOURS) return old;
  const q = queryFor(title);
  if (q.split(" ").length < 2) return old;
  try {
    const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:14d`)}&hl=en-US&gl=US&ceid=US:en`, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/rss+xml, application/xml" }, signal: AbortSignal.timeout(9000) });
    // Two more public feeds are asked alongside; either may come back empty without holding up the first.
    const more = await Promise.race([moreHeadlines(q).catch(() => []), new Promise<[]>((resolve) => setTimeout(() => resolve([]), 9000))]);
    if (!res.ok && more.length === 0) return old;
    const fresh = readMedia([...(res.ok ? parseFeed(await res.text()) : []), ...more], labels, Date.now());
    await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return fresh;
  } catch {
    return old;
  }
}

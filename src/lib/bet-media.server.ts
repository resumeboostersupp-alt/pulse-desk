import type { Sql } from "@/lib/db";
import { parseFeed, queryFor, readMedia, type MediaRead } from "@/lib/bet-media";
import { moreHeadlines } from "@/lib/outside/news-feeds";
import { isMediaRead, keepOld, parseKept, sharedFill } from "@/lib/bets-guard";
import { keyedHeadlines } from "@/lib/outside/keyed-news";
import type { GnCaller } from "@/lib/outside/google-news";

const HOURS = 6;
const fills = new Map<string, Promise<MediaRead | null>>();

/** A kept read whose headlines a page can show: a title, a link, an outlet and a date that parses. */
function cleanKept(value: unknown): MediaRead | null {
  const kept = parseKept(value, isMediaRead);
  if (!kept) return null;
  const headlines = (kept.headlines as MediaRead["headlines"]).filter((h) => h != null && typeof h.title === "string" && typeof h.url === "string" && typeof h.outlet === "string" && Number.isFinite(Date.parse(h.date)));
  const named = (kept.named as MediaRead["named"]).filter((n) => n != null && typeof n.label === "string" && typeof n.headlines === "number");
  return { ...(kept as MediaRead), headlines, named };
}

/**
 * A Google News search feed for `query` over the last `days`, through the site's one Google News reader
 * (outside/google-news.server.ts: one budget, one cache and one pause for every caller; media5). Used by the bet
 * question search, the Commodities supply-shock watch, NFL role news and this file's question box. Resolves to null
 * when nothing may be asked now and nothing is kept (paused, over budget) or the request did not complete.
 */
export async function googleNewsSearch(query: string, days: number, opts: { caller: GnCaller; sql?: Sql; fetch?: typeof fetch }): Promise<Response | null> {
  try {
    const sql = opts.sql ?? (await (await import("@/lib/db")).getSql());
    const { googleNewsFeed } = await import("@/lib/outside/google-news.server");
    return await googleNewsFeed(sql, opts.caller, query, days, { fetch: opts.fetch });
  } catch {
    return null;
  }
}

/** Recent headlines about one question, from a public news search feed, kept for six hours. null when the feed did not answer. */
export function betMedia(sql: Sql, venue: string, key: string, title: string, labels: string[]): Promise<MediaRead | null> {
  const id = `media:${venue}:${key}`.slice(0, 200);
  // Two visitors opening the same question at once share one search.
  return sharedFill(fills, id, () => fillMedia(sql, id, title, labels));
}

async function fillMedia(sql: Sql, id: string, title: string, labels: string[]): Promise<MediaRead | null> {
  const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = ${id}`;
  // A kept entry that is not the right shape (or not JSON at all) is read as missing.
  const old = cleanKept(kept?.value);
  if (old && Number(kept?.age) < HOURS) return old;
  const q = queryFor(title);
  if (q.split(" ").length < 2) return old;
  try {
    // Two more public feeds are asked alongside, at the same time; either may come back empty without holding up the first.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const morePromise = Promise.race([Promise.all([moreHeadlines(q), keyedHeadlines(q)]).then((r) => r.flat()).catch(() => []), new Promise<[]>((resolve) => { timer = setTimeout(() => resolve([]), 9000); })]).finally(() => clearTimeout(timer));
    // The question box reads only what another caller already searched (its share of the shared budget is 0).
    const res = await googleNewsSearch(q, 14, { caller: "bet-media", sql });
    const more = await morePromise;
    const text = res?.ok ? await res.text().catch(() => "") : "";
    if (res && !res.ok) await res.body?.cancel().catch(() => undefined);
    // Nothing answered: what was found before stands.
    if (!text && more.length === 0) return old;
    const fresh = readMedia([...(text ? parseFeed(text) : []), ...more], labels, Date.now());
    // Stale while error: a feed that answered with an empty page must not wipe the headlines found an hour ago.
    if (keepOld(fresh, old, Number(kept?.age), (x) => x.found === 0)) return old;
    await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return fresh;
  } catch {
    return old;
  }
}

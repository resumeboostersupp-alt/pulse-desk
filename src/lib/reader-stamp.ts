// A reader that the connection check never probes (it is rationed, or keyed and paced) says when it last got a good
// answer by writing kv "reader-ok:<id>". The source watch reads that row's age (STORES in source-watch.server.ts), so a
// reader that has silently stopped working is caught after a week. One small upsert; never throws.
import type { Sql } from "./db.ts";

export const READER_IDS = ["nws-cli", "nyt", "gnews", "guardian", "alpha-vantage", "sec-efts"] as const;
export type ReaderId = (typeof READER_IDS)[number];

export const readerKey = (id: ReaderId) => `reader-ok:${id}`;

/** Records that this reader just got a good answer. A failure to write is ignored: the stamp is a watch, not data. */
export async function stampReader(sql: Sql, id: ReaderId, now: Date = new Date()): Promise<void> {
  try {
    await sql`insert into kv (key, value, at) values (${readerKey(id)}, ${JSON.stringify({ at: now.toISOString() })}::jsonb, ${now.toISOString()}::timestamptz) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch {
    // ignored
  }
}

const lastStamp = new Map<ReaderId, number>();
/** A reader stamps at most this often from one server: the watch reads ages in days, so more would only add writes. */
export const STAMP_EVERY_MS = 10 * 60_000;

/** Whether a stamp is due for this reader at `now`, and notes it as taken when it is. */
export function stampDue(id: ReaderId, now: number = Date.now()): boolean {
  const last = lastStamp.get(id);
  if (last != null && now - last < STAMP_EVERY_MS) return false;
  lastStamp.set(id, now);
  return true;
}

/**
 * For a reader with no database handle at hand (the pure outside readers): stamps in the background, at most once
 * every STAMP_EVERY_MS. Never throws and never makes the reader wait. The app's database is reached through the "@/"
 * alias, which a plain `node --test` run does not resolve, so a reader under test stamps nothing.
 */
export function stampReaderLater(id: ReaderId, now: number = Date.now()): void {
  if (!stampDue(id, now)) return;
  void (async () => {
    try {
      const { getSql } = await import("@/lib/db");
      await stampReader(await getSql(), id, new Date(now));
    } catch {
      // ignored: the stamp is a watch, not data
    }
  })();
}

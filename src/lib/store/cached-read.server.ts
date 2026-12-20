// One cached read with its as-of time (pipeline2, 2026-12-19: "the read path: one typed loader per dataset, with
// caching and an as-of time"). A count or summary that changes only when a collector writes is worked out at most
// once per `maxAgeMs` for the whole site, kept in kv "read-cache:<key>" with the time it was worked out, and shared
// by every server instance; within one instance the copy is also kept in memory, so a burst of page loads reads kv
// once. Before this, /api/health?detail=1 (read by every page load's header chip) counted the Marketstack directory
// (180,000 rows, three full passes) and the every-stock list (87,000 rows) on every call: about 57 times in 15 minutes
// on 2026-12-19, 28 s of database time (research/pipeline2/audit-20261219T2330.json).
//
// The copy is never older than maxAgeMs when served (a stale one is worked out again first), it carries its own asOf
// so a page can say when it was counted, and a failed compute is never kept (the error reaches the caller as before).

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type CachedRead<T> = { value: T; asOf: string; fromCache: boolean };

export const READ_CACHE_PREFIX = "read-cache:";
const memory = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<CachedRead<unknown>>>();

/** Clears this instance's memory copies (tests). */
export function clearReadMemory(): void {
  memory.clear();
  inFlight.clear();
}

/** At most this many copies are kept in one instance's memory (the oldest written goes first). */
export const MEMORY_KEYS_MAX = 300;

/**
 * `memoryOnly`: the copy is kept in this instance's memory alone, never in kv (for reads with many shapes, such as one
 * page of a list per filter, where a kv row each would pile up).
 */
export async function cachedRead<T>(sql: Sql, key: string, maxAgeMs: number, compute: () => Promise<T>, now: number = Date.now(), opts: { memoryOnly?: boolean } = {}): Promise<CachedRead<T>> {
  const mem = memory.get(key);
  if (mem && now - mem.at >= 0 && now - mem.at < maxAgeMs) return { value: mem.value as T, asOf: new Date(mem.at).toISOString(), fromCache: true };
  const running = inFlight.get(key);
  if (running) return running as Promise<CachedRead<T>>;
  const remember = (at: number, value: unknown) => {
    memory.delete(key);
    memory.set(key, { at, value });
    while (memory.size > MEMORY_KEYS_MAX) memory.delete(memory.keys().next().value as string);
  };
  const work = (async (): Promise<CachedRead<T>> => {
    if (opts.memoryOnly) {
      const value = await compute();
      remember(now, value);
      return { value, asOf: new Date(now).toISOString(), fromCache: false };
    }
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${READ_CACHE_PREFIX + key}`;
      const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { at?: number; value?: T } | undefined;
      if (v && typeof v.at === "number" && now - v.at >= 0 && now - v.at < maxAgeMs && v.value !== undefined) {
        remember(v.at, v.value);
        return { value: v.value, asOf: new Date(v.at).toISOString(), fromCache: true };
      }
    } catch {
      // An unreadable copy is worked out again below.
    }
    const value = await compute();
    remember(now, value);
    await sql`insert into kv (key, value, at) values (${READ_CACHE_PREFIX + key}, ${JSON.stringify({ at: now, value })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
    return { value, asOf: new Date(now).toISOString(), fromCache: false };
  })();
  inFlight.set(key, work);
  try {
    return await work;
  } finally {
    inFlight.delete(key);
  }
}

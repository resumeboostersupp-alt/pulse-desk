// The kept feeds' small fields (feed-cadence.ts FEED_ROWS_SQL) through the shared cached read (pipeline2). The read
// pulls one field set out of every feed's kept copy, so Postgres opens each whole copy: 77 ms a call, and the single
// most expensive statement on 2026-12-19 (174 calls in 15 minutes, 13.5 s: /api/health reads it twice a call, once
// for the feeds block and once for the tabs' freshness, and every page load asks /api/health). Feed cadences are
// counted in half hours and more, so rows up to two minutes old change no verdict. The collector's own warm pass
// (feed-warm.server.ts) still reads them fresh.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FEED_ROWS_TTL_MS = 2 * 60_000;

export async function readFeedRows(sql: Sql, now: number = Date.now()): Promise<Array<{ key: string; value: unknown }>> {
  const [{ cachedRead }, { FEED_ROWS_SQL }] = await Promise.all([import("./store/cached-read.server.ts"), import("./feed-cadence.ts")]);
  return (await cachedRead(sql, "feed-rows", FEED_ROWS_TTL_MS, () => sql.query<{ key: string; value: unknown }>(FEED_ROWS_SQL), now)).value;
}

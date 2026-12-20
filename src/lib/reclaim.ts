// The one-time space reclaim of marketstack_tickers (pipeline3 stage B; owner 2026-12-20, "123 and 4", item 1).
// Pure: when it may run. The database side is reclaim.server.ts; it is reached only through /api/collect behind the
// cron secret (?only=reclaim-tickers), so nothing runs it on a schedule.
//
// Why: the directory upsert rewrote every unchanged listing (pipeline3 stage A stopped that), leaving the table at
// about 64 MB for 180,000 rows. Its dead row versions are vacuumed, but plain VACUUM keeps the space for reuse; only a
// rewrite (VACUUM FULL) returns it. The rewrite holds the table's exclusive lock for as long as it copies the live
// rows, a few seconds at this size, so it runs after the collector's own write in a database window, waits at most
// LOCK_WAIT_MS for the lock, and is stopped past STATEMENT_MS rather than hold the table.

export const RECLAIM_KEY = "reclaim:marketstack_tickers";
export const RECLAIM_TABLE = "marketstack_tickers";
/** Give up on the lock after this: a waiting VACUUM FULL blocks every reader queued behind it. */
export const LOCK_WAIT_MS = 5_000;
/** Stop the rewrite past this (the table is ~64 MB; seconds are expected). */
export const STATEMENT_MS = 60_000;

/** Minutes 5 to 9 of each half hour: inside the database's write window, after the collector's run has written. */
export function inReclaimSlot(ms: number): boolean {
  const m = new Date(ms).getUTCMinutes() % 30;
  return m >= 5 && m < 10;
}

export type ReclaimRecord = {
  table: string;
  ok: boolean;
  at: string;
  beforeBytes: number | null;
  afterBytes: number | null;
  /** How long the rewrite (and so the lock) took. */
  ms: number | null;
  note: string;
};

export const reclaimNote = (r: Pick<ReclaimRecord, "beforeBytes" | "afterBytes" | "ms">): string =>
  r.beforeBytes == null || r.afterBytes == null
    ? "sizes not read"
    : `${(r.beforeBytes / 1e6).toFixed(1)} MB before, ${(r.afterBytes / 1e6).toFixed(1)} MB after (${((r.beforeBytes - r.afterBytes) / 1e6).toFixed(1)} MB returned), the lock held ${r.ms == null ? "?" : (r.ms / 1000).toFixed(1)} s`;

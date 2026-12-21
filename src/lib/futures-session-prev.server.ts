// accuracy2 (2026-12-21): the store of each future's previous close as Yahoo gave it while the session still traded
// (futures-prior.ts sessionPrevOf, SessionPrev). After the session ends, futuresPrior reads it before the daily bars,
// whose close before the session is the old contract's across a roll (34 of 65 futures wrong on Sunday 2026-12-20).
//
// This server's memory holds what it saw. The kv row "futures-session-prev:v1" shares it between instances: read and
// rewritten (merged, the later session per symbol wins) only inside the collector's database window (tick-window.ts),
// at most every ten minutes per instance, and never on a call that must leave the database alone (the market-hours
// refresh: `db: false`). Nothing here asks an outside host.
import { mergeSessionPrevs, type SessionPrev, type SessionPrevs } from "./futures-prior.ts";
import { tickWindowOpen } from "./tick-window.ts";

export const SESSION_PREV_KEY = "futures-session-prev:v1";
export const SESSION_PREV_SYNC_MS = 10 * 60_000;

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

let held: SessionPrevs = {};
let syncedAt: number | null = null;
let syncing: Promise<void> | null = null;

/** What this instance holds now. */
export function heldSessionPrevs(): SessionPrevs {
  return held;
}

/** Adds the entries read just now (sessions still trading) to this instance's memory. */
export function noteSessionPrevs(entries: Iterable<[string, SessionPrev | null]>, now: number): void {
  const add: SessionPrevs = {};
  for (const [symbol, e] of entries) if (e) add[symbol] = e;
  if (Object.keys(add).length) held = mergeSessionPrevs(held, add, now);
}

/** Whether a sync with kv may run now: inside the database window, and not within ten minutes of the last one. */
export function sessionPrevSyncDue(now: number, last: number | null): boolean {
  return tickWindowOpen(new Date(now)) && (last == null || now - last >= SESSION_PREV_SYNC_MS || now < last);
}

/**
 * Merges this instance's memory with the kv copy and writes the merge back, when due. Never throws; with `db: false`
 * does nothing. `sqlOf` is injectable for tests.
 */
export function syncSessionPrevs(now: number, opts: { db: boolean; sqlOf?: () => Promise<Sql> } = { db: true }): Promise<void> {
  if (!opts.db || syncing || !sessionPrevSyncDue(now, syncedAt)) return syncing ?? Promise.resolve();
  syncedAt = now;
  syncing = (async () => {
    try {
      const sql = await (opts.sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SESSION_PREV_KEY}`;
      const raw = typeof row?.value === "string" ? JSON.parse(row.value) : row?.value;
      const stored = (raw && typeof raw === "object" && (raw as { rows?: unknown }).rows && typeof (raw as { rows?: unknown }).rows === "object" ? (raw as { rows: SessionPrevs }).rows : {}) as SessionPrevs;
      held = mergeSessionPrevs(stored, held, now);
      await sql`insert into kv (key, value, at) values (${SESSION_PREV_KEY}, ${JSON.stringify({ at: now, rows: held })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      /* the memory copy still serves this instance */
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

/** Test hook. */
export function resetSessionPrevsForTests(): void {
  held = {};
  syncedAt = null;
  syncing = null;
}

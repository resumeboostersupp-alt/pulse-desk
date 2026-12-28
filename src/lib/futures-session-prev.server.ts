// accuracy2 (2026-12-21): the store of each future's previous close as Yahoo gave it while the session still traded
// (futures-prior.ts sessionPrevOf, SessionPrev). After the session ends, that is the settlement a day's change is
// measured from; nothing else the site reads holds it for the quoted contract.
//
// This server's memory holds what it saw. The kv row "futures-session-prev:v1" shares it between instances: read and
// rewritten (merged, the later session per symbol wins) only inside the collector's database window (tick-window.ts),
// at most every ten minutes per instance, and never on a call that must leave the database alone (`db: false`).
// Nothing here asks an outside host.
//
// e2e14: a server that has just started holds nothing, and most answers come from such servers: read back from the live
// check's saved reports, MGC=F showed +1.22% on 247 of 304 rows after the 2026-12-24 session (right: +0.78%). As
// e2e13 did for the coins, primeSessionPrevs asks for the kept closes as the board's outside reads begin: the kv row
// (inside the window only) and a copy the edge keeps (FUTURES_EDGE_PATH), which needs no database at any minute. The
// board never waits for either.
import { futuresTradeDate, mergeSessionPrevs, type SessionPrev, type SessionPrevs } from "./futures-prior.ts";
import { hostDefer } from "./stored-answer.server.ts";
import { tickWindowOpen } from "./tick-window.ts";
import { forgetReleaseCopyForTests, ownCopy } from "./weak46/stored-prices.ts";

export const SESSION_PREV_KEY = "futures-session-prev:v1";
export const SESSION_PREV_SYNC_MS = 10 * 60_000;
/** The kept closes as the edge holds them (src/routes/api/quotes.ts). A deployment starts with none. */
export const FUTURES_EDGE_PATH = "/api/quotes?futurebases=1";
/** Two hours: a copy filled in one window runs out in another, where the next nudge fills it again. */
export const FUTURES_EDGE_KEEP_S = 2 * 3600;
/** One ask per source a minute per instance, and none that runs past this. */
const PRIME_EVERY_MS = 60_000;
const EDGE_TIMEOUT_MS = 3_000;

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

let held: SessionPrevs = {};
let syncedAt: number | null = null;
let syncing: Promise<void> | null = null;
/** The newest merge's number: an older one that settles late leaves its state alone. */
let syncTurn = 0;
let kvAskedAt: number | null = null;
let edgeAskedAt: number | null = null;
/** When this instance last merged the stored row: what it holds is then everyone's, not only what it saw itself. */
let kvMergedAt: number | null = null;
/** The kv read under way: a second ask in the same moment waits for it (weak46: it was told "nothing held"). */
let kvReading: Promise<boolean> | null = null;

const due = (last: number | null, now: number): boolean => last == null || now < last || now - last >= PRIME_EVERY_MS;

function storedRows(value: unknown): SessionPrevs {
  const raw = typeof value === "string" ? JSON.parse(value) : value;
  const rows = raw && typeof raw === "object" ? (raw as { rows?: unknown }).rows : null;
  return rows && typeof rows === "object" ? (rows as SessionPrevs) : {};
}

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
  // e2e14 (as e2e13's coins): a merge the host froze with its server never settles; after a minute it holds nothing back.
  const running = syncing && syncedAt != null && now - syncedAt < PRIME_EVERY_MS ? syncing : null;
  if (!opts.db || running || !sessionPrevSyncDue(now, syncing ? null : syncedAt)) return running ?? Promise.resolve();
  syncedAt = now;
  const turn = ++syncTurn;
  const mine = (async () => {
    try {
      const sql = await (opts.sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SESSION_PREV_KEY}`;
      held = mergeSessionPrevs(storedRows(row?.value), held, now);
      kvMergedAt = now;
      await sql`insert into kv (key, value, at) values (${SESSION_PREV_KEY}, ${JSON.stringify({ at: now, rows: held })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      // The memory copy still serves this instance; the next read tries again.
      if (syncTurn === turn) syncedAt = null;
    } finally {
      if (syncTurn === turn) syncing = null;
    }
  })();
  syncing = mine;
  // The answer never waits for this; the host is asked to finish it after the answer, or the write is cut off.
  hostDefer(mine);
  return mine;
}

/**
 * The kv row merged into memory. Reads only. Inside the database window, unless the caller is using the database anyway.
 * False only when the store was asked and did not answer.
 */
export function readKvSessionPrevs(now: number, opts: { sqlOf?: () => Promise<Sql>; awake?: boolean } = {}): Promise<boolean> {
  if (!opts.awake && !tickWindowOpen(new Date(now))) return Promise.resolve(true);
  if (!due(kvAskedAt, now)) return kvReading ?? Promise.resolve(true);
  kvAskedAt = now;
  const mine: Promise<boolean> = (async () => {
    try {
      const sql = await (opts.sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SESSION_PREV_KEY}`;
      held = mergeSessionPrevs(storedRows(row?.value), held, now);
      kvMergedAt = now;
      return true;
    } catch {
      kvAskedAt = null;
      return false;
    }
  })().finally(() => {
    if (kvReading === mine) kvReading = null;
  });
  kvReading = mine;
  return mine;
}

/** The edge's copy merged into memory: no database. Also what fills it: a miss inside the window is answered from kv. */
export async function readEdgeSessionPrevs(origin: string, now: number, fetcher: typeof fetch = fetch): Promise<void> {
  if (!origin.startsWith("https://") || !due(edgeAskedAt, now)) return;
  edgeAskedAt = now;
  // The edge's copy, else the one this release was built with (weak46); without either a row says so.
  const got = await ownCopy(origin, FUTURES_EDGE_PATH, "futures", fetcher, EDGE_TIMEOUT_MS);
  if (got) held = mergeSessionPrevs(storedRows(got), held, now);
}

/** The newest weekday whose trade date is over. A holiday counts as one, which only costs an ask that finds nothing. */
function lastTradeDateOver(now: number): string {
  let t = Date.parse(`${futuresTradeDate(now)}T12:00:00Z`);
  do t -= 86_400_000;
  while ([0, 6].includes(new Date(t).getUTCDay()));
  return new Date(t).toISOString().slice(0, 10);
}

/** Whether this server holds, for at least half of `symbols`, a close from the newest finished session or later. */
export function coversSessions(rows: SessionPrevs, symbols: readonly string[], now: number): boolean {
  const from = lastTradeDateOver(now);
  return symbols.filter((s) => rows[s] && rows[s].session >= from).length * 2 >= symbols.length;
}

/** Starts both asks when this server lacks the closes these futures may need. Returns nothing to wait for, on purpose. */
export function primeSessionPrevs(symbols: readonly string[], now: number, opts: { db: boolean; origin?: string; sqlOf?: () => Promise<Sql>; fetcher?: typeof fetch }): void {
  if (!symbols.length || coversSessions(held, symbols, now)) return;
  if (opts.db) hostDefer(readKvSessionPrevs(now, { sqlOf: opts.sqlOf }));
  if (opts.origin) hostDefer(readEdgeSessionPrevs(opts.origin, now, opts.fetcher));
}

/**
 * What FUTURES_EDGE_PATH answers: the stored closes, or null (an answer the edge must not keep). Only from the stored
 * row, never from what this one server happened to see: a partial copy would be kept for two hours. Throws when the row
 * could not be read: that is a fault, not "nothing held".
 */
export async function futuresEdgeAnswer(now: number, opts: { sqlOf?: () => Promise<Sql> } = {}): Promise<{ at: number; rows: SessionPrevs } | null> {
  if (!(await readKvSessionPrevs(now, opts))) throw new Error("the stored settlements could not be read");
  const recent = kvMergedAt != null && now >= kvMergedAt && now - kvMergedAt < SESSION_PREV_SYNC_MS;
  return recent && Object.keys(held).length ? { at: now, rows: held } : null;
}

/** Test hook. */
export function resetSessionPrevsForTests(): void {
  held = {};
  syncedAt = null;
  syncing = null;
  kvAskedAt = null;
  edgeAskedAt = null;
  kvMergedAt = null;
  kvReading = null;
  forgetReleaseCopyForTests();
}

// e2e3 (item G): the Kraken coins' half-hourly price samples (coin-day-base.ts), as futures-session-prev.server.ts keeps
// the futures' previous closes: this server's memory holds what it read; the kv row "coin-day-samples:v1" shares it
// between instances, merged and written back only inside the collector's database window, at most every ten minutes
// per instance, and never on a call that must leave the database alone (`db: false`). Nothing here asks an outside host.
//
// e2e13: a server that has just started holds no price from a day ago, and the site's servers are short-lived, so most
// first answers were "since 00:00 UTC" again. primeCoinBases now asks for the samples as the board's outside reads
// begin: the kv row (inside the window only) and a copy the edge keeps (COIN_EDGE_PATH), which needs no database at any
// minute. The board never waits for either: it uses what has arrived when its own reads are done.
import { addSamples, coversDay, rebase24, sampledNow, type DaySamples } from "./coin-day-base.ts";
import { tickWindowOpen } from "../tick-window.ts";
import { hostDefer } from "../stored-answer.server.ts";
import { forgetReleaseCopyForTests, ownCopy } from "../weak46/stored-prices.ts";

export const COIN_SAMPLES_KEY = "coin-day-samples:v1";
const SYNC_MS = 10 * 60_000;
/** The samples as the edge keeps them (src/routes/api/quotes.ts). A deployment starts with none. */
export const COIN_EDGE_PATH = "/api/quotes?coinbases=1";
/** Samples never change and a copy holds 26 hours of them, so one taken now still gives a day-back price in 12 hours. */
export const COIN_EDGE_KEEP_S = 12 * 3600;
/** One ask per source a minute per instance, and none that runs past this. */
const PRIME_EVERY_MS = 60_000;
const EDGE_TIMEOUT_MS = 3_000;

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

let held: DaySamples = {};
let syncedAt: number | null = null;
let syncing: Promise<void> | null = null;
/** The newest merge's number: an older one that settles late leaves its state alone. */
let syncTurn = 0;
let kvAskedAt: number | null = null;
let edgeAskedAt: number | null = null;
/** The kv read under way: a second ask in the same moment waits for it (weak46: it was told "nothing held"). */
let kvReading: Promise<boolean> | null = null;

const due = (last: number | null, now: number): boolean => last == null || now < last || now - last >= PRIME_EVERY_MS;

function storedRows(value: unknown): DaySamples {
  const raw = typeof value === "string" ? JSON.parse(value) : value;
  const rows = raw && typeof raw === "object" ? (raw as { rows?: unknown }).rows : null;
  return rows && typeof rows === "object" ? (rows as DaySamples) : {};
}

/** Adds another copy's samples to this server's (the copy's own sample wins a half hour both hold). */
function mergeIn(stored: DaySamples, now: number): void {
  held = addSamples(stored, Object.entries(held).flatMap(([id, list]) => list.map(([t, p]) => [id, t, p] as const)), now);
}

export function heldCoinSamples(): DaySamples {
  return held;
}

export function noteCoinSamples(entries: Iterable<readonly [string, number, number]>, now: number): void {
  held = addSamples(held, entries, now);
}

export function syncCoinSamples(now: number, opts: { db: boolean; sqlOf?: () => Promise<Sql> } = { db: true }): Promise<void> {
  // e2e13: a merge the host froze with its server never settles; after a minute it no longer holds the next one back.
  const running = syncing && syncedAt != null && now - syncedAt < PRIME_EVERY_MS ? syncing : null;
  if (!opts.db || running || !tickWindowOpen(new Date(now)) || (!syncing && syncedAt != null && now - syncedAt < SYNC_MS && now >= syncedAt)) return running ?? Promise.resolve();
  syncedAt = now;
  const turn = ++syncTurn;
  const mine = (async () => {
    try {
      const sql = await (opts.sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${COIN_SAMPLES_KEY}`;
      mergeIn(storedRows(row?.value), now);
      await sql`insert into kv (key, value, at) values (${COIN_SAMPLES_KEY}, ${JSON.stringify({ at: now, rows: held })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      // The memory copy still serves this instance; the next board read tries again (e2e13: it waited ten minutes).
      if (syncTurn === turn) syncedAt = null;
    } finally {
      if (syncTurn === turn) syncing = null;
    }
  })();
  syncing = mine;
  // e2e9: the board calls this without waiting (nothing on the answer's path waits on the database), so on a serverless
  // host the merge and write could be cut off when the answer is sent, and the samples a day back would never reach kv
  // (every Kraken coin then stays "since 00:00 UTC"). The host is asked to finish it (waitUntil), as stored answers are.
  hostDefer(mine);
  return mine;
}

/**
 * The kv row merged into memory, inside the database window only. Reads; never writes (syncCoinSamples does). False only
 * when the store was asked and did not answer: the row then keeps Kraken's own figure and says so.
 */
function readKvSamples(now: number, sqlOf?: () => Promise<Sql>): Promise<boolean> {
  if (!tickWindowOpen(new Date(now))) return Promise.resolve(true);
  if (!due(kvAskedAt, now)) return kvReading ?? Promise.resolve(true);
  kvAskedAt = now;
  const mine: Promise<boolean> = (async () => {
    try {
      const sql = await (sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${COIN_SAMPLES_KEY}`;
      mergeIn(storedRows(row?.value), now);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    if (kvReading === mine) kvReading = null;
  });
  kvReading = mine;
  return mine;
}

/**
 * weak46: one sample each half hour whoever visits. Samples came only from board reads, so the hours nobody opened the
 * board left holes (2026-12-28 10:30 to 12:30), and a day later no coin had a price from a day before. The nudge calls
 * this inside the window; Kraken is asked (one request for every coin) only when no server has sampled this half hour.
 */
export async function keepCoinSamples(now: number, read: () => Promise<Map<string, { price: number }>>, opts: { sqlOf?: () => Promise<Sql> } = {}): Promise<boolean> {
  if (!tickWindowOpen(new Date(now)) || !(await readKvSamples(now, opts.sqlOf)) || sampledNow(held, now)) return false;
  const minute = Math.floor(now / 60_000) * 60_000;
  const got = await read().catch(() => new Map<string, { price: number }>());
  if (!got.size) return false;
  noteCoinSamples([...got].map(([id, q]) => [id, minute, q.price] as const), now);
  await syncCoinSamples(now, { db: true, sqlOf: opts.sqlOf });
  return true;
}

/** The edge's copy merged into memory: no database. Also what fills it: a miss inside the window is answered from kv. */
export async function readEdgeSamples(origin: string, now: number, fetcher: typeof fetch = fetch): Promise<void> {
  if (!origin.startsWith("https://") || !due(edgeAskedAt, now)) return;
  edgeAskedAt = now;
  // The edge's copy, else the one this release was built with (weak46).
  const got = await ownCopy(origin, COIN_EDGE_PATH, "coins", fetcher, EDGE_TIMEOUT_MS);
  if (got) mergeIn(storedRows(got), now);
}

/** Starts both asks when this server holds no day-back prices. Returns nothing to wait for, on purpose. */
export function primeCoinBases(now: number, opts: { db: boolean; origin?: string; sqlOf?: () => Promise<Sql>; fetcher?: typeof fetch }): void {
  if (coversDay(held, now)) return;
  if (opts.db) hostDefer(readKvSamples(now, opts.sqlOf));
  if (opts.origin) hostDefer(readEdgeSamples(opts.origin, now, opts.fetcher));
}

/**
 * What COIN_EDGE_PATH answers: the samples when they reach a day back, else null (an answer the edge must not keep).
 * Throws when they do not and the store could not be read: that is a fault, not "nothing held".
 */
export async function coinEdgeAnswer(now: number, opts: { sqlOf?: () => Promise<Sql> } = {}): Promise<{ at: number; rows: DaySamples } | null> {
  if (!coversDay(held, now) && !(await readKvSamples(now, opts.sqlOf)) && !coversDay(held, now)) throw new Error("the stored coin prices could not be read");
  return coversDay(held, now) ? { at: now, rows: held } : null;
}

/**
 * The board rows once the stored samples are merged (the sync under way, or one started now inside the database
 * window). A fresh server's memory holds no price from a day ago, so a copy kept or stored before the merge said
 * "since 00:00 UTC" for every Kraken coin. Waits on the database: only for the stored copy, never the fast lane's answer.
 */
export async function withCoinBases<T extends Parameters<typeof rebase24>[0][number]>(rows: T[], now: number, opts: { sqlOf?: () => Promise<Sql> } = {}): Promise<T[]> {
  if (!rows.some((r) => r.venue === "kraken" && r.dayBasis === "utc-day")) return rows;
  await syncCoinSamples(now, { db: true, sqlOf: opts.sqlOf });
  return rebase24(rows, held);
}

export function resetCoinSamplesForTests(): void {
  held = {};
  syncedAt = null;
  syncing = null;
  kvAskedAt = null;
  edgeAskedAt = null;
  kvReading = null;
  forgetReleaseCopyForTests();
}

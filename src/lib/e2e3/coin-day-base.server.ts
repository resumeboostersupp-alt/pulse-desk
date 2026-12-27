// e2e3 (item G): the Kraken coins' half-hourly price samples (coin-day-base.ts), as futures-session-prev.server.ts keeps
// the futures' previous closes: this server's memory holds what it read; the kv row "coin-day-samples:v1" shares it
// between instances, merged and written back only inside the collector's database window, at most every ten minutes
// per instance, and never on a call that must leave the database alone (`db: false`). Nothing here asks an outside host.
import { addSamples, rebase24, type DaySamples } from "./coin-day-base.ts";
import { tickWindowOpen } from "../tick-window.ts";
import { hostDefer } from "../stored-answer.server.ts";

export const COIN_SAMPLES_KEY = "coin-day-samples:v1";
const SYNC_MS = 10 * 60_000;

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

let held: DaySamples = {};
let syncedAt: number | null = null;
let syncing: Promise<void> | null = null;

export function heldCoinSamples(): DaySamples {
  return held;
}

export function noteCoinSamples(entries: Iterable<readonly [string, number, number]>, now: number): void {
  held = addSamples(held, entries, now);
}

export function syncCoinSamples(now: number, opts: { db: boolean; sqlOf?: () => Promise<Sql> } = { db: true }): Promise<void> {
  if (!opts.db || syncing || !tickWindowOpen(new Date(now)) || (syncedAt != null && now - syncedAt < SYNC_MS && now >= syncedAt)) return syncing ?? Promise.resolve();
  syncedAt = now;
  syncing = (async () => {
    try {
      const sql = await (opts.sqlOf ?? (async () => (await import("@/lib/db")).getSql()))();
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${COIN_SAMPLES_KEY}`;
      const raw = typeof row?.value === "string" ? JSON.parse(row.value) : row?.value;
      const stored = raw && typeof raw === "object" && (raw as { rows?: unknown }).rows && typeof (raw as { rows?: unknown }).rows === "object" ? ((raw as { rows: DaySamples }).rows) : {};
      held = addSamples(stored, Object.entries(held).flatMap(([id, list]) => list.map(([t, p]) => [id, t, p] as const)), now);
      await sql`insert into kv (key, value, at) values (${COIN_SAMPLES_KEY}, ${JSON.stringify({ at: now, rows: held })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      /* the memory copy still serves this instance */
    } finally {
      syncing = null;
    }
  })();
  // e2e9: the board calls this without waiting (nothing on the answer's path waits on the database), so on a serverless
  // host the merge and write could be cut off when the answer is sent, and the samples a day back would never reach kv
  // (every Kraken coin then stays "since 00:00 UTC"). The host is asked to finish it (waitUntil), as stored answers are.
  hostDefer(syncing);
  return syncing;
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
}

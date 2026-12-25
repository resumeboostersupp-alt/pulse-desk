// e2e6 (2026-12-25-e2e6-futures-rolls-kept-joined): the kept roll log's store reads and writes. One kv row; read on each
// Commodities price read, written only when a new roll was found and only inside the collector's database window
// (tick-window.ts). No outside request.
import { COMMOD_ROLL_LOG_KEY, addRollJoin, type RollLog } from "./roll-log.ts";
import type { RollJoin } from "../tab-extras.ts";
import { tickWindowOpen } from "../tick-window.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const asJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string") return (v as T) ?? null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

async function sqlOr(sql: Sql | undefined): Promise<Sql> {
  return sql ?? (await (await import("@/lib/db")).getSql());
}

export async function readRollLog(sql?: Sql): Promise<RollLog | null> {
  const db = await sqlOr(sql);
  const [row] = await db<{ value: unknown }>`select value from kv where key = ${COMMOD_ROLL_LOG_KEY}`;
  const v = row ? asJson<RollLog>(row.value) : null;
  return v && typeof v === "object" ? v : null;
}

/** Adds the rolls found at today's newest bar; writes only when one is new (or moved) and the database window is open. */
export async function keepNewRolls(sql: Sql | undefined, log: RollLog | null, found: ReadonlyArray<readonly [string, RollJoin]>, now: number): Promise<number> {
  const fresh = found.filter(([s, j]) => !(log?.[s] ?? []).some((k) => k.day === j.day && Math.abs(k.gap - j.gap) < 1e-9));
  if (!fresh.length || !tickWindowOpen(new Date(now))) return 0;
  const db = await sqlOr(sql);
  // Merged with the copy as it is now (another instance may have added a roll since this read).
  let next = (await readRollLog(db).catch(() => null)) ?? log ?? {};
  for (const [s, j] of fresh) next = addRollJoin(next, s, j, now);
  await db`insert into kv (key, value, at) values (${COMMOD_ROLL_LOG_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return fresh.length;
}

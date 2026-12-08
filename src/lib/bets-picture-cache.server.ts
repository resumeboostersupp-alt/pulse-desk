// The exchanges' health picture for /api/health, kept for two minutes (platform health round 2026-12-08).
//
// betsPicture (bets-health.server.ts) runs twelve reads, one of them a pass over every stored bet (its counts of
// out-of-range prices, empty outcomes and closed rows cannot use an index): 326 ms a call, read on 2026-12-08 from
// pg_stat_statements, and the table's ~2,300 full reads a day. /api/health is asked every few minutes by outside
// watchers, so each call paid that. Its limits are counted in hours (BETS_LIMIT_MIN = 120), so a picture up to two
// minutes old changes no verdict; the copy carries its own "at" and is never kept when it holds an error. The Bets
// health panel on the site still reads the picture fresh.
import type { BetsPicture } from "./bets-health.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const PICTURE_KEY = "health-bets-picture";
export const PICTURE_TTL_MS = 120_000;

export async function cachedBetsPicture(sql: Sql, load: (sql: Sql) => Promise<BetsPicture>, now: number = Date.now()): Promise<BetsPicture> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${PICTURE_KEY}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { at?: number; picture?: BetsPicture } | undefined;
    if (v && typeof v.at === "number" && now - v.at >= 0 && now - v.at < PICTURE_TTL_MS && v.picture && !v.picture.error) return v.picture;
  } catch {
    // An unreadable copy is read fresh below.
  }
  const picture = await load(sql);
  if (!picture.error) {
    await sql`insert into kv (key, value, at) values (${PICTURE_KEY}, ${JSON.stringify({ at: now, picture })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  }
  return picture;
}

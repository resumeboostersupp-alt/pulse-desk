// weak48: one pace for a provider that limits requests per second, shared by every server process. Before this, each
// process kept its own gap: gnews.io ("too many requests per second", 2026-12-29) and Marketstack (rate_limit_reached)
// both refused a process whose own count for that minute was one or two.
//
// One kv row per provider holds the time the last turn was given out for. Taking a turn moves it on by the gap and
// hands back how long to wait, in one statement on the database's clock, so two processes can never hold the same turn.
// Asking for a turn never raises a rate: it only spaces requests that were going out anyway.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Least time between two requests, over all processes. */
export const TURN_GAP_MS = Object.freeze({
  // "Wait 1 second, then retry more slowly" (its own words): one every second and a half.
  gnews: 1500,
  // The provider allows 5 a second and the site's own rule was one per 350 ms; now that holds over all processes.
  marketstack: 350,
});
export type TurnId = keyof typeof TURN_GAP_MS;

/**
 * How long to wait before asking, in ms; null when the line is longer than `maxWaitMs` (nothing is taken: ask later).
 * A database that does not answer gives 0: the caller's own gap in its process still holds.
 */
export async function takeTurn(sql: Sql, id: TurnId, maxWaitMs: number): Promise<number | null> {
  const gap = TURN_GAP_MS[id];
  try {
    const rows = await sql<{ wait: number }>`
      with t as (select extract(epoch from clock_timestamp())::float8 * 1000 as ms)
      insert into kv (key, value, at) select ${`turn:${id}`}, to_jsonb(ms), now() from t
      on conflict (key) do update set value = to_jsonb(greatest((kv.value #>> '{}')::float8 + ${gap}::float8, (excluded.value #>> '{}')::float8)), at = excluded.at
        where (kv.value #>> '{}')::float8 + ${gap}::float8 <= (excluded.value #>> '{}')::float8 + ${maxWaitMs}::float8
      returning greatest(0, (value #>> '{}')::float8 - (select ms from t)) as wait`;
    return rows.length ? Number(rows[0].wait) : null;
  } catch {
    return 0;
  }
}

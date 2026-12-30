// The kept "not trading" answers (shut-markets.ts): one kv row, written by the jobs that ask the exchanges, read beside
// the re-reads. No request to an exchange is made here.
import type { Sql } from "@/lib/db";
import { SHUT_KEY, asShutStore, nextShut, type ShutStore, type ShutWhy } from "@/lib/shut-markets";

/** Never throws: with no row, or one that cannot be read, every market is taken as trading, as before. */
export async function readShut(sql: Sql): Promise<ShutStore> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [SHUT_KEY])) as Array<{ value: unknown }>;
    return asShutStore(typeof row?.value === "string" ? JSON.parse(row.value) : row?.value);
  } catch {
    return {};
  }
}

export async function noteShut(sql: Sql, shut: Readonly<Record<string, ShutWhy>>, trading: Iterable<string>, now = Date.now()): Promise<ShutStore> {
  const next = nextShut(await readShut(sql), shut, trading, now);
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [SHUT_KEY, JSON.stringify(next)]);
  return next;
}

const idsKept = new WeakMap<object, { at: number; p: Promise<{ kalshi: string[]; polymarket: string[]; store: ShutStore }> }>();
/** The stored markets whose last answer still holds (not read as trading since), by exchange, at most one read every two minutes per server. */
export function shutIds(sql: Sql, now = Date.now()): Promise<{ kalshi: string[]; polymarket: string[]; store: ShutStore }> {
  const k = idsKept.get(sql as object);
  if (k && now - k.at < 2 * 60_000) return k.p;
  const p = (async () => {
    const store = await readShut(sql);
    const keys = Object.keys(store);
    const out = { kalshi: [] as string[], polymarket: [] as string[], store };
    if (!keys.length) return out;
    const part = (key: string) => [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
    const rows = (await sql.query(`select b.venue, b.id from bets b join unnest($1::text[], $2::text[], $3::timestamptz[]) as k(venue, id, at) on b.venue = k.venue and b.id = k.id where b.seen_at <= k.at`, [keys.map((x) => part(x)[0]), keys.map((x) => part(x)[1]), keys.map((x) => store[x].at)]).catch(() => [])) as Array<{ venue: string; id: string }>;
    for (const r of rows) if (r.venue === "kalshi" || r.venue === "polymarket") out[r.venue].push(String(r.id));
    return out;
  })();
  idsKept.set(sql as object, { at: now, p });
  return p;
}

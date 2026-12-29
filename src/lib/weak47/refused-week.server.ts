// weak47-b: the hosts held until the integrator lifts them. The gate adds one that shows a bot
// check or a 451 twice within a week (ingest/stored-pauses.ts secondRefusal); this file adds those that refused every ask for a week. The request tally (api_tally) says which; they are kept in kv
// under LIST_KEY, the one gate then asks them nothing (ingest/stored-pauses.ts), and the integrator reads the list with
// /api/collect?only=host-pauses and decides: a new reader, the refused list, or one more try (release).
import { LIST_KEY, MERGE_LIST_SQL, shortWait, STALE_MS, type RefusalNote, type Wait } from "../ingest/stored-pauses.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export type RefusedWeekHost = { why: string; listedAt: string; asks?: number; days?: number; first?: string; last?: string };
export type RefusedWeek = { hosts: Record<string, RefusedWeekHost>; released: Record<string, string>; bans: Record<string, string>; notes: Record<string, RefusalNote>; waits: Record<string, Wait | null> };

/** Refused every ask, on at least this many days, the first and last at least MIN_SPAN_DAYS apart. */
export const MIN_DAYS = 3;
export const MIN_SPAN_DAYS = 6;

const read = async (sql: Sql): Promise<RefusedWeek> => {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${LIST_KEY}`;
  const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as Partial<RefusedWeek> | undefined;
  return { hosts: v?.hosts ?? {}, released: v?.released ?? {}, bans: v?.bans ?? {}, notes: v?.notes ?? {}, waits: v?.waits ?? {} };
};
const merge = (sql: Sql, v: Partial<RefusedWeek>) => sql.query(MERGE_LIST_SQL, [JSON.stringify(v)]);

/** Adds the hosts the last 8 days of the tally show refusing every ask. A listed host stays until it is released. */
export async function listRefusedWeek(sql: Sql, now: number = Date.now()): Promise<string[]> {
  const kept = await read(sql);
  const rows = await sql<{ host: string; asks: number; days: number; first: string; last: string }>`
    select host, sum(requests)::int as asks, count(distinct (hour at time zone 'UTC')::date) filter (where requests > 0)::int as days,
      min(hour) filter (where requests > 0) as first, max(hour) filter (where requests > 0) as last
    from api_tally where hour > ${new Date(now - 8 * 86_400_000).toISOString()}::timestamptz
      and hour > coalesce((${JSON.stringify(kept.released)}::jsonb ->> host)::timestamptz, '-infinity'::timestamptz)
    group by host having sum(requests) > 0 and sum(refusals) >= sum(requests)`;
  const added: Record<string, RefusedWeekHost> = {};
  for (const r of rows) {
    const first = new Date(r.first).getTime();
    const last = new Date(r.last).getTime();
    // The public data hosts on the short wait are asked again a day later at most, never held for good.
    if (shortWait(r.host) || kept.hosts[r.host] || r.days < MIN_DAYS || last - first < MIN_SPAN_DAYS * 86_400_000) continue;
    added[r.host] = { why: `it refused all ${Number(r.asks)} asks from ${new Date(first).toISOString().slice(0, 10)} to ${new Date(last).toISOString().slice(0, 10)}`, asks: Number(r.asks), days: Number(r.days), first: new Date(first).toISOString(), last: new Date(last).toISOString(), listedAt: new Date(now).toISOString() };
  }
  if (Object.keys(added).length) await merge(sql, { hosts: added });
  return Object.keys(added);
}

/** The integrator's view; with release and write, lifts one host's hold (asked again as any other). */
export async function hostPausesView(sql: Sql, opts: { release?: string | null; write?: boolean; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const list = await read(sql);
  const host = String(opts.release ?? "").toLowerCase();
  let released: string | null = null;
  if (host && list.hosts[host]) {
    delete list.hosts[host];
    if (opts.write) {
      await merge(sql, { released: { [host]: new Date(now).toISOString() } });
      await sql`update kv set value = (value #- array['hosts', ${host}::text]) #- array['bans', ${host}::text] where key = ${LIST_KEY}`;
      await sql`update host_state set paused_until = null, updated_at = now() where host = ${host}`;
      // weak48: the Google News reader's own "off" (a bot check) is lifted by the same release; fewer asks still follow.
      if (host === "news.google.com") await sql`update kv set value = (value - 'off' - 'hold') || ${JSON.stringify({ pausedUntil: new Date(now).toISOString(), fewerUntil: new Date(now + 7 * 86_400_000).toISOString() })}::jsonb where key = 'google-news-state'`;
    }
    released = host;
  }
  const paused = await sql<{ host: string; until: string; status: number | null }>`select host, paused_until::text as until, last_status as status from host_state where paused_until > ${new Date(now - STALE_MS).toISOString()}::timestamptz order by paused_until desc`;
  return { wrote: !!(opts.write && released), released, heldUntilLifted: list.hosts, lastRefusals: list.notes, refusingInARow: Object.fromEntries(Object.entries(list.waits).filter(([, w]) => w)), paused: paused.map((p) => ({ ...p, running: new Date(p.until).getTime() > now })) };
}

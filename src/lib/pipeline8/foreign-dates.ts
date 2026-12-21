// pipeline8: are the stored closes of Asian and Pacific listings on their own trading day? No second stored source holds
// their closes (Marketstack's bars are collected for US listings), so each row is set against the clock instead: by the
// moment it was read, which session had last finished on its exchange? A listing that trades daily must carry that
// session. pipeline7's fault (a bar dated on New York's calendar) puts every row of a read one weekday behind, and
// Monday's session on a Sunday, when no exchange here opens. Read only; counts, no change.
import { barDay } from "../universe-wide.ts";

export const EASTERN = ["T", "KS", "KQ", "TW", "TWO", "HK", "SS", "SZ", "SI", "KL", "JK", "BK", "VN", "PS", "NS", "BO", "AX", "NZ"] as const;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

/** The last weekday session finished on the exchange at `ms` (its holidays are not known here). */
export function lastFinished(suffix: string, ms: number): string {
  for (let t = Date.parse(`${iso(ms)}T00:00:00Z`) + DAY; ; t -= DAY) {
    const day = iso(t);
    // 04:00 UTC falls on the same calendar day at every exchange listed, so barDay names `day` itself.
    if (!weekend(day) && barDay(`X.${suffix}`, t / 1000 + 4 * 3600, ms).closed) return day;
  }
}

export type DatedRow = { suffix: string; day: string; read: string; n: number };
export type Dated = { suffix: string; readOn: string; rows: number; lastSession: number; oneBehind: number; older: number; ahead: number; onWeekend: number };

export function dating(rows: readonly DatedRow[]): Dated[] {
  const by = new Map<string, Dated>();
  for (const r of rows) {
    const ms = Date.parse(r.read);
    if (!Number.isFinite(ms)) continue;
    const last = lastFinished(r.suffix, ms);
    let before = Date.parse(`${last}T00:00:00Z`) - DAY;
    while (weekend(iso(before))) before -= DAY;
    const k = `${r.suffix}|${iso(ms)}`;
    const o = by.get(k) ?? { suffix: r.suffix, readOn: iso(ms), rows: 0, lastSession: 0, oneBehind: 0, older: 0, ahead: 0, onWeekend: 0 };
    o.rows += r.n;
    if (weekend(r.day)) o.onWeekend += r.n;
    else if (r.day === last) o.lastSession += r.n;
    else if (r.day > last) o.ahead += r.n;
    else if (r.day === iso(before)) o.oneBehind += r.n;
    else o.older += r.n;
    by.set(k, o);
  }
  return [...by.values()].sort((a, b) => b.readOn.localeCompare(a.readOn) || b.rows - a.rows);
}

type Sql = { query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]> };
export async function foreignDating(sql: Sql): Promise<Dated[]> {
  const rows = await sql.query<DatedRow>(`
    select suffix, day, read, count(*)::int as n from (
      select reverse(split_part(reverse(yahoo), '.', 1)) as suffix, price_day::text as day, to_char(date_trunc('hour', read_at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as read
      from universe_names where venue = 'foreign' and price_source = 'yahoo-wide' and price > 0 and read_at > now() - interval '30 days') x
    where suffix = any($1::text[]) group by 1, 2, 3`, [[...EASTERN]]);
  return dating(rows.map((r) => ({ ...r, n: Number(r.n) })));
}

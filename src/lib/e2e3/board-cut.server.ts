// e2e3 (owner yes 2026-12-25, item F): the read-only measure of the bets board's 20,000-row cut, before and after it
// ranks by dollars a day (register 2026-12-25-e2e3-board-cut-dollars). One select over the rows seen in the last 12
// hours, both orders worked out in the database: per venue, how many rows each cut keeps, the dollars a day they hold
// and the smallest row each lets in. Behind the cron secret, inside the database window
// (/api/collect?only=e2e3&step=board-cut). Writes nothing.
import type { Sql } from "../db.ts";
import { BOARD_ROW_LIMIT, DOLLARS_DAY_SQL } from "../bets-board.server.ts";

/**
 * The old order is the one BOARD_SQL used until e2e3: volume_day descending, which in Postgres puts a NULL volume first
 * (NULLS FIRST is the default of DESC), as the old bets_volume index walk did.
 */
export const BOARD_CUT_SQL = `with w as (
    select venue, volume_day, ${DOLLARS_DAY_SQL} as dd,
      row_number() over (order by volume_day desc) as rv,
      row_number() over (order by ${DOLLARS_DAY_SQL} desc) as rd
    from bets where seen_at > now() - interval '12 hours')
  select venue, count(*)::int as seen,
    count(*) filter (where volume_day is null)::int as no_volume,
    count(*) filter (where rv <= ${BOARD_ROW_LIMIT})::int as old_kept,
    count(*) filter (where rd <= ${BOARD_ROW_LIMIT})::int as new_kept,
    count(*) filter (where rv <= ${BOARD_ROW_LIMIT} and rd <= ${BOARD_ROW_LIMIT})::int as both_kept,
    coalesce(sum(dd), 0)::float8 as dollars_all,
    coalesce(sum(dd) filter (where rv <= ${BOARD_ROW_LIMIT}), 0)::float8 as dollars_old,
    coalesce(sum(dd) filter (where rd <= ${BOARD_ROW_LIMIT}), 0)::float8 as dollars_new,
    min(dd) filter (where rv <= ${BOARD_ROW_LIMIT})::float8 as least_old,
    min(dd) filter (where rd <= ${BOARD_ROW_LIMIT})::float8 as least_new,
    max(dd) filter (where rd > ${BOARD_ROW_LIMIT})::float8 as most_left_new,
    max(dd) filter (where rv > ${BOARD_ROW_LIMIT})::float8 as most_left_old
  from w group by venue order by venue`;

export type CutVenue = {
  venue: string; seen: number; noVolume: number; oldKept: number; newKept: number; bothKept: number;
  dollarsAll: number; dollarsOld: number; dollarsNew: number; leastOld: number | null; leastNew: number | null; mostLeftOld: number | null; mostLeftNew: number | null;
};

const n = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const usd = (x: number | null) => (x == null ? "none" : `$${Math.round(x).toLocaleString("en-US")}`);

/** Pure: the answer's lines from the per-venue rows. */
export function cutLines(rows: readonly CutVenue[]): string[] {
  const seen = rows.reduce((a, r) => a + r.seen, 0);
  const out = [`${seen.toLocaleString("en-US")} rows seen in the last 12 hours; the board keeps ${BOARD_ROW_LIMIT.toLocaleString("en-US")}.`];
  for (const r of rows) {
    out.push(
      `${r.venue}: ${r.seen.toLocaleString("en-US")} seen (${r.noVolume} with no volume); kept by raw volume ${r.oldKept.toLocaleString("en-US")} holding ${usd(r.dollarsOld)} a day, ` +
        `by dollars a day ${r.newKept.toLocaleString("en-US")} holding ${usd(r.dollarsNew)} of ${usd(r.dollarsAll)}; ${r.bothKept.toLocaleString("en-US")} in both; ` +
        `the biggest row left out holds ${usd(r.mostLeftOld)} (raw volume) and ${usd(r.mostLeftNew)} (dollars a day).`,
    );
  }
  return out;
}

export async function boardCut(sql: Sql): Promise<{ ok: true; at: string; venues: CutVenue[]; lines: string[] }> {
  const raw = (await sql.query(BOARD_CUT_SQL)) as unknown as Array<Record<string, unknown>>;
  const venues: CutVenue[] = raw.map((r) => ({
    venue: String(r.venue), seen: Number(r.seen) || 0, noVolume: Number(r.no_volume) || 0, oldKept: Number(r.old_kept) || 0, newKept: Number(r.new_kept) || 0, bothKept: Number(r.both_kept) || 0,
    dollarsAll: n(r.dollars_all) ?? 0, dollarsOld: n(r.dollars_old) ?? 0, dollarsNew: n(r.dollars_new) ?? 0, leastOld: n(r.least_old), leastNew: n(r.least_new), mostLeftOld: n(r.most_left_old), mostLeftNew: n(r.most_left_new),
  }));
  return { ok: true, at: new Date().toISOString(), venues, lines: cutLines(venues) };
}

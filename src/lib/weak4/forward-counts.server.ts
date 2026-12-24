// weak4: the challengers' forward counts from the estimates table (read only), for /api/bets14?mode=challengers&dry=1.
// Selects no hit or outcome column: only when each row was made, when it is due, whether it is graded, and the chances.
import type { Sql } from "@/lib/db";
import { challengerCounts, WEAK3_FORWARD_FROM, type ChallengerCounts, type CountRow } from "./forward-counts.ts";

export async function readChallengerCounts(sql: Sql, now = Date.now()): Promise<ChallengerCounts & { ok: true; dry: true }> {
  const rows = await sql<{ made_at: string | Date; due_at: string | Date; graded: boolean; grp: string | null; ours: number | null; ours_obs: number | null; ours_inj: number | null; ours_gas: number | null; ours_rain: number | null; ours_rain2: number | null; rain_days_left: number | null; ours_nws: number | null; ours_nws_why: string | null; nws_v: string | null }>`
    select made_at, due_at, graded_at is not null as graded, detail->>'group' as grp,
      (detail->>'ours')::float8 as ours, (detail->>'oursObs')::float8 as ours_obs, (detail->>'oursInj')::float8 as ours_inj,
      (detail->>'oursGas')::float8 as ours_gas, (detail->>'oursRain')::float8 as ours_rain,
      (detail->>'oursRain2')::float8 as ours_rain2, (detail->>'rainDaysLeft')::float8 as rain_days_left,
      (detail->>'oursNws')::float8 as ours_nws, detail->>'oursNwsWhy' as ours_nws_why, detail->>'nwsV' as nws_v
    from estimates
    where kind = 'crowd' and made_at >= ${WEAK3_FORWARD_FROM}::timestamptz and detail->>'group' in ('Weather', 'Props', 'Economy', 'Climate')`;
  const iso = (v: string | Date) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
  const list: CountRow[] = rows.map((r) => ({ made_at: iso(r.made_at), due_at: iso(r.due_at), graded: !!r.graded, group: r.grp, ours: r.ours, oursObs: r.ours_obs, oursInj: r.ours_inj, oursGas: r.ours_gas, oursRain: r.ours_rain, oursRain2: r.ours_rain2, rainDaysLeft: r.rain_days_left, oursNws: r.ours_nws, oursNwsWhy: r.ours_nws_why, nwsV: r.nws_v }));
  return { ok: true, dry: true, ...challengerCounts(list, now) };
}

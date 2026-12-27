// algo2 (the learning engine, round 2 of 175): read-only check route, mode=algo2-check. Counts only: no grade, outcome or
// score is selected (the rule's d is not computed before its judge date, 2027-02-20).
//   trigger    the engine's nightly step: the newest algo_nightly night, the health copy kv feed:algo-engine, the switch
//   rule       per group: updates stored, the newest weights (members ours, base, temper, sharpen, recal), rows used,
//              and blends written by write day (counts only)
//   stuck      crowd rows past due by over 72 h with no grade, by group and due day, and the crowd rows closed as a
//              part-value void since the fix (outcome reason 'exchange-part-value')
//   rainStore  the stored Weather Service climate reports behind the rain challengers: per rain station the newest day
//              with a month-to-date figure, when it was read, the station's last list read, and whether this module's
//              refusal record names a host (names and dates only)
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algoEngineOn } from "../algo1/engine.server.ts";
import { algo2Params as P, learningRule as R } from "./params.ts";

const safe = async <T>(f: () => Promise<T>): Promise<T | { error: string }> => {
  try {
    return await f();
  } catch (e) {
    return { error: e instanceof Error ? e.message.slice(0, 160) : "unreadable" };
  }
};

export async function algo2Check(sql: Sql) {
  const on = await algoEngineOn(sql);
  const trigger = await safe(async () => {
    const [n] = await sql<{ newest: string | null; nights: number }>`select max(night)::text as newest, count(*)::int as nights from algo_nightly`;
    const [hb] = await sql<{ value: unknown; at: string }>`select value, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from kv where key = ${P.heartbeatKey}`;
    return { switch: on ? "on" : "off", newestNight: n?.newest ?? null, nights: Number(n?.nights ?? 0), heartbeat: hb ? { at: hb.at, value: typeof hb.value === "string" ? JSON.parse(hb.value) : hb.value } : null };
  });
  const rule = await safe(async () => {
    const latest = await sql<{ grp: string; night: string; weights: unknown; base: number; recal: unknown; rows_used: number; updates: number }>`
      select w.grp, w.night::text as night, w.weights, w.base, w.recal, w.rows_used, (select count(*) from algo_rule_weights x where x.grp = w.grp and x.version = w.version)::int as updates
      from algo_rule_weights w where w.version = ${R.version} and w.night = (select max(night) from algo_rule_weights y where y.grp = w.grp and y.version = w.version) order by w.grp`;
    const blends = await sql<{ grp: string; day: string; rows: number; moved: number }>`
      select grp, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows, count(*) filter (where abs(blend - ours) >= 0.01)::int as moved
      from algo_rule_blend where version = ${R.version} group by 1, 2 order by 1, 2`;
    return { registerId: R.registerId, version: R.version, judgeOn: R.judgeOn, members: R.members, latest, blends, note: "counts only: the rule's score is not computed before its judge date" };
  });
  const stuck = await safe(async () => {
    const rows = await sql<{ group: string; due: string; rows: number }>`
      select coalesce(detail->>'group', 'unknown') as "group", to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due, count(*)::int as rows
      from estimates where kind = 'crowd' and graded_at is null and due_at < now() - interval '72 hours' group by 1, 2 order by 1, 2`;
    const [pv] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'crowd' and graded_at is not null and outcome->>'reason' = 'exchange-part-value'`;
    return { pastDue72h: rows, partValueVoids: Number(pv?.n ?? 0) };
  });
  const rainStore = await safe(async () => {
    const newest = await sql<{ station: string; day: string; month: number | null; final: boolean; read: string }>`
      select distinct on (station) station, to_char(day, 'YYYY-MM-DD') as day, precip_month::float8 as month, final, to_char(read_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as read
      from climate_reports where source = 'cli' and station in ('KLAX', 'KPVD') and precip_month is not null order by station, day desc`;
    const fills = await sql<{ station: string; cli: string | null; ncei: string | null }>`
      select station, to_char(cli_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as cli, to_char(ncei_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ncei from climate_fills where station in ('KLAX', 'KPVD') order by station`;
    const products = await sql<{ station: string; newest: string | null; parsed: number; unparsed: number }>`
      select station, to_char(max(issued_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as newest, count(*) filter (where parsed)::int as parsed, count(*) filter (where not parsed)::int as unparsed
      from climate_products where station in ('KLAX', 'KPVD') and issued_at > now() - interval '10 days' group by 1 order by 1`;
    const [ref] = await sql<{ value: unknown }>`select value from kv where key = 'climate-days:refused'`;
    const refused = ref ? Object.keys((typeof ref.value === "string" ? JSON.parse(ref.value) : ref.value) ?? {}) : [];
    return { newestMonthToDate: newest, fills, productsLast10Days: products, refusedHosts: refused };
  });
  return { ok: true, version: P.version, trigger, rule, stuck, rainStore, note: "read only; counts only" };
}

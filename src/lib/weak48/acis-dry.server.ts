// weak48 (register 2026-12-29-weak48-weather-forward-acis-dry): ACIS beside the final climate report, as counts. Behind
// GET /api/jobs?mode=weak48-acis-dry (cron secret, database window). Store only, writes nothing, settles nothing. No
// reading, range, pick, hit or price is selected or returned: the forward log is an open test.
import type { Sql } from "../db.ts";
import { FORWARD_STATIONS, KIND } from "../weather-forward.ts";

export type AcisCounts = { station: string; both: number; same: number; different: number };

export async function acisDryCounts(sql: Sql, now: number = Date.now()) {
  const st = FORWARD_STATIONS;
  const at = new Date(now).toISOString();
  // An ACIS day counts from 12 hours after the climate day ended at the station, in local standard time.
  const stations = await sql<AcisCounts>`
    with s as (select * from unnest(${st.map((x) => x.station)}::text[], ${st.map((x) => x.kind)}::text[], ${st.map((x) => x.stdOffset)}::int[]) as t(station, kind, off)),
    a as (select a.station, a.day, case when s.kind = 'high' then a.high else a.low end as v from climate_acis a join s on s.station = a.station
      where a.read_at >= ((a.day + 1)::timestamp at time zone 'UTC') + make_interval(hours => s.off + 12)),
    c as (select distinct on (r.station, r.day) r.station, r.day, case when s.kind = 'high' then r.high else r.low end as v from climate_reports r join s on s.station = r.station
      where r.source = 'cli' and r.final order by r.station, r.day)
    select a.station, count(*)::int as both, count(*) filter (where a.v = c.v)::int as same, count(*) filter (where a.v <> c.v)::int as different
    from a join c on c.station = a.station and c.day = a.day where a.v is not null and c.v is not null group by 1 order by 1`;
  const [waiting] = await sql<{ days: number; acis: number }>`
    with s as (select * from unnest(${st.map((x) => x.station)}::text[], ${st.map((x) => x.kind)}::text[], ${st.map((x) => x.stdOffset)}::int[]) as t(station, kind, off)),
    w as (select distinct split_part(subject, '|', 1) as station, slot::date as day from estimates where kind = ${KIND} and graded_at is null and due_at < ${at}::timestamptz)
    select count(*)::int as days, count(*) filter (where exists (select 1 from climate_acis a where a.station = w.station and a.day = w.day
      and (case when s.kind = 'high' then a.high else a.low end) is not null and a.read_at >= ((a.day + 1)::timestamp at time zone 'UTC') + make_interval(hours => s.off + 12)))::int as acis
    from w join s on s.station = w.station`;
  const sum = (k: "both" | "same" | "different") => stations.reduce((n, r) => n + Number(r[k]), 0);
  const total = { both: sum("both"), same: sum("same"), different: sum("different") };
  return {
    ok: true,
    at,
    dry: true,
    stations,
    total,
    // The entry's own stop: more than 1 in 100 different, counted from at least 100 station-days.
    draftDropped: total.both >= 100 ? total.different / total.both > 0.01 : null,
    waiting: { stationDays: Number(waiting?.days ?? 0), acisHolds: Number(waiting?.acis ?? 0) },
    note: "counts only; nothing was settled or written, and the climate report stays the log's only source of results",
  };
}

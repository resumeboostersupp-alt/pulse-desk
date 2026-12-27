// bp5: the round's read-only check for the integrator (GET /api/jobs?mode=bp5-check, cron secret, database window).
// Store only: nothing is written, no outside host is asked. Counts only: no hit, outcome, grade or score is selected.
//   weather  Weather crowd rows from 2026-12-25 by write (UTC hour): rows, and how many carry wx-nws-v1 (oursNws),
//            wx-ens-v1 (oursEns) and nbm-centre-v1 (oursNbm), with each challenger's silent reasons (brief item 2);
//   economy  Economy crowd rows by write day: rows, rows with an own chance, by the pick's basis and why not (item 3),
//            and the first rows per contract with and without an own chance;
//   nbm      the kept bulletin copy (read time, stations, cycles), the switch and the day's attempt (item 1).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { bp5Params } from "./params.ts";
import { keptWithSwitch } from "./nbm-centre.ts";

export const WEATHER_FROM = "2026-12-25T00:00:00Z";

export async function bp5Check(sql: Sql) {
  const writes = await sql<{ w: string; rows: number; nws: number; ens: number; nbm: number }>`
    select to_char(date_trunc('hour', made_at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24"Z"') as w, count(*)::int as rows,
      count(*) filter (where detail->>'oursNws' is not null)::int as nws,
      count(*) filter (where detail->>'oursEns' is not null)::int as ens,
      count(*) filter (where detail->>'oursNbm' is not null)::int as nbm
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= ${WEATHER_FROM}::timestamptz
    group by 1 order by 1`;
  const silent = await sql<{ w: string; field: string; why: string | null; n: number }>`
    select to_char(date_trunc('hour', made_at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24"Z"') as w, f.field, f.why, count(*)::int as n
    from estimates, lateral (values ('nws', detail->>'oursNws', detail->>'oursNwsWhy'), ('ens', detail->>'oursEns', detail->>'oursEnsWhy'), ('nbm', detail->>'oursNbm', detail->>'oursNbmWhy')) as f(field, v, why)
    where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= ${WEATHER_FROM}::timestamptz and f.v is null
    group by 1, 2, 3 order by 1, 2, 4 desc`;
  const econ = await sql<{ day: string; basis: string | null; why: string; n: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, detail->>'pickBasis' as basis,
      case when detail->>'ours' is not null then 'has an own chance' else coalesce(detail->>'oursWhy', '(written before bp5: no reason stored)') end as why, count(*)::int as n
    from estimates where kind = 'crowd' and detail->>'group' = 'Economy' group by 1, 2, 3 order by 1`;
  const byDay = new Map<string, { day: string; rows: number; withOurs: number; reasons: Record<string, number>; basis: Record<string, number> }>();
  for (const r of econ) {
    const d = byDay.get(r.day) ?? { day: r.day, rows: 0, withOurs: 0, reasons: {}, basis: {} };
    d.rows += r.n;
    if (r.why === "has an own chance") d.withOurs += r.n;
    else d.reasons[r.why] = (d.reasons[r.why] ?? 0) + r.n;
    const k = r.basis ?? "(not stored)";
    d.basis[k] = (d.basis[k] ?? 0) + r.n;
    byDay.set(r.day, d);
  }
  const [first] = await sql<{ subjects: number; withOurs: number; series: unknown }>`
    with f as (select distinct on (subject) subject, detail from estimates where kind = 'crowd' and detail->>'group' = 'Economy' order by subject, made_at, id)
    select count(*)::int as subjects, count(*) filter (where detail->>'ours' is not null)::int as "withOurs",
      (select jsonb_object_agg(t, n) from (select split_part(subject, '-', 1) as t, count(*) filter (where detail->>'ours' is not null)::int as n from f group by 1) x) as series
    from f`;
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${bp5Params.nbm.key}, ${bp5Params.nbm.modeKey}, 'bp5-nbm-tried')`;
  const of = (k: string) => kv.find((r) => r.key === k)?.value ?? null;
  const mode = of(bp5Params.nbm.modeKey);
  const kept = keptWithSwitch(of(bp5Params.nbm.key), mode, of("bp5-nbm-tried"));
  return {
    ok: true,
    at: new Date().toISOString(),
    weather: { from: WEATHER_FROM, byWrite: writes, silent },
    economy: { byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)), firstRows: first ?? null },
    nbm: { mode: typeof mode === "string" ? JSON.parse(mode) : mode, tried: of("bp5-nbm-tried"), readAt: kept.readAt, off: kept.off, stations: kept.rows.map((r) => ({ id: r.id, cycle: r.cycle, days: r.temps.length })) },
  };
}

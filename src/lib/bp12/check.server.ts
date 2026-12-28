// bp12: the store side of the round. Store only, no outside host.
//   storedResearchNbm  the research bulletin copy and bp5's switch, as the more-stations write reads them
//   bp12Check          GET /api/jobs?mode=bp12-check (cron secret, database window), read only, counts only:
//     nbm         wx-more rows by write day and station group: how many carry nbm-centre-v1, why not, any look-ahead;
//     copies      medians held by both copies for the same station, cycle, day and kind, and how many are equal;
//     correction  the first count of bp11's registered report (2026-12-27-bp11-weather-correction-acis-input): first rows
//                 per contract since its switch, with and without an ACIS day in the correction, graded and waiting, and
//                 how many carry each amended test's own chance. No hit, reading, chance or price is selected.
import type { Sql } from "../db.ts";
import { keptNbm, type NbmKept } from "../bp5/nbm-centre.ts";
import { bp5Params } from "../bp5/params.ts";
import { bp12Params, researchKept } from "./nbm-more.ts";

export type ResearchNbm = { kept: NbmKept; on: boolean };
const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};

/** Never throws: an unread copy leaves the two stations silent with bp5's reason. */
export async function storedResearchNbm(sql: Sql): Promise<ResearchNbm | null> {
  try {
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${bp12Params.key}, ${bp5Params.nbm.modeKey})`;
    const of = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
    return { kept: researchKept(of(bp12Params.key)), on: obj(of(bp5Params.nbm.modeKey))?.on === true };
  } catch {
    return null;
  }
}

/** Medians both copies hold for the same station, cycle, day and kind (pure). */
export function copiesAgree(board: NbmKept, research: NbmKept): { pairs: number; equal: number; stations: string[] } {
  let pairs = 0;
  let equal = 0;
  const stations: string[] = [];
  for (const b of board.rows) {
    const r = research.rows.find((x) => x.id === b.id && x.cycle === b.cycle);
    if (!r) continue;
    stations.push(b.id);
    for (const t of b.temps) {
      const u = r.temps.find((x) => x.kind === t.kind && x.date === t.date);
      if (!u || t.p50 == null || u.p50 == null) continue;
      pairs += 1;
      if (t.p50 === u.p50) equal += 1;
    }
  }
  return { pairs, equal, stations };
}

export const FROM = "2026-12-28T00:00:00Z";

export async function bp12Check(sql: Sql, now: number = Date.now()) {
  const nbm = await sql<Record<string, unknown>>`
    select slot as day, detail->>'station' as station, count(*)::int as rows,
      count(*) filter (where jsonb_typeof(detail->'oursNbm') = 'number')::int as spoke,
      count(*) filter (where (detail->>'nbmCycle')::timestamptz > made_at or (detail->>'nbmReadAt')::timestamptz > made_at)::int as "lookAhead",
      round(max(extract(epoch from made_at - (detail->>'nbmCycle')::timestamptz) / 3600)::numeric, 1)::float8 as "oldestCycleHours"
    from estimates where kind = 'wx-more' and made_at >= ${FROM}::timestamptz group by 1, 2 order by 1 desc, 2`;
  const why = await sql<Record<string, unknown>>`
    select detail->>'station' as station, detail->>'oursNbmWhy' as why, count(*)::int as rows
    from estimates where kind = 'wx-more' and made_at >= ${FROM}::timestamptz and jsonb_typeof(detail->'oursNbm') is distinct from 'number'
    group by 1, 2 order by 3 desc limit 20`;
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${bp12Params.key}, ${bp5Params.nbm.key}, 'climate-acis-correction')`;
  const of = (k: string) => kv.find((r) => r.key === k)?.value ?? null;
  const board = keptNbm(of(bp5Params.nbm.key));
  const all = keptNbm(of(bp12Params.key));
  const sw = obj(of("climate-acis-correction"));
  const since = sw?.on === true && typeof sw.at === "string" ? sw.at : null;
  // First row per contract over all time, then only those first written since the switch: a later row never stands in.
  const correction = since ? await sql<Record<string, unknown>>`
    with f as (
      select distinct on (kind, subject) kind, subject, made_at, due_at, graded_at, detail
      from estimates where kind = 'wx-more' or (kind = 'crowd' and detail->>'group' in ('Weather', 'Climate')) order by kind, subject, made_at)
    select kind, case when jsonb_typeof(detail->'correctionDays') is distinct from 'object' then 'not stamped' when (detail->'correctionDays'->>'acis')::int > 0 then 'with ACIS' else 'without ACIS' end as input,
      count(*)::int as rows, count(distinct (due_at at time zone 'UTC')::date)::int as "dueDays",
      count(*) filter (where graded_at is not null)::int as graded, count(*) filter (where graded_at is null)::int as waiting,
      min((detail->'correctionDays'->>'n')::int) as "fewestDays", min(detail->'correctionDays'->>'newest') as "oldestNewest",
      count(*) filter (where jsonb_typeof(detail->'oursNws') = 'number')::int as nws, count(*) filter (where jsonb_typeof(detail->'oursObs') = 'number')::int as obs,
      count(*) filter (where jsonb_typeof(detail->'oursEns') = 'number')::int as ens, count(*) filter (where jsonb_typeof(detail->'oursNbm') = 'number')::int as nbm
    from f where made_at >= ${since}::timestamptz and (kind = 'wx-more' or subject like 'KXHIGH%' or subject like 'KXLOW%') group by 1, 2 order by 1, 2` : [];
  return {
    ok: true, at: new Date(now).toISOString(), registerIds: [bp12Params.registerId, "2026-12-27-bp11-weather-correction-acis-input"], from: FROM,
    nbm: { byStation: nbm, silent: why, board: { readAt: board.readAt, stations: board.rows.map((r) => ({ id: r.id, cycle: r.cycle })) }, research: { readAt: all.readAt, stations: all.rows.map((r) => ({ id: r.id, cycle: r.cycle })) } },
    copies: copiesAgree(board, all),
    correction: { switchedOnAt: since, firstRows: correction },
    note: "read only; counts, dates and whether two forecast copies agree: no hit, reading, chance or price is printed",
  };
}

// bp7: the round's read-only check for the integrator (GET /api/jobs?mode=bp7-check, cron secret, database window).
// Store only: nothing is written, no outside host is asked. No hit, outcome, grade or score is selected: prices and
// our own stored chances only.
//   news     the store-only "props-news" rows (bp7/news.ts) by slot kind and UTC day, with how many carry props-role-v1;
//   across   for each "inactives" row, the same contract's first crowd row of that UTC day: how far the price moved
//            across the news (the price's move) and how far our stored chance moved (ours reads no news, so it should
//            not move): the forward reading of how long our chance lags inactives (brief item 2);
//   flags    Props crowd rows by write day with the news flag: ours made after inactives, the report copy older than
//            the newest injuries-file rewrite.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { bp7News } from "./news.ts";

const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 1e4) / 1e4);

export async function bp7Check(sql: Sql) {
  const news = await sql<{ day: string; slot: string; rows: number; role: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, split_part(slot, '|', 1) as slot, count(*)::int as rows,
      count(*) filter (where detail->>'oursRole' is not null)::int as role
    from estimates where kind = ${bp7News.kind} group by 1, 2 order by 1, 2`;
  const across = await sql<{ n: number; dp: number | null; adp: number | null; big: number; dours: number | null; mins: number | null }>`
    select count(*)::int as n, avg(n.quoted - c.quoted) as dp, avg(abs(n.quoted - c.quoted)) as adp,
      count(*) filter (where abs(n.quoted - c.quoted) >= 0.05)::int as big,
      avg(abs((n.detail->>'ours')::float8 - (c.detail->>'ours')::float8)) as dours,
      avg(extract(epoch from (n.made_at - c.made_at)) / 60) as mins
    from estimates n
    join lateral (select quoted, detail, made_at from estimates c where c.kind = 'crowd' and c.subject = n.subject
      and c.slot = to_char(n.made_at at time zone 'UTC', 'YYYY-MM-DD') limit 1) c on true
    where n.kind = ${bp7News.kind} and n.slot = 'inactives'`;
  const flags = await sql<{ day: string; rows: number; flagged: number; oursStale: number; reportStale: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail ? 'newsV')::int as flagged,
      count(*) filter (where detail->>'oursNewsStale' = 'true')::int as "oursStale",
      count(*) filter (where detail->>'reportNewsStale' = 'true')::int as "reportStale"
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= now() - interval '10 days'
    group by 1 order by 1`;
  const a = across[0];
  return {
    ok: true,
    version: bp7News.version,
    news,
    across: a ? { rows: a.n, meanPriceMove: r4(a.dp), meanAbsPriceMove: r4(a.adp), priceMoved5c: a.big, meanAbsOursMove: r4(a.dours), meanMinutesAfterFirstRow: a.mins == null ? null : Math.round(Number(a.mins)) } : null,
    flags,
    note: "Counts and stored prices only; no settlement is read. 'across' compares each inactives row with the same contract's first crowd row of that UTC day.",
  };
}

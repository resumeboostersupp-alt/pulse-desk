// models9: the round's read-only check for the integrator (GET /api/jobs?mode=models9-check, cron secret, database
// window). Store only: nothing is written, no outside host is asked. Counts and stored reasons only: no outcome, hit or
// score of any registered challenger is selected. It prints:
//   weatherByCity  the Weather crowd rows from 2026-12-25 by write day and city (the title before its date): rows, how
//                  many carry wx-nws-v1 (oursNws) and wx-ens-v1 (oursEns), and the stored silent reasons of each. The
//                  models5 check counts reasons over every city at once; the brief asks for Boston's and Miami's own.
//   gtemp          the yearly global temperature crowd rows (KXGTEMP tickers) by write day: rows, how many carry
//                  gtemp-ytd-v1's chance (oursGtemp) and the stored silent reasons (register
//                  2026-12-26-models9-gtemp-ytd-forward; rows appear only once the ledger spreads card.gtemp).
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import type { Sql } from "../db.ts";

export const WEATHER_FROM = "2026-12-25T00:00:00Z";

export type CityRow = { day: string; city: string; field: "nws" | "ens"; spoke: boolean; why: string | null; n: number };
export type CityDay = { day: string; city: string; rows: number; nws: number; ens: number; nwsWhy: Record<string, number>; ensWhy: Record<string, number> };

/** The Weather title "Boston high, 2026-12-27" names its city before the last comma; anything else is kept whole. Pure. */
export function cityOf(title: string | null): string {
  const t = (title ?? "").trim();
  const i = t.lastIndexOf(",");
  return (i > 0 ? t.slice(0, i) : t).trim() || "(no title)";
}

/**
 * Folds the per-field counts into one line per write day and city. Each stored row is counted once per field, so a
 * city's rows are the nws field's total (spoke + silent). A silent row with no stored reason is "(no reason stored)",
 * never dropped, so spoke + every reason always adds to the rows. Pure.
 */
export function foldCities(rows: CityRow[]): CityDay[] {
  const out = new Map<string, CityDay>();
  for (const r of rows) {
    const k = `${r.day}|${r.city}`;
    const d = out.get(k) ?? { day: r.day, city: r.city, rows: 0, nws: 0, ens: 0, nwsWhy: {}, ensWhy: {} };
    if (r.field === "nws") d.rows += r.n;
    if (r.spoke) d[r.field] += r.n;
    else {
      const why = r.field === "nws" ? d.nwsWhy : d.ensWhy;
      const key = r.why ?? "(no reason stored)";
      why[key] = (why[key] ?? 0) + r.n;
    }
    out.set(k, d);
  }
  return [...out.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.city < b.city ? -1 : a.city > b.city ? 1 : 0));
}

export type GtempCount = { day: string; spoke: boolean; versioned: boolean; spoke2: boolean; why: string | null; why2: string | null; n: number };

/** The KXGTEMP rows per write day: how many carry gtemp-ytd-v1 and (models10) gtemp-ytd-v2, and the silent reasons. Pure. */
export function foldGtemp(rows: GtempCount[]) {
  const byDay = new Map<string, { day: string; rows: number; oursGtemp: number; oursGtemp2: number; withVersion: number; why: Record<string, number>; why2: Record<string, number> }>();
  for (const r of rows) {
    const d = byDay.get(r.day) ?? { day: r.day, rows: 0, oursGtemp: 0, oursGtemp2: 0, withVersion: 0, why: {}, why2: {} };
    d.rows += r.n;
    if (r.spoke) d.oursGtemp += r.n;
    if (r.spoke2) d.oursGtemp2 += r.n;
    if (r.versioned) d.withVersion += r.n;
    if (!r.spoke && r.versioned) d.why[r.why ?? "(no reason stored)"] = (d.why[r.why ?? "(no reason stored)"] ?? 0) + r.n;
    if (!r.spoke2 && r.why2) d.why2[r.why2] = (d.why2[r.why2] ?? 0) + r.n;
    byDay.set(r.day, d);
  }
  return [...byDay.values()];
}

/** Props rows per write day: how many were written from 3 to 6 past games, and how many do not say (before models10). Pure. */
export function foldThin(rows: Array<{ day: string; games: number | null; n: number }>) {
  const byDay = new Map<string, { day: string; rows: number; thin: number; unstamped: number }>();
  for (const r of rows) {
    const d = byDay.get(r.day) ?? { day: r.day, rows: 0, thin: 0, unstamped: 0 };
    d.rows += r.n;
    if (r.games == null) d.unstamped += r.n;
    else if (r.games >= 3 && r.games <= 6) d.thin += r.n;
    byDay.set(r.day, d);
  }
  return [...byDay.values()];
}

export async function models9Check(sql: Sql) {
  const city = await sql<{ day: string; title: string | null; field: "nws" | "ens"; spoke: boolean; why: string | null; n: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, detail->>'title' as title, f.field, (f.v is not null) as spoke, case when f.v is null then f.why end as why, count(*)::int as n
    from estimates, lateral (values ('nws', detail->>'oursNws', detail->>'oursNwsWhy'), ('ens', detail->>'oursEns', detail->>'oursEnsWhy')) as f(field, v, why)
    where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= ${WEATHER_FROM}::timestamptz
    group by 1, 2, 3, 4, 5`;
  const weatherByCity = foldCities(city.map((r) => ({ day: r.day, city: cityOf(r.title), field: r.field, spoke: r.spoke, why: r.why, n: r.n })));
  const g = await sql<GtempCount>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, (detail->>'oursGtemp' is not null) as spoke,
      (detail->>'gtempVersion' is not null) as versioned, (detail->>'oursGtemp2' is not null) as spoke2, detail->>'gtempWhy' as why, detail->>'gtemp2Why' as why2, count(*)::int as n
    from estimates where kind = 'crowd' and subject like 'KXGTEMP%' and made_at >= ${WEATHER_FROM}::timestamptz
    group by 1, 2, 3, 4, 5, 6 order by 1`;
  // models10: how many of a day's Props rows were written from a thin history (counts only).
  const past = await sql<{ day: string; games: number | null; n: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, (detail->>'pastGames')::int as games, count(*)::int as n
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= ${WEATHER_FROM}::timestamptz
    group by 1, 2 order by 1`;
  return { ok: true as const, at: new Date().toISOString(), from: WEATHER_FROM, weatherByCity, gtemp: foldGtemp(g), propsPastGames: foldThin(past) };
}

// src7 (sources, round 7 of 20, 2026-12-27): the more-stations Weather record's store plumbing and the round's
// read-only check (register 2026-12-27-src7-weather-more-stations-nbm-forward; amendment 2026-12-27-src7-s4-nbm-
// percentiles-input-amendment). Kept apart from ledger.server.ts so a test can run it on an in-memory database with a
// fake board read.
//   collectWeatherMore  the collector step "weather more" (bets lane): off until mode=src7-wx-more-on; one board read of
//                       MORE_CITIES through the Weather page's own reader, bp5's kept bulletin copy, rows of kind wx-more
//   src7WxMoreDry       the same read, printed per series; writes no row and no kept board copy
//   src7Check           counts only, never an outcome value: graded first rows per group and due day (crowd, wx-more,
//                       btc15), the wx-more rows by write day, the research NBM series per station, and which Kalshi
//                       temperature and NFL series the bets board's stored snaps hold
// Not advice.
import type { Sql } from "@/lib/db";
import type { WeatherCity } from "@/lib/weather.functions";
import type { NbmKept } from "@/lib/bp5/nbm-centre";
import type { ResearchNbm } from "@/lib/bp12/check.server";
import { moreRows } from "./more.ts";
import { MORE_CITIES, src7Params } from "./params.ts";

const P = src7Params.more;

export type MoreDeps = { read?: (opts: { store: boolean }) => Promise<WeatherCity[]>; nbm?: (sql: Sql) => Promise<NbmKept>; research?: (sql: Sql) => Promise<ResearchNbm | null>; now?: () => number };

const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};

export async function wxMoreOn(sql: Sql): Promise<boolean> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${P.modeKey}`;
    return obj(row?.value)?.on === true;
  } catch {
    return false;
  }
}

export async function setWxMoreMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<{ ok: true; on: boolean; key: string }> {
  await sql`insert into kv (key, value, at) values (${P.modeKey}, ${JSON.stringify({ on, at: new Date(now).toISOString() })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, on, key: P.modeKey };
}

async function readBoard(deps: MoreDeps, store: boolean): Promise<WeatherCity[]> {
  if (deps.read) return deps.read({ store });
  const { readWeatherFor } = await import("@/lib/weather.functions");
  return readWeatherFor(MORE_CITIES, { kept: P.keptKey, inputs: P.inputsKey, store });
}

async function keptNbmOf(sql: Sql, deps: MoreDeps): Promise<NbmKept> {
  if (deps.nbm) return deps.nbm(sql);
  return (await import("@/lib/bp5/nbm-read.server")).storedBoardNbm(sql);
}

/** Denver's and Philadelphia's blocks (bp12). A test that fakes only bp5's copy reads none. */
async function researchNbmOf(sql: Sql, deps: MoreDeps): Promise<ResearchNbm | null> {
  if (deps.research) return deps.research(sql);
  if (deps.nbm) return null;
  return (await import("@/lib/bp12/check.server")).storedResearchNbm(sql);
}

/** The collector step. Never throws: a failed read is a note, and nothing is written. */
export async function collectWeatherMore(sql: Sql, deps: MoreDeps = {}): Promise<string> {
  if (!(await wxMoreOn(sql))) return "weather more off (mode=src7-wx-more-on after its dry read)";
  let board: WeatherCity[];
  try {
    board = await readBoard(deps, true);
  } catch (e) {
    return `weather more: board read did not answer (${(e instanceof Error ? e.message : String(e)).slice(0, 60)})`;
  }
  const nbm = await keptNbmOf(sql, deps);
  const research = await researchNbmOf(sql, deps);
  const writeAt = (deps.now ?? Date.now)();
  const { rows, series } = moreRows(board, nbm, writeAt, research);
  let written = 0;
  for (const [kind, subject, slot, due, quoted, detail] of rows) {
    const out = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
      values (${kind}, ${subject}, ${slot}, ${due}::timestamptz, ${quoted}, ${detail}::jsonb)
      on conflict (kind, subject, slot) do nothing returning id`;
    written += out.length;
  }
  const listed = series.filter((s) => s.rows > 0).length;
  return `weather more ${written} (${rows.length} open, ${listed} of ${series.length} series with rows)`;
}

/** The dry read: what one run would write, per series; no row and no kept board copy is written. */
export async function src7WxMoreDry(sql: Sql, deps: MoreDeps = {}) {
  const t0 = Date.now();
  const board = await readBoard(deps, false);
  const nbm = await keptNbmOf(sql, deps);
  const research = await researchNbmOf(sql, deps);
  const writeAt = (deps.now ?? Date.now)();
  const { rows, series } = moreRows(board, nbm, writeAt, research);
  const withOurs = rows.filter((r) => typeof obj(r[5])?.ours === "number").length;
  const withNbm = rows.filter((r) => typeof obj(r[5])?.oursNbm === "number").length;
  const nbmWhy: Record<string, number> = {};
  for (const r of rows) {
    const w = obj(r[5])?.oursNbmWhy;
    if (typeof w === "string") nbmWhy[w] = (nbmWhy[w] ?? 0) + 1;
  }
  return {
    ok: true, registerId: P.registerId, version: P.version, dry: true, stored: "nothing (no wx-more row, no kept board copy)",
    switchOn: await wxMoreOn(sql), wouldWrite: rows.length, withOurs, withNbm, nbmWhy, nbmKept: { readAt: nbm.readAt, off: nbm.off, stations: nbm.rows.map((r) => r.id) }, research: research ? { on: research.on, readAt: research.kept.readAt, off: research.kept.off, stations: research.kept.rows.map((r) => ({ id: r.id, cycle: r.cycle })) } : null,
    series: series.map((s) => ({ ...s, spread: board.find((c) => c.series === s.series)?.spread ?? null, sample: board.find((c) => c.series === s.series)?.sample ?? null })),
    ms: Date.now() - t0,
    note: "the price is printed nowhere here; the climate-report store may fill for Denver and Philadelphia, as the board's reader always does",
  };
}

type Cnt = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);

/** Read only. Counts only: no hit, outcome, chance or price value is selected. */
export async function src7Check(sql: Sql, now: number = Date.now()) {
  const since = new Date(now - 21 * 86400_000).toISOString();
  // The scoreboard's unit: the first made row per subject. Graded = graded_at set; no grade's value is read.
  const graded = await sql<Cnt>`
    with firsts as (
      select distinct on (kind, subject) kind, subject, due_at, graded_at, detail->>'group' as grp,
        jsonb_typeof(detail->'ours') = 'number' as has_ours, quoted
      from estimates where kind in ('crowd', ${P.kind}) order by kind, subject, made_at)
    select kind, coalesce(grp, 'unknown') as "group", to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as day,
      count(*) filter (where graded_at is not null)::int as graded,
      count(*) filter (where graded_at is not null and has_ours and quoted > 0 and quoted < 1)::int as scorable,
      count(*) filter (where graded_at is null and due_at < now())::int as overdue,
      count(*) filter (where graded_at is null and due_at >= now())::int as waiting
    from firsts where due_at >= ${since}::timestamptz group by 1, 2, 3 order by 1, 2, 3`;
  const btc = await sql<Cnt>`
    select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where graded_at is not null and hit is not null)::int as graded,
      count(*) filter (where graded_at is not null and hit is null)::int as missing,
      count(*) filter (where graded_at is null)::int as open
    from estimates where kind = 'btc15' and due_at >= ${since}::timestamptz group by 1 order by 1`;
  const more = await sql<Cnt>`
    select slot as day, count(*)::int as rows, count(distinct detail->>'series')::int as series,
      count(*) filter (where jsonb_typeof(detail->'ours') = 'number')::int as ours,
      count(*) filter (where jsonb_typeof(detail->'oursNbm') = 'number')::int as nbm
    from estimates where kind = ${P.kind} group by 1 order by 1 desc limit 21`;
  const moreSeries = await sql<Cnt>`
    select detail->>'series' as series, count(*)::int as rows, count(distinct subject)::int as tickers,
      count(*) filter (where jsonb_typeof(detail->'oursNbm') = 'number')::int as nbm
    from estimates where kind = ${P.kind} group by 1 order by 1`;
  const moreWhy = await sql<Cnt>`
    select coalesce(detail->>'oursNbmWhy', '(spoke)') as why, count(*)::int as rows
    from estimates where kind = ${P.kind} group by 1 order by 2 desc limit 12`;
  const nbp = await sql<Cnt>`
    select split_part(series_id, ':', 2) as station, count(*)::int as rows, count(distinct series_id)::int as series,
      to_char(min(period_start), 'YYYY-MM-DD') as first, to_char(max(period_start), 'YYYY-MM-DD') as last
    from observations where series_id like 'nbp:%' group by 1 order by 1`.catch(() => []);
  const snaps = await sql<Cnt>`
    select split_part(id, '-', 1) as series, count(distinct id)::int as contracts, count(distinct split_part(id, '-', 2))::int as events
    from bet_snaps where venue = 'kalshi' and at > now() - interval '30 hours'
      and (id like 'KXHIGH%' or id like 'KXLOW%' or id like 'KXNFL%')
    group by 1 order by 1`.catch(() => []);
  const perGroup = new Map<string, { days: number; graded: number }>();
  for (const r of graded) {
    const k = `${r.kind}|${r.group}`;
    const g = perGroup.get(k) ?? { days: 0, graded: 0 };
    if (n(r.graded) > 0) g.days += 1;
    g.graded += n(r.graded);
    perGroup.set(k, g);
  }
  return {
    ok: true, registerIds: [P.registerId, "2026-12-27-src7-s4-nbm-percentiles-input-amendment"], since, switchOn: await wxMoreOn(sql),
    gradedPerDay: [...perGroup].map(([k, g]) => ({ kind: k.split("|")[0], group: k.split("|")[1], gradedDays: g.days, graded: g.graded, perGradedDay: g.days ? Math.round((g.graded / g.days) * 10) / 10 : null })),
    graded: graded.map((r) => ({ kind: String(r.kind), group: String(r.group), day: String(r.day), graded: n(r.graded), scorable: n(r.scorable), overdue: n(r.overdue), waiting: n(r.waiting) })),
    btc: btc.map((r) => ({ day: String(r.day), rows: n(r.rows), graded: n(r.graded), missing: n(r.missing), open: n(r.open) })),
    more: { byDay: more.map((r) => ({ day: String(r.day), rows: n(r.rows), series: n(r.series), ours: n(r.ours), nbm: n(r.nbm) })), bySeries: moreSeries.map((r) => ({ series: String(r.series), rows: n(r.rows), tickers: n(r.tickers), nbm: n(r.nbm) })), nbmWhy: moreWhy.map((r) => ({ why: String(r.why), rows: n(r.rows) })) },
    nbp: { byStation: nbp.map((r) => ({ station: String(r.station), rows: n(r.rows), series: n(r.series), first: r.first == null ? null : String(r.first), last: r.last == null ? null : String(r.last) })) },
    snaps: snaps.map((r) => ({ series: String(r.series), contracts: n(r.contracts), events: n(r.events) })),
    note: "counts only: no hit, outcome, chance or price value is selected",
  };
}

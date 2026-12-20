// The point-in-time store's database side (migration 0068_pit_store.sql). Rules in pit.ts; this file only moves rows.
import type { Sql } from "../db.ts";
import { asOf, plan, type KnownBasis, type Observation, type Reading, type SeriesSpec } from "./pit.ts";
import { FEATURE_JOB_VERSION } from "./features.ts";

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Registers (or refreshes the description of) the given series. */
export async function ensureSeries(sql: Sql, specs: readonly SeriesSpec[]): Promise<void> {
  for (const s of specs) {
    await sql`insert into series (series_id, source, unit, frequency, description, publication_lag, reader_id)
      values (${s.seriesId}, ${s.source}, ${s.unit}, ${s.frequency}, ${s.description}, ${`${s.publicationLag.days}d: ${s.publicationLag.note}`}, ${s.readerId})
      on conflict (series_id) do update set source = excluded.source, unit = excluded.unit, frequency = excluded.frequency, description = excluded.description, publication_lag = excluded.publication_lag, reader_id = excluded.reader_id`;
  }
}

/**
 * Writes the readings that change something (pit.ts plan): new periods as revision 0, changed values as the next
 * revision. `knownAt` (with `basis`) overrides the live rule, for backfills ('lag-rule') or ALFRED. Returns rows written.
 */
export async function recordReadings(
  sql: Sql,
  spec: Pick<SeriesSpec, "seriesId" | "readerId">,
  readings: readonly Reading[],
  fetchedAt: string,
  opts: { basis?: KnownBasis; knownAt?: (r: Reading) => string } = {},
): Promise<number> {
  if (!readings.length) return 0;
  const periods = [...new Set(readings.map((r) => r.periodStart))];
  const kept = await sql<{ period_start: unknown; revision: number; value: number | null }>`select period_start, revision, value from observations where series_id = ${spec.seriesId} and period_start = any(${periods}::date[])`;
  const planned = plan(spec, kept.map((k) => ({ periodStart: day(k.period_start), revision: Number(k.revision), value: k.value == null ? null : Number(k.value) })), readings, fetchedAt, opts);
  // pipeline3: observations' declared shape (ingest/door.ts OBSERVATION): a value that is not a number or a reading
  // "known" in the future (it would leak into a backtest before its time) is quarantined by its reader, never stored.
  const [{ OBSERVATION, sortAtDoor }, { quarantine }] = await Promise.all([import("../ingest/door.ts"), import("../ingest/door.server.ts")]);
  const door = sortAtDoor(OBSERVATION, planned, { now: Date.now() });
  if (door.bad.length) await quarantine(sql, OBSERVATION.dataset, spec.readerId ?? spec.seriesId, door.bad);
  for (const r of door.good) await insertObservation(sql, r);
  return door.good.length;
}

export async function insertObservation(sql: Sql, r: Observation): Promise<void> {
  await sql`insert into observations (series_id, period_start, period_end, revision, value, prev_value, known_at, known_basis, fetched_at, realtime_end, linked, reader_id)
    values (${r.seriesId}, ${r.periodStart}::date, ${r.periodEnd}::date, ${r.revision}, ${r.value}, ${r.prevValue}, ${r.knownAt}::timestamptz, ${r.knownBasis}, ${r.fetchedAt}::timestamptz, ${r.realtimeEnd ?? null}::timestamptz, ${r.linked ? JSON.stringify(r.linked) : null}::jsonb, ${r.readerId ?? ""})
    on conflict (series_id, period_start, revision) do nothing`;
}

/** A series as known at time t (ISO, default now): per period the newest revision known by then, oldest period first. */
export async function readSeries(sql: Sql, seriesId: string, opts: { at?: string; from?: string } = {}): Promise<Array<[string, number]>> {
  const at = opts.at ?? new Date().toISOString();
  const rows = await sql<{ period_start: unknown; revision: number; value: number | null; known_at: unknown }>`select period_start, revision, value, known_at from observations
    where series_id = ${seriesId} and known_at <= ${at}::timestamptz and period_start >= ${opts.from ?? "1900-01-01"}::date`;
  return asOf(rows.map((r) => ({ periodStart: day(r.period_start), revision: Number(r.revision), knownAt: iso(r.known_at), value: r.value == null ? null : Number(r.value) })), at)
    .filter((r) => r.value != null)
    .map((r) => [r.periodStart, r.value as number]);
}

/**
 * readSeries plus the newest "known at" among the points it returns (datafound stage B, defect D8): a feature computed
 * from these points was knowable no earlier than that time, so that, not the compute time, is the feature's known_at.
 */
export async function readSeriesKnown(sql: Sql, seriesId: string, opts: { at?: string; from?: string } = {}): Promise<{ points: Array<[string, number]>; knownAt: string | null }> {
  const at = opts.at ?? new Date().toISOString();
  const rows = await sql<{ period_start: unknown; revision: number; value: number | null; known_at: unknown }>`select period_start, revision, value, known_at from observations
    where series_id = ${seriesId} and known_at <= ${at}::timestamptz and period_start >= ${opts.from ?? "1900-01-01"}::date`;
  const kept = asOf(rows.map((r) => ({ periodStart: day(r.period_start), revision: Number(r.revision), knownAt: iso(r.known_at), value: r.value == null ? null : Number(r.value) })), at).filter((r) => r.value != null);
  const knownAt = kept.reduce<string | null>((m, r) => (m == null || Date.parse(r.knownAt) > Date.parse(m) ? r.knownAt : m), null);
  return { points: kept.map((r) => [r.periodStart, r.value as number]), knownAt };
}

export type FeatureRow = { entity: string; day: string; feature: string; value: number | null; knownAt: string };

/** Writes (or replaces, for the same job version) a day's feature rows. */
export async function writeFeatures(sql: Sql, rows: readonly FeatureRow[], jobVersion = FEATURE_JOB_VERSION): Promise<number> {
  for (const r of rows) {
    await sql`insert into features_daily (entity, day, feature, value, known_at, job_version) values (${r.entity}, ${r.day}::date, ${r.feature}, ${r.value}, ${r.knownAt}::timestamptz, ${jobVersion})
      on conflict (entity, day, feature, job_version) do update set value = excluded.value, known_at = excluded.known_at, written_at = now()`;
  }
  return rows.length;
}

export type Coverage = {
  series: Array<{ seriesId: string; rows: number; periods: number; first: string | null; last: string | null; revised: number; lastKnownAt: string | null }>;
  features: Array<{ feature: string; entities: number; first: string | null; last: string | null; rows: number }>;
};

/** What the store holds: per series and per feature, how much and since when (health page and coverage report). */
export async function storeCoverage(sql: Sql): Promise<Coverage> {
  const s = await sql<{ series_id: string; rows: number; periods: number; first: unknown; last: unknown; revised: number; last_known: unknown }>`
    select series_id, count(*)::int as rows, count(distinct period_start)::int as periods, min(period_start) as first, max(period_start) as last,
      count(*) filter (where revision > 0)::int as revised, max(known_at) as last_known
    from observations group by series_id order by series_id`;
  const f = await sql<{ feature: string; entities: number; first: unknown; last: unknown; rows: number }>`
    select feature, count(distinct entity)::int as entities, min(day) as first, max(day) as last, count(*)::int as rows from features_daily group by feature order by feature`;
  return {
    series: s.map((r) => ({ seriesId: r.series_id, rows: Number(r.rows), periods: Number(r.periods), first: r.first ? day(r.first) : null, last: r.last ? day(r.last) : null, revised: Number(r.revised), lastKnownAt: r.last_known ? iso(r.last_known) : null })),
    features: f.map((r) => ({ feature: r.feature, entities: Number(r.entities), first: r.first ? day(r.first) : null, last: r.last ? day(r.last) : null, rows: Number(r.rows) })),
  };
}

/**
 * The replay check (backend plan phase 4's target): feature rows dated before an input they used was known. A feature
 * row's known_at must be no later than the end of its day plus one day (features are computed after the close);
 * returns the offending rows (none expected).
 */
export async function lookAheadRows(sql: Sql, limit = 20): Promise<Array<{ entity: string; day: string; feature: string; knownAt: string }>> {
  const rows = await sql<{ entity: string; day: unknown; feature: string; known_at: unknown }>`
    select entity, day, feature, known_at from features_daily where known_at > (day::timestamptz + interval '2 days') order by day desc limit ${limit}`;
  return rows.map((r) => ({ entity: r.entity, day: day(r.day), feature: r.feature, knownAt: iso(r.known_at) }));
}

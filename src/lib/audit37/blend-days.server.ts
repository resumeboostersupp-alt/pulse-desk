// audit37 (register 2026-12-31-audit37-blend-own-figure-kept-daily): the collector's read of the blend's station
// bulletin, and what it leaves in the store. The read is sources3's loadNbm, unchanged and with no request added; the
// rows go into `observations`, append only, in three statements. A store that cannot be written never costs the read.
import type { Sql } from "../db.ts";
import type { FeedView } from "../feed-cache.server.ts";
import { loadNbm, type NbmStore, type S3Deps } from "../sources3.server.ts";
import { STATIONS } from "../outside/nws.ts";
import { plan, type Observation } from "../store/pit.ts";
import { blendRows, READER_ID, type Kept } from "./blend-days.ts";

export async function keepBlendRows(sql: Sql, kept: readonly Kept[], fetchedAt: string): Promise<number> {
  if (!kept.length) return 0;
  const ids = kept.map((k) => k.spec.seriesId), days = [...new Set(kept.map((k) => k.reading.periodStart))];
  const old = await sql<{ series_id: string; day: string; revision: number; value: number | null }>`select series_id, period_start::text as day, revision, value from observations where series_id = any(${ids}::text[]) and period_start = any(${days}::date[])`;
  const planned: Observation[] = kept.flatMap(({ spec, reading }) =>
    plan(spec, old.filter((o) => o.series_id === spec.seriesId).map((o) => ({ periodStart: String(o.day).slice(0, 10), revision: Number(o.revision), value: o.value == null ? null : Number(o.value) })), [reading], fetchedAt));
  const [{ OBSERVATION, sortAtDoor }, { quarantine }] = await Promise.all([import("../ingest/door.ts"), import("../ingest/door.server.ts")]);
  const door = sortAtDoor(OBSERVATION, planned, { now: Math.max(Date.now(), Date.parse(fetchedAt)) });
  if (door.bad.length) await quarantine(sql, OBSERVATION.dataset, READER_ID, door.bad);
  if (!door.good.length) return 0;
  const specs = kept.map(({ spec: s }) => ({ id: s.seriesId, source: s.source, unit: s.unit, frequency: s.frequency, description: s.description, lag: `${s.publicationLag.days}d: ${s.publicationLag.note}`, reader: s.readerId }));
  await sql`insert into series (series_id, source, unit, frequency, description, publication_lag, reader_id)
    select r.id, r.source, r.unit, r.frequency, r.description, r.lag, r.reader from jsonb_to_recordset(${JSON.stringify(specs)}::jsonb) as r(id text, source text, unit text, frequency text, description text, lag text, reader text)
    on conflict (series_id) do nothing`;
  const rows = door.good.map((r) => ({ id: r.seriesId, day: r.periodStart, rev: r.revision, value: r.value, prev: r.prevValue, known: r.knownAt, basis: r.knownBasis, fetched: r.fetchedAt }));
  const wrote = await sql<{ series_id: string }>`insert into observations (series_id, period_start, period_end, revision, value, prev_value, known_at, known_basis, fetched_at, reader_id)
    select r.id, r.day::date, r.day::date, r.rev, r.value, r.prev, r.known::timestamptz, r.basis, r.fetched::timestamptz, ${READER_ID} from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(id text, day text, rev int, value float8, prev float8, known text, basis text, fetched text)
    on conflict (series_id, period_start, revision) do nothing returning series_id`;
  return wrote.length;
}

/** The collector's job: the same read as before, then its rows, only when this call really reached the host. */
export async function loadNbmAndKeep(deps: S3Deps = {}): Promise<FeedView<NbmStore>> {
  const at = deps.now ?? Date.now();
  const v = await loadNbm(deps);
  if (deps.storeOnly || !v.data || v.note || v.off || v.readAt == null || Date.parse(v.readAt) < at - 1000) return v;
  try {
    const sql = (deps.sql ?? (await (await import("../db.ts")).getSql())) as Sql;
    await keepBlendRows(sql, blendRows(v.data, STATIONS), new Date(Date.parse(v.readAt)).toISOString());
  } catch {
    // The kept copy is the page's; its daily rows wait for the next read.
  }
  return v;
}

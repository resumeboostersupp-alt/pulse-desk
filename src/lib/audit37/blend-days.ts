// audit37 (register 2026-12-31-audit37-blend-own-figure-kept-daily, written before this file): what one read of the
// blend's station bulletin (NBS, outside/nbm-text.ts) leaves in the store, and which bulletin a station-day of
// 2026-12-08-s4-nbm-percentiles is held against. Pure: no request, no clock.
import type { NbmStore } from "../sources3.server.ts";
import { stdDay } from "../sources4/parse.ts";
import type { Reading, SeriesSpec } from "../store/pit.ts";

export const BLEND_DAYS_ID = "2026-12-31-audit37-blend-own-figure-kept-daily";
export const READER_ID = "sources3/nbm-text";
/** The amended test reads both as known at this minute (UTC) of the day before, and the bulletins of these hours. */
export const PAIR = { percentilesAt: "20:30:00Z", fromHour: 13, toHour: 18 } as const;
const HOUR = 3600_000, DAY = 24 * HOUR;
const SOURCE = "NOAA National Blend of Models (NBS)";
const nextDay = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export type Kept = { spec: SeriesSpec; reading: Reading };
const keep = (id: string, unit: string, description: string, day: string, value: number): Kept => ({
  spec: { seriesId: id, source: SOURCE, unit, frequency: "1d", description, publicationLag: { days: 0, note: "known when the bulletin is read" }, readerId: READER_ID },
  reading: { periodStart: day, value },
});

/** The cycle a bulletin's key names ("blend.20261231/13/text/..."), as an ISO time; null for another name. */
export function cycleOfKey(key: string | null): string | null {
  const m = /^blend\.(\d{4})(\d{2})(\d{2})\/(\d{2})\//.exec(key ?? "");
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:00:00.000Z` : null;
}

/**
 * The rows of one read: for each station whose block came out of this very bulletin, the next day's high and low with
 * their spread, and the hours from the bulletin to 00 UTC of that day. A station that kept an older block adds nothing.
 */
export function blendRows(store: Pick<NbmStore, "key" | "stations">, stations: ReadonlyArray<{ id: string; tz: string }>): Kept[] {
  const cycle = cycleOfKey(store.key);
  if (!cycle) return [];
  const out: Kept[] = [];
  for (const s of store.stations) {
    const tz = stations.find((x) => x.id === s.id)?.tz;
    if (!tz || s.cycle !== cycle) continue;
    const at = Date.parse(cycle), day = nextDay(stdDay(at, tz));
    const temps = s.temps.filter((t) => t.date === day && Number.isFinite(t.f));
    if (!temps.length) continue;
    for (const t of temps) {
      out.push(keep(`nbs:${s.id}:${t.kind}-txn-d1-1d`, "°F", `${s.id} daily ${t.kind}, the blend's own figure, forecast the day before`, day, t.f));
      if (t.sd != null) out.push(keep(`nbs:${s.id}:${t.kind}-xnd-d1-1d`, "°F", `${s.id} daily ${t.kind}, the blend's own spread, forecast the day before`, day, t.sd));
    }
    // The hour marks a whole read: baselineOf may then take all four figures as they stood at it.
    if (temps.length === 2 && temps.every((t) => t.sd != null)) out.push(keep(`nbs:${s.id}:cycle-d1-1d`, "hours", `${s.id}: hours from the bulletin to 00 UTC of the day it speaks of`, day, (Date.parse(`${day}T00:00:00Z`) - at) / HOUR));
  }
  return out;
}

export type KeptRow = { seriesId: string; knownAt: string; revision: number; value: number | null };
export type Baseline = { f: number; sd: number; hour: number };
/**
 * The figure a station-day is held against: the first kept bulletin of the day before with a cycle from 13 to 18 UTC,
 * its spread never under 1. `rows`: the day's own rows of the station's nbs: series, any order. Null when none was kept.
 */
export function baselineOf(rows: readonly KeptRow[], station: string, kind: "high" | "low"): Baseline | null {
  const of = (name: string) => rows.filter((r) => r.seriesId === `nbs:${station}:${name}-d1-1d`).sort((a, b) => a.revision - b.revision);
  const reads = of("cycle").map((r) => ({ hour: 24 - Number(r.value), knownAt: Date.parse(r.knownAt) })).sort((a, b) => a.hour - b.hour);
  const hit = reads.find((r) => r.hour >= PAIR.fromHour && r.hour <= PAIR.toHour);
  if (!hit) return null;
  // The rows of one read share its time; a figure that did not change has no row of its own, so the newest by then stands.
  const then = (name: string) => of(name).filter((r) => Date.parse(r.knownAt) <= hit.knownAt).at(-1)?.value ?? null;
  const f = then(`${kind}-txn`), sd = then(`${kind}-xnd`);
  return f == null || sd == null ? null : { f, sd: Math.max(sd, 1), hour: hit.hour };
}

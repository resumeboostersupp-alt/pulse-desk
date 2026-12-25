// models4 (prediction models audit, round 4 of 40, 2026-12-25; models3 W11): a short history of each settlement
// station's observed temperatures on its current climate day, stored on every Weather crowd row at the ledger write,
// so the observation-trend idea can be measured on stored rows before any model reads it (register
// 2026-12-25-models4-weather-obs-trail-read). From what the site already fetches: the one Aviation Weather Center
// METAR answer the Weather tab's live section keeps in kv weather-live:metar (outside/metar.ts metarDay, its `temps`).
// No new host, no new request, no change to any chance. Nothing read after the write is used. Never the exchange
// price. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.

export const OBS_TRAIL_V = "wx-obs-trail-v1";

/** What one Weather crowd row stores of its station's METAR read (null with obsTrailWhy when there is none). */
export type ObsTrail = {
  v: typeof OBS_TRAIL_V;
  /** When the stored METAR section was read (kv `at`), never after the write. */
  at: string;
  /** Minutes from that read to the row's write. */
  ageMin: number;
  /** Start of the station's climate day the read covers (standard time). */
  dayStart: string;
  highF: number | null;
  highAt: string | null;
  latestF: number | null;
  latestAt: string | null;
  reports: number;
  /** Today's reports with a temperature, oldest first: [minutes after dayStart, F]. Null when the read predates them. */
  temps: Array<[number, number]> | null;
};

export type ObsTrailFields = { obsTrail: ObsTrail } | { obsTrail: null; obsTrailWhy: string };

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

/** The stored temps list, kept only as [minute, F] pairs at or before `maxMin`; null when the read has none. Pure. */
export function trailTemps(x: unknown, maxMin: number): Array<[number, number]> | null {
  if (!Array.isArray(x)) return null;
  const out: Array<[number, number]> = [];
  for (const p of x) {
    if (!Array.isArray(p) || p.length !== 2) continue;
    const m = num(p[0]);
    const f = num(p[1]);
    if (m == null || f == null || m < 0 || m > maxMin) continue;
    out.push([m, f]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * The fields one Weather crowd row stores for its station: `metar` is the station's row of the stored METAR section
 * (any shape; read defensively), `metarAt` the section's read time (kv `at`, ms) and `writeAt` the row's write (ms).
 */
export function obsTrailOf(metar: unknown, metarAt: number | null, writeAt: number): ObsTrailFields {
  const none = (why: string): ObsTrailFields => ({ obsTrail: null, obsTrailWhy: why });
  if (metarAt == null || !Number.isFinite(metarAt)) return none("no METAR read stored");
  if (metarAt > writeAt) return none("METAR read after the write");
  const m = (metar && typeof metar === "object" ? metar : null) as Record<string, unknown> | null;
  if (!m) return none("no METAR row for the station");
  const dayStart = str(m.dayStart);
  const start = dayStart ? Date.parse(dayStart) : NaN;
  if (!dayStart || !Number.isFinite(start)) return none("METAR row without its climate day");
  const latestAt = str(m.latestAt);
  if (latestAt && Date.parse(latestAt) > writeAt) return none("METAR report stamped after the write");
  const reports = num(m.reports) ?? 0;
  return {
    obsTrail: {
      v: OBS_TRAIL_V,
      at: new Date(metarAt).toISOString(),
      ageMin: Math.round((writeAt - metarAt) / 60_000),
      dayStart,
      highF: num(m.highF),
      highAt: str(m.highAt),
      latestF: num(m.latestF),
      latestAt,
      reports,
      temps: trailTemps(m.temps, Math.floor((Math.min(writeAt, metarAt) - start) / 60_000)),
    },
  };
}

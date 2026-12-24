// weak7 (owner yes 2026-12-24, item A): NOAA's 1991-2020 daily rain normals for the two monthly rain stations, read ONCE
// by the site's own route (/api/bets14?mode=rain-normals&write=1, run by the integrator inside the database window) and
// kept in kv (rain-normals). Never fetched from a builder's machine.
//
// Host and file: www.ncei.noaa.gov, the normals service the site already reads for the Weather page's temperature
// normals (src/lib/outside/nbm-normals.ts normalsUrl): /access/services/data/v1, dataset normals-daily-1991-2020,
// placeholder year 2010 (February 29 included), data type MTD-PRCP-NORMAL (the month-to-date normal rain, inches), one
// request per station. The normal rain of a run of days inside a month is the month-to-date normal at its last day less
// the one at the day before its first. Pure.

/** The monthly rain stations (market.functions.ts climateCards: KXRAINLAXM, KXRAINPVDM) and their GHCN ids. */
export const RAIN_NORMALS_STATIONS: Record<string, { ghcnd: string; expectName: string }> = {
  KLAX: { ghcnd: "USW00023174", expectName: "LOS ANGELES INTL AP" },
  KPVD: { ghcnd: "USW00014765", expectName: "PROVIDENCE" },
};

export const RAIN_NORMALS_HOST = "www.ncei.noaa.gov";

export function rainNormalsUrl(ghcnd: string): string {
  return `https://${RAIN_NORMALS_HOST}/access/services/data/v1?dataset=normals-daily-1991-2020&stations=${encodeURIComponent(ghcnd)}&startDate=2010-01-01&endDate=2010-12-31&dataTypes=MTD-PRCP-NORMAL&format=json&units=standard&includeStationName=true`;
}

export type RainNormals = { ghcnd: string; name: string | null; /** "MM-DD" → month-to-date normal rain, inches. */ mtd: Record<string, number> };

const inches = (v: unknown): number | null => {
  const x = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  // NOAA marks a missing normal with a large negative number; no month's normal rain at these stations is near 40 inches.
  return Number.isFinite(x) && x >= 0 && x < 40 ? x : null;
};

/** NOAA's rows for one station as month-day → month-to-date inches. Null unless they are that station's and cover the year. */
export function parseRainNormals(body: unknown, ghcnd: string): RainNormals | null {
  if (!Array.isArray(body)) return null;
  const mtd: Record<string, number> = {};
  let name: string | null = null;
  for (const row of body as Array<Record<string, unknown> | null>) {
    if (!row || row.STATION !== ghcnd || typeof row.DATE !== "string") continue;
    const md = row.DATE.slice(-5);
    if (!/^\d\d-\d\d$/.test(md)) continue;
    const x = inches(row["MTD-PRCP-NORMAL"]);
    if (x == null) continue;
    mtd[md] = x;
    if (name == null && typeof row.NAME === "string" && row.NAME.trim()) name = row.NAME.trim();
  }
  return Object.keys(mtd).length >= 360 ? { ghcnd, name, mtd } : null;
}

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * The normal rain (inches) for the days from `first` to `last` (YYYY-MM-DD, both counted, the same month). 0 when
 * first is after last; null when a needed day's normal is missing.
 */
export function normalRainBetween(n: RainNormals, first: string, last: string): number | null {
  if (first > last) return 0;
  if (first.slice(0, 7) !== last.slice(0, 7)) return null;
  const end = n.mtd[last.slice(5)];
  if (end == null) return null;
  const before = first.slice(8) === "01" ? 0 : n.mtd[isoDay(dayMs(first) - DAY).slice(5)];
  if (before == null) return null;
  return Math.max(0, end - before);
}

/** Each month's normal total (the month-to-date normal at its last day), for the route's print. */
export function monthTotals(n: RainNormals): Record<string, number> {
  const out: Record<string, number> = {};
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    const days = Object.keys(n.mtd).filter((k) => k.startsWith(`${mm}-`)).sort();
    const last = days.at(-1);
    if (last) out[mm] = Math.round(n.mtd[last] * 100) / 100;
  }
  return out;
}

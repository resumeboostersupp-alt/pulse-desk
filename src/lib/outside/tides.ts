// NOAA Tides & Currents (api.tidesandcurrents.noaa.gov, CO-OPS data API, no key, US government open data): the latest
// observed water level at a few coastal gauges near the Weather-page cities, the tide predicted for the same minute,
// and the next predicted high and low tide. A water level well above the prediction is a storm surge or a
// coastal-flood sign. Pure: no request is made here.
//
// Shapes relied on (confirmed with one live request each on 2026-12-05, The Battery):
//  - product=water_level&date=latest: { metadata: { id, name, lat, lon }, data: [ { t: "2026-12-05 19:36", v: "2.877",
//    s, f, q } ] }, heights in feet above MLLW, times in GMT;
//  - product=predictions: { predictions: [ { t, v } ] } (6-minute steps; with interval=hilo each also has type H/L).
//  - an error is { error: { message } }.
// Context only; not used in any score.

export const TIDES_API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";
export type TideStation = { id: string; name: string; city: string };
export const TIDE_STATIONS: TideStation[] = [
  { id: "8518750", name: "The Battery", city: "New York" },
  { id: "8443970", name: "Boston", city: "Boston" },
  { id: "8594900", name: "Washington", city: "Washington" },
  { id: "8723214", name: "Virginia Key", city: "Miami" },
  { id: "9410660", name: "Los Angeles", city: "Los Angeles" },
];
export const tidesPage = (id: string) => `https://tidesandcurrents.noaa.gov/waterlevels.html?id=${encodeURIComponent(id)}`;

const common = "datum=MLLW&units=english&time_zone=gmt&format=json&application=PulseDesk";
export const waterLevelUrl = (id: string) => `${TIDES_API}?product=water_level&station=${encodeURIComponent(id)}&date=latest&${common}`;
/** GMT "yyyyMMdd HH:mm" for the API's begin_date. */
export const gmtStamp = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
/** Six-minute predictions from an hour ago through the next 25 hours. */
export const predictionsUrl = (id: string, now: number) =>
  `${TIDES_API}?product=predictions&station=${encodeURIComponent(id)}&begin_date=${encodeURIComponent(gmtStamp(now - 3600_000))}&range=26&interval=6&${common}`;

const f = (x: unknown): number | null => {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** "2026-12-05 19:36" (GMT) to ISO. */
const gmt = (t: unknown): string | null => {
  if (typeof t !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(t)) return null;
  return `${t.replace(" ", "T")}:00.000Z`;
};

export type WaterLevel = { at: string; feet: number; name: string | null };
/** The latest observed water level. Null when the answer holds none. Pure. */
export function parseWaterLevel(json: unknown): WaterLevel | null {
  const o = json as { metadata?: { name?: unknown }; data?: unknown } | null;
  const rows = o?.data;
  if (!Array.isArray(rows) || !rows.length) return null;
  const last = rows[rows.length - 1] as { t?: unknown; v?: unknown };
  const at = gmt(last?.t);
  const feet = f(last?.v);
  if (!at || feet == null) return null;
  return { at, feet, name: typeof o?.metadata?.name === "string" ? o.metadata.name : null };
}

export type TidePoint = { at: string; feet: number };
/** Predicted heights in time order. Null when the answer holds none. Pure. */
export function parsePredictions(json: unknown): TidePoint[] | null {
  const rows = (json as { predictions?: unknown } | null)?.predictions;
  if (!Array.isArray(rows)) return null;
  const out: TidePoint[] = [];
  for (const r of rows) {
    const at = gmt((r as { t?: unknown })?.t);
    const feet = f((r as { v?: unknown })?.v);
    if (at && feet != null) out.push({ at, feet });
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out.length ? out : null;
}

/** The predicted height nearest a time (within 6 minutes), else null. Pure. */
export function predictedAt(points: TidePoint[], atIso: string): number | null {
  const t = Date.parse(atIso);
  let best: TidePoint | null = null;
  let gap = Infinity;
  for (const p of points) {
    const g = Math.abs(Date.parse(p.at) - t);
    if (g < gap) {
      gap = g;
      best = p;
    }
  }
  return best && gap <= 6 * 60_000 ? best.feet : null;
}

/** The next predicted high and low after a time: the local peaks and troughs of the six-minute series. Pure. */
export function nextTides(points: TidePoint[], afterMs: number): { high: TidePoint | null; low: TidePoint | null } {
  let high: TidePoint | null = null;
  let low: TidePoint | null = null;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    if (Date.parse(p.at) <= afterMs) continue;
    const a = points[i - 1].feet;
    const b = points[i + 1].feet;
    if (!high && p.feet >= a && p.feet > b) high = p;
    if (!low && p.feet <= a && p.feet < b) low = p;
    if (high && low) break;
  }
  return { high, low };
}

export type TideRead = { id: string; name: string; city: string; observed: WaterLevel | null; predicted: number | null; departure: number | null; nextHigh: TidePoint | null; nextLow: TidePoint | null };

/** One gauge: the latest reading, the prediction for that minute, the difference, and the next high and low. Pure. */
export function tideRead(st: TideStation, levelJson: unknown, predJson: unknown, now: number): TideRead | null {
  const observed = parseWaterLevel(levelJson);
  const points = parsePredictions(predJson);
  if (!observed && !points) return null;
  const predicted = observed && points ? predictedAt(points, observed.at) : null;
  const next = points ? nextTides(points, now) : { high: null, low: null };
  return {
    id: st.id, name: observed?.name ?? st.name, city: st.city, observed, predicted,
    departure: observed && predicted != null ? Math.round((observed.feet - predicted) * 100) / 100 : null,
    nextHigh: next.high, nextLow: next.low,
  };
}

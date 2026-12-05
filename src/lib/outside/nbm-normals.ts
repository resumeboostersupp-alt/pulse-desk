// Two reads for the seven Weather-page stations, shown side by side as context:
//
//  1. The National Blend of Models (the Weather Service's own combined forecast), through Open-Meteo
//     (api.open-meteo.com): the forecast high and low for each of the next seven days. One request carries all
//     seven stations. The per-question weather-models reader (weather-models.ts) already lists the blend among its
//     models, but it reads one day for one question and keeps nothing, so it cannot fill a seven-day table; this
//     reader uses the same model code, name and standard-time day as that one and adds the one request it lacks.
//  2. NOAA's 1991-2020 daily climate normals (ncei.noaa.gov): for every day of the year, the 30-year average high
//     and low at the station and how much they varied (standard deviation). The normals never change, so a
//     station's whole year is read once and kept.
//
// The station list is the Weather page's own (weather-forward.ts). Nothing here feeds a pick: earlier tests on this
// site found blended forecasts did not beat the market's favourite.
import { FORWARD_STATIONS, type ForwardStation } from "../weather-forward.ts";
import { MODELS, standardZone } from "./weather-models.ts";

export const NBM_MODEL = "ncep_nbm_conus";
/** The blend's name as the weather-models reader shows it. */
export const NBM_NAME = MODELS.find(([model]) => model === NBM_MODEL)?.[1] ?? "NBM (US National Blend)";

export const NORMALS_STATIONS: ForwardStation[] = FORWARD_STATIONS;

/**
 * Each station's id in NOAA's Global Historical Climatology Network ("USW000" + the station's five-digit WBAN
 * number). Each was checked against the normals service on 2026-12-02; the name it answered with is beside it.
 */
export const GHCND: Record<string, string> = {
  KMDW: "USW00014819", // CHICAGO MIDWAY AP, IL US
  KMIA: "USW00012839", // MIAMI INTL AP, FL US
  KAUS: "USW00013904", // AUSTIN BERGSTROM AP, TX US
  KBOS: "USW00014739", // BOSTON LOGAN INTL AP, MA US
  KDCA: "USW00013743", // WASHINGTON REAGAN AP, VA US
  KLAX: "USW00023174", // LOS ANGELES INTL AP, CA US
  KNYC: "USW00094728", // NEW YORK CNTRL PK TWR, NY US
};

export const WEATHER_HEADERS = { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "application/json" };

export type WeatherHost = "open-meteo" | "ncei";
/** A 403 or 429: the caller stops asking that host for a day. */
export class WeatherHostRefused extends Error {
  host: WeatherHost;
  status: number;
  constructor(host: WeatherHost, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const round1 = (x: number) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- the blend

export type BlendDay = { date: string; high: number | null; low: number | null };

/**
 * One request for every station. Each station's day is the climate report's day: midnight to midnight in local
 * standard time all year, the same day the weather-models reader asks for.
 */
export function nbmUrl(stations: ForwardStation[] = NORMALS_STATIONS): string {
  const zones = stations.map((s) => encodeURIComponent(standardZone(s.tz))).join(",");
  return `https://api.open-meteo.com/v1/forecast?latitude=${stations.map((s) => s.lat).join(",")}&longitude=${stations.map((s) => s.lon).join(",")}&daily=temperature_2m_max,temperature_2m_min&models=${NBM_MODEL}&temperature_unit=fahrenheit&forecast_days=7&timezone=${zones}`;
}

/**
 * Open-Meteo's answer (a list with one entry per place, in the order asked; a single object for one place) as each
 * station's days. Null when the answer does not line up with the stations asked for. Pure.
 */
export function parseNbm(body: unknown, stations: ForwardStation[] = NORMALS_STATIONS): Record<string, BlendDay[]> | null {
  const list = Array.isArray(body) ? body : body && typeof body === "object" ? [body] : [];
  if (list.length !== stations.length) return null;
  const out: Record<string, BlendDay[]> = {};
  for (let i = 0; i < stations.length; i++) {
    const entry = list[i] as { latitude?: unknown; longitude?: unknown; daily?: Record<string, unknown> } | null;
    const st = stations[i];
    // The grid point answered must be the station asked for.
    if (!entry || !finite(entry.latitude) || !finite(entry.longitude) || Math.abs(entry.latitude - st.lat) > 0.25 || Math.abs(entry.longitude - st.lon) > 0.25) return null;
    const daily = entry.daily ?? {};
    const times = Array.isArray(daily.time) ? daily.time : [];
    const pick = (name: string): unknown[] => {
      const plain = daily[name];
      const named = daily[`${name}_${NBM_MODEL}`];
      return Array.isArray(plain) ? plain : Array.isArray(named) ? named : [];
    };
    const highs = pick("temperature_2m_max");
    const lows = pick("temperature_2m_min");
    const days: BlendDay[] = [];
    for (let k = 0; k < times.length; k++) {
      const date = times[k];
      if (typeof date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(date)) continue;
      const high = finite(highs[k]) ? round1(highs[k] as number) : null;
      const low = finite(lows[k]) ? round1(lows[k] as number) : null;
      if (high == null && low == null) continue;
      days.push({ date, high, low });
    }
    out[st.station] = days;
  }
  return Object.values(out).some((d) => d.length) ? out : null;
}

export async function fetchNbm(stations: ForwardStation[] = NORMALS_STATIONS, opts: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<Record<string, BlendDay[]> | null> {
  const res = await (opts.fetch ?? (fetch as FetchLike))(nbmUrl(stations), { headers: WEATHER_HEADERS, signal: opts.signal });
  if (res.status === 403 || res.status === 429) throw new WeatherHostRefused("open-meteo", res.status);
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return parseNbm(await res.json(), stations);
}

// ---------------------------------------------------------------- the normals

/** One day of the year: normal high, normal low, and the standard deviation of each (°F). Null where NOAA gives none. */
export type NormalDay = [high: number | null, low: number | null, sdHigh: number | null, sdLow: number | null];
export type StationNormals = { name: string | null; days: Record<string, NormalDay> };

/** The normals are filed under the placeholder year 2010, with February 29 included. */
export function normalsUrl(ghcnd: string): string {
  return `https://www.ncei.noaa.gov/access/services/data/v1?dataset=normals-daily-1991-2020&stations=${encodeURIComponent(ghcnd)}&startDate=2010-01-01&endDate=2010-12-31&dataTypes=DLY-TMAX-NORMAL,DLY-TMIN-NORMAL,DLY-TMAX-STDDEV,DLY-TMIN-STDDEV&format=json&units=standard&includeStationName=true`;
}

const temp = (v: unknown): number | null => {
  const x = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  // NOAA marks a missing normal with a large negative number.
  return Number.isFinite(x) && x > -90 && x < 140 ? x : null;
};
const spread = (v: unknown): number | null => {
  const x = temp(v);
  return x != null && x > 0 && x < 40 ? x : null;
};

/** NOAA's rows for one station as month-day → figures. Null unless the rows are that station's and cover the year. Pure. */
export function parseNormals(body: unknown, ghcnd: string): StationNormals | null {
  if (!Array.isArray(body)) return null;
  const days: Record<string, NormalDay> = {};
  let name: string | null = null;
  for (const row of body as Array<Record<string, unknown> | null>) {
    if (!row || row.STATION !== ghcnd || typeof row.DATE !== "string") continue;
    const md = row.DATE.slice(-5);
    if (!/^\d\d-\d\d$/.test(md)) continue;
    const high = temp(row["DLY-TMAX-NORMAL"]);
    const low = temp(row["DLY-TMIN-NORMAL"]);
    if (high == null && low == null) continue;
    days[md] = [high, low, spread(row["DLY-TMAX-STDDEV"]), spread(row["DLY-TMIN-STDDEV"])];
    if (name == null && typeof row.NAME === "string" && row.NAME.trim()) name = row.NAME.trim();
  }
  return Object.keys(days).length >= 360 ? { name, days } : null;
}

export async function fetchNormals(ghcnd: string, opts: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<StationNormals | null> {
  const res = await (opts.fetch ?? (fetch as FetchLike))(normalsUrl(ghcnd), { headers: WEATHER_HEADERS, signal: opts.signal });
  if (res.status === 403 || res.status === 429) throw new WeatherHostRefused("ncei", res.status);
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  const text = await res.text();
  if (!text.trim().startsWith("[")) return null;
  return parseNormals(JSON.parse(text), ghcnd);
}

// ---------------------------------------------------------------- the comparison

export type Departure = {
  /** Forecast minus normal, °F. */
  diff: number | null;
  /** The same difference in standard deviations of that date's readings over 1991-2020. */
  sds: number | null;
};

export function departure(forecast: number | null, normal: number | null, sd: number | null): Departure {
  if (forecast == null || normal == null || !Number.isFinite(forecast) || !Number.isFinite(normal)) return { diff: null, sds: null };
  const diff = round1(forecast - normal);
  return { diff, sds: sd != null && sd > 0 ? Math.round((diff / sd) * 100) / 100 : null };
}

/**
 * The difference in plain words. How unusual it is comes from the standard deviation: across 1991-2020 about two
 * days in three fell within one standard deviation of normal, and about one in twenty fell more than two away.
 */
export function reading(d: Departure): string {
  if (d.diff == null) return "–";
  const degrees = Math.round(Math.abs(d.diff));
  if (degrees === 0) return "about normal for the date";
  const base = `${degrees} degree${degrees === 1 ? "" : "s"} ${d.diff > 0 ? "warmer" : "colder"} than normal for the date`;
  if (d.sds == null) return base;
  const far = Math.abs(d.sds);
  if (far < 1) return `${base}, which is ordinary`;
  if (far < 2) return `${base}, which is ${d.diff > 0 ? "on the warm side" : "on the cold side"} but not rare`;
  if (far < 3) return `${base}, which is unusual`;
  return `${base}, which is rare`;
}

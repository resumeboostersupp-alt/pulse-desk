// src22: the German weather service's station forecasts (DWD MOSMIX_L), pure part. A statistical forecast for one
// weather station from two models, ICON and ECMWF's: one zipped KML file a station, four runs a day (03, 09, 15 and
// 21 UTC), out about 80 minutes after the run's time, kept on the server for about two days.
// Register 2026-12-30-src22-dwd-station-forecast-feed. In no chance, rule, test or word on the site.
//
// Only airports whose file is for the settlement station itself are here. Chicago Midway and Central Park have none,
// and the Austin file (72254) is for another airfield about 12 km away: left out, never filled from a neighbour.
export const MOSMIX_HOST = "opendata.dwd.de";
export const MOSMIX_KEY = "feed:src22-dwd-stations";
/** The words the licence (CC BY 4.0) asks for when the figures were changed: Kelvin to Fahrenheit, hours to a day. */
export const MOSMIX_SOURCE = "Data basis: Deutscher Wetterdienst (MOSMIX station forecasts), turned into daily highs and lows";

/** stdOffset: hours from UTC to local standard time, the clock the climate day runs on all year. */
export const MOSMIX_STATIONS = [
  { id: "KBOS", file: "72509", stdOffset: -5 },
  { id: "KDCA", file: "72405", stdOffset: -5 },
  { id: "KDEN", file: "72565", stdOffset: -7 },
  { id: "KLAX", file: "72295", stdOffset: -8 },
  { id: "KMIA", file: "72202", stdOffset: -5 },
  { id: "KPHL", file: "72408", stdOffset: -5 },
] as const;
export type MosmixStation = (typeof MOSMIX_STATIONS)[number];
export const mosmixUrl = (s: Pick<MosmixStation, "file">): string => `https://${MOSMIX_HOST}/weather/local_forecasts/mos/MOSMIX_L/single_stations/${s.file}/kml/MOSMIX_L_LATEST_${s.file}.kmz`;

const HOUR = 3600_000;
export const DAYS_AHEAD = 3;

export type MosmixRun = { station: string; issuedAt: number; steps: number[]; kelvin: Array<number | null>; miss: Array<number | null> };
const numbers = (kml: string, element: string): Array<number | null> | null => {
  const m = new RegExp(`elementName="${element}">\\s*<dwd:value>([^<]*)<`).exec(kml);
  return m ? m[1].trim().split(/\s+/).map((x) => (/^-?\d+(\.\d+)?$/.test(x) ? Number(x) : null)) : null;
};
/** One station's file. Null unless it is that station's, with one temperature for every hour named. */
export function parseMosmix(kml: string, file: string): MosmixRun | null {
  const issuedAt = Date.parse(/<dwd:IssueTime>([^<]+)</.exec(kml)?.[1] ?? "");
  const steps = [...kml.matchAll(/<dwd:TimeStep>([^<]+)</g)].map((m) => Date.parse(m[1]));
  const kelvin = numbers(kml, "TTT"), miss = numbers(kml, "E_TTT");
  if (/<kml:name>([^<]+)</.exec(kml)?.[1]?.trim() !== file) return null;
  if (!Number.isFinite(issuedAt) || !steps.length || steps.some((t) => !Number.isFinite(t)) || kelvin?.length !== steps.length) return null;
  return { station: file, issuedAt, steps, kelvin, miss: miss?.length === steps.length ? miss : steps.map(() => null) };
}

export type StationDay = { station: string; runAt: string; day: string; highF: number; lowF: number; highMissF: number | null; lowMissF: number | null; publishedAt: string; readAt: string };
const r1 = (x: number) => Math.round(x * 10) / 10;
/**
 * The highest and lowest hourly temperature of each local standard-time day that lies wholly inside the run, both
 * midnights included; a day with an hour missing is left out. Hourly values miss a peak between two hours.
 */
export function stationDays(run: MosmixRun, station: Pick<MosmixStation, "id" | "stdOffset">, publishedAt: number, readAt: number): StationDay[] {
  const at = new Map(run.steps.map((t, i) => [t, i]));
  const out: StationDay[] = [];
  const local = (t: number) => new Date(t + station.stdOffset * HOUR).toISOString().slice(0, 10);
  let start = Date.parse(`${local(run.steps[0])}T00:00:00Z`) - station.stdOffset * HOUR;
  if (start < run.steps[0]) start += 24 * HOUR;
  for (let d = 0; d < DAYS_AHEAD; d++, start += 24 * HOUR) {
    const hours = Array.from({ length: 25 }, (_, h) => at.get(start + h * HOUR) ?? -1);
    if (hours.some((i) => i < 0 || run.kelvin[i] == null)) continue;
    const k = (i: number) => run.kelvin[i] as number;
    const hi = hours.reduce((a, b) => (k(b) > k(a) ? b : a)), lo = hours.reduce((a, b) => (k(b) < k(a) ? b : a));
    const f = (x: number) => r1((x - 273.15) * 1.8 + 32), m = (i: number) => (run.miss[i] == null ? null : r1((run.miss[i] as number) * 1.8));
    out.push({ station: station.id, runAt: new Date(run.issuedAt).toISOString(), day: local(start), highF: f(k(hi)), lowF: f(k(lo)), highMissF: m(hi), lowMissF: m(lo), publishedAt: new Date(publishedAt).toISOString(), readAt: new Date(readAt).toISOString() });
  }
  return out;
}
/** Null when the rows may be kept; else why not. */
export function badStationDays(rows: readonly StationDay[]): string | null {
  if (!rows.length) return "no whole day in the files";
  const odd = rows.find((r) => !(r.lowF <= r.highF && r.lowF > -70 && r.highF < 135));
  if (odd) return `a temperature out of range at ${odd.station}`;
  const early = rows.find((r) => !(Date.parse(r.runAt) <= Date.parse(r.publishedAt) && Date.parse(r.publishedAt) <= Date.parse(r.readAt) + 5 * 60_000));
  return early ? `times out of order at ${early.station}` : null;
}

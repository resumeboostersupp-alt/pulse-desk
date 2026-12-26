// weak4 W3: the Weather challenger "observed today" (register 2026-12-24-weak4-weather-observed-today-forward,
// version wx-obs-v1). Our own chance for the climate day right after the station's current one, with the station
// correction moved toward today's observed miss: shift' = (1 - w) shift + w (METAR running high so far - today's
// three-model blend). Same spread and range rule as the stored chance (events.ts bucketChance). Inputs are only what
// the board and the Weather tab already hold at the write; the exchange price is never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bucketChance, standardDay } from "../events.ts";
import { weak4ChallengerParams } from "./challengers-params.ts";

/** What the challenger reads of a board city (weather.functions.ts WeatherCity). */
export type ObsCity = {
  station: string;
  kind: "high" | "low";
  shift: number | null;
  spread: number | null;
  stdOffset: number;
  days: Array<{ day: string; ensemble: number | null; rows: Array<{ ticker: string; strike?: { type: string | null; floor: number | null; cap: number | null } }> }>;
};
/** What it reads of the stored METAR section (outside/metar.ts MetarRead). */
/** audit28 (register 2026-12-26-audit28-metar-newest-report-age): latestAt, the read's newest report for the station. */
export type ObsMetar = { station: string; dayStart: string; highF: number | null; latestAt?: string | null; reports: number };

export type ObsRow = { oursObs: number; obsHigh: number; todayBlend: number; shiftObs: number; obsAt: string; obsLatestAt: string };
export type ObsResult = { rows: Map<string, ObsRow>; why: string | null };

const P = weak4ChallengerParams.weather;
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * The challenger's chance per ticker for one city, or why it does not speak. `metarAt` is when the stored METAR
 * section was read (kv `at`); `writeAt` is the crowd row's write. Nothing read after `writeAt` is ever used.
 */
export function obsChallenger(city: ObsCity, metar: ObsMetar | null, metarAt: number | null, writeAt: number, params = P): ObsResult {
  const none = (why: string): ObsResult => ({ rows: new Map(), why });
  if (!(params.kinds as readonly string[]).includes(city.kind)) return none("a low station");
  if (city.shift == null || city.spread == null) return none("no station correction");
  if (!metar || metarAt == null || metar.highF == null) return none("no METAR read");
  if (metarAt > writeAt) return none("METAR read after the write");
  if (writeAt - metarAt > params.maxObsAgeMin * 60_000) return none("METAR read too old");
  // audit28 (register 2026-12-26-audit28-metar-newest-report-age): the newest report, not only the read, within the limit.
  const latest = metar.latestAt ? Date.parse(metar.latestAt) : NaN;
  if (!Number.isFinite(latest) || writeAt - latest > params.maxObsAgeMin * 60_000) return none("METAR reports too old");
  if (metar.reports < params.minReports) return none("too few reports today");
  const today = standardDay(city.stdOffset, writeAt);
  // The stored read must be of today's climate day at the station (a read from before the day turned says nothing).
  if (standardDay(city.stdOffset, Date.parse(metar.dayStart) + 3600_000) !== today) return none("METAR read of another day");
  const localHour = new Date(writeAt - city.stdOffset * 3600_000).getUTCHours();
  if (localHour < params.minLocalHour) return none("too early in the station's day");
  const todayDay = city.days.find((d) => d.day === today);
  if (!todayDay || todayDay.ensemble == null) return none("today's blend not on the board");
  const target = city.days.find((d) => d.day === nextDay(today));
  if (!target || target.ensemble == null) return none("tomorrow not on the board");
  const todayMiss = metar.highF - todayDay.ensemble;
  const shiftObs = (1 - params.w) * city.shift + params.w * todayMiss;
  const center = target.ensemble + shiftObs;
  const rows = new Map<string, ObsRow>();
  for (const row of target.rows) {
    if (!row.strike) continue;
    const p = bucketChance(row.strike, [center], city.spread);
    if (p == null) continue;
    rows.set(row.ticker, { oursObs: round(p, 6), obsHigh: metar.highF, todayBlend: round(todayDay.ensemble, 2), shiftObs: round(shiftObs, 3), obsAt: new Date(metarAt).toISOString(), obsLatestAt: new Date(latest).toISOString() });
  }
  return { rows, why: rows.size ? null : "no range with a strike" };
}

/** The stored METAR section (kv weather-live:metar, feed-store's Kept shape) as rows and read time, or nulls. */
export function storedMetar(value: unknown): { at: number | null; rows: ObsMetar[] } {
  const v = (typeof value === "string" ? safeJson(value) : value) as { at?: unknown; data?: unknown } | null;
  const at = typeof v?.at === "number" && Number.isFinite(v.at) ? v.at : null;
  const rows = Array.isArray(v?.data) ? (v!.data as ObsMetar[]).filter((r) => r && typeof r.station === "string") : [];
  return { at, rows };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

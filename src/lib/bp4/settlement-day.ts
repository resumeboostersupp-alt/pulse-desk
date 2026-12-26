// bp4 item 1: the settlement-day Weather chance (register 2026-12-26-bp4-weather-settlement-day-forward, version
// wx-sday-v1). On the station's own climate day, at its 13:00-16:00 local standard hours: P(the day's final high in a
// range) = P(max(the airport's highest reading so far, the rest of the day's high) in the range), the rest of the day's
// high ~ Normal(the card's own corrected centre for the day, the station's spread). Beside it, the card's own chance
// without the observation (oursRef: the same Normal over the range, as weather.functions.ts draws it). Inputs are only
// what the board and the stored METAR read already hold at the write; the exchange price is copied for the record and
// never read into a chance. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bucketChance, phi, standardDay } from "../events.ts";
import { bp4Params } from "./params.ts";

type Strike = { type: string | null; floor: number | null; cap: number | null };
/** What the version reads of a board city (weather.functions.ts WeatherCity). */
export type SdayCity = {
  station: string;
  kind: "high" | "low";
  shift: number | null;
  spread: number | null;
  stdOffset: number;
  readAt?: string | null;
  days: Array<{ day: string; ensemble: number | null; settled?: boolean; rows: Array<{ ticker: string; label?: string; crowd?: number; ours?: number | null; loose?: boolean; strike?: Strike; closes?: string | null }> }>;
};
/** What it reads of the stored METAR section (outside/metar.ts MetarRead). */
/** audit28 (register 2026-12-26-audit28-metar-newest-report-age): latestAt, the read's newest report for the station. */
export type SdayMetar = { station: string; dayStart: string; highF: number | null; highAt?: string | null; latestAt?: string | null; reports: number };

export type SdayRow = {
  ticker: string;
  detail: {
    v: string; station: string; day: string; hour: number; label: string | null;
    oursSday: number; oursRef: number; ours: number | null; crowd: number | null; loose: boolean; settled: boolean; priceAt: string | null;
    obsHigh: number; obsHighAt: string | null; obsAt: string; obsLatestAt: string; reports: number; centre: number; spread: number; strike: Strike;
  };
};
export type SdayResult = { day: string; hour: number | null; rows: SdayRow[]; why: string | null };

const P = bp4Params.sday;
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const hold = (p: number, params = P) => Math.min(params.cap, Math.max(params.floor, p));

/** The range's bounds as events.ts bucketChance draws them: a reading rounds to the nearest degree. Null: no range. */
export function rangeBounds(strike: Strike): { lo: number; hi: number } | null {
  const { type, floor, cap } = strike;
  if (type === "greater" && floor != null) return { lo: floor + 0.5, hi: Infinity };
  if (type === "greater_or_equal" && floor != null) return { lo: floor - 0.5, hi: Infinity };
  if (type === "less" && cap != null) return { lo: -Infinity, hi: cap - 0.5 };
  if (type === "less_or_equal" && cap != null) return { lo: -Infinity, hi: cap + 0.5 };
  if (type === "between" && floor != null && cap != null) return { lo: floor - 0.5, hi: cap + 0.5 };
  return null;
}

/**
 * P(max(observed, R) in [lo, hi)) with R ~ Normal(centre, spread): the final high's CDF is 0 below the observed high and
 * Phi((x - centre) / spread) from it on. Not held; null for a strike that is not a range.
 */
export function sdayChance(strike: Strike, observed: number, centre: number, spread: number): number | null {
  const b = rangeBounds(strike);
  if (!b || !(spread > 0) || !Number.isFinite(observed) || !Number.isFinite(centre)) return null;
  const F = (x: number) => (x === Infinity ? 1 : x === -Infinity ? 0 : x < observed ? 0 : phi((x - centre) / spread));
  return Math.max(0, F(b.hi) - F(b.lo));
}

/** The station's local standard hour at `at` (ms). */
export const localHour = (stdOffset: number, at: number) => new Date(at - stdOffset * 3600_000).getUTCHours();

/**
 * One city's settlement-day rows at `writeAt`, or why the version is silent. `metarAt` is when the stored METAR section
 * was read (kv `at`). Nothing read after `writeAt` is ever used.
 */
export function sdayChallenger(city: SdayCity, metar: SdayMetar | null, metarAt: number | null, writeAt: number, params = P): SdayResult {
  const day = standardDay(city.stdOffset, writeAt);
  const hourNow = localHour(city.stdOffset, writeAt);
  const hour = params.hours.includes(hourNow) ? hourNow : null;
  const none = (why: string): SdayResult => ({ day, hour, rows: [], why });
  if (hour == null) return none("not a write hour at the station");
  if (!(params.kinds as readonly string[]).includes(city.kind)) return none("a low station");
  if (city.shift == null || city.spread == null || !(city.spread > 0)) return none("no station correction");
  const today = city.days.find((d) => d.day === day);
  if (!today) return none("today not on the board");
  if (today.ensemble == null) return none("today's blend not on the board");
  if (!metar || metarAt == null || metar.highF == null) return none("no METAR read");
  if (metarAt > writeAt) return none("METAR read after the write");
  if (writeAt - metarAt > params.maxObsAgeMin * 60_000) return none("METAR read too old");
  // audit28 (register 2026-12-26-audit28-metar-newest-report-age): the read's stamp is when the source last answered, not
  // how new its reports are (the read stamped 19:34Z 2026-12-26 held reports only to 13:5xZ): its newest report must be
  // as recent as the read itself is required to be.
  const latest = metar.latestAt ? Date.parse(metar.latestAt) : NaN;
  if (!Number.isFinite(latest) || writeAt - latest > params.maxObsAgeMin * 60_000) return none("METAR reports too old");
  // The stored read must be of today's climate day at the station (a read from before the day turned says nothing).
  if (standardDay(city.stdOffset, Date.parse(metar.dayStart) + 3600_000) !== day) return none("METAR read of another day");
  if (metar.reports < params.minReports) return none("too few reports today");
  const centre = today.ensemble + city.shift;
  const spread = city.spread;
  const rows: SdayRow[] = [];
  for (const row of today.rows) {
    if (!row.ticker || !row.strike) continue;
    const p = sdayChance(row.strike, metar.highF, centre, spread);
    const ref = bucketChance(row.strike, [centre], spread);
    if (p == null || ref == null) continue;
    rows.push({
      ticker: row.ticker,
      detail: {
        v: params.version, station: city.station, day, hour, label: row.label ?? null,
        oursSday: round(hold(p, params), 6), oursRef: round(ref, 6), ours: typeof row.ours === "number" ? round(row.ours, 6) : null,
        crowd: typeof row.crowd === "number" ? row.crowd : null, loose: row.loose === true, settled: today.settled === true, priceAt: city.readAt ?? null,
        obsHigh: metar.highF, obsHighAt: metar.highAt ?? null, obsAt: new Date(metarAt).toISOString(), obsLatestAt: new Date(latest).toISOString(), reports: metar.reports,
        centre: round(centre, 3), spread: round(spread, 3), strike: row.strike,
      },
    });
  }
  return { day, hour, rows, why: rows.length ? null : "no range with a strike" };
}

/** The slot a row is written under: the station's climate date and local standard hour, e.g. "2026-12-27T13". */
export const sdaySlot = (day: string, hour: number) => `${day}T${String(hour).padStart(2, "0")}`;

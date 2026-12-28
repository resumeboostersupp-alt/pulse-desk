// algo9 item 1: our Weather range chance made on the morning of the day itself (wx-morning-v1, register
// 2026-12-28-algo9-weather-morning-forward), hours before the usual high and after a fresher model run. Inputs are what
// the board, the kept bulletin and the stored airport reading already hold at the write; the quote is copied beside the
// chance (own-fees-v1) and never read into it. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { feeFields } from "../bp13/own-fees.ts";
import { morningNbm, type NbmCopy } from "../algo14/morning-nbm.ts";
import type { NbmKept } from "../bp5/nbm-centre.ts";
import { bp4Params } from "../bp4/params.ts";
import { localHour, sdayChallenger, type SdayCity, type SdayMetar } from "../bp4/settlement-day.ts";
import { bucketChance, standardDay } from "../events.ts";
import { morningParams as P } from "./params.ts";

type Day = SdayCity["days"][number];
/** What is read of a board city (weather.functions.ts WeatherCity). */
export type MorningCity = Omit<SdayCity, "days"> & {
  inputs?: { forecastAt?: string | null } | null;
  days: Array<Omit<Day, "rows"> & { rows: Array<Day["rows"][number] & { bid?: number; ask?: number }> }>;
};
export type Metar = { at: number | null; row: SdayMetar | null };
export type MorningRow = { ticker: string; closes: string | null; oursMorning: number; detail: Record<string, unknown> };
export type MorningResult = { day: string; hour: number; rows: MorningRow[]; why: string | null };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** The station's write now: its day, hour and when that day began, or null outside its one hour. */
export function morningHour(station: string, at: number): { day: string; hour: number; dayStart: number } | null {
  const s = P.stations[station];
  if (!s || localHour(s[0], at) !== s[1]) return null;
  const day = standardDay(s[0], at);
  return { day, hour: s[1], dayStart: Date.parse(`${day}T00:00:00Z`) + s[0] * 3600_000 };
}

/** One station's rows at `writeAt`, or why it is silent; null outside its hour. */
export function morningRows(city: MorningCity, metar: Metar, nbm: NbmKept | readonly NbmCopy[], writeAt: number): MorningResult | null {
  const when = city.kind === "high" ? morningHour(city.station, writeAt) : null;
  if (!when) return null;
  const { day, hour } = when;
  const none = (why: string): MorningResult => ({ day, hour, rows: [], why });
  if (city.stdOffset !== P.stations[city.station][0]) return none("the board's clock for the station is not the one registered");
  if (!city.readAt || !(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  if (city.shift == null || city.spread == null || !(city.spread > 0)) return none("no station correction");
  const today = city.days.find((d) => d.day === day);
  if (!today) return none("today not on the board");
  if (today.ensemble == null) return none("today's blend not on the board");
  const forecastAt = city.inputs?.forecastAt ?? null;
  const age = writeAt - Date.parse(forecastAt ?? "");
  if (!(age >= 0 && age <= P.maxForecastAgeHours * 3600_000)) return none(forecastAt ? "forecast read over six hours before" : "no time stored for the forecast");

  const centre = today.ensemble + city.shift;
  const spread = Math.max(P.spreadFloor, city.spread * P.spreadShare);
  const same = { ...city, spread };
  // algo14 (2026-12-28-algo14-weather-morning-bulletin-copy): the newest kept bulletin that still gives today's high.
  const copies: readonly NbmCopy[] = "rows" in nbm ? [{ from: "board", kept: nbm }] : nbm;
  const blend = morningNbm({ station: city.station, kind: "high", spread, readAt: city.readAt }, today, copies, writeAt);
  const seen = sdayChallenger(same, metar.row, metar.at, writeAt, { ...bp4Params.sday, hours: [hour] });
  const seenOf = new Map(seen.rows.map((r) => [r.ticker, r.detail]));
  const rows = today.rows.flatMap((row): MorningRow[] => {
    const p = row.strike && row.ticker ? bucketChance(row.strike, [centre], spread) : null;
    if (p == null) return [];
    const oursMorning = round(p, 6);
    const n = blend.rows.get(row.ticker), o = seenOf.get(row.ticker);
    return [{
      ticker: row.ticker, closes: row.closes ?? null, oursMorning,
      detail: {
        v: P.version, station: city.station, day, hour, dayStart: new Date(when.dayStart).toISOString(), label: row.label ?? null, oursMorning,
        ...(n ? { oursMorningNbm: n.oursNbm, centreNbm: n.centreNbm, nbmCycle: n.nbmCycle, nbmReadAt: n.nbmReadAt, nbmFrom: blend.from } : { oursMorningNbm: null, nbmWhy: blend.why ?? "no range" }),
        ...(o ? { oursMorningObs: o.oursSday, obsHigh: o.obsHigh, obsLatestAt: o.obsLatestAt } : { oursMorningObs: null, obsWhy: seen.why ?? "no range" }),
        centre: round(centre, 3), spread: round(spread, 3), forecastAt, crowd: typeof row.crowd === "number" ? row.crowd : null, loose: row.loose === true, settled: today.settled === true, priceAt: city.readAt,
        ...feeFields(oursMorning, row.bid, row.ask, city.readAt, writeAt),
      },
    }];
  });
  return { day, hour, rows, why: rows.length ? null : "no range with a strike" };
}

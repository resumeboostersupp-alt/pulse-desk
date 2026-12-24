// models1: the Weather challenger "NWS in the centre" (register 2026-12-24-models1-weather-nws-blend-forward, version
// wx-nws-v1). Our own range chances with the centre moved a quarter of the way to the Weather Service's own figure for
// the day: centre' = (1 - w) centre + w NWS, where centre is the stored chance's (three-model blend + station shift).
// Same spread and range rule as the stored chance (events.ts bucketChance). Inputs are only what the board already
// holds at the write; the exchange price is never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bucketChance } from "../events.ts";
import { models1Params } from "./params.ts";

/** What the challenger reads of a board city and day (weather.functions.ts WeatherCity / WeatherDay). */
export type NwsCity = { shift: number | null; spread: number | null; readAt: string };
export type NwsDay = { nws: number | null; center: number | null; rows: Array<{ ticker: string; strike?: { type: string | null; floor: number | null; cap: number | null } }> };
export type NwsRow = { oursNws: number; nwsF: number; centreNws: number };
export type NwsResult = { rows: Map<string, NwsRow>; why: string | null };

const P = models1Params.weather;
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** The challenger's chance per ticker for one board day, or why it does not speak. Nothing read after `writeAt` is used. */
export function nwsChallenger(city: NwsCity, day: NwsDay, writeAt: number, params: { w: number; maxApartF: number } = P): NwsResult {
  const none = (why: string): NwsResult => ({ rows: new Map(), why });
  // The stored chance is the corrected one only with a station shift and spread; without them it is the raw blend.
  if (city.shift == null || city.spread == null || !(city.spread > 0)) return none("no station correction");
  if (!(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  if (day.center == null || !Number.isFinite(day.center)) return none("no corrected blend");
  if (day.nws == null || !Number.isFinite(day.nws)) return none("no NWS figure");
  if (Math.abs(day.nws - day.center) > params.maxApartF) return none("NWS figure too far from the blend");
  const centre = (1 - params.w) * day.center + params.w * day.nws;
  const rows = new Map<string, NwsRow>();
  for (const row of day.rows) {
    if (!row.strike) continue;
    const p = bucketChance(row.strike, [centre], city.spread);
    if (p == null) continue;
    rows.set(row.ticker, { oursNws: round(p, 6), nwsF: day.nws, centreNws: round(centre, 3) });
  }
  return { rows, why: rows.size ? null : "no range" };
}

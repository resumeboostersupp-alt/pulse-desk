// algo5 (the learning engine, round 5 of 175): the two Weather winners of the input census, written beside our own chance
// and shown nowhere, pure. Registers 2026-12-28-algo5-weather-width-forward (wx-width-v1) and -weather-which-model-forward
// (wx-models-v1); coefficients are frozen in params.ts. Both use the stored chance's own range rule and figures the board
// already read: the three models' figures for the day and their record over the station correction's days. No price.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { voicesOf, type ModelVoices } from "../bp11/correction.ts";
import { bucketChance } from "../events.ts";
import { wxChallengers as W } from "./params.ts";

type City = { kind: "high" | "low"; spread: number | null; readAt: string; voices?: ModelVoices | null };
type Day = { center: number | null; models?: number[]; rows: Array<{ ticker: string; strike?: Parameters<typeof bucketChance>[0] | null }> };
export type Shadow = { rows: Map<string, { oursWidth: number; oursModels: number }>; spreadWidth?: number; centreModels?: number; why: string | null };

const round = (x: number, k: number) => Math.round(x * 10 ** k) / 10 ** k;

export function wxShadow(city: City, day: Day, writeAt: number): Shadow {
  const none = (why: string): Shadow => ({ rows: new Map(), why });
  if (city.spread == null || !(city.spread > 0) || day.center == null) return none("no station correction");
  if (!(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  if (!city.voices || city.voices.apart.length !== 3) return none("no record of the three models kept with the correction");
  if (city.voices.n < W.minDays) return none(`the correction rests on under ${W.minDays} days`);
  if (day.models?.length !== 3) return none("not all three models answered");
  const now = voicesOf(day.models);
  const spread = city.spread * Math.exp(W.width.b[city.kind] * (now.logGap - city.voices.logGap));
  const [gfs, ecmwf] = W.models.b[city.kind];
  const move = gfs * (now.apart[0] - city.voices.apart[0]) + ecmwf * (now.apart[1] - city.voices.apart[1]);
  const centre = day.center + city.spread * Math.min(W.models.hold, Math.max(-W.models.hold, move));
  const rows: Shadow["rows"] = new Map();
  for (const row of day.rows) {
    if (!row.strike) continue;
    const [a, b] = [bucketChance(row.strike, [day.center], spread), bucketChance(row.strike, [centre], city.spread)];
    if (a != null && b != null) rows.set(row.ticker, { oursWidth: round(a, 6), oursModels: round(b, 6) });
  }
  return { rows, spreadWidth: round(spread, 4), centreModels: round(centre, 3), why: rows.size ? null : "no range" };
}

/** What one Weather ledger row stores: both chances and their one moved part, or null with the reason; always the versions. */
export function wxFields(s: Shadow, ticker: string): Record<string, unknown> {
  const v = { widthV: W.width.version, modelsV: W.models.version };
  const r = s.rows.get(ticker);
  if (!r) return { oursWidth: null, oursWidthWhy: s.why ?? "no range", oursModels: null, oursModelsWhy: s.why ?? "no range", ...v };
  return { ...r, spreadWidth: s.spreadWidth, centreModels: s.centreModels, ...v };
}

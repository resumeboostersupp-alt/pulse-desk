// algo6 (the learning engine, round 6 of 175): wx-joint-v1 (register 2026-12-28-algo6-weather-joint-forward), written
// beside our own Weather chance and shown nowhere, pure. Which model stands apart, rain and wind direction move the
// centre together, the models' disagreement moves the spread; figures frozen in params.ts. No price.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { voicesOf, type ModelVoices } from "../bp11/correction.ts";
import { bucketChance } from "../events.ts";
import { wxJoint as W } from "./params.ts";

/** Rain (ln(1 + mm)) and the wind blowing toward the east and toward the north (mph) of one station-day. */
export type Air = [rain: number, east: number, north: number];
export type AirRow = { id: string; days: Array<[day: string, air: Air]>; past: Air | null; pastDays: number };
export type AirKept = { rows: AirRow[]; readAt: string | null; off: string | null };

type Hourly = { hourly?: Record<string, Array<number | string | null>> };

/** One station's answer: the days from `today` on by the newest run, and the mean of the finished days by the runs of the day before. Pure. */
export function airOf(id: string, data: Hourly, today: string): AirRow {
  const h = data.hourly ?? {};
  const times = (h.time ?? []) as string[];
  const by = new Map<string, number[]>();
  times.forEach((t, i) => by.set(t.slice(0, 10), [...(by.get(t.slice(0, 10)) ?? []), i]));
  const figure = (hours: number[], run: "" | "_previous_day1"): Air | null => {
    const col = (v: string) => h[`${v}${run}`] ?? h[`${v}${run}_gfs_seamless`] ?? [];
    const [p, s, d] = [col("precipitation"), col("wind_speed_10m"), col("wind_direction_10m")];
    const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    const rain = hours.map((i) => p[i]).filter(num);
    const wind = hours.filter((i) => num(s[i]) && num(d[i])).map((i) => [s[i] as number, ((d[i] as number) * Math.PI) / 180]);
    if (hours.length !== 24 || rain.length < W.minHours || wind.length < W.minHours) return null;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    return [Math.log1p(24 * mean(rain)), mean(wind.map(([v, a]) => -v * Math.sin(a))), mean(wind.map(([v, a]) => -v * Math.cos(a)))];
  };
  const days: AirRow["days"] = [];
  const past: Air[] = [];
  for (const [day, hours] of by) {
    const air = figure(hours, day < today ? "_previous_day1" : "");
    if (!air) continue;
    if (day < today) past.push(air);
    else days.push([day, air]);
  }
  return { id, days, past: past.length ? ([0, 1, 2].map((k) => past.reduce((a, x) => a + x[k], 0) / past.length) as Air) : null, pastDays: past.length };
}

type City = { station: string; kind: "high" | "low"; spread: number | null; readAt: string; voices?: ModelVoices | null };
type Day = { day: string; center: number | null; models?: number[]; rows: Array<{ ticker: string; strike?: Parameters<typeof bucketChance>[0] | null }> };
export type Joint = { rows: Map<string, number>; centre?: number; spread?: number; why: string | null };

export function jointShadow(city: City, day: Day, kept: AirKept, writeAt: number): Joint {
  const none = (why: string): Joint => ({ rows: new Map(), why });
  const b = W.b[city.station];
  if (!b) return none("no figures for this station");
  if (city.spread == null || !(city.spread > 0) || day.center == null) return none("no station correction");
  if (!(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  if (!city.voices || city.voices.apart.length !== 3) return none("no record of the three models kept with the correction");
  if (city.voices.n < W.minDays) return none(`the correction rests on under ${W.minDays} days`);
  if (day.models?.length !== 3) return none("not all three models answered");
  if (kept.off) return none(kept.off);
  const readAt = Date.parse(kept.readAt ?? "");
  if (!(readAt <= writeAt)) return none("rain and wind read after the write");
  if (writeAt - readAt > W.maxAgeHours * 3600_000) return none(`rain and wind read over ${W.maxAgeHours} hours before the write`);
  const row = kept.rows.find((r) => r.id === city.station);
  const air = row?.days.find(([d]) => d === day.day)?.[1];
  if (!row || !air) return none("no rain and wind forecast for the day");
  if (!row.past || row.pastDays < W.minDays) return none(`rain and wind known on under ${W.minDays} past days`);
  const now = voicesOf(day.models);
  const x = [now.apart[0] - city.voices.apart[0], now.apart[1] - city.voices.apart[1], ...air.map((v, k) => v - row.past![k])];
  const move = x.reduce((a, v, k) => a + v * b[k], 0);
  const centre = day.center + city.spread * Math.min(W.hold, Math.max(-W.hold, move));
  const spread = city.spread * Math.exp(W.width[city.kind] * (now.logGap - city.voices.logGap));
  const rows: Joint["rows"] = new Map();
  for (const r of day.rows) {
    const p = r.strike ? bucketChance(r.strike, [centre], spread) : null;
    if (p != null) rows.set(r.ticker, Math.round(p * 1e6) / 1e6);
  }
  return { rows, centre: Math.round(centre * 1000) / 1000, spread: Math.round(spread * 1e4) / 1e4, why: rows.size ? null : "no range" };
}

export function jointFields(j: Joint, ticker: string): Record<string, unknown> {
  const p = j.rows.get(ticker);
  return p == null ? { oursJoint: null, oursJointWhy: j.why ?? "no range", jointV: W.version } : { oursJoint: p, centreJoint: j.centre, spreadJoint: j.spread, jointV: W.version };
}

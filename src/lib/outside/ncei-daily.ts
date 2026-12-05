// NOAA's official daily summaries (GHCN-Daily) for the settlement stations, from the NCEI Access Data Service
// (ncei.noaa.gov/access/services/data/v1, dataset daily-summaries, no key). Each day's max, min, rain and snow as the
// archive holds them, usually a few days behind. The site already reads this host for the 1991-2020 normals
// (nbm-normals.ts, dataset normals-daily-1991-2020); this is a different dataset, the observed days themselves, and
// it reuses the same station ids. One request covers every station. Pure: no requests here.

import { num } from "./feed-parse.ts";

export const nceiDailyUrl = (ids: string[], start: string, end: string) =>
  `https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=${ids.map(encodeURIComponent).join(",")}&dataTypes=TMAX,TMIN,PRCP,SNOW&startDate=${start}&endDate=${end}&format=json&units=standard`;

export type NceiDay = { date: string; high: number | null; low: number | null; precip: number | null; snow: number | null };

/** Rows by GHCN station id, newest day first. Rows with no figure at all are dropped. */
export function parseNceiDaily(json: unknown): Record<string, NceiDay[]> {
  const out: Record<string, NceiDay[]> = {};
  if (!Array.isArray(json)) return out;
  for (const r of json as Array<Record<string, unknown>>) {
    const id = typeof r?.STATION === "string" ? r.STATION : null;
    const date = typeof r?.DATE === "string" && /^\d{4}-\d\d-\d\d$/.test(r.DATE) ? r.DATE : null;
    if (!id || !date) continue;
    const day: NceiDay = { date, high: num(r.TMAX), low: num(r.TMIN), precip: num(r.PRCP), snow: num(r.SNOW) };
    if (day.high == null && day.low == null && day.precip == null && day.snow == null) continue;
    (out[id] ??= []).push(day);
  }
  for (const id of Object.keys(out)) out[id].sort((a, b) => (a.date < b.date ? 1 : -1));
  return out;
}

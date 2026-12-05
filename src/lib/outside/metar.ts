// Hourly airport weather reports (METARs) from the Aviation Weather Center (aviationweather.gov/api/data/metar, JSON,
// no key; about 100 requests a minute allowed). For each settlement station: the latest temperature and the running
// high and low so far on today's climate day. The climate day runs midnight to midnight in local STANDARD time all
// year, the same day the climate report (CLI) covers. Hourly reports can miss the true peak between hours, and the
// six-hour max/min groups (when reported) are folded in only when they fall wholly inside today, so the official
// report can still differ by a degree or so. Pure: no requests here.

import { num } from "./feed-parse.ts";

export const metarUrl = (ids: string[]) => `https://aviationweather.gov/api/data/metar?ids=${ids.map(encodeURIComponent).join(",")}&format=json&hours=30`;

export type MetarStation = { station: string; stdOffset: number };

export type MetarRead = {
  station: string;
  name: string | null;
  /** Start of today's climate day (ISO), standard time. */
  dayStart: string;
  latestAt: string | null;
  latestF: number | null;
  highF: number | null;
  highAt: string | null;
  lowF: number | null;
  lowAt: string | null;
  /** Hourly and special reports counted inside today's climate day. */
  reports: number;
  raw: string | null;
};

export const cToF = (c: number) => Math.round((c * 9) / 5 * 10 + 320) / 10;

type Ob = { icaoId?: unknown; obsTime?: unknown; reportTime?: unknown; temp?: unknown; maxT?: unknown; minT?: unknown; rawOb?: unknown; name?: unknown };

/** Start (ms) of the standard-time calendar day holding `now`, for a station `stdOffset` hours behind UTC. */
export function climateDayStart(now: number, stdOffset: number): number {
  const shifted = now - stdOffset * 3600_000;
  const d = new Date(shifted);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + stdOffset * 3600_000;
}

const obTime = (o: Ob): number | null => {
  const s = num(o.obsTime);
  if (s != null) return s * 1000;
  const t = typeof o.reportTime === "string" ? Date.parse(o.reportTime) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** The running high and low today for each station asked, from one METAR JSON answer. Stations with no reports come back empty. */
export function metarDay(json: unknown, stations: MetarStation[], now: number): MetarRead[] {
  const obs = Array.isArray(json) ? (json as Ob[]) : [];
  return stations.map(({ station, stdOffset }) => {
    const start = climateDayStart(now, stdOffset);
    const mine = obs
      .filter((o) => o && o.icaoId === station)
      .map((o) => ({ o, t: obTime(o) }))
      .filter((x): x is { o: Ob; t: number } => x.t != null && x.t <= now + 3600_000)
      .sort((a, b) => b.t - a.t);
    const today = mine.filter((x) => x.t >= start);
    let high: { f: number; t: number } | null = null;
    let low: { f: number; t: number } | null = null;
    const take = (c: number | null, t: number) => {
      if (c == null) return;
      const f = cToF(c);
      if (!high || f > high.f) high = { f, t };
      if (!low || f < low.f) low = { f, t };
    };
    for (const { o, t } of today) {
      take(num(o.temp), t);
      // A six-hour max/min group covers the six hours before the report; use it only when all six are today.
      if (t - 6 * 3600_000 >= start) {
        take(num(o.maxT), t);
        take(num(o.minT), t);
      }
    }
    const latest = mine[0];
    const latestC = latest ? num(latest.o.temp) : null;
    const h = high as { f: number; t: number } | null;
    const l = low as { f: number; t: number } | null;
    return {
      station,
      name: latest && typeof latest.o.name === "string" ? latest.o.name : null,
      dayStart: new Date(start).toISOString(),
      latestAt: latest ? new Date(latest.t).toISOString() : null,
      latestF: latestC == null ? null : cToF(latestC),
      highF: h ? h.f : null,
      highAt: h ? new Date(h.t).toISOString() : null,
      lowF: l ? l.f : null,
      lowAt: l ? new Date(l.t).toISOString() : null,
      reports: today.length,
      raw: latest && typeof latest.o.rawOb === "string" ? latest.o.rawOb : null,
    };
  });
}

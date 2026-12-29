// e2e12 (data end to end, round 12 of 50, 2026-12-27): the climate-report store's stall, traced.
//
// What stopped: the store (climate-days.server.ts) writes any 403, 429 or web page from api.weather.gov or NCEI into
// kv "climate-days:refused" and never asks that host again. The record is one row for all the store's stations, so
// one refusal stops every station's reports. Every other refusal record of this kind is listed in the source watch
// (source-watch.ts PAUSE_KEYS); this one was not, so the stop was invisible: the record named api.weather.gov from
// 2026-12-22, KLAX's newest stored report stayed 12-21 for five daily writes, and KPVD never got a report at all.
//
// The fix (forward only; the stop-on-refusal rule unchanged; owner 2026-12-27: api.weather.gov stays refused, find
// another free source): the record is listed in the source watch as a decided hold (never lifted; since weak47,
// 2026-12-29, the store itself asks api.weather.gov again after a short wait: climate-days.server.ts), and the rain
// stations' month so far can come from ACIS (acis-feed.ts, its own registered switch). This file reads the record and
// counts the store's days per station for the check route. Pure: no database, no request, no clock.
import { holdsOf, readHold, type ForwardHold } from "../audit17/weather-forward-clear.ts";

export const CLIMATE_REFUSED_KEY = "climate-days:refused";
/** The holds the store's refusal record names, one per host, sorted by host. */
export function climateHolds(value: unknown): ForwardHold[] {
  return Object.entries(holdsOf(value)).map(([h, v]) => readHold(h, v)).sort((a, b) => a.host.localeCompare(b.host));
}

/** One stored climate row as the check reads it. `firstRead`: when the store first held a report for that day. */
export type StoreRow = { station: string; day: string; source: "cli" | "ncei"; final: boolean; firstRead: string | null; month: boolean };

export type StationDays = {
  station: string;
  /** Distinct finished days held in the window (any source), and of them from a climate report, final, NOAA only. */
  days: number;
  cli: number;
  cliFinal: number;
  nceiOnly: number;
  /** The same count, but only days the store already held before `asOf` (the "before" of a fix). */
  daysBefore: number | null;
  /** The newest day with a climate report, and with a month-to-date rain line. */
  newestCli: string | null;
  newestMonth: string | null;
  /** Finished days (before the station's today) in the window with no row at all. */
  missing: string[];
};

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Per station: the finished days held between `from` and `to` (inclusive), by source, and how many of them were held
 * before `asOf` (null when no asOf is given). A day counts once whichever sources hold it.
 */
export function stationDays(rows: StoreRow[], stations: readonly string[], from: string, to: string, asOf: string | null): StationDays[] {
  return stations.map((station) => {
    const mine = rows.filter((r) => r.station === station && r.day >= from && r.day <= to);
    const byDay = new Map<string, StoreRow[]>();
    for (const r of mine) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
    const cliDays = [...byDay.values()].filter((rs) => rs.some((r) => r.source === "cli"));
    const missing: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) if (!byDay.has(d)) missing.push(d);
    const before = asOf == null ? null : [...byDay.values()].filter((rs) => rs.some((r) => r.firstRead != null && r.firstRead < asOf)).length;
    const cliAll = rows.filter((r) => r.station === station && r.source === "cli");
    const newest = (rs: StoreRow[]) => rs.reduce<string | null>((m, r) => (m == null || r.day > m ? r.day : m), null);
    return {
      station,
      days: byDay.size,
      cli: cliDays.length,
      cliFinal: cliDays.filter((rs) => rs.some((r) => r.source === "cli" && r.final)).length,
      nceiOnly: byDay.size - cliDays.length,
      daysBefore: before,
      newestCli: newest(cliAll),
      newestMonth: newest(cliAll.filter((r) => r.month)),
      missing,
    };
  });
}

/** One sentence on why the store stopped, from the record and the tally around it. Names hosts only. */
export function stallWords(holds: ForwardHold[], tally: Array<{ hour: string; requests: number; refusals: number }>): string {
  if (!holds.length) return "nothing holds the store: no host is written in its refusal record";
  const h = holds[0];
  const refusedHours = tally.filter((t) => t.refusals > 0);
  const what = h.status === 429 ? "a 429 (too many requests)" : h.status === 403 ? "a 403 (refused)" : h.status != null ? `an answer with status ${h.status} that was a web page, not data` : "a refusal of unstated status";
  const tallyWords = !tally.length
    ? "the request tally holds no hour of that host around then"
    : refusedHours.length
      ? `the request tally counts ${refusedHours.reduce((s, t) => s + t.refusals, 0)} refused of ${tally.reduce((s, t) => s + t.requests, 0)} requests to it in the hours around then`
      : `the request tally counts no refusal among ${tally.reduce((s, t) => s + t.requests, 0)} requests to it in the hours around then (so the stop came from a web page where data was asked for, or from a request the tally did not see)`;
  return `${h.host} was written in the store's refusal record ${h.since ? `at ${h.since.slice(0, 16).replace("T", " ")} UTC` : "at an unstated time"} after ${what}; ${tallyWords}`;
}

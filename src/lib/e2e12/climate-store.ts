// e2e12 (data end to end, round 12 of 50, 2026-12-27): the climate-report store's stall, traced.
//
// What stopped: the store (climate-days.server.ts) writes any 403, 429 or web page from api.weather.gov or NCEI into
// kv "climate-days:refused" and never asks that host again "until the record is removed". The record is one row for
// all eight stations, so one refusal stops every station's reports. Every other refusal record of this kind is listed
// in the source watch (source-watch.ts PAUSE_KEYS): shown on the health page while it holds, and lifted for one more
// try a week after it began (RETRY_DAYS). This one was never listed, so it was invisible and nothing ever lifted it:
// the record named api.weather.gov from 2026-12-22, KLAX's newest stored report stayed 12-21 for five daily writes,
// and KPVD (whose rain card first asked after the record was written) never got a report at all.
//
// The fix (forward only; the stop-on-refusal rule itself is unchanged): the record is listed in the source watch
// (shown while it holds, the weekly one more try), and a hand clear like audit17's weather-forward one: dry first, a
// write removes exactly the hosts it names and logs them, and a new refusal holds the host again.
// Pure: no database, no request, no clock (callers pass the time).
import { holdsOf, readHold, type ForwardHold } from "../audit17/weather-forward-clear.ts";

export const CLIMATE_REFUSED_KEY = "climate-days:refused";
export const CLIMATE_CLEARED_KEY = `${CLIMATE_REFUSED_KEY}:cleared`;
/** The hosts the store reads (climate-days.server.ts climateGet allows only these). */
export const CLIMATE_HOSTS = ["api.weather.gov", "www.ncei.noaa.gov"] as const;

export type ClimateClearPlan = { holds: ForwardHold[]; clear: ForwardHold[]; after: Record<string, string>; text: string };

/** What a clear of the store's record removes: one host (one the store reads) or, with null, every hold of those hosts. */
export function climateClearPlan(value: unknown, host: string | null): ClimateClearPlan | { error: string } {
  if (host != null && !(CLIMATE_HOSTS as readonly string[]).includes(host)) return { error: `host is one of ${CLIMATE_HOSTS.join(", ")}` };
  const now = holdsOf(value);
  const holds = Object.entries(now).map(([h, v]) => readHold(h, v)).sort((a, b) => a.host.localeCompare(b.host));
  const clearable = (h: string) => (CLIMATE_HOSTS as readonly string[]).includes(h) && (host == null || h === host);
  const clear = holds.filter((h) => clearable(h.host));
  const after = Object.fromEntries(Object.entries(now).filter(([h]) => !clearable(h)));
  const kept = Object.keys(after);
  const said = (h: ForwardHold) => `${h.host} (held since ${h.since ? `${h.since.slice(0, 16).replace("T", " ")} UTC` : "an unstated time"}${h.status != null ? `, status ${h.status}` : ""})`;
  const text = !holds.length
    ? "nothing is held: the climate-report store is not stopped by a refusal"
    : !clear.length
      ? `nothing to clear for ${host}; held: ${holds.map(said).join(", ")}`
      : `clears ${clear.map(said).join(", ")}; each station asks again at its next turn (the list at most every 3 hours per station, each report once), and a new refusal holds the host again${kept.length ? `; kept: ${kept.join(", ")}` : ""}`;
  return { holds, clear, after, text };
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

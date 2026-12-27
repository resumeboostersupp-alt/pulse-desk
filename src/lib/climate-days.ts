// The settlement stations' finished days, from the issuer (weather, owner 2026-12-14: "yes switch the weather desk").
//
// Until 2026-12-14 the weather desk read each station's year of daily highs and lows, and each rain station's month,
// from mesonet.agron.iastate.edu (Iowa State's parsed copy of the National Weather Service climate reports), about
// 259 times a day from the deployed server. That host is on the refused list and is now gated (refused-hosts.ts).
// The figures are the same in kind; they now come from:
//   1. the NWS daily climate report itself (product CLI, api.weather.gov), the document Kalshi's temperature and rain
//      contracts settle on. Every report read is kept in this site's own store (climate_reports, migration 0118), so
//      the history builds in-house: api.weather.gov lists only about a week of reports.
//   2. NOAA's daily summaries (GHCN-Daily, www.ncei.noaa.gov), only for a needed day the store does not hold and the
//      NWS no longer lists. They run a few days behind and can differ from the report on a day; where both exist the
//      report wins, and the card says how many days came from the summaries.
// Only the last few weeks (the 21-day skill and correction) and the current month (rain cards) are ever used.
// Pure: no requests, no database, no clock (every caller passes "now" or the day).

import type { Amount, CliDetail } from "./outside/nws-climate.ts";
import type { NceiDay } from "./outside/ncei-daily.ts";

/** acis: bp11, only while kv climate-acis-correction is on; rows of climate_acis, never stored in climate_reports. */
export type ClimateSource = "cli" | "ncei" | "acis";

/** One station-day from one source, as stored in climate_reports. Precipitation in inches; a trace is 0 with `trace`. */
export type ClimateRow = {
  station: string;
  day: string;
  source: ClimateSource;
  high: number | null;
  low: number | null;
  precip: number | null;
  precipTrace: boolean;
  precipMonth: number | null;
  precipMonthTrace: boolean;
  /** CLI: the report covers the whole finished day (the morning-after report, or a correction). NCEI: always true. */
  final: boolean;
  issuedAt: string | null;
  productId: string | null;
};

/** One finished station-day as the desk uses it: the winning source's figures. */
export type ClimateDay = {
  day: string;
  high: number | null;
  low: number | null;
  source: ClimateSource;
  final: boolean;
  issuedAt: string | null;
  /** Set when NOAA's daily summary for the same day holds a different high or low; the climate report's figure is used. */
  nceiDiffers: { high: number | null; low: number | null } | null;
};

export type ClimateStation = {
  /** Location code of the station's CLI product on api.weather.gov. */
  cli: string;
  /** GHCN-Daily id for NCEI's daily summaries; null where no history is ever needed (rain stations use the month line). */
  ghcnd: string | null;
  /** Hours behind UTC in standard time; the climate day runs midnight to midnight in this offset all year. */
  stdOffset: number;
};

// The seven temperature stations (weather-forward.ts FORWARD_STATIONS; GHCN ids from nbm-normals.ts GHCND) and the
// one rain-only station. Kept literal here so this module stays pure and importable anywhere.
export const CLIMATE_STATIONS: Readonly<Record<string, ClimateStation>> = {
  KMDW: { cli: "MDW", ghcnd: "USW00014819", stdOffset: 6 },
  KMIA: { cli: "MIA", ghcnd: "USW00012839", stdOffset: 5 },
  KAUS: { cli: "AUS", ghcnd: "USW00013904", stdOffset: 6 },
  KBOS: { cli: "BOS", ghcnd: "USW00014739", stdOffset: 5 },
  KDCA: { cli: "DCA", ghcnd: "USW00013743", stdOffset: 5 },
  KLAX: { cli: "LAX", ghcnd: "USW00023174", stdOffset: 8 },
  KNYC: { cli: "NYC", ghcnd: "USW00094728", stdOffset: 5 },
  KPVD: { cli: "PVD", ghcnd: null, stdOffset: 5 },
  // src7 (register 2026-12-27-src7-weather-more-stations-nbm-forward): the more-stations Weather record's two stations
  // that were not here, so their rows get the same 21-day station shift and spread as the board's.
  KDEN: { cli: "DEN", ghcnd: "USW00003017", stdOffset: 7 },
  KPHL: { cli: "PHL", ghcnd: "USW00013739", stdOffset: 5 },
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** A station's CLI list is asked at most this often, whoever asks (the claim in climate_fills). */
export const CLI_LIST_EVERY_MS = 3 * HOUR;
/** NCEI is asked for a station at most once a day, and only when a needed day is missing. */
export const NCEI_EVERY_MS = 24 * HOUR;
/** New CLI products fetched per station per fill, newest first (a first fill lists about 14). */
export const MAX_PRODUCTS_PER_FILL = 20;
/** Finished days the desk reads: the 21-day skill and correction, with room for gaps. */
export const HISTORY_DAYS = 30;

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => isoDay(Date.parse(`${day}T00:00:00Z`) + n * DAY);
/** The station's own date now, in standard time. */
export const stationToday = (stdOffset: number, now: number) => isoDay(now - stdOffset * HOUR);
/** When a climate day ends, as a UTC instant (midnight standard time after it). */
export const dayEndsAt = (day: string, stdOffset: number) => Date.parse(`${day}T00:00:00Z`) + (24 + stdOffset) * HOUR;

const inches = (a: Amount): { v: number | null; trace: boolean } => (a === "T" ? { v: 0, trace: true } : { v: a, trace: false });

/**
 * A stored row from one CLI product. A report is final only when it covers a day that had ended when it was issued
 * and does not call itself "valid today as of" (parseClimateReport's own test), so the evening report of a day is
 * preliminary until the next morning's.
 */
export function cliRow(station: string, d: CliDetail, productId: string, issuedAt: string | null, stdOffset: number): ClimateRow {
  const p = inches(d.precip);
  const m = inches(d.precipMonth);
  const issuedMs = issuedAt ? Date.parse(issuedAt) : NaN;
  const ended = Number.isFinite(issuedMs) && issuedMs >= dayEndsAt(d.date, stdOffset);
  return {
    station, day: d.date, source: "cli",
    high: d.high, low: d.low,
    precip: p.v, precipTrace: p.trace, precipMonth: m.v, precipMonthTrace: m.trace,
    final: d.final && ended,
    issuedAt, productId,
  };
}

/** Stored rows from NCEI daily summaries for one station. Days with neither a high nor a low nor rain are skipped. */
export function nceiRows(station: string, days: NceiDay[]): ClimateRow[] {
  return days
    .filter((d) => d.high != null || d.low != null || d.precip != null)
    .map((d) => ({ station, day: d.date, source: "ncei" as const, high: d.high, low: d.low, precip: d.precip, precipTrace: false, precipMonth: null, precipMonthTrace: false, final: true, issuedAt: null, productId: null }));
}

/** For two CLI rows of one station-day: does `next` replace `kept`? A final beats a preliminary; then the later issue. */
export function replaces(next: ClimateRow, kept: ClimateRow): boolean {
  if (next.final !== kept.final) return next.final;
  const a = next.issuedAt ? Date.parse(next.issuedAt) : -Infinity;
  const b = kept.issuedAt ? Date.parse(kept.issuedAt) : -Infinity;
  return a >= b;
}

/**
 * One winning reading per day: the climate report when the store has one (final before preliminary, then the latest
 * issue), else an ACIS day when the caller passed any (bp11/correction.ts), else NOAA's daily summary. Only days in [from, to] when given.
 */
export function mergeDays(rows: ClimateRow[], from: string | null = null, to: string | null = null): Map<string, ClimateDay> {
  const cli = new Map<string, ClimateRow>();
  const ncei = new Map<string, ClimateRow>();
  const acis = new Map<string, ClimateRow>();
  for (const r of rows) {
    if ((from && r.day < from) || (to && r.day > to)) continue;
    if (r.source === "ncei") { ncei.set(r.day, r); continue; }
    if (r.source === "acis") { acis.set(r.day, r); continue; }
    const kept = cli.get(r.day);
    if (!kept || replaces(r, kept)) cli.set(r.day, r);
  }
  const out = new Map<string, ClimateDay>();
  for (const day of [...new Set([...cli.keys(), ...acis.keys(), ...ncei.keys()])].sort()) {
    const c = cli.get(day);
    const n = ncei.get(day);
    if (c) {
      const differs = n && ((n.high != null && c.high != null && n.high !== c.high) || (n.low != null && c.low != null && n.low !== c.low));
      out.set(day, { day, high: c.high, low: c.low, source: "cli", final: c.final, issuedAt: c.issuedAt, nceiDiffers: differs ? { high: n!.high, low: n!.low } : null });
    } else if (acis.has(day)) out.set(day, { day, high: acis.get(day)!.high, low: acis.get(day)!.low, source: "acis", final: true, issuedAt: null, nceiDiffers: null });
    else if (n) out.set(day, { day, high: n.high, low: n.low, source: "ncei", final: true, issuedAt: null, nceiDiffers: null });
  }
  return out;
}

/** The finished days a reader wants: the `n` days before the station's today (today is still running). */
export function wantedDays(today: string, n: number = HISTORY_DAYS): string[] {
  const out: string[] = [];
  for (let i = n; i >= 1; i--) out.push(addDays(today, -i));
  return out;
}

/**
 * The span to ask NCEI for: the wanted days the store holds nothing for and the NWS no longer lists (older than the
 * oldest listed report's day). Null when nothing is missing. With no list at all, every missing day counts.
 */
export function nceiGap(wanted: string[], have: Set<string>, oldestListedDay: string | null): { start: string; end: string } | null {
  const missing = wanted.filter((d) => !have.has(d) && (oldestListedDay == null || d < oldestListedDay));
  return missing.length ? { start: missing[0], end: missing[missing.length - 1] } : null;
}

/** Counts of the sources behind a set of days, for the card's wording. */
export function sourceCounts(days: ClimateDay[]): { cli: number; ncei: number; preliminary: number; differs: number; acis?: number } {
  const acis = days.filter((d) => d.source === "acis").length;
  return {
    ...(acis ? { acis } : {}),
    cli: days.filter((d) => d.source === "cli").length,
    ncei: days.filter((d) => d.source === "ncei").length,
    preliminary: days.filter((d) => d.source === "cli" && !d.final).length,
    differs: days.filter((d) => d.nceiDiffers).length,
  };
}

/** One plain sentence on where a run of days came from; null when every day is a final climate report. */
export function sourceWords(c: { cli: number; ncei: number; preliminary: number; differs: number; acis?: number }): string | null {
  const parts: string[] = [];
  if (c.acis) parts.push(`${c.acis} of these days ${c.acis === 1 ? "comes" : "come"} from the NOAA regional climate centers (ACIS), an archive of the same station reports`);
  if (c.ncei) parts.push(`${c.ncei} of these days ${c.ncei === 1 ? "comes" : "come"} from NOAA's daily summaries, the rest from the climate reports${c.acis ? " or ACIS" : ""}`);
  if (c.preliminary) parts.push(`${c.preliminary} ${c.preliminary === 1 ? "report is" : "reports are"} still preliminary`);
  if (c.differs) parts.push(`on ${c.differs} ${c.differs === 1 ? "day" : "days"} NOAA's daily summary differs from the climate report, and the report (what contracts settle on) is used`);
  return parts.length ? `${parts.join("; ")}.` : null;
}

/**
 * Month-to-date rain from the newest stored climate report inside the month: its "month to date" line, the day it
 * runs through and whether that report is final. Null when the store has no report for the month yet.
 */
export function monthToDate(rows: ClimateRow[], year: number, month: number): { inches: number; trace: boolean; through: string; final: boolean; issuedAt: string | null } | null {
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  let best: ClimateRow | null = null;
  for (const r of rows) {
    if (r.source !== "cli" || !r.day.startsWith(prefix) || r.precipMonth == null) continue;
    if (!best || r.day > best.day || (r.day === best.day && replaces(r, best))) best = r;
  }
  return best ? { inches: best.precipMonth!, trace: best.precipMonthTrace, through: best.day, final: best.final, issuedAt: best.issuedAt } : null;
}

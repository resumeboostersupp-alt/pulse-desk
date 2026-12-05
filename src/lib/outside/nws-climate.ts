// The National Weather Service's own climate reports for the settlement stations (api.weather.gov, no key; the
// NWS asks for a User-Agent). Two text products per station:
//   - CLI, the daily climate report: yesterday's (or today-so-far) high and low with their times, the normal and
//     record for that date, and rain and snow against normal. Temperature questions on the exchange settle on it.
//   - CF6, the preliminary monthly climate data (form F-6): every day of the month so far, high, low and rain, with
//     the month's average and its departure from normal.
// parseClimateReport in nws.ts (used for settling) reads only the date, high and low; this file reads the rest for
// display. Pure: no requests here.

import { parseClimateReport } from "./nws.ts";
import { num } from "./feed-parse.ts";

export const cliUrl = (loc: string) => `https://api.weather.gov/products/types/CLI/locations/${encodeURIComponent(loc)}/latest`;
export const cf6Url = (loc: string) => `https://api.weather.gov/products/types/CF6/locations/${encodeURIComponent(loc)}/latest`;

/** A rain or snow amount: inches, or "T" for a trace (too little to measure). */
export type Amount = number | "T" | null;

export type CliDetail = {
  date: string;
  final: boolean;
  asOfTime: string | null;
  high: number | null;
  highTime: string | null;
  low: number | null;
  lowTime: string | null;
  normalHigh: number | null;
  normalLow: number | null;
  recordHigh: number | null;
  recordHighYear: number | null;
  recordLow: number | null;
  recordLowYear: number | null;
  precip: Amount;
  precipNormal: Amount;
  precipMonth: Amount;
  precipMonthNormal: Amount;
  snow: Amount;
  issued: string | null;
};

const amount = (t: string | undefined): Amount => (t == null ? null : /^T$/i.test(t) ? "T" : num(t.replace(/R$/, "")));
const whole = (t: string | undefined) => (t == null ? null : num(t.replace(/R$/, "")));

/** The tokens after a row's label in a block, e.g. "MAXIMUM" or "MONTH TO DATE". Null when the row is absent. */
function rowTokens(block: string, label: string): string[] | null {
  const m = block.match(new RegExp(`^\\s*${label}\\s+(.+)$`, "mi"));
  return m ? m[1].trim().split(/\s+/) : null;
}

/** One temperature row: value, optional time ("354 PM"), then [record year] normal departure last-year. */
function tempRow(block: string, label: string) {
  const t = rowTokens(block, label);
  if (!t) return { value: null, time: null, normal: null, record: null, recordYear: null };
  const value = whole(t[0]);
  let rest = t.slice(1);
  let time: string | null = null;
  if (rest.length >= 2 && /^\d{3,4}$/.test(rest[0]) && /^(AM|PM)$/i.test(rest[1])) {
    const hhmm = rest[0].padStart(4, "0");
    time = `${Number(hhmm.slice(0, 2))}:${hhmm.slice(2)} ${rest[1].toUpperCase()}`;
    rest = rest.slice(2);
  } else if (rest[0] === "MM") rest = rest.slice(1);
  const n = rest.length;
  return {
    value,
    time,
    normal: n >= 3 ? whole(rest[n - 3]) : null,
    record: n >= 5 ? whole(rest[0]) : null,
    recordYear: n >= 5 ? whole(rest[1]) : null,
  };
}

/** Everything the page shows from one CLI product's text. Null when it is not a readable daily climate report. */
export function parseCliDetail(text: string, issued: string | null = null): CliDetail | null {
  const base = parseClimateReport(text);
  if (!base) return null;
  const temp = (text.split(/TEMPERATURE \(F\)/i)[1] ?? "").split(/PRECIPITATION/i)[0];
  const precipBlock = (text.split(/PRECIPITATION \(IN\)/i)[1] ?? "").split(/SNOWFALL/i)[0];
  const snowBlock = (text.split(/SNOWFALL \(IN\)/i)[1] ?? "").split(/DEGREE DAYS/i)[0];
  const max = tempRow(temp, "MAXIMUM");
  const min = tempRow(temp, "MINIMUM");
  const dayRow = rowTokens(precipBlock, "(?:YESTERDAY|TODAY)");
  const monthRow = rowTokens(precipBlock, "MONTH TO DATE");
  const snowRow = rowTokens(snowBlock, "(?:YESTERDAY|TODAY)");
  return {
    date: base.date,
    final: base.final,
    asOfTime: base.asOfTime,
    high: base.high,
    highTime: max.time,
    low: base.low,
    lowTime: min.time,
    normalHigh: max.normal,
    normalLow: min.normal,
    recordHigh: max.record,
    recordHighYear: max.recordYear,
    recordLow: min.record,
    recordLowYear: min.recordYear,
    precip: amount(dayRow?.[0]),
    precipNormal: dayRow && dayRow.length >= 4 ? amount(dayRow[dayRow.length - 3]) : null,
    precipMonth: amount(monthRow?.[0]),
    precipMonthNormal: monthRow && monthRow.length >= 4 ? amount(monthRow[monthRow.length - 3]) : null,
    snow: amount(snowRow?.[0]),
    issued,
  };
}

export type Cf6Day = { day: number; high: number | null; low: number | null; avg: number | null; departure: number | null; precip: Amount; snow: Amount };
export type Cf6Month = {
  month: string;
  year: number;
  days: Cf6Day[];
  avgTemp: number | null;
  avgDeparture: number | null;
  precipTotal: Amount;
  precipDeparture: number | null;
  highest: number | null;
  highestDay: number | null;
  lowest: number | null;
  lowestDay: number | null;
  issued: string | null;
};

const MONTH_NAMES = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

/** The month so far from one CF6 product's text. Null when it is not a readable F-6. */
export function parseCf6(text: string, issued: string | null = null): Cf6Month | null {
  if (typeof text !== "string" || !/F-6/.test(text)) return null;
  const month = text.match(/MONTH:\s+([A-Z]+)/)?.[1] ?? "";
  const year = Number(text.match(/YEAR:\s+(\d{4})/)?.[1]);
  if (!MONTH_NAMES.includes(month) || !Number.isFinite(year)) return null;
  const page1 = text.split(/PAGE 2/)[0];
  const days: Cf6Day[] = [];
  for (const line of page1.split("\n")) {
    const m = line.match(/^\s{0,2}(\d{1,2})\s+(-?\d+|M)\s+(-?\d+|M)\s+(-?\d+|M)\s+(-?\d+|M)\s+(\S+)\s+(\S+)\s+(\d*\.\d+|T|M)\s+(\d*\.\d+|T|M)\b/);
    if (!m) continue;
    const day = Number(m[1]);
    if (day < 1 || day > 31 || days.some((d) => d.day === day)) continue;
    days.push({ day, high: num(m[2]), low: num(m[3]), avg: num(m[4]), departure: num(m[5]), precip: amount(m[8]), snow: amount(m[9]) });
  }
  const after = (re: RegExp) => text.match(re)?.[1];
  const departures = [...text.matchAll(/DPTR FM NORMAL:\s+(-?\d*\.?\d+)/g)].map((m) => num(m[1]));
  const hi = text.match(/HIGHEST:\s+(-?\d+)\s+ON\s+(\d+)/);
  const lo = text.match(/LOWEST:\s+(-?\d+)\s+ON\s+(\d+)/);
  return {
    month: month[0] + month.slice(1).toLowerCase(),
    year,
    days,
    avgTemp: num(after(/AVERAGE MONTHLY:\s+(-?\d*\.?\d+)/)),
    avgDeparture: departures[0] ?? null,
    precipTotal: amount(after(/TOTAL FOR MONTH:\s+(\d*\.?\d+|T)/)),
    precipDeparture: departures[1] ?? null,
    highest: hi ? num(hi[1]) : null,
    highestDay: hi ? num(hi[2]) : null,
    lowest: lo ? num(lo[1]) : null,
    lowestDay: lo ? num(lo[2]) : null,
    issued,
  };
}

/** A product answer from api.weather.gov: its text and issue time. */
export function productText(json: unknown): { text: string; issued: string | null } | null {
  const p = json as { productText?: unknown; issuanceTime?: unknown } | null;
  if (!p || typeof p.productText !== "string") return null;
  return { text: p.productText, issued: typeof p.issuanceTime === "string" ? p.issuanceTime : null };
}

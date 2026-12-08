// Climatology for daily temperature questions, from the ACIS station data service (data.rcc-acis.org, run by NOAA's
// Regional Climate Centers, no key): for a question on the high or low at one of the settlement stations on a day
// more than three days ahead, where forecasts add little, how often the last 30 years' readings in the same
// fortnight of the year (the day itself, seven days either side) fell in each of the question's ranges. It is a
// base rate, so a chance is set only for days more than a week ahead, and it ignores the current forecast.
//
// Question matching, station choice and range parsing are the NWS reader's (nws.ts), so both read the same questions
// the same way.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { localDate, matchTempQuestion, parseRange, type TempKind } from "./nws.ts";

/** Fewest days ahead for any read: closer in, the forecast says far more than the climate does. */
export const MIN_DAYS_AHEAD = 4;
/** Fewest days ahead for a chance: within a week the forecast still carries real information this ignores. */
export const MIN_CHANCE_DAYS_AHEAD = 8;
/** Farthest ahead a question is read (a question that far out is rare and the station table may change). */
export const MAX_DAYS_AHEAD = 400;
export const YEARS = 30;
export const HALF_WINDOW_DAYS = 7;
/** Fewest readings for a share to be shown (30 years × 15 days is 450). */
export const MIN_SAMPLES = 300;

const DAY = 86400_000;

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** The readings in an ACIS StnData body ({"data": [["1996-01-01", "42"], ...]}) as date → whole °F; flagged or missing values are dropped. */
export function parseStnData(body: unknown): Map<string, number> {
  const out = new Map<string, number>();
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return out;
  for (const row of data) {
    if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[1] !== "string") continue;
    if (!/^\d{4}-\d\d-\d\d$/.test(row[0]) || !/^-?\d{1,3}$/.test(row[1].trim())) continue;
    out.set(row[0], Number(row[1]));
  }
  return out;
}

/** The readings within `half` days of the same calendar day as `date` in each of `years` years ending with `lastYear`. */
export function sameSeason(readings: Map<string, number>, date: string, lastYear: number, years = YEARS, half = HALF_WINDOW_DAYS): number[] {
  const md = date.slice(5);
  const out: number[] = [];
  for (let y = lastYear - years + 1; y <= lastYear; y++) {
    // February 29 falls back to February 28 in other years.
    let center = Date.parse(`${y}-${md}T00:00:00Z`);
    if (!Number.isFinite(center) || new Date(center).toISOString().slice(5, 10) !== md) center = Date.parse(`${y}-02-28T00:00:00Z`);
    for (let k = -half; k <= half; k++) {
      const v = readings.get(new Date(center + k * DAY).toISOString().slice(0, 10));
      if (v != null) out.push(v);
    }
  }
  return out;
}

export type Share = { label: string; count: number; share: number };

/** Share of the readings in each outcome's range; null when fewer than two outcomes read as ranges. */
export function climateShares(outcomes: Array<{ label: string }>, values: number[]): Share[] | null {
  const ranged = outcomes.map((o) => ({ label: o.label, range: parseRange(o.label) })).filter((o) => o.range != null);
  if (ranged.length < 2 || !values.length) return null;
  return ranged.map(({ label, range }) => {
    const count = values.filter((v) => v >= range!.lo && v <= range!.hi).length;
    return { label, count, share: count / values.length };
  });
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export type ClimateInputs = { question: OutsideQuestion; kind: TempKind; stationName: string; stationId: string; date: string; today: string; note: string | null; values: number[]; firstYear: number; lastYear: number; now: number };

/** The read for a matched question, with a chance only for a day more than a week ahead. */
export function buildClimateRead(input: ClimateInputs): OutsideRead | null {
  const { question, kind, stationName, stationId, date, today, note, values, firstYear, lastYear, now } = input;
  if (values.length < MIN_SAMPLES) return null;
  const shares = climateShares(question.outcomes ?? [], values);
  if (!shares) return null;
  // Labels must be unique for the chance to be filed against one outcome.
  const labels = shares.map((s) => s.label);
  if (new Set(labels).size !== labels.length) return null;
  const ahead = daysBetween(today, date);
  const word = kind === "high" ? "high" : "low";
  const top = [...shares].sort((a, b) => b.count - a.count)[0];
  const listed = [...shares].filter((s) => s.count > 0).sort((a, b) => b.count - a.count).slice(0, 5);
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const read: OutsideRead = {
    id: "acis-climatology",
    source: "NOAA Regional Climate Centers (ACIS station records)",
    url: "https://www.weather.gov/wrh/climate",
    label: `How often the ${word} at ${stationName} fell in each range around this date, ${firstYear}–${lastYear}`,
    value: listed.map((s) => `${s.label}: ${pct(s.share)}`).join(", "),
    detail: `Out of ${values.length} daily ${word}s recorded at ${stationId} within ${HALF_WINDOW_DAYS} days of ${date.slice(5)} in the last ${YEARS} years (typical: ${median}°F). This is the usual weather for the time of year, not a forecast: it ignores the current weather pattern, and recent warming means older years run a little cool.${ahead < MIN_CHANCE_DAYS_AHEAD ? " With a week or less to go a forecast says more than this, so no chance is given." : ""}${note ? ` ${note}` : ""}`,
    asOf: new Date(now).toISOString(),
  };
  if (ahead >= MIN_CHANCE_DAYS_AHEAD && top.count > 0) {
    read.chance = Math.min(0.99, Math.max(0.01, top.share));
    read.chanceFor = top.label;
    read.method = `The historical frequency for this time of year: the share of ${values.length} daily ${word}s at ${stationId} within ${HALF_WINDOW_DAYS} days of the same date in ${firstYear}–${lastYear} that fell in this range (held between 1% and 99%). It ignores the current forecast and any warming trend.`;
  }
  return read;
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json", "Content-Type": "application/json" };

/**
 * Thirty finished years of one station's daily highs or lows never change, but the read is a POST (which the shared
 * fetch memo does not keep), so every question about the station asked ACIS again. Kept 24 hours per request body
 * (apiaudit 2026-12-08); a failed read is not kept.
 */
const STATION_KEEP_MS = 24 * 3600_000;
const stationKept = new Map<string, { at: number; text: string }>();

async function stationYears(body: string, now: number): Promise<string | null> {
  const kept = stationKept.get(body);
  if (kept && now - kept.at < STATION_KEEP_MS) return kept.text;
  const res = await politeFetch("https://data.rcc-acis.org/StnData", { method: "POST", headers: HEADERS, body, signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) return null;
  const text = await res.text();
  if (!text.trim().startsWith("{")) return null;
  if (stationKept.size >= 64) stationKept.delete(stationKept.keys().next().value as string);
  stationKept.set(body, { at: now, text });
  return text;
}

/** For tests: forget the kept station years. */
export function resetClimatologyCache(): void {
  stationKept.clear();
}

export const climatologyReader: OutsideReader = async (question, now) => {
  try {
    const match = matchTempQuestion(question, now);
    if (!match) return [];
    const { kind, station, date, note } = match;
    const today = localDate(now, station.tz);
    const ahead = daysBetween(today, date);
    if (!(ahead >= MIN_DAYS_AHEAD) || ahead > MAX_DAYS_AHEAD) return [];
    const lastYear = Number(today.slice(0, 4)) - 1;
    const firstYear = lastYear - YEARS + 1;
    const text = await stationYears(JSON.stringify({ sid: station.id, sdate: `${firstYear - 1}-12-20`, edate: `${lastYear}-12-31`, elems: [{ name: kind === "high" ? "maxt" : "mint" }] }), now);
    if (text === null) return [];
    const readings = parseStnData(JSON.parse(text));
    const values = sameSeason(readings, date, lastYear);
    const read = buildClimateRead({ question, kind, stationName: station.name, stationId: station.id, date, today, note, values, firstYear, lastYear, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default climatologyReader;

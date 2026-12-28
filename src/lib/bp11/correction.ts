// bp11 (beat the price, round 11 of 40; register 2026-12-27-bp11-weather-correction-acis-input): the readings behind
// Weather's 21-day station correction while api.weather.gov stays refused to the climate-report store.
// Per finished day: the climate report where the store holds one, else the ACIS day, else NOAA's daily summary. The
// correction's formula is unchanged. Off until mode=bp11-correction-dry is clean and mode=bp11-correction-on is called.
// Pure: no request, no database, no clock.
import { dayEndsAt, type ClimateDay, type ClimateRow } from "../climate-days.ts";

export const CORRECTION_SWITCH_KEY = "climate-acis-correction";
/** An ACIS day counts only when read this long after the day ended at the station: an earlier read may hold the evening's preliminary figure. */
export const ACIS_SETTLED_MS = 12 * 3600_000;
/** The registered dry bar: this share of station-days equal, with at least this many at every Weather-page station. */
export const DRY_SHARE = 0.99;
export const DRY_MIN_DAYS = 10;

/** One stored climate_acis day with the time of the read that returned it. */
export type StoredAcis = { day: string; high: number | null; low: number | null; readAt: string | null };

/** The ACIS days the correction may use, as store rows: both figures present and read late enough. */
export function acisRows(station: string, days: readonly StoredAcis[], stdOffset: number): ClimateRow[] {
  return days
    .filter((d) => d.high != null && d.low != null && d.readAt != null && Date.parse(d.readAt) >= dayEndsAt(d.day, stdOffset) + ACIS_SETTLED_MS)
    .map((d) => ({ station, day: d.day, source: "acis" as const, high: d.high, low: d.low, precip: null, precipTrace: false, precipMonth: null, precipMonthTrace: false, final: true, issuedAt: null, productId: null }));
}

/** Where the correction's finished days came from: stored on every row written (register: mustAlsoReport). */
export type CorrectionDays = { n: number; cli: number; acis: number; ncei: number; newest: string | null };
export function correctionDaysOf(days: ReadonlyArray<Pick<ClimateDay, "day" | "source">>): CorrectionDays {
  const count = (s: ClimateDay["source"]) => days.filter((d) => d.source === s).length;
  return { n: days.length, cli: count("cli"), acis: count("acis"), ncei: count("ncei"), newest: days.reduce<string | null>((m, d) => (m == null || d.day > m ? d.day : m), null) };
}

type Runs = { hourly?: Record<string, Array<number | string | null>> };
/**
 * algo5: over exactly the days the correction counts, the mean of ln(0.5 + highest minus lowest model) and each model's
 * mean distance from the models' mean (F), in the models' order. Read only by the two shadow Weather challengers.
 */
export type ModelVoices = { n: number; logGap: number; apart: number[] };
/** One day's figures behind ModelVoices. */
export function voicesOf(values: readonly number[]): { logGap: number; apart: number[] } {
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return { logGap: Math.log(0.5 + Math.max(...values) - Math.min(...values)), apart: values.map((v) => v - m) };
}
export type Misses = { misses: number[]; days: CorrectionDays; voices: ModelVoices | null };

/**
 * The official reading minus the models' day-ahead blend, for every finished day of the runs' window that has a reading
 * and all three models over 24 hours (weather.functions.ts stationMisses, moved here unchanged so the dry read makes
 * the same figure). `today` is the station's standard-time date: it is still running and never counts.
 */
export function missesFrom(runs: Runs, models: readonly string[], official: ReadonlyMap<string, { high: number | null; low: number | null; source: ClimateDay["source"] }>, kind: "high" | "low", today: string): Misses {
  const times = (runs.hourly?.time ?? []) as string[];
  // Per model and day: the day's high and low from the forecast made the day before.
  const perModel = models.map((model) => {
    const column = runs.hourly?.[`temperature_2m_previous_day1_${model}`] ?? [];
    const byDay = new Map<string, { high: number; low: number; n: number }>();
    times.forEach((stamp, i) => {
      const value = column[i];
      if (typeof value !== "number") return;
      const day = stamp.slice(0, 10);
      const cell = byDay.get(day) ?? { high: value, low: value, n: 0 };
      cell.high = Math.max(cell.high, value);
      cell.low = Math.min(cell.low, value);
      cell.n += 1;
      byDay.set(day, cell);
    });
    return byDay;
  });
  const misses: number[] = [];
  const used: Array<Pick<ClimateDay, "day" | "source">> = [];
  const said: Array<ReturnType<typeof voicesOf>> = [];
  // Today is still running: its "official" figure so far is not the day's figure, and counting it made the page say
  // "22 of the last 21 days" (tabs upgrade 2026-12-07). Only finished standard-time days are counted.
  for (const day of new Set(times.map((stamp) => stamp.slice(0, 10)))) {
    if (day >= today) continue;
    const seen = official.get(day);
    const cells = perModel.map((byDay) => byDay.get(day));
    if (!seen || seen.high == null || seen.low == null || cells.some((cell) => !cell || cell.n < 24)) continue;
    misses.push(seen[kind]! - cells.reduce((sum, cell) => sum + cell![kind], 0) / cells.length);
    used.push({ day, source: seen.source });
    said.push(voicesOf(cells.map((cell) => cell![kind])));
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const voices = said.length ? { n: said.length, logGap: avg(said.map((v) => v.logGap)), apart: models.map((_, i) => avg(said.map((v) => v.apart[i]))) } : null;
  return { misses, days: correctionDaysOf(used), voices };
}

/** The correction itself: the mean miss and its standard deviation (at least 1 F), or nulls under 7 days. */
export function shiftOf(misses: readonly number[]): { shift: number | null; spread: number | null } {
  const n = misses.length;
  const shift = n >= 7 ? misses.reduce((a, b) => a + b, 0) / n : null;
  const spread = shift != null ? Math.max(1, Math.sqrt(misses.reduce((a, b) => a + (b - shift) ** 2, 0) / (n - 1))) : null;
  return { shift, spread };
}

export type StationAgreement = { station: string; kind: "high" | "low"; days: number; equal: number; differs: string[] };
/** The station's own figure on days holding both a final climate report and a usable ACIS day. */
export function agreementOf(station: string, kind: "high" | "low", rows: readonly ClimateRow[], acis: readonly ClimateRow[]): StationAgreement {
  const other = new Map(acis.map((r) => [r.day, r[kind]]));
  const both = rows.filter((r) => r.source === "cli" && r.final && r[kind] != null && other.get(r.day) != null);
  const differs = both.filter((r) => r[kind] !== other.get(r.day)).map((r) => `${r.day}: report ${r[kind]}, ACIS ${other.get(r.day)}`);
  return { station, kind, days: both.length, equal: both.length - differs.length, differs };
}

/** The registered dry bar over the Weather page's stations. */
export function dryClean(page: readonly StationAgreement[]): boolean {
  const days = page.reduce((s, a) => s + a.days, 0);
  return page.length > 0 && page.every((a) => a.days >= DRY_MIN_DAYS) && page.reduce((s, a) => s + a.equal, 0) >= DRY_SHARE * days;
}

// The weather models' forecast high, corrected for how far each settlement station has run from it in each season.
//
// This is the one correction on the site that passed a test written down beforehand (2026-12-02-weather-bias-
// correction): on 17,454 settled Kalshi daily-high contracts it beat the uncorrected forecast in both halves, and
// beat the same offsets carried to the wrong station. It did NOT beat the market's own price. The offsets and
// spreads are read from the results file; nothing here is typed in.
//
// It computes exactly the blend that was tested: the hourly temperature from three models (GFS, ECMWF, ICON), the
// maximum over the station's local standard-time day, averaged across the three, plus the station-season offset.
// The test used forecasts two days old, so a chance is given only for the day after tomorrow and the day after that.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideRead, OutsideReader } from "./types.ts";
import { localDate, matchTempQuestion, parseRange } from "./nws.ts";
import { standardZone } from "./weather-models.ts";
import { normCdf } from "./cboe.ts";
import { weatherBias } from "../weather-bias-results.ts";

export const BLEND = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];
const SEASONS = ["DJF", "DJF", "MAM", "MAM", "MAM", "JJA", "JJA", "JJA", "SON", "SON", "SON", "DJF"];

/** The season code the test used for a date. */
export const seasonOf = (date: string) => SEASONS[Number(date.slice(5, 7)) - 1];

/** The registered offset and spread for a station in a season, or null where the test fitted none. */
export function fitFor(icao: string, date: string): { offset: number; sd: number; n: number } | null {
  const row = weatherBias.finalFit.find((r) => r.icao === icao && r.season === seasonOf(date));
  return row && row.offset != null && row.sd != null && row.sd > 0 ? { offset: row.offset, sd: row.sd, n: row.n } : null;
}

/** Each model's highest hourly temperature over the day in an hourly forecast body; null unless all three models have all 24 hours. */
export function blendHigh(body: unknown): number | null {
  const hourly = (body as { hourly?: Record<string, unknown> } | null)?.hourly;
  if (!hourly) return null;
  const highs: number[] = [];
  for (const model of BLEND) {
    const series = hourly[`temperature_2m_${model}`];
    if (!Array.isArray(series) || series.length < 24) return null;
    const values = series.slice(0, 24);
    if (!values.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
    highs.push(Math.max(...(values as number[])));
  }
  return highs.reduce((a, b) => a + b, 0) / highs.length;
}

/** The chance the station's whole-degree high lands in a range, from a bell curve around the corrected forecast, held between 1 and 99 in 100 as tested. */
export function rangeChance(lo: number, hi: number, mu: number, sd: number): number {
  const upper = Number.isFinite(hi) ? normCdf((hi + 0.5 - mu) / sd) : 1;
  const lower = Number.isFinite(lo) ? normCdf((lo - 0.5 - mu) / sd) : 0;
  return Math.min(0.99, Math.max(0.01, upper - lower));
}

/** How many whole days ahead of the station's own today a date is. */
export const daysAhead = (date: string, today: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`;

export const weatherCorrectedReader: OutsideReader = async (question, now) => {
  try {
    if (!weatherBias.pass) return [];
    const match = matchTempQuestion(question, now);
    if (!match || match.kind !== "high") return [];
    const { station, date } = match;
    const today = localDate(now, station.tz);
    const ahead = daysAhead(date, today);
    if (ahead < 1 || ahead > 3) return [];
    const fit = fitFor(station.id, date);
    if (!fit) return [];
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${station.lat}&longitude=${station.lon}&hourly=temperature_2m&temperature_unit=fahrenheit&timezone=${encodeURIComponent(standardZone(station.tz))}&start_date=${date}&end_date=${date}&models=${BLEND.join(",")}`;
    const res = await politeFetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return [];
    const raw = blendHigh(await res.json());
    if (raw == null) return [];
    const mu = raw + fit.offset;
    const ranges = (question.outcomes ?? [])
      .map((o) => ({ label: o.label, range: parseRange(o.label) }))
      .filter((o): o is { label: string; range: { lo: number; hi: number } } => o.range != null)
      .map((o) => ({ label: o.label, chance: rangeChance(o.range.lo, o.range.hi, mu, fit.sd) }))
      .sort((a, b) => b.chance - a.chance);
    // The test scored forecasts two days old; tomorrow's is fresher than what was tested, so it gets no chance.
    const tested = ahead >= 2 && ranges.length > 0 && ranges.filter((r) => r.label === ranges[0].label).length === 1;
    const top = ranges[0];
    const read: OutsideRead = {
      id: "open-meteo-corrected",
      source: "Weather models, corrected for this station",
      url: `https://open-meteo.com/en/docs?latitude=${station.lat}&longitude=${station.lon}&hourly=temperature_2m&temperature_unit=fahrenheit`,
      label: `Corrected forecast high for ${station.name} on ${date}`,
      value: `about ${Math.round(mu)}°F (the three models' average of ${Math.round(raw)}°F, ${signed(fit.offset)}°F)`,
      detail: `The three models' average, shifted by how far this station's reading has run from it in this season (${signed(fit.offset)}°F), with a spread of ±${fit.sd.toFixed(1)}°F from past misses; the shift is specific to this station. Tested on ${weatherBias.data.keptContracts.toLocaleString()} settled contracts: better than the uncorrected forecast. ${top ? `It puts ${Math.round(top.chance * 100)} in 100 on "${top.label}"${ranges[1] ? ` and ${Math.round(ranges[1].chance * 100)} on "${ranges[1].label}"` : ""}. ` : ""}${ahead < 2 ? "Tomorrow's forecast is fresher than the two-day-old forecasts the test used, so no chance is stated for it." : ""}`.trim(),
      asOf: new Date(now).toISOString(),
    };
    if (tested && top) {
      read.chance = top.chance;
      read.chanceFor = top.label;
      read.method = `A bell curve around the corrected forecast of ${mu.toFixed(1)}°F with the tested spread of ${fit.sd.toFixed(1)}°F, over the whole degrees in the range; it is a model's figure, better than the raw models in the test but not shown to beat the market's price.`;
    }
    return [read];
  } catch {
    return [];
  }
};

export default weatherCorrectedReader;

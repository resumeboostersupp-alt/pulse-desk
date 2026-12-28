// src7 (register 2026-12-27-src7-weather-more-stations-nbm-forward): the more-stations Weather record's rows, from a
// board read of MORE_CITIES (weather.functions.ts readWeatherFor, the Weather page's own reader) and bp5's kept NBM
// bulletin copy. The write rule is the Weather crowd row's own (ledger.server.ts collectCrowd): station days that have
// not started at the station, tight quotes only, closing within 45 days, 0 < price < 1. The price is never read into
// either chance. Pure: no server, no network, no clock (times are passed in). Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import type { WeatherCity } from "../weather.functions.ts";
import { nbmChallenger, nbmFields, type NbmKept } from "../bp5/nbm-centre.ts";
import { copyFor } from "../bp12/nbm-more.ts";
import { feeFields } from "../bp13/own-fees.ts";
import { oursField } from "../weak46/ours-version.ts";
import { src7Params } from "./params.ts";

const P = src7Params.more;
/** kind, subject, slot, due (ISO), quoted, detail (JSON): the estimates row writeEstimates takes. */
export type MoreRow = [string, string, string, string, number, string];
export type SeriesNote = { series: string; station: string; kind: "high" | "low"; days: number; rows: number; nbm: number; why: string | null };

/**
 * The rows one run writes, and a line per series saying what it held. `research` (bp12, register
 * 2026-12-28-bp12-nbm-denver-philadelphia-input) is the research bulletin copy, read for Denver and Philadelphia only.
 */
export function moreRows(board: WeatherCity[], nbmKept: NbmKept, writeAt: number, research: { kept: NbmKept; on: boolean } | null = null): { rows: MoreRow[]; series: SeriesNote[] } {
  const day = new Date(writeAt).toISOString().slice(0, 10);
  const soon = (closes: string | null) => closes != null && Date.parse(closes) > writeAt && Date.parse(closes) - writeAt < P.soonDays * 86400_000;
  const rows: MoreRow[] = [];
  const series: SeriesNote[] = [];
  for (const city of board) {
    const note: SeriesNote = { series: city.series, station: city.station, kind: city.kind, days: 0, rows: 0, nbm: 0, why: null };
    series.push(note);
    if (city.failed) note.why = `board read failed: ${String(city.failed).slice(0, 80)}`;
    for (const forecast of city.days) {
      // A day already under way is not a forecast any more (the crowd writer's audit M1 rule, the station's own date).
      if (forecast.settled || forecast.day <= city.today) continue;
      note.days += 1;
      const nbm = nbmChallenger({ station: city.station, kind: city.kind, spread: city.spread ?? null, readAt: city.readAt }, forecast, copyFor(city.station, nbmKept, research?.kept ?? null, research?.on === true), writeAt);
      for (const row of forecast.rows) {
        if (row.loose || !soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
        const nf = nbmFields(nbm, row.ticker);
        if (typeof nf.oursNbm === "number") note.nbm += 1;
        rows.push([P.kind, row.ticker, day, new Date(Date.parse(row.closes!) + P.dueAfterCloseMs).toISOString(), row.crowd, JSON.stringify({
          group: P.group, title: `${city.place} ${city.kind}, ${forecast.day}`, label: row.label, station: city.station, series: city.series, kind: city.kind,
          ours: row.ours, ...oursField("Weather", row.ours), oursRaw: row.oursRaw ?? null, correctedBy: city.shift != null ? "cli-store" : null,
          forecastAt: city.inputs?.forecastAt ?? null, correctionAt: city.inputs?.correctionAt ?? null, correctionDays: city.inputs?.correctionDays ?? null,
          hoursLeft: Math.round((Date.parse(row.closes!) - writeAt) / 3600000), oneWinner: true, priceAt: city.readAt ?? null, ...feeFields(row.ours, row.bid, row.ask, city.readAt, writeAt),
          ...nf, src7V: P.version,
        })]);
        note.rows += 1;
      }
    }
    if (!note.why && !city.days.length) note.why = "no open event listed";
    else if (!note.why && !note.days) note.why = "no day that has not started";
    else if (!note.why && !note.rows) note.why = "no tight quote closing within 45 days";
  }
  return { rows, series };
}

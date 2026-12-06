// Free-data sweep 2 (2026-12-06), Weather tab. Pure parsers, no request here.
//
//  - NOAA Climate Prediction Center daily Arctic Oscillation and North Atlantic Oscillation, with the GFS model's
//    15-day forecast (ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.{ao,nao}.gfs.*.120days.csv, no key). Each file holds
//    the last 120 days of analysed values (lead 0) and, for each day, the forecast for leads 1 to 15. About 85 KB.
//    Shapes confirmed with one live request each on 2026-12-05 ("lead,time,ao_index,valid_time"). The long history
//    files on the same folder are 0.8 MB and the ensemble files 2.7 MB, so they are not read. NOAA open data.
//    The values here are the GFS analysis, which runs close to but not exactly on CPC's official CDAS index.
//  - NOAA National Operational Hydrologic Remote Sensing Center national snow analysis (www.nohrsc.noaa.gov/nsa/, no
//    key): the share of the lower 48 under snow, a month earlier, and the average snow depth and water content. Read
//    from the page's summary table; shape confirmed live on 2026-12-05. NOAA, public domain.
// Context only; not used in any score.

import { csvLine, num } from "./feed-parse.ts";

const CW = "https://ftp.cpc.ncep.noaa.gov/cwlinks";
export const TELE_INDEXES = [
  { key: "ao", name: "Arctic Oscillation", url: `${CW}/norm.daily.ao.gfs.z1000.120days.csv` },
  { key: "nao", name: "North Atlantic Oscillation", url: `${CW}/norm.daily.nao.gfs.z500.120days.csv` },
] as const;
export const TELE_PAGE = "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/daily_ao_index/ao.shtml";

export type TeleView = {
  key: string;
  name: string;
  latest: { date: string; value: number };
  mean7: number | null;
  mean30: number | null;
  /** The forecast made on the newest day: valid date and value for each lead, 1 to 15 days. */
  forecast: Array<{ date: string; value: number }>;
  /** Forecast values at about one and two weeks out. */
  day7: number | null;
  day14: number | null;
};

/** One teleconnection file: the analysed series and the newest 15-day forecast. Null with no analysed rows. Pure. */
export function parseTele(text: unknown, key: string, name: string): TeleView | null {
  if (typeof text !== "string") return null;
  const lines = text.replace(/\r/g, "").trim().split("\n");
  const head = csvLine(lines[0] ?? "").map((h) => h.trim());
  const iLead = head.indexOf("lead");
  const iTime = head.indexOf("time");
  const iVal = head.findIndex((h) => h.endsWith("_index"));
  const iValid = head.indexOf("valid_time");
  if (iLead < 0 || iTime < 0 || iVal < 0 || iValid < 0) return null;
  const obs: Array<{ date: string; value: number }> = [];
  const fc: Array<{ init: string; lead: number; date: string; value: number }> = [];
  for (const raw of lines.slice(1)) {
    const c = csvLine(raw);
    const lead = num(c[iLead]);
    const v = num(c[iVal]);
    if (lead == null || v == null) continue;
    if (lead === 0) obs.push({ date: c[iTime], value: v });
    else fc.push({ init: c[iTime], lead, date: c[iValid], value: v });
  }
  if (!obs.length) return null;
  obs.sort((a, b) => a.date.localeCompare(b.date));
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);
  const newestInit = fc.map((f) => f.init).sort().pop();
  const forecast = newestInit ? fc.filter((f) => f.init === newestInit).sort((a, b) => a.lead - b.lead).map((f) => ({ date: f.date, value: f.value })) : [];
  const at = (lead: number) => fc.find((f) => f.init === newestInit && f.lead === lead)?.value ?? null;
  return {
    key,
    name,
    latest: obs[obs.length - 1],
    mean7: mean(obs.slice(-7).map((o) => o.value)),
    mean30: obs.length >= 30 ? mean(obs.slice(-30).map((o) => o.value)) : null,
    forecast,
    day7: at(7),
    day14: at(14),
  };
}

/** Plain words for an AO or NAO value. */
export function teleWords(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–";
  if (v <= -1.5) return "strongly negative";
  if (v <= -0.5) return "negative";
  if (v < 0.5) return "near neutral";
  if (v < 1.5) return "positive";
  return "strongly positive";
}

// ---------------------------------------------------------------- NOHRSC snow analysis

export const SNOW_URL = "https://www.nohrsc.noaa.gov/nsa/";
export const SNOW_PAGE = SNOW_URL;

export type SnowView = { date: string | null; coverPct: number; lastMonthPct: number | null; depthIn: number | null; sweIn: number | null };

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The lower-48 summary from the NSA page. Null when the snow-cover line is missing. Pure. */
export function parseSnow(html: unknown): SnowView | null {
  if (typeof html !== "string") return null;
  const t = html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const cover = num(/Area Covered By Snow:\s*([\d.]+)\s*%/i.exec(t)?.[1]);
  if (cover == null) return null;
  const last = num(/Area Covered Last Month:\s*([\d.]+)\s*%/i.exec(t)?.[1]);
  const depth = num(/Snow Depth\s+Average:\s*([\d.]+)\s*in/i.exec(t)?.[1]);
  const swe = num(/Snow Water Equivalent\s+Average:\s*([\d.]+)\s*in/i.exec(t)?.[1]);
  const dm = /Automated Model Discussion:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(t);
  let date: string | null = null;
  if (dm) {
    const mi = MONTH_NAMES.indexOf(dm[1].toLowerCase());
    if (mi >= 0) date = `${dm[3]}-${String(mi + 1).padStart(2, "0")}-${dm[2].padStart(2, "0")}`;
  }
  return { date, coverPct: cover, lastMonthPct: last, depthIn: depth, sweIn: swe };
}

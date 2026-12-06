// Free-data sweep, Weather tab (2026-12-06). Two readers, pure (no request here):
//
//  - NOAA Climate Prediction Center weekly Niño sea-surface temperatures (www.cpc.ncep.noaa.gov/data/indices/
//    wksst9120.for, no key; the site reads the 6-10 and 8-14 day outlooks from the same host): the weekly SST and its
//    anomaly (1991-2020 base) in Niño 1+2, 3, 3.4 and 4. About 150 KB of fixed-width text since 1981, new each Monday.
//    Shape confirmed with one live request on 2026-12-05 (" 25NOV2026     28.0 5.9     29.8 4.7 ..."; a negative
//    anomaly runs into the SST, "20.6-0.1"). NOAA open data.
//  - US Drought Monitor statistics (usdmdataservices.unl.edu, no key): the share of the contiguous US in each drought
//    category, week by week. Shape confirmed live on 2026-12-05 (CSV: MapDate, AreaOfInterest (CONUS and Total), None, D0..D4,
//    ValidStart, ValidEnd, StatisticFormatID; with statisticsType=1 the D columns are cumulative, D1 = D1 to D4).
//    Terms (droughtmonitor.unl.edu/About/Permission.aspx): use allowed with the credit in USDM_CREDIT.
//
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const NINO_URL = "https://www.cpc.ncep.noaa.gov/data/indices/wksst9120.for";
export const NINO_PAGE = "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/";
const MON: Record<string, string> = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };

export type NinoWeek = { week: string; n12: number; n3: number; n34: number; n4: number; sst34: number };
export type NinoView = { latest: NinoWeek; fourWeeks: NinoWeek | null; twelveWeeks: NinoWeek | null; yearAgo: NinoWeek | null; recent: NinoWeek[] };

const LINE = /^\s*(\d{2})([A-Z]{3})(\d{4})\s+(\d+\.\d)\s*(-?\d+\.\d)\s+(\d+\.\d)\s*(-?\d+\.\d)\s+(\d+\.\d)\s*(-?\d+\.\d)\s+(\d+\.\d)\s*(-?\d+\.\d)\s*$/;

/** The weekly anomalies, newest first, with the weeks 4, 12 and 52 back. Pure. */
export function parseNinoWeekly(text: unknown): NinoView | null {
  if (typeof text !== "string") return null;
  const weeks: NinoWeek[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m || !MON[m[2]]) continue;
    weeks.push({ week: `${m[3]}-${MON[m[2]]}-${m[1]}`, n12: Number(m[5]), n3: Number(m[7]), sst34: Number(m[8]), n34: Number(m[9]), n4: Number(m[11]) });
  }
  if (!weeks.length) return null;
  weeks.sort((a, b) => b.week.localeCompare(a.week));
  return { latest: weeks[0], fourWeeks: weeks[4] ?? null, twelveWeeks: weeks[12] ?? null, yearAgo: weeks[52] ?? null, recent: weeks.slice(0, 8) };
}

/** Plain words for a Niño 3.4 weekly anomaly. The official ENSO state uses a three-month average, not one week. */
export function ninoWords(a: number): string {
  if (a >= 1.5) return "strongly warm (El Niño-like)";
  if (a >= 0.5) return "warm (El Niño-like)";
  if (a <= -1.5) return "strongly cool (La Niña-like)";
  if (a <= -0.5) return "cool (La Niña-like)";
  return "near normal";
}

// ---------------------------------------------------------------- US Drought Monitor

export const USDM_PAGE = "https://droughtmonitor.unl.edu/";
export const USDM_CREDIT =
  "The U.S. Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the United States Department of Agriculture, the National Oceanic and Atmospheric Administration, and the National Aeronautics and Space Administration. Data courtesy of NDMC, via https://droughtmonitor.unl.edu.";

const mdy = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}`;

/** Weekly cumulative drought shares for the contiguous US between two dates (YYYY-MM-DD). */
export function usdmUrl(from: string, to: string): string {
  return `https://usdmdataservices.unl.edu/api/USStatistics/GetDroughtSeverityStatisticsByAreaPercent?aoi=us&startdate=${mdy(from)}&enddate=${mdy(to)}&statisticsType=1`;
}

export type DroughtWeek = { date: string; none: number; d0: number; d1: number; d2: number; d3: number; d4: number };
export type DroughtView = { latest: DroughtWeek; weekAgo: DroughtWeek | null; monthAgo: DroughtWeek | null; weeks: DroughtWeek[] };

/** The weekly shares (percent of area, cumulative), newest first. Pure. */
export function parseDrought(text: unknown): DroughtView | null {
  if (typeof text !== "string") return null;
  const lines = text.trim().split(/\r?\n/);
  const head = (lines.shift() ?? "").split(",").map((h) => h.trim());
  const ix = (n: string) => head.indexOf(n);
  const need = ["MapDate", "None", "D0", "D1", "D2", "D3", "D4"];
  if (need.some((n) => ix(n) < 0)) return null;
  // The reply holds two areas, "CONUS" (the lower 48) and "Total" (with Alaska, Hawaii and Puerto Rico): keep CONUS.
  const areaIx = ix("AreaOfInterest");
  const areas = new Set(lines.map((l) => l.split(",")[areaIx]?.trim()));
  const want = areas.has("CONUS") ? "CONUS" : [...areas][0];
  const weeks: DroughtWeek[] = [];
  for (const l of lines) {
    const c = l.split(",");
    const d = c[ix("MapDate")]?.trim() ?? "";
    if (!/^\d{8}$/.test(d) || (areaIx >= 0 && c[areaIx]?.trim() !== want)) continue;
    const v = ["None", "D0", "D1", "D2", "D3", "D4"].map((n) => num(c[ix(n)]));
    if (v.some((x) => x == null)) continue;
    const [none, d0, d1, d2, d3, d4] = v as number[];
    weeks.push({ date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, none, d0, d1, d2, d3, d4 });
  }
  if (!weeks.length) return null;
  weeks.sort((a, b) => b.date.localeCompare(a.date));
  return { latest: weeks[0], weekAgo: weeks[1] ?? null, monthAgo: weeks[4] ?? null, weeks: weeks.slice(0, 12) };
}

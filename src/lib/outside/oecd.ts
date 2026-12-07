// OECD SDMX API (sdmx.oecd.org), free and keyless (global macro round, 2026-12-07). Three monthly tables, each one
// request answered as SDMX-CSV ("format=csvfile"): the Composite Leading Indicators (amplitude adjusted), harmonised
// unemployment rates, and consumer prices on the year. Read straight from the OECD's own API (OpenBB's OECD provider
// reads the same tables; OpenBB itself is not used). Data published under CC BY 4.0.
//
// The OECD stopped publishing an "OECD total" composite leading indicator (checked 2026-12-07: the area list holds
// G7, G20, G4E, A5M and NAFTA, no OECD), so the G20 stands in for it. Context only; used in no score.

import { csvLine, num } from "./feed-parse.ts";

export const OECD_SOURCE = "OECD (SDMX API)";
export const OECD_CLI_PAGE = "https://www.oecd.org/en/data/indicators/composite-leading-indicator-cli.html";
export const OECD_UNE_PAGE = "https://www.oecd.org/en/data/indicators/unemployment-rate.html";
export const OECD_CPI_PAGE = "https://www.oecd.org/en/data/indicators/inflation-cpi.html";

/** The areas shown, in table order, with plain names. */
export const OECD_AREAS: Array<{ code: string; name: string }> = [
  { code: "USA", name: "United States" },
  { code: "CAN", name: "Canada" },
  { code: "GBR", name: "United Kingdom" },
  { code: "DEU", name: "Germany" },
  { code: "FRA", name: "France" },
  { code: "ITA", name: "Italy" },
  { code: "JPN", name: "Japan" },
  { code: "CHN", name: "China" },
  { code: "IND", name: "India" },
  { code: "G7", name: "G7" },
  { code: "G20", name: "G20" },
  { code: "OECD", name: "OECD total" },
];

const BASE = "https://sdmx.oecd.org/public/rest/data";
const areas = (codes: string[]) => codes.join("+");

/** CLI, amplitude adjusted, monthly, from `start` (YYYY-MM). */
export const oecdCliUrl = (start: string) =>
  `${BASE}/OECD.SDD.STES,DSD_STES@DF_CLI,/${areas(["USA", "CAN", "GBR", "DEU", "FRA", "ITA", "JPN", "CHN", "IND", "G7", "G20"])}.M.LI...AA...H?startPeriod=${start}&format=csvfile`;
/** Harmonised unemployment rate, seasonally adjusted, all persons 15+, monthly. */
export const oecdUnemploymentUrl = (start: string) =>
  `${BASE}/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/${areas(["USA", "CAN", "GBR", "DEU", "FRA", "ITA", "JPN", "G7", "OECD"])}.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M?startPeriod=${start}&format=csvfile`;
/** Consumer prices, all items, change on the same month a year earlier, monthly. */
export const oecdCpiUrl = (start: string) =>
  `${BASE}/OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/${areas(["USA", "CAN", "GBR", "DEU", "FRA", "ITA", "JPN", "CHN", "IND", "G7", "OECD"])}.M.N.CPI.PA._T.N.GY?startPeriod=${start}&format=csvfile`;

export type Obs = { period: string; value: number };

/** SDMX-CSV text → observations by area code, oldest first. Columns are found by header name. Null when it is not that table. */
export function parseSdmxCsv(text: unknown): Map<string, Obs[]> | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = csvLine(lines[0]).map((h) => h.trim().replace(/^\uFEFF/, ""));
  const ia = head.indexOf("REF_AREA");
  const it = head.indexOf("TIME_PERIOD");
  const iv = head.indexOf("OBS_VALUE");
  if (ia < 0 || it < 0 || iv < 0) return null;
  const out = new Map<string, Obs[]>();
  for (const line of lines.slice(1)) {
    const c = csvLine(line);
    const area = c[ia]?.trim();
    const period = c[it]?.trim();
    const value = num(c[iv]);
    if (!area || !period || !/^\d{4}-\d{2}$/.test(period) || value == null) continue;
    const xs = out.get(area) ?? [];
    xs.push({ period, value });
    out.set(area, xs);
  }
  for (const xs of out.values()) xs.sort((a, b) => a.period.localeCompare(b.period));
  return out.size ? out : null;
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
/** The observation exactly `back` months before `period`, else null. */
const back = (xs: Obs[], period: string, n: number) => xs.find((o) => monthsBetween(o.period, period) === n) ?? null;

export type CliRow = {
  area: string;
  name: string;
  period: string;
  level: number;
  /** Change on the month before and on three months before, index points; null when that month is missing. */
  ch1: number | null;
  ch3: number | null;
  /** The last twelve months, oldest first, for the sparkline. */
  series: Obs[];
};

export type LatestRow = { area: string; name: string; period: string; value: number; prev: number | null; yearAgo: number | null };

export type OecdMacro = { cli: CliRow[]; unemployment: LatestRow[]; cpi: LatestRow[] };

const nameOf = (code: string) => OECD_AREAS.find((a) => a.code === code)?.name ?? code;
const order = (code: string) => {
  const i = OECD_AREAS.findIndex((a) => a.code === code);
  return i < 0 ? 999 : i;
};

/** The CLI table: one row per area, latest month, 1- and 3-month changes. */
export function cliRows(byArea: Map<string, Obs[]> | null): CliRow[] {
  if (!byArea) return [];
  const out: CliRow[] = [];
  for (const [area, xs] of byArea) {
    const last = xs[xs.length - 1];
    if (!last) continue;
    const p1 = back(xs, last.period, 1);
    const p3 = back(xs, last.period, 3);
    out.push({
      area,
      name: nameOf(area),
      period: last.period,
      level: round(last.value, 2),
      ch1: p1 ? round(last.value - p1.value, 2) : null,
      ch3: p3 ? round(last.value - p3.value, 2) : null,
      series: xs.slice(-12).map((o) => ({ period: o.period, value: round(o.value, 3) })),
    });
  }
  return out.sort((a, b) => order(a.area) - order(b.area));
}

/** Latest month per area with the month before and the same month a year earlier. */
export function latestRows(byArea: Map<string, Obs[]> | null, digits = 1): LatestRow[] {
  if (!byArea) return [];
  const out: LatestRow[] = [];
  for (const [area, xs] of byArea) {
    const last = xs[xs.length - 1];
    if (!last) continue;
    const p1 = back(xs, last.period, 1);
    const p12 = back(xs, last.period, 12);
    out.push({ area, name: nameOf(area), period: last.period, value: round(last.value, digits), prev: p1 ? round(p1.value, digits) : null, yearAgo: p12 ? round(p12.value, digits) : null });
  }
  return out.sort((a, b) => order(a.area) - order(b.area));
}

/** Plain words for a CLI reading: where it stands against its long-run trend (100) and which way it moved. */
export function cliWords(r: Pick<CliRow, "level" | "ch1">): string {
  const side = r.level >= 100 ? "above" : "below";
  if (r.ch1 == null) return `${side} its long-run trend`;
  const dir = r.ch1 > 0.005 ? "rising" : r.ch1 < -0.005 ? "falling" : "flat";
  return `${side} its long-run trend and ${dir}`;
}

/** "2026-11" → "Nov 2026". */
export const monthLabel = (period: string) => {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return "–";
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1] ?? "?"} ${m[1]}`;
};

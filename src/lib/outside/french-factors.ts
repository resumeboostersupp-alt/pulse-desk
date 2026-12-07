// Pure readers for the Fama-French factor returns shown on the What works tab (owner 2026-12-07). No requests here,
// and no unzipping (that is zip-first.ts, server only, so this file can be imported by a page).
//
// Source: Kenneth R. French's data library (mba.tuck.dartmouth.edu, no key; the host scripts/backtest-french.mjs already
// reads for the stock-selection tests). Four zipped CSV files: the five research factors (Mkt-RF, SMB, HML, RMW, CMA)
// daily and monthly, and the momentum factor daily and monthly. The library is rebuilt from CRSP about once a month,
// so its newest day is usually one to two months old; the page says so and shows the as-of date.
// Context only: no factor return is used in a pick or a score on the site.

export const FRENCH_HOST = "mba.tuck.dartmouth.edu";
export const FRENCH_BASE = `https://${FRENCH_HOST}/pages/faculty/ken.french/ftp/`;
export const FRENCH_PAGE = `https://${FRENCH_HOST}/pages/faculty/ken.french/data_library.html`;
export const FRENCH_FILES = {
  daily5: "F-F_Research_Data_5_Factors_2x3_daily_CSV.zip",
  monthly5: "F-F_Research_Data_5_Factors_2x3_CSV.zip",
  dailyMom: "F-F_Momentum_Factor_daily_CSV.zip",
  monthlyMom: "F-F_Momentum_Factor_CSV.zip",
} as const;
export type FrenchFile = keyof typeof FRENCH_FILES;
export const frenchUrl = (f: FrenchFile) => `${FRENCH_BASE}${FRENCH_FILES[f]}`;

export const FACTORS = [
  { id: "Mkt-RF", label: "Market over cash", plain: "The whole US stock market's return less the one-month Treasury bill." },
  { id: "SMB", label: "Small less big", plain: "Small companies less large ones." },
  { id: "HML", label: "Value less growth", plain: "Companies cheap on book value less expensive ones." },
  { id: "RMW", label: "Profitable less unprofitable", plain: "Companies with high operating profits less those with low." },
  { id: "CMA", label: "Cautious less aggressive investment", plain: "Companies growing their assets slowly less those growing them fast." },
  { id: "Mom", label: "Winners less losers (momentum)", plain: "Stocks that rose most over the past year (skipping the latest month) less those that fell most." },
] as const;
export type FactorId = (typeof FACTORS)[number]["id"];

/** A table from one file: its column names and rows of [date, returns as fractions (null where the file marks missing)]. */
export type FrenchTable = { columns: string[]; rows: Array<[string, Array<number | null>]>; crsp: string | null };

/**
 * The first table in a library file. Daily dates are YYYYMMDD, monthly YYYYMM; the table ends at the first line that
 * is not a data row (the monthly files go on to an annual table, which is not read). Values are percents; -99.99 and
 * -999 mark missing data. The file's first line names the CRSP build ("created using the 202609 CRSP database").
 */
export function parseFrenchTable(text: unknown, kind: "daily" | "monthly"): FrenchTable | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/);
  const crsp = /(\d{6}) CRSP/.exec(lines.slice(0, 4).join(" "))?.[1] ?? null;
  const dateRe = kind === "daily" ? /^\d{8}$/ : /^\d{6}$/;
  let columns: string[] | null = null;
  const rows: FrenchTable["rows"] = [];
  for (const raw of lines) {
    const cells = raw.split(",").map((c) => c.trim());
    if (!columns) {
      if (cells[0] === "" && cells.length > 1 && cells.slice(1).every((c) => /^[A-Za-z][A-Za-z-]*$/.test(c))) columns = cells.slice(1).map((c) => (/^mom$/i.test(c) ? "Mom" : c));
      continue;
    }
    if (!dateRe.test(cells[0])) {
      if (rows.length) break;
      continue;
    }
    const d = kind === "daily" ? `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}` : `${cells[0].slice(0, 4)}-${cells[0].slice(4)}`;
    const vals = cells.slice(1, 1 + columns.length).map((c) => {
      const v = Number(c);
      return c === "" || !Number.isFinite(v) || v <= -99 ? null : v / 100;
    });
    if (vals.length === columns.length) rows.push([d, vals]);
  }
  if (!columns || !rows.length) return null;
  rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { columns, rows, crsp };
}

/** One date with every factor the files give, as fractions. */
export type FactorRow = { d: string } & Partial<Record<FactorId, number | null>>;

/** Joins a five-factor table and a momentum table on date, keeping the last `keep` rows (newest last). */
export function joinFactors(five: FrenchTable | null, mom: FrenchTable | null, keep: number): FactorRow[] {
  const by = new Map<string, FactorRow>();
  for (const t of [five, mom]) {
    if (!t) continue;
    for (const [d, vals] of t.rows) {
      const row = by.get(d) ?? { d };
      t.columns.forEach((c, i) => {
        if (FACTORS.some((f) => f.id === c)) row[c as FactorId] = vals[i];
      });
      by.set(d, row);
    }
  }
  return [...by.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-keep);
}

/** What the collector keeps: the last ~400 days and 24 months, and the CRSP build the files name. */
export type FrenchStore = { daily: FactorRow[]; monthly: FactorRow[]; crsp: string | null };

export type FactorLine = {
  id: FactorId;
  label: string;
  plain: string;
  lastDay: number | null;
  monthToDate: number | null;
  yearToDate: number | null;
  twelveMonths: number | null;
};
export type FactorReturns = {
  /** The newest day in the daily files. */
  asOfDay: string;
  /** The newest month in the monthly files (YYYY-MM), or null. */
  asOfMonth: string | null;
  /** The month the 12-month figure starts (YYYY-MM): from the monthly files when they cover 12 months, else from the daily. */
  twelveFrom: string | null;
  crsp: string | null;
  lines: FactorLine[];
};

const compound = (xs: Array<number | null | undefined>): number | null => {
  if (!xs.length || xs.some((x) => x == null)) return null;
  return xs.reduce<number>((a, x) => a * (1 + (x as number)), 1) - 1;
};

/**
 * Last day, month to date and year to date are compounded from the daily rows in the newest day's month and year.
 * Twelve months is the last twelve monthly returns compounded, when the monthly files end in the same month as the
 * daily ones; otherwise the daily rows over the 365 days to the newest day. A factor with a missing day in a window
 * shows "–" for that window rather than a figure built around the gap.
 */
export function factorReturns(store: FrenchStore | null | undefined): FactorReturns | null {
  const daily = store?.daily ?? [];
  const last = daily[daily.length - 1];
  if (!last) return null;
  const month = last.d.slice(0, 7);
  const year = last.d.slice(0, 4);
  const monthly = store?.monthly ?? [];
  const asOfMonth = monthly.length ? monthly[monthly.length - 1].d : null;
  const useMonthly = asOfMonth === month && monthly.length >= 12;
  const twelve = useMonthly ? monthly.slice(-12) : null;
  const yearAgo = new Date(Date.parse(`${last.d}T12:00:00Z`) - 365 * 86400_000).toISOString().slice(0, 10);
  const dailyYear = daily.filter((r) => r.d > yearAgo);
  const dailyCovers = daily[0].d <= yearAgo;
  const lines = FACTORS.map((f) => {
    const pick = (rows: FactorRow[]) => rows.map((r) => r[f.id]);
    return {
      id: f.id,
      label: f.label,
      plain: f.plain,
      lastDay: last[f.id] ?? null,
      monthToDate: compound(pick(daily.filter((r) => r.d.startsWith(month)))),
      yearToDate: daily[0].d <= `${year}-01-01` || daily[0].d.slice(0, 4) < year ? compound(pick(daily.filter((r) => r.d.startsWith(year)))) : null,
      twelveMonths: twelve ? compound(pick(twelve)) : dailyCovers ? compound(pick(dailyYear)) : null,
    };
  });
  return { asOfDay: last.d, asOfMonth, twelveFrom: twelve ? twelve[0].d : dailyCovers ? dailyYear[0]?.d.slice(0, 7) ?? null : null, crsp: store?.crsp ?? null, lines };
}

/** Whole days from the library's newest day to `now`: the publish lag shown on the page. */
export const lagDays = (asOfDay: string, now: number) => Math.max(0, Math.floor((now - Date.parse(`${asOfDay}T23:59:59Z`)) / 86400_000) + 1);

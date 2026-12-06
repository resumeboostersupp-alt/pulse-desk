// Free-data sweep 2 (2026-12-06), Economy and Macro tabs. Pure parsers, no request here.
//
//  - University of Michigan Surveys of Consumers (www.sca.isr.umich.edu/files/tbmics.csv and tbmpx1px5.csv, no
//    key): the monthly index of consumer sentiment, and the median inflation households expect over the next year
//    and the next five to ten years. Shapes confirmed with one live request each on 2026-12-05 ("Month,YYYY,ICS_ALL"
//    and "Month,YYYY,PX_MD,PX5_MD", oldest first; months named in full). No terms page was found on the site; the
//    Surveys of Consumers are credited by name (UMICH_CREDIT), as the survey asks of anyone citing it.
//  - US Treasury Fiscal Data, interest expense and average interest rates (api.fiscaldata.treasury.gov, no key; the
//    site already reads other datasets on this host). Interest expense on public issues is summed per month across
//    its lines; the average rate on marketable debt is read by security type. Shapes confirmed live on 2026-12-05.
//    Fiscal Data is free without restriction.
// Context only; not used in any score.

import { csvLine, num } from "./feed-parse.ts";

export const UMICH_ICS_URL = "https://www.sca.isr.umich.edu/files/tbmics.csv";
export const UMICH_PX_URL = "https://www.sca.isr.umich.edu/files/tbmpx1px5.csv";
export const UMICH_PAGE = "https://www.sca.isr.umich.edu/";
export const UMICH_CREDIT = "Source: Surveys of Consumers, University of Michigan.";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

type MonthRow = { month: string; vals: Array<number | null> };

/** "Month,YYYY,..." CSV rows as { month: "YYYY-MM", vals }. Pure. */
function monthRows(text: string): MonthRow[] {
  const out: MonthRow[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n").slice(1)) {
    if (!raw.trim()) continue;
    const c = csvLine(raw);
    const m = MONTHS.indexOf((c[0] ?? "").trim().toLowerCase());
    const y = num(c[1]);
    if (m < 0 || y == null) continue;
    out.push({ month: `${y}-${String(m + 1).padStart(2, "0")}`, vals: c.slice(2).map(num) });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}

export type UmichMonth = { month: string; sentiment: number | null; infl1y: number | null; infl5y: number | null };
export type UmichView = {
  latest: UmichMonth;
  prev: UmichMonth | null;
  yearAgo: UmichMonth | null;
  /** The lowest and highest sentiment in the 12 months to the latest. */
  low12: number | null;
  high12: number | null;
  /** The last 13 months, oldest first. */
  months: UmichMonth[];
};

/** Sentiment and inflation expectations by month, joined. Null when the sentiment file has no rows. Pure. */
export function parseUmich(icsText: unknown, pxText: unknown): UmichView | null {
  if (typeof icsText !== "string") return null;
  const ics = monthRows(icsText);
  if (!ics.length) return null;
  const px = new Map(typeof pxText === "string" ? monthRows(pxText).map((r) => [r.month, r.vals] as const) : []);
  const all: UmichMonth[] = ics.map((r) => ({ month: r.month, sentiment: r.vals[0] ?? null, infl1y: px.get(r.month)?.[0] ?? null, infl5y: px.get(r.month)?.[1] ?? null }));
  const latest = all[all.length - 1];
  const [y, m] = latest.month.split("-").map(Number);
  const yearAgoKey = `${y - 1}-${String(m).padStart(2, "0")}`;
  const last12 = all.slice(-12).map((r) => r.sentiment).filter((x): x is number => x != null);
  return {
    latest,
    prev: all[all.length - 2] ?? null,
    yearAgo: all.find((r) => r.month === yearAgoKey) ?? null,
    low12: last12.length ? Math.min(...last12) : null,
    high12: last12.length ? Math.max(...last12) : null,
    months: all.slice(-13),
  };
}

// ---------------------------------------------------------------- Treasury interest cost

const FD = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od";
export const INTEREST_PAGE = "https://fiscaldata.treasury.gov/datasets/interest-expense-debt-outstanding/";
export const AVG_RATES_PAGE = "https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/";

/** Interest expense on public issues since `from` (YYYY-MM-DD), every line of every month. */
export const interestExpenseUrl = (from: string) =>
  `${FD}/interest_expense?fields=record_date,expense_catg_desc,month_expense_amt,fytd_expense_amt&filter=record_date:gte:${from},expense_catg_desc:eq:INTEREST%20EXPENSE%20ON%20PUBLIC%20ISSUES&sort=-record_date&page%5Bsize%5D=1000`;
/** Average interest rates on marketable Treasury debt since `from`, by security type. */
export const avgRatesUrl = (from: string) =>
  `${FD}/avg_interest_rates?fields=record_date,security_type_desc,security_desc,avg_interest_rate_amt&filter=record_date:gte:${from},security_type_desc:eq:Marketable&sort=-record_date&page%5Bsize%5D=300`;

export type InterestCost = {
  /** Month end of the newest month (YYYY-MM-DD). */
  date: string;
  /** Interest on public debt in that month, dollars. */
  month: number;
  yearAgoMonth: number | null;
  /** Fiscal year to date (from October), and the same point a year earlier. */
  fytd: number | null;
  fytdYearAgo: number | null;
  /** The 12 months to the newest, summed; null with fewer than 12. */
  trailing12: number | null;
  /** Average rate on all marketable debt, percent, newest and a year earlier, and by security type. */
  avgRate: { date: string; total: number | null; yearAgo: number | null; byType: Array<{ name: string; rate: number }> } | null;
};

const shiftYear = (date: string, by: number) => `${Number(date.slice(0, 4)) + by}${date.slice(4, 7)}`;

/** Monthly interest expense on public issues and the average rate paid. Null when no expense rows parse. Pure. */
export function parseInterestCost(expJson: unknown, avgJson: unknown): InterestCost | null {
  const rows = (expJson as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return null;
  const month = new Map<string, { m: number; f: number }>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const d = typeof r.record_date === "string" ? r.record_date : null;
    const m = num(r.month_expense_amt);
    if (!d || m == null) continue;
    const cur = month.get(d) ?? { m: 0, f: 0 };
    cur.m += m;
    cur.f += num(r.fytd_expense_amt) ?? 0;
    month.set(d, cur);
  }
  const dates = [...month.keys()].sort();
  if (!dates.length) return null;
  const date = dates[dates.length - 1];
  const yaKey = dates.find((d) => d.slice(0, 7) === shiftYear(date, -1));
  const last12 = dates.slice(-12);
  const ya = yaKey ? month.get(yaKey)! : null;

  let avgRate: InterestCost["avgRate"] = null;
  const ar = (avgJson as { data?: unknown } | null)?.data;
  if (Array.isArray(ar)) {
    const rs = (ar as Array<Record<string, unknown>>).filter((r) => typeof r.record_date === "string" && num(r.avg_interest_rate_amt) != null);
    const newest = rs.map((r) => r.record_date as string).sort().pop();
    if (newest) {
      const at = (d: string, name: string) => num(rs.find((r) => r.record_date === d && r.security_desc === name)?.avg_interest_rate_amt);
      const yaDate = rs.map((r) => r.record_date as string).find((d) => d.slice(0, 7) === shiftYear(newest, -1));
      avgRate = {
        date: newest,
        total: at(newest, "Total Marketable"),
        yearAgo: yaDate ? at(yaDate, "Total Marketable") : null,
        byType: rs
          .filter((r) => r.record_date === newest && r.security_desc !== "Total Marketable" && r.security_desc !== "Federal Financing Bank")
          .map((r) => ({ name: String(r.security_desc), rate: num(r.avg_interest_rate_amt)! })),
      };
    }
  }
  return {
    date,
    month: month.get(date)!.m,
    yearAgoMonth: ya ? ya.m : null,
    fytd: month.get(date)!.f || null,
    fytdYearAgo: ya ? ya.f || null : null,
    trailing12: last12.length === 12 ? last12.reduce((s, d) => s + month.get(d)!.m, 0) : null,
    avgRate,
  };
}

// value1 (2026-12-14): the few extra company figures the Undervalued tab needs, taken from the SAME companyfacts file the
// "sec figures" step already downloads (company-fundamentals.server.ts keeps them beside the parsed copy, kv
// "sec-fundamentals:<SYMBOL>" -> value). No extra request: nothing here reads a host. Pure; never throws.
//
// What is kept (a few hundred bytes a company):
//   years     the last VALUE_YEARS fiscal years: revenue, net income, operating income, operating cash flow, capital
//             spending, equity, cash, total debt and the share count filed for the year (cover page within 100 days
//             after the year end, else the balance-sheet count, else the year's diluted average), with the count's date.
//             The own-history percentiles (score.ts) value the company at each year end from these.
//   balance   at the newest balance-sheet day: current assets and liabilities, total liabilities, retained earnings and
//             total assets (Altman Z's inputs; the parsed copy has none of them).
//   quality   Piotroski F-score, accruals, interest cover and the 12-month share change exactly as the filings test
//             computes them (src/lib/filings/xbrl.ts measuresAt, register 2026-12-14-filings-c1-fundamental-sorts),
//             on what was filed by the read day; and the share count change over about three years.
// Figures are taken as currently filed (the latest filing of each period wins), as the rest of the site shows them.
import { REVENUE_TAGS } from "../feed-math.ts";
import { compactFacts, measuresAt } from "../filings/xbrl.ts";

/** 2 (sig19): the copy also keeps what the company filed under each tag its total revenue could sit in. */
export const VALUE_FACTS_VERSION = 3;
export const VALUE_YEARS = 6;

export type ValueYear = {
  end: string;
  revenue: number | null;
  netIncome: number | null;
  operatingIncome: number | null;
  operatingCashFlow: number | null;
  /** Spending on property and equipment, positive. */
  capex: number | null;
  equity: number | null;
  cash: number | null;
  totalDebt: number | null;
  shares: number | null;
  /** The day the share count is for (a cover-page date, the year end, or the year end for a diluted average). */
  sharesAt: string | null;
};
export type ValueBalance = { end: string; currentAssets: number | null; currentLiabilities: number | null; totalLiabilities: number | null; retainedEarnings: number | null; totalAssets: number | null };
export type ValueQuality = { end: string | null; fscore: number | null; accruals: number | null; interestCover: number | null; shareChange12m: number | null };
export type ValueFacts = {
  v: number;
  /** The day the file was read (measures use what was filed by then). */
  readDay: string;
  years: ValueYear[];
  balance: ValueBalance | null;
  quality: ValueQuality;
  /** Share count now over the count about three years earlier, less 1 (0.25 = a quarter more shares); with both dates. */
  dilution3y: { change: number; from: string; to: string } | null;
};

type F = { start?: unknown; end?: unknown; val?: unknown; form?: unknown; filed?: unknown };
type Book = Record<string, { units?: Record<string, F[] | undefined> } | undefined>;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const FORMS = /^(10-K|10-Q|10-KT|10-QT)(\/A)?$/;
const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const okNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const T = {
  revenue: REVENUE_TAGS,
  netIncome: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  operatingIncome: ["OperatingIncomeLoss"],
  operatingCashFlow: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  equity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
  assets: ["Assets"],
  currentAssets: ["AssetsCurrent"],
  currentLiabilities: ["LiabilitiesCurrent"],
  liabilities: ["Liabilities"],
  liabilitiesAndEquity: ["LiabilitiesAndStockholdersEquity"],
  retained: ["RetainedEarningsAccumulatedDeficit"],
  debtAll: ["DebtLongtermAndShorttermCombinedAmount"],
  debtLong: ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"],
  debtLongWithCurrent: ["LongTermDebt", "LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities"],
  debtCurrentAll: ["DebtCurrent"],
  debtLongCurrent: ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
  debtShort: ["ShortTermBorrowings", "CommercialPaper"],
  sheetShares: ["CommonStockSharesOutstanding"],
  dilutedShares: ["WeightedAverageNumberOfDilutedSharesOutstanding"],
} as const;

/** Per tag list: period key -> value, the first tag in the list that has the period wins; the latest filing of a period wins. */
function series(book: Book, tags: readonly string[], unit: string, kind: "year" | "instant"): Map<string, number> {
  const out = new Map<string, number>();
  for (const tag of tags) {
    const best = new Map<string, { val: number; filed: string }>();
    for (const f of book[tag]?.units?.[unit] ?? []) {
      const end = String(f?.end ?? "");
      const filed = String(f?.filed ?? "");
      if (!ISO.test(end) || !okNum(f?.val) || !FORMS.test(String(f?.form ?? ""))) continue;
      const start = String(f?.start ?? "");
      if (kind === "year") {
        if (!ISO.test(start)) continue;
        const span = days(start, end);
        if (span < 350 || span > 380) continue;
      } else if (ISO.test(start)) continue;
      const had = best.get(end);
      if (!had || filed > had.filed) best.set(end, { val: f.val as number, filed });
    }
    for (const [end, c] of best) if (!out.has(end)) out.set(end, c.val);
  }
  return out;
}

/** The value at `end`, or at a period end within 5 days of it. */
function near(m: Map<string, number>, end: string): number | null {
  const exact = m.get(end);
  if (exact != null) return exact;
  let best: number | null = null;
  let gap = 6;
  for (const [e, v] of m) {
    const g = Math.abs(days(e, end));
    if (g < gap) {
      gap = g;
      best = v;
    }
  }
  return best;
}

/** Cover-page share counts (dei), any form, by date; positive only. */
function coverShares(json: { facts?: Record<string, Book> }): Array<[string, number]> {
  const rows = json.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  const by = new Map<string, number>();
  for (const f of rows) {
    const end = String(f?.end ?? "");
    if (ISO.test(end) && okNum(f?.val) && (f.val as number) > 0) by.set(end, f.val as number);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** Total debt at a balance day from whichever tags the company uses (the same order as sec-facts.ts parseFundamentals). */
function debtAt(s: Record<string, Map<string, number>>, end: string): number | null {
  const all = near(s.debtAll, end);
  if (all != null) return all;
  const long = near(s.debtLong, end);
  const withCur = near(s.debtLongWithCurrent, end);
  const curAll = near(s.debtCurrentAll, end);
  const longCur = near(s.debtLongCurrent, end);
  const short = near(s.debtShort, end);
  if (long != null) return long + (curAll ?? (longCur ?? 0) + (short ?? 0));
  if (withCur != null) return withCur + (short ?? 0);
  if (curAll != null) return curAll;
  if (longCur != null || short != null) return (longCur ?? 0) + (short ?? 0);
  return null;
}

/** The companyfacts file -> the Undervalued tab's extra figures. `readDay`: the day the file was read (YYYY-MM-DD). */
export function valueFacts(json: unknown, readDay: string): ValueFacts | null {
  if (!json || typeof json !== "object" || !ISO.test(readDay)) return null;
  const root = json as { facts?: Record<string, Book> };
  const gaap: Book = root.facts?.["us-gaap"] ?? {};
  const y = (tags: readonly string[], unit = "USD") => series(gaap, tags, unit, "year");
  const i = (tags: readonly string[], unit = "USD") => series(gaap, tags, unit, "instant");
  const flows = { revenue: y(T.revenue), netIncome: y(T.netIncome), operatingIncome: y(T.operatingIncome), operatingCashFlow: y(T.operatingCashFlow), capex: y(T.capex), dilutedShares: y(T.dilutedShares, "shares") };
  const inst: Record<string, Map<string, number>> = {
    equity: i(T.equity), cash: i(T.cash), assets: i(T.assets), currentAssets: i(T.currentAssets), currentLiabilities: i(T.currentLiabilities),
    liabilities: i(T.liabilities), liabilitiesAndEquity: i(T.liabilitiesAndEquity), retained: i(T.retained), sheetShares: i(T.sheetShares, "shares"),
    debtAll: i(T.debtAll), debtLong: i(T.debtLong), debtLongWithCurrent: i(T.debtLongWithCurrent), debtCurrentAll: i(T.debtCurrentAll), debtLongCurrent: i(T.debtLongCurrent), debtShort: i(T.debtShort),
  };
  const cover = coverShares(root);

  // Fiscal years: the year ends the income or cash-flow statement reports, filed by the read day; the newest VALUE_YEARS.
  const ends = new Set<string>();
  for (const m of [flows.revenue, flows.netIncome, flows.operatingCashFlow]) for (const e of m.keys()) if (e <= readDay) ends.add(e);
  const years: ValueYear[] = [...ends].sort().slice(-VALUE_YEARS).map((end) => {
    let shares: number | null = null;
    let sharesAt: string | null = null;
    const c = cover.find(([d]) => d >= end && days(end, d) <= 100);
    if (c) [sharesAt, shares] = c;
    else {
      const sheet = near(inst.sheetShares, end);
      if (sheet != null && sheet > 0) [sharesAt, shares] = [end, sheet];
      else {
        const dil = flows.dilutedShares.get(end) ?? null;
        if (dil != null && dil > 0) [sharesAt, shares] = [end, dil];
      }
    }
    const capex = flows.capex.get(end);
    return {
      end,
      revenue: flows.revenue.get(end) ?? null,
      netIncome: flows.netIncome.get(end) ?? null,
      operatingIncome: flows.operatingIncome.get(end) ?? null,
      operatingCashFlow: flows.operatingCashFlow.get(end) ?? null,
      capex: capex == null ? null : Math.abs(capex),
      equity: near(inst.equity, end),
      cash: near(inst.cash, end),
      totalDebt: debtAt(inst, end),
      shares,
      sharesAt,
    };
  });

  // The newest balance-sheet day filed by the read day.
  const balEnd = [...inst.assets.keys()].filter((e) => e <= readDay).sort().pop() ?? null;
  let balance: ValueBalance | null = null;
  if (balEnd) {
    const assets = near(inst.assets, balEnd);
    const equityAll = near(inst.equity, balEnd);
    const le = near(inst.liabilitiesAndEquity, balEnd);
    const liab = near(inst.liabilities, balEnd) ?? (le != null && equityAll != null ? le - equityAll : null);
    balance = { end: balEnd, currentAssets: near(inst.currentAssets, balEnd), currentLiabilities: near(inst.currentLiabilities, balEnd), totalLiabilities: liab, retainedEarnings: near(inst.retained, balEnd), totalAssets: assets };
  }

  // The registered measures (filings test), on what was filed by the read day.
  let quality: ValueQuality = { end: null, fscore: null, accruals: null, interestCover: null, shareChange12m: null };
  try {
    const m = measuresAt(compactFacts(json), readDay);
    quality = { end: m.end, fscore: m.fscore, accruals: m.accruals, interestCover: m.interest_cover, shareChange12m: m.share_chg_12m };
  } catch {
    /* kept as unknown */
  }

  // Share count change over about three years: the newest cover count by the read day against the one nearest to 36
  // months before it (within 60 days).
  let dilution3y: ValueFacts["dilution3y"] = null;
  const nowC = cover.filter(([d]) => d <= readDay).pop();
  if (nowC) {
    const target = Date.parse(nowC[0]) - Math.round(365.25 * 3) * DAY;
    let best: [string, number] | null = null;
    let gap = 61;
    for (const c of cover) {
      const g = Math.abs(Math.round((Date.parse(c[0]) - target) / DAY));
      if (g < gap) {
        gap = g;
        best = c;
      }
    }
    if (best && best[1] > 0) dilution3y = { change: nowC[1] / best[1] - 1, from: best[0], to: nowC[0] };
  }
  return { v: VALUE_FACTS_VERSION, readDay, years, balance, quality, dilution3y };
}

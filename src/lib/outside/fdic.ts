// FDIC BankFind Suite (api.fdic.gov), free and keyless (sweep 3, 2026-12-07). Two reads: the latest bank failures,
// and the whole industry's quarterly totals from the Call Reports, summed by the API itself (agg_by=REPDTE).
//
// Units: every money field the API returns is in THOUSANDS of dollars; the parsers return dollars. NETINC is year to
// date (Q2 holds January to June), so a single quarter's income is this quarter's figure minus the quarter before in
// the same year. Context only; used in no score.

export const FDIC_UNIT = 1000;
export const FDIC_PAGE = "https://banks.data.fdic.gov/bankfind-suite/";
export const FDIC_FAILURES_PAGE = "https://www.fdic.gov/bank-failures/failed-bank-list";

export const fdicFailuresUrl = (limit = 5) =>
  `https://api.fdic.gov/banks/failures?sort_by=FAILDATE&sort_order=DESC&limit=${limit}&fields=NAME,CITY,PSTALP,FAILDATE,QBFASSET,COST`;

/** Industry totals per report date for the calendar years fromYear to toYear (two years gives a year-ago quarter). */
export const fdicIndustryUrl = (fromYear: number, toYear: number) =>
  `https://api.fdic.gov/banks/financials?filters=REPDTE:[${fromYear}0101 TO ${toYear}1231]&agg_by=REPDTE&agg_sum_fields=ASSET,DEP,NETINC,LNLSNET&agg_limit=12&limit=0`;

export type BankFailure = { name: string; city: string; state: string; date: string; assets: number | null; cost: number | null };

export type IndustryQuarter = {
  /** Quarter end, YYYY-MM-DD. */
  date: string;
  banks: number;
  assets: number;
  deposits: number;
  loans: number;
  /** Year-to-date net income, as filed. */
  netIncomeYtd: number;
  /** This quarter's own net income (YTD minus the quarter before in the same year); null when that quarter is missing. */
  netIncome: number | null;
};

export type IndustryView = {
  latest: IndustryQuarter;
  prior: IndustryQuarter | null;
  yearAgo: IndustryQuarter | null;
  quarters: IndustryQuarter[];
};

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const rows = (raw: unknown): Array<Record<string, unknown>> => {
  const d = (raw as { data?: unknown })?.data;
  if (!Array.isArray(d)) return [];
  return d.map((x) => ((x as { data?: unknown })?.data ?? null) as Record<string, unknown> | null).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
};

/** "7/17/2026" → "2026-07-17"; null when it is not that shape. */
export function usDate(s: unknown): string | null {
  const m = typeof s === "string" ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim()) : null;
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

/** "20260930" → "2026-09-30". */
const repDate = (s: unknown): string | null => {
  const m = typeof s === "string" || typeof s === "number" ? /^(\d{4})(\d{2})(\d{2})$/.exec(String(s)) : null;
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

const dollars = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : n * FDIC_UNIT;
};

/** The failures list, newest first, money in dollars. Null when the answer has no rows. */
export function parseFailures(raw: unknown): BankFailure[] | null {
  const out: BankFailure[] = [];
  for (const r of rows(raw)) {
    const date = usDate(r.FAILDATE);
    const name = typeof r.NAME === "string" ? r.NAME.trim() : "";
    if (!date || !name) continue;
    out.push({ name, city: String(r.CITY ?? "").trim(), state: String(r.PSTALP ?? "").trim(), date, assets: dollars(r.QBFASSET), cost: dollars(r.COST) });
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return out.length ? out : null;
}

/** Industry totals per quarter, oldest first, in dollars, with each quarter's own net income. */
export function parseIndustry(raw: unknown): IndustryView | null {
  const qs: IndustryQuarter[] = [];
  for (const r of rows(raw)) {
    const date = repDate(r.REPDTE);
    const banks = num(r.count);
    const assets = dollars(r.sum_ASSET);
    const deposits = dollars(r.sum_DEP);
    const loans = dollars(r.sum_LNLSNET);
    const ytd = dollars(r.sum_NETINC);
    if (!date || banks === null || assets === null || deposits === null || loans === null || ytd === null) continue;
    qs.push({ date, banks, assets, deposits, loans, netIncomeYtd: ytd, netIncome: null });
  }
  if (!qs.length) return null;
  qs.sort((a, b) => (a.date < b.date ? -1 : 1));
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    if (q.date.slice(5) === "03-31") q.netIncome = q.netIncomeYtd;
    else {
      const prev = qs[i - 1];
      const sameYear = prev && prev.date.slice(0, 4) === q.date.slice(0, 4) && monthsApart(prev.date, q.date) === 3;
      q.netIncome = sameYear ? q.netIncomeYtd - prev.netIncomeYtd : null;
    }
  }
  const latest = qs[qs.length - 1];
  const prior = qs.length > 1 && monthsApart(qs[qs.length - 2].date, latest.date) === 3 ? qs[qs.length - 2] : null;
  const yearAgoDate = `${Number(latest.date.slice(0, 4)) - 1}${latest.date.slice(4)}`;
  const yearAgo = qs.find((q) => q.date === yearAgoDate) ?? null;
  return { latest, prior, yearAgo, quarters: qs };
}

function monthsApart(a: string, b: string): number {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
}

/** Annualised return on assets of one quarter's income, as a fraction. */
export const annualRoa = (q: IndustryQuarter): number | null => (q.netIncome === null || q.assets <= 0 ? null : (q.netIncome * 4) / q.assets);

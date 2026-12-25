// e2e4 (register 2026-12-25-e2e4-sec-ttm-same-twelve-months): a twelve-month figure that one of the newest four
// quarters lacks is the fiscal year's own filed figure, but only when those four quarters ARE that fiscal year (the
// newest quarter ends within 7 days of the year's end). Otherwise it stays not known: no twelve months are put together
// from a year and quarters of another span. A figure the four quarters all hold is never replaced.
import type { FundPeriod, FundTtm, Fundamentals } from "../outside/sec-facts.ts";

export const TTM_FIELDS = ["revenue", "netIncome", "eps", "operatingCashFlow", "freeCashFlow"] as const;
export type TtmField = (typeof TTM_FIELDS)[number];
/** The period field each twelve-month figure is read from. */
const PERIOD_FIELD: Record<TtmField, keyof FundPeriod> = { revenue: "revenue", netIncome: "netIncome", eps: "epsDiluted", operatingCashFlow: "operatingCashFlow", freeCashFlow: "freeCashFlow" };
export const SAME_YEAR_DAYS = 7;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** The fiscal year the newest four quarters make up, or null when they are not four in a row ending on its end. */
export function sameTwelveYear(quarters: readonly FundPeriod[], years: readonly FundPeriod[]): FundPeriod | null {
  const four = quarters.slice(-4);
  if (four.length !== 4) return null;
  for (let i = 1; i < 4; i++) {
    const gap = days(four[i - 1].end, four[i].end);
    if (!(gap >= 80 && gap <= 100)) return null;
  }
  const y = years[years.length - 1];
  if (!y || !(Math.abs(days(y.end, four[3].end)) <= SAME_YEAR_DAYS)) return null;
  return y;
}

/** The twelve months with rule 1 applied (fields taken from the year listed in fromYear). Unchanged when the rule does not apply. */
export function ttmWithYear(f: Pick<Fundamentals, "quarters" | "years" | "ttm">): FundTtm {
  const t = f.ttm;
  if (!t || t.basis !== "four quarters") return t;
  const y = sameTwelveYear(f.quarters ?? [], f.years ?? []);
  if (!y) return t;
  const out: FundTtm = { ...t };
  const from: string[] = [...(t.fromYear ?? [])];
  for (const k of TTM_FIELDS) {
    if (fin(out[k])) continue;
    const v = y[PERIOD_FIELD[k]];
    if (!fin(v)) continue;
    out[k] = v;
    if (!from.includes(k)) from.push(k);
  }
  if (from.length) out.fromYear = from;
  return out;
}

/** Twelve months' operating income under the same rule: the year's own when the four quarters are that year and one lacks it. */
export function operatingIncomeFromYear(f: Pick<Fundamentals, "quarters" | "years" | "ttm">): number | null {
  if (f.ttm?.basis !== "four quarters") return null;
  const y = sameTwelveYear(f.quarters ?? [], f.years ?? []);
  return y && fin(y.operatingIncome) ? y.operatingIncome : null;
}

/** The copy with rule 1 applied to its twelve months (the same object when nothing changes). */
export function withYearFill<T extends Pick<Fundamentals, "quarters" | "years" | "ttm">>(f: T): T {
  if (!f?.ttm) return f;
  const t = ttmWithYear(f);
  return t === f.ttm || (t.fromYear?.length ?? 0) === (f.ttm.fromYear?.length ?? 0) ? f : { ...f, ttm: t };
}

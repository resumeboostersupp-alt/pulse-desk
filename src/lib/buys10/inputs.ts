// buys10 (accurate BUY ratings, round 10): are the company figures the quality and value test will read right? Pure
// checks on the stored history rows (src/lib/filings/history.ts) before any return is read. Register entry they serve:
// 2026-12-27-buys2-quality-value-buy. Nothing here changes a figure or a rule; it only counts. No I/O.
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";

export type Split = readonly [day: string, factor: number];
const K = Object.fromEntries(HISTORY_KEYS.map((k, i) => [k, i])) as Record<(typeof HISTORY_KEYS)[number], number>;
const DAY = 86_400_000;
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const val = (r: HistoryRow, k: (typeof HISTORY_KEYS)[number]): number | null => r[3][K[k]];

export type RowFlags = {
  rows: number;
  /** The period ends after the day it was filed: impossible, a look ahead or a typing error in the filing. */
  endAfterFiled: number;
  /** The newest period is over 200 days old when filed: the row holds old figures. */
  oldPeriod: number;
  /** The share count's own date is over 200 days before the filed day. */
  oldShares: number;
  sharesRows: number;
  /** One figure about 1,000 or 1,000,000 times the row before it (or the reverse): thousands filed as dollars. */
  unitJump: number;
  /** The share count moved by more than half either way from the row before and no stored split explains it. */
  shareJump: number;
  /** A stored split sits between the two dates share_chg_12m compares, so the split itself reads as shares issued or bought back. */
  splitInShareChange: number;
  shareChangeRows: number;
  /** The same period filed again with sales, profit or equity more than 1% different (the earlier row keeps the old figure). */
  refiled: number;
  /** Sales of the twelve months are below their operating cash or profit, both above zero: the filing tag the reader takes first holds only part of the sales (rent, premiums and interest sit under another tag). */
  salesTooSmall: number;
  salesRows: number;
  /** A share count of zero or below. */
  noShares: number;
};
export const NO_FLAGS: RowFlags = { rows: 0, endAfterFiled: 0, oldPeriod: 0, oldShares: 0, sharesRows: 0, unitJump: 0, shareJump: 0, splitInShareChange: 0, shareChangeRows: 0, refiled: 0, salesTooSmall: 0, salesRows: 0, noShares: 0 };

const thousand = (a: number | null, b: number | null): boolean => {
  if (!a || !b || Math.sign(a) !== Math.sign(b)) return false;
  const x = Math.abs(Math.log10(a / b));
  return Math.abs(x - 3) < 0.2 || Math.abs(x - 6) < 0.2;
};
/** Product of the split factors dated after `from`, up to and including `to`. */
export const splitBetween = (splits: readonly Split[], from: string, to: string): number => splits.reduce((f, [d, x]) => (d > from && d <= to ? f * x : f), 1);

/** See RowFlags.salesTooSmall. */
export const salesTooSmall = (sales: number | null | undefined, cash: number | null | undefined, profit: number | null | undefined): boolean =>
  typeof sales === "number" && ((typeof cash === "number" && cash > 0 && sales < cash) || (typeof profit === "number" && profit > 0 && sales < profit));

export function rowFlags(rows: readonly HistoryRow[], splits: readonly Split[]): RowFlags {
  const f = { ...NO_FLAGS };
  let prev: HistoryRow | null = null;
  for (const r of rows) {
    f.rows++;
    const [filed, end, at] = r, shares = val(r, "shares_out");
    if (end > filed) f.endAfterFiled++;
    else if (daysBetween(end, filed) > 200) f.oldPeriod++;
    if (val(r, "ttm_rev") != null) {
      f.salesRows++;
      if (salesTooSmall(val(r, "ttm_rev"), val(r, "ttm_cfo"), val(r, "ttm_ni"))) f.salesTooSmall++;
    }
    if (shares != null && shares <= 0) f.noShares++;
    if (shares != null && at) {
      f.sharesRows++;
      if (daysBetween(at, filed) > 200) f.oldShares++;
    }
    if (val(r, "share_chg_12m") != null && at) {
      f.shareChangeRows++;
      if (Math.abs(Math.log(splitBetween(splits, new Date(Date.parse(at) - 365 * DAY).toISOString().slice(0, 10), at))) > 0.05) f.splitInShareChange++;
    }
    if (prev) {
      if ((["ttm_rev", "ttm_ni", "equity"] as const).some((k) => thousand(val(r, k), val(prev!, k)))) f.unitJump++;
      const was = val(prev, "shares_out");
      if (shares && was && at && prev[2]) {
        const x = Math.abs(Math.log(shares / was / splitBetween(splits, prev[2], at)));
        if (x > Math.log(1.5)) f.shareJump++;
      }
      if (prev[1] === end && (["ttm_rev", "ttm_ni", "equity"] as const).some((k) => { const a = val(prev!, k), b = val(r, k); return a != null && b != null && Math.abs(b - a) > 0.01 * Math.max(1, Math.abs(a)); })) f.refiled++;
    }
    prev = r;
  }
  return f;
}
export const addFlags = (a: RowFlags, b: RowFlags): RowFlags => Object.fromEntries((Object.keys(a) as Array<keyof RowFlags>).map((k) => [k, a[k] + b[k]])) as RowFlags;

/** share_chg_12m with the stored splits between its two dates taken out (a described reading only; the registered input is as filed). */
export const splitFreeShareChange = (chg: number, at: string, splits: readonly Split[]): number =>
  chg - Math.log(splitBetween(splits, new Date(Date.parse(at) - 365 * DAY).toISOString().slice(0, 10), at));

/** Whether a period ends within the first 25 days of a month: a 52-or-53-week year whose year-earlier date the measures can miss. */
export const earlyMonthEnd = (end: string): boolean => Number(end.slice(8, 10)) <= 25;

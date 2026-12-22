// pipeline7 (audit1 ms-splits-vs-adjustments: price_adjustments held 1 row while Marketstack's stored split list held
// 122 the site had not recorded). Pure: which stored splits become price_adjustments rows (for the scan store,
// screen_days_adj) and which stocks' closes_daily rows still need the split's factor. No outside request: both split
// lists are already stored (marketstack_splits; Yahoo's, in dividend_profiles.splits).
//
// A split is recorded only when
//   1. both lists hold it: Yahoo's split within SPLIT_DAYS_APART calendar days and the same ratio (within 1%). A
//      Marketstack "split" Yahoo does not list is a spin-off or distribution (J 1.01, MOD 1.086, WDC 1.323): no row.
//   2. the store's own rows before it are still on the old share basis, judged against Marketstack's as-traded close
//      of the same session (within BASIS_AGREE): a row already on the new basis (written after the split from an
//      answer adjusted for it) is never adjusted twice (price-adjustments.ts' rule). Without a Marketstack bar for
//      that session, the jump across the split in the stored rows must match the split's size (the existing
//      confirmSplit tolerance) and be clearly nearer to it than to no jump (jumpSays), and only for splits of at least LARGE_SPLIT (a small stock dividend is inside a day's
//      move).
import { JUMP_TOLERANCE, ratioText, type Adjustment } from "../price-adjustments.ts";
import { oneEach, sameRatio } from "../pipeline11/same-split.ts";

export const SPLIT_DAYS_APART = 4;
export const RATIO_AGREE = 0.01;
export const BASIS_AGREE = 0.005;
/** |ln ratio| at least this before a jump alone may confirm the basis (about a 6-for-5 or a 1-for-1.22). */
export const LARGE_SPLIT = 0.18;

/** ratio: new shares per old share (2 for a 2-for-1, 0.1 for a 1-for-10), as both lists store it. */
export type Split = { day: string; ratio: number };
export type Row = { day: string; close: number };

const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
const near = (a: number, b: number, tol: number) => a > 0 && b > 0 && Math.abs(Math.log(a / b)) <= tol;

/** pipeline11 rule 5: a yearly stock dividend Yahoo's list lacks this year counts when it holds the same ratio this many earlier years. */
export const YEARLY_DIVIDEND_YEARS = 2;
/** ... within this many calendar days of the same date in those years. */
export const YEARLY_DIVIDEND_DAYS = 14;
/** ... for a ratio from 1% to 20% more shares. */
export const YEARLY_DIVIDEND_MIN = 1.01;
export const YEARLY_DIVIDEND_MAX = 1.2;

/**
 * A Marketstack stock dividend Yahoo's list holds in earlier years on about the same date with the same ratio, and in
 * the year before this one too (CBSH: 5% every December; Yahoo holds 2020, 2021, 2024 and 2025, not 2026-12-01).
 */
export function yearlyStockDividend(s: Split, yahoo: readonly Split[]): string[] | null {
  if (!(s.ratio >= YEARLY_DIVIDEND_MIN && s.ratio <= YEARLY_DIVIDEND_MAX)) return null;
  const year = Number(s.day.slice(0, 4));
  const years = new Set<number>();
  for (const y of yahoo) {
    const yy = Number(y.day.slice(0, 4));
    if (!(yy < year) || !sameRatio(y.ratio, s.ratio)) continue;
    if (daysApart(`${year}${y.day.slice(4, 10)}`, s.day) <= YEARLY_DIVIDEND_DAYS) years.add(yy);
  }
  if (years.size < YEARLY_DIVIDEND_YEARS || !years.has(year - 1)) return null;
  return [...years].sort().map(String);
}

/**
 * Marketstack's splits that Yahoo's list confirms, with the day both agree on (Marketstack's ex-day). pipeline11
 * (amendment 2026-12-21-pipeline11-share-basis rule 4): the same size includes Marketstack's three-decimal rounding
 * (sameRatio), the ratio kept is Yahoo's full one, and one split Marketstack lists twice within five days is one.
 */
export const NO_YAHOO_LIST = "no Yahoo split list stored for the stock (Yahoo's list is read with a dividend payer's profile only)";
export const NOT_IN_YAHOO_LIST = "not in Yahoo's split list (a spin-off or distribution, not a split)";
/**
 * `listStored` (datacheck2 item 8): whether a Yahoo split list is stored for the stock at all. dividend_profiles holds
 * one only for a dividend payer, so a non-payer's empty list says nothing of its splits (AAOG's 1-for-50 of 2026-12-09
 * was called a spin-off). Left out: the list is taken as stored, as before.
 */
export function confirmedSplits(ms: readonly Split[], yahoo: readonly Split[], opts: { listStored?: boolean } = {}): { confirmed: Array<Split & { how?: string }>; unconfirmed: Array<Split & { why: string }> } {
  const confirmed: Array<Split & { how?: string }> = [];
  const unconfirmed: Array<Split & { why: string }> = [];
  for (const s of oneEach(ms.filter((x) => x.ratio > 0 && Math.abs(Math.log(x.ratio)) >= 1e-6), (x) => x.ratio, (x, ratio) => ({ ...x, ratio }), 5)) {
    const y = yahoo.find((x) => daysApart(x.day, s.day) <= SPLIT_DAYS_APART && sameRatio(x.ratio, s.ratio));
    if (y) {
      confirmed.push({ day: s.day, ratio: y.ratio });
      continue;
    }
    const yearly = yearlyStockDividend(s, yahoo);
    if (yearly) confirmed.push({ day: s.day, ratio: s.ratio, how: `a yearly stock dividend: Yahoo lists the same ratio near the same date in ${yearly.join(", ")}` });
    else unconfirmed.push({ ...s, why: yahoo.some((x) => daysApart(x.day, s.day) <= SPLIT_DAYS_APART) ? "Yahoo lists a split of another size" : opts.listStored === false ? NO_YAHOO_LIST : NOT_IN_YAHOO_LIST });
  }
  return { confirmed, unconfirmed };
}

/** A stored jump settles the basis only when it is this many times nearer one reading than the other. */
export const CLEARLY_NEARER = 2;

/**
 * What a stored jump says of a split (amendment 2026-12-21-pipeline7-split-basis-nearer): "old" when it is the split's
 * size, "new" when there is no jump, null when it could be either. A 1.25 split and no jump are both within
 * JUMP_TOLERANCE of a flat day, so the nearer reading must also be clearly nearer (ATRO 1.253, jump 0.988: new).
 */
export function jumpSays(jump: number, ratio: number): "old" | "new" | null {
  if (!(jump > 0) || !(ratio > 0)) return null;
  const toSplit = Math.abs(Math.log(jump) + Math.log(ratio));
  const toNone = Math.abs(Math.log(jump));
  if (toSplit <= JUMP_TOLERANCE && toSplit * CLEARLY_NEARER <= toNone) return "old";
  if (toNone <= JUMP_TOLERANCE && toNone * CLEARLY_NEARER <= toSplit) return "new";
  return null;
}

export type BasisVerdict = { verdict: "old" | "new" | "unclear"; how: string };

/**
 * Is a stored close of `row.day` (before the split) on the old share basis? `onToday`: the stored close as the
 * reader takes it (raw for screen_days, close * adj_factor for closes_daily); `later`: the product of the factors of
 * the confirmed splits after this one that the reader already applies (1 when none); `msRaw`: Marketstack's
 * as-traded close of that session, if stored; `next`: the first stored row on or after the split.
 */
export function basisOf(split: Split, onToday: Row, later: number, msRaw: number | null, next: Row | null): BasisVerdict {
  const f = 1 / split.ratio;
  if (msRaw != null && msRaw > 0) {
    if (near(onToday.close, msRaw * later, BASIS_AGREE)) return { verdict: "old", how: `the ${onToday.day} close equals Marketstack's as-traded close` };
    if (near(onToday.close, msRaw * later * f, BASIS_AGREE)) return { verdict: "new", how: `the ${onToday.day} close is already Marketstack's close times the split` };
    return { verdict: "unclear", how: `the ${onToday.day} close matches neither basis of Marketstack's close` };
  }
  if (Math.abs(Math.log(split.ratio)) < LARGE_SPLIT) return { verdict: "unclear", how: "no Marketstack bar for the session before, and the split is too small to see in a day's move" };
  if (!next) return { verdict: "unclear", how: "no stored row after the split" };
  const jump = next.close / onToday.close;
  const says = jumpSays(jump, split.ratio);
  if (says === "old") return { verdict: "old", how: `the stored rows jump ${jump.toFixed(3)}x across it` };
  if (says === "new") return { verdict: "new", how: `the stored rows show no jump of its size across it (${jump.toFixed(3)}x)` };
  return { verdict: "unclear", how: `the stored rows jump ${jump.toFixed(3)}x, not clearly the split's size nor clearly none` };
}

/** The price_adjustments row a confirmed split is, when the scan store's rows before it are on the old basis. */
export function adjustmentOf(symbol: string, split: Split & { how?: string }, basis: BasisVerdict, effective: string): Adjustment | null {
  if (basis.verdict !== "old") return null;
  return { symbol, effective, factor: 1 / split.ratio, kind: "split", ratio: ratioText(split.ratio), source: `Marketstack split confirmed by ${split.how ?? "Yahoo's split list"}; ${basis.how}` };
}

/**
 * The day the split takes effect in the stored rows: where consecutive stored closes, within SPLIT_DAYS_APART days of
 * the lists' day, jump by the split's size (EMBJ: both lists say 2026-11-16, the stored rows fall 78.73 to 18.90 from
 * 11-16 to 11-17, so 11-17). A small split, or no such jump: the lists' own day.
 */
export function effectiveDay(rows: readonly Row[], split: Split): string {
  const f = Math.log(1 / split.ratio);
  if (Math.abs(f) < LARGE_SPLIT) return split.day;
  let best: { day: string; off: number } | null = null;
  for (let i = 1; i < rows.length; i++) {
    if (daysApart(rows[i].day, split.day) > SPLIT_DAYS_APART) continue;
    const jump = rows[i].close / rows[i - 1].close;
    const off = Math.abs(Math.log(jump) - f);
    if (jumpSays(jump, split.ratio) === "old" && (!best || off < best.off)) best = { day: rows[i].day, off };
  }
  return best?.day ?? split.day;
}

/** The stored rows on each side of a split: the last before its day, the first on or after it. */
export function around(rows: readonly Row[], day: string): { before: Row | null; after: Row | null } {
  let before: Row | null = null;
  let after: Row | null = null;
  for (const r of rows) {
    if (r.day < day) before = r;
    else if (!after) after = r;
  }
  return { before, after };
}

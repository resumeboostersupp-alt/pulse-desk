// pipeline5 item 1 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the nightly
// reconciliation widened to the figures pipeline4 left out: coins, currencies, futures and dividends. Each comparison
// takes copies already in the store (no outside request) and turns them into subjects for reconcileKind. Pure.
//   coins       the Crypto tab's daily close (Yahoo) against Coinbase's daily candle, from the daily data-quality report
//               (kv "data-quality", data-quality.server.ts reads both once a day)
//   currencies  the Currencies tab's daily bar (Yahoo) against the ECB's reference rate of the same day, from the same
//               report; the ECB fixes at 14:15 CET, so a rate inside Yahoo's day range agrees (the copy compared is
//               the nearest end of that range, and the spread is the distance outside it)
//   futures     the Commodities and Futures tabs' last daily close (Yahoo front month, kv "feed:commod-prices") against
//               Marketstack's stored price for the same New York session (marketstack_asof series "commodity")
//   dividends   the Dividends tab's last payment (its amount on its ex-day, kv "dividends-view") against Marketstack's
//               stored dividend on the same ex-day (marketstack_dividends)
import type { Subject } from "./reconcile.ts";
import { secondPairs, type SecondRow } from "../commodity-second.ts";
import type { PriceRow } from "../outside/commodities.ts";

/** The daily data-quality report's rows (data-quality.ts AgreeRow), as far as these comparisons read them. */
export type AgreeLite = { id: string; label?: string; kind: string; day: string; a: { source: string; value: number }; b: { source: string; value: number; low?: number; high?: number } };

const finitePos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** Coins (kind "coin") or currencies (kind "fx") from the report's rows. */
export function qualitySubjects(rows: readonly AgreeLite[] | null | undefined, kind: "coin" | "fx"): Subject[] {
  const out: Subject[] = [];
  for (const r of rows ?? []) {
    if (r.kind !== kind || !finitePos(r.a?.value) || !finitePos(r.b?.value)) continue;
    const subject = r.label ?? r.id;
    if (kind === "fx" && finitePos(r.b.low) && finitePos(r.b.high)) {
      const lo = Math.min(r.b.low, r.b.high, r.b.value);
      const hi = Math.max(r.b.low, r.b.high, r.b.value);
      const near = Math.min(hi, Math.max(lo, r.a.value));
      out.push({ subject, day: r.day, copies: [{ where: r.a.source, value: r.a.value }, { where: `${r.b.source}, nearest end of the day's range`, value: near }] });
    } else out.push({ subject, day: r.day, copies: [{ where: r.a.source, value: r.a.value }, { where: r.b.source, value: r.b.value }] });
  }
  return out;
}

/**
 * Markets whose Marketstack price is not the same figure: Marketstack's aluminium is not the COMEX contract the tabs
 * show (2,744 against 2,814 on 2026-12-18, likely LME; commodities4). Left out of the nightly comparison, still named
 * on the Commodities overview's line.
 */
export const NOT_THE_SAME_FIGURE: ReadonlySet<string> = new Set(["ALI"]);

/** Futures: each market's last daily close against Marketstack's stored price for the same New York session. */
export function futuresSubjects(rows: PriceRow[] | null | undefined, ms: SecondRow[] | null | undefined): Subject[] {
  return secondPairs(rows, ms).filter((p) => !NOT_THE_SAME_FIGURE.has(p.id)).map((p) => ({ subject: p.name, day: p.day, copies: [{ where: "Commodities and Futures tabs (Yahoo front month)", value: p.ours }, { where: "Marketstack", value: p.theirs }] }));
}

export type DivLite = { s: string; lastDay: string | null; lastAmt: number | null };
export type MsDividend = { symbol: string; ex_day: string; amount: number };

/** A split as the Dividends tab's own Yahoo read lists it (dividend_profiles.splits): new shares per old share. */
export type YSplit = { day: string; ratio: number };

/**
 * pipeline6 (first wider run, 2026-12-21: 308 of 1,999 apart, the tab's figure 2 to 240 times Marketstack's): Yahoo's
 * dividend events are on TODAY's share basis (every later split divides them, every reverse split multiplies them),
 * and Marketstack's are as paid. BGMS 36 against 0.15 is one payment either side of a 1-for-240 reverse split; HDB
 * 0.3755 against 0.75 either side of a 1:1 bonus issue. The tab is right for its use (a yield over today's price), so
 * Marketstack's amount is put on today's basis with the splits after its ex-day from the same Yahoo read the tab's
 * figure came from, and the copy says so. A payment with no split after it is compared as paid.
 */
export function onTodaysBasis(amount: number, exDay: string, splits: readonly YSplit[] | null | undefined): { value: number; splits: number } {
  let f = 1;
  let n = 0;
  for (const s of splits ?? []) if (s.day > exDay && finitePos(s.ratio)) { f *= s.ratio; n++; }
  return { value: amount / f, splits: n };
}

/** Dividends: the tab's last payment against Marketstack's on the same ex-day, on the same share basis. `fold` folds listing forms. */
export function dividendSubjects(rows: readonly DivLite[] | null | undefined, ms: readonly MsDividend[] | null | undefined, fold: (s: string) => string, splitsOf: ReadonlyMap<string, readonly YSplit[]> = new Map(), stockDividends: ReadonlyMap<string, readonly YSplit[]> = new Map()): Subject[] {
  const theirs = new Map<string, number>();
  for (const m of ms ?? []) if (finitePos(Number(m.amount))) theirs.set(`${fold(m.symbol)}|${String(m.ex_day).slice(0, 10)}`, Number(m.amount));
  const out: Subject[] = [];
  for (const r of rows ?? []) {
    if (!r.lastDay || !finitePos(r.lastAmt)) continue;
    const day = r.lastDay.slice(0, 10);
    const t = theirs.get(`${fold(r.s)}|${day}`);
    if (t == null) continue;
    const splits = splitsOf.get(fold(r.s)) ?? [];
    const b = onTodaysBasis(t, day, splits);
    // pipeline9: a stock dividend that goes ex on the payment's own day (CBSH's 5% on 2026-12-01, SCCO's 1.2% on
    // 2026-08-11). Yahoo's amount is per share after it, Marketstack's per share before it. Used only when it is what
    // brings the two together: where both are already per share after it, the plain comparison agrees.
    const same = [...splits, ...(stockDividends.get(fold(r.s)) ?? [])].find((s) => s.day === day && finitePos(s.ratio) && s.ratio !== 1);
    const shares = t / b.value;
    const meets = (f: number) => Math.abs(r.lastAmt! * f / t - 1) <= 0.01 || roundsTo(r.lastAmt! * f, t);
    if (same && !meets(shares) && meets(shares * same.ratio)) {
      out.push({ subject: fold(r.s), day, shares: shares * same.ratio, copies: [{ where: "Dividends tab", value: r.lastAmt }, { where: "Marketstack, on today's share basis (with the stock dividend of the same day)", value: t / (shares * same.ratio) }] });
      continue;
    }
    out.push({ subject: fold(r.s), day, copies: [{ where: "Dividends tab", value: r.lastAmt }, { where: b.splits ? `Marketstack, on today's share basis (${b.splits} split${b.splits === 1 ? "" : "s"} since)` : "Marketstack", value: b.value }], ...(b.splits ? { shares } : {}) });
  }
  return out;
}

/** Whether `ms`, a whole number of cents, is `amount` rounded to the cent. */
const roundsTo = (amount: number, ms: number): boolean => Math.abs(ms * 100 - Math.round(ms * 100)) < 1e-6 && Math.abs(ms - amount) <= 0.005 + 1e-9;

/**
 * audit1 (the pipeline6 run read at 2026-12-21 03:31Z: 296 of 1,999 dividends apart): Marketstack stores a dividend
 * under a cent rounded to the cent (HBM 0.007 as 0.01, ABEV and AG 0.014 as 0.01, CIG-C 0.013539 as 0.01, SVM 0.013 as
 * 0.01, GSM and VOXR 0.015 as 0.02, MTR 0.025 as 0.02, MMLP 0.005 as 0.01). Two copies that differ by no more than half a
 * cent, the Marketstack one a whole number of cents, are the same payment: not a disagreement. Returns the rule's name.
 */
export function centRounded(s: Subject): string | null {
  const [tab, ms] = [s.copies[0]?.value, s.copies[1]?.value];
  if (!finitePos(tab) || !finitePos(ms)) return null;
  // pipeline9: the rounding was done on the amount as paid, before any split since (EMBJ 0.165 kept as 0.17, then 1-for-4).
  const f = s.shares ?? 1;
  return roundsTo(tab * f, ms * f) ? "Marketstack's amount is the tab's rounded to the cent" : null;
}

/**
 * audit1: the cause of a dividend pair still apart, read from the two amounts alone (the tab's first, Marketstack's on
 * today's basis second). Named so the nightly result says which kind of disagreement each is; none is dropped.
 */
export function dividendCause(a: { copies: ReadonlyArray<{ value: number }> }): string {
  const [tab, ms] = [a.copies[0]?.value, a.copies[1]?.value];
  if (!finitePos(tab) || !finitePos(ms)) return "unexplained";
  const r = tab / ms;
  const big = Math.max(r, 1 / r);
  if (Math.abs(r - 2) <= 0.03 || Math.abs(1 / r - 2) <= 0.03) return "one side has two payments of the ex-day, the other one";
  if (Math.abs(big / 10 - 1) <= 0.06) return "one side ten times the other: a slipped decimal";
  if (big >= 2.9 && Math.abs(big - Math.round(big)) <= 0.02 * big) return "a whole-number ratio: a split one side's list does not hold";
  if (ms / tab >= 0.6 && ms / tab < 0.98) return "Marketstack 2-40% lower: a foreign payer's net or other-currency amount";
  // pipeline9: RCI pays in Canadian dollars, HMC in yen, GRFS in euros: each source turns it into dollars at its own rate.
  const quarterCents = tab * 400;
  if (big <= 1.06 && Math.abs(quarterCents - Math.round(quarterCents)) > 1e-6) return "within 6% on an amount that is no round number of cents: a foreign payment, turned into dollars at another day's rate";
  return "unexplained";
}

/** The Commodities tab's kept read (kv "feed:commod-prices"): its data is { rows, spreads }; a bare row list is read as rows too. */
export function commodRows(data: { rows?: PriceRow[] | null } | PriceRow[] | null | undefined): PriceRow[] {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.rows) ? data.rows : [];
}

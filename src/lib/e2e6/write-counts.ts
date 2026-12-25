// e2e6 (register 2026-12-25-e2e6-record-write-counts, a descriptive amendment): the Opportunities and Best buys records
// keep, in their own row and at the moment they are written, how many BUY rows were read and why each one left out was
// left out. The rows move after the write (a listing read on a later lap, a row re-read for a later session), so the
// counts cannot be worked out again afterwards. Nothing here changes which names a record holds.
import type { Pack } from "../screener-every.ts";

export const WRITE_COUNTS_VERSION = "wc1";

/** Why a BUY read outside the registered data is outside it (screener-scan.ts outsideRecord's two tests, in its order). */
export type OutsideCause = "marketstack" | "longSpan" | "notNow";
export type OutsideBy = Record<OutsideCause, number>;

/** How much of the session the Screener had read when the record was written (sessionUnread's four counts). */
export type Coverage = { big: number; bigRead: number; rest: number; restRead: number };

export type WriteCounts = {
  v: typeof WRITE_COUNTS_VERSION;
  /** When the record was written (ISO). */
  at: string;
  /** Every BUY row (stocks and ADRs) read for the session or a later one. */
  buysRead: number;
  /** Of those, rows of a later session (left out). */
  otherSession: number;
  /** Rows of the session read outside the registered data (OUTSIDE_RECORD_NOTE): left out of Opportunities; Best buys keeps them as tier c. */
  outsideRecord: number;
  /** outsideRecord split by cause, from each row's stored pack at the write; null when the packs were not read. */
  outsideBy: OutsideBy | null;
  /** sig13 (2026-12-25-sig13-blank-check-trust-band): trust-band blank-check listings left out; absent on rows written before it. */
  trustBand?: number;
  /** Share classes left out (one class per company, 2026-12-24-sig7-one-class-per-company). */
  oneClass: number;
  /** Names kept after the filters (Opportunities: the record's rows; Best buys: the names ranked). */
  kept: number;
  /** Best buys only: kept names that are not tradable, so neither in the top 10 nor in the placebo pool. */
  notTradable?: number;
  /** Best buys only: the placebo pool (every tradable kept BUY). */
  pool?: number;
  coverage: Coverage | null;
};

const DAY_MS = 86_400_000;
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** The cause screener-scan.ts outsideRecord would give the pack now; "notNow" when neither test holds (the pack moved since the row was read). */
export function outsideCause(pack: Pack | null | undefined, keepDays = 400): OutsideCause {
  if (!pack || !pack.d?.length) return "notNow";
  if (pack.ms && pack.ms > 0) return "marketstack";
  return dayMs(pack.d[pack.d.length - 1]) - dayMs(pack.d[0]) > (keepDays + 1) * DAY_MS ? "longSpan" : "notNow";
}

export function outsideByOf(symbols: readonly string[], packOf: (s: string) => Pack | null | undefined): OutsideBy {
  const out: OutsideBy = { marketstack: 0, longSpan: 0, notNow: 0 };
  for (const s of symbols) out[outsideCause(packOf(s))]++;
  return out;
}

/** The arithmetic every record's counts must hold: buysRead = otherSession + outsideRecord (when left out) + trustBand + oneClass + kept. */
export function countsAddUp(c: Pick<WriteCounts, "buysRead" | "otherSession" | "outsideRecord" | "oneClass" | "kept" | "trustBand">, outsideLeftOut: boolean): boolean {
  return c.buysRead === c.otherSession + (outsideLeftOut ? c.outsideRecord : 0) + (c.trustBand ?? 0) + c.oneClass + c.kept;
}

/** One line for a check or a build note. */
export function writeCountsLine(c: WriteCounts, kind: "opportunities" | "best"): string {
  const cov = c.coverage ? `; read when written: ${c.coverage.bigRead} of ${c.coverage.big} $1B+ stocks, ${c.coverage.restRead} of ${c.coverage.rest} other listings` : "";
  const by = c.outsideBy ? ` (${c.outsideBy.marketstack} on Marketstack's history, ${c.outsideBy.longSpan} on more than 400 days of closes, ${c.outsideBy.notNow} neither now)` : "";
  const out = kind === "opportunities" ? `${c.outsideRecord} read outside the registered data${by} left out` : `${c.outsideRecord} read outside the registered data${by} kept as tier c`;
  const tail = kind === "best" ? `, ${c.kept} ranked (${c.pool ?? 0} tradable in the pool, ${c.notTradable ?? 0} not tradable)` : `, ${c.kept} kept`;
  const trust = c.trustBand != null ? `, ${c.trustBand} blank-check listings near the cash in trust left out` : "";
  return `${c.buysRead} BUY rows read: ${c.otherSession} of a later session, ${out}${trust}, ${c.oneClass} share classes left out${tail}${cov}`;
}

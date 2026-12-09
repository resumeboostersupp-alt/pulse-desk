// The mismatch engine: where a reference and the exchange's quote disagree by more than the fee, the reference's own
// range and a margin. The rule is frozen in the register (2026-12-08-bm-flags-*-forward): buy Yes when even the LOW
// end of the range is above the ask plus its fee plus 2 cents; buy No when even the HIGH end is under the bid less the
// fee less 2 cents. A flag is a thing to watch, never advice, a stake or an order. Pure.
import { feePerShare, pairAfterFees } from "../bet-value.ts";

export const MARGIN = 0.02;
export const MAX_SPREAD = 0.1;
/** Oldest a stored quote may be for a flag to be written (the outside pass reads its quotes live: age 0). */
export const MAX_QUOTE_AGE_MS = 30 * 60_000;
const EPS = 1e-9;

export type Quote = { bid: number | null; ask: number | null; feeRate: number | null };
export type Gap = {
  /** The side the reference leans to at the middle of the quote, and reference chance less price there (no fee). */
  lean: "yes" | "no" | null;
  raw: number | null;
  /** Buying Yes at the ask and No at 1 - bid: the reference's chance for that side less the cost with the fee. */
  yesAfterFees: number | null;
  noAfterFees: number | null;
};
export type Flag = {
  side: "yes" | "no";
  /** The price paid, the fee on it, and their sum (the break-even chance). */
  price: number;
  fee: number;
  cost: number;
  /** The reference's chance for the side bought, and the range's end nearest the price. */
  chance: number;
  near: number;
  /** Chance less cost at the centre (what a share is expected to return if the reference is right). */
  edge: number;
  /** The same at the near end of the range: what is left if the reference is as wrong as its range allows. */
  edgeNear: number;
  /** Expected return per $1 paid if the reference is right. */
  ev: number;
};

const usable = (q: Quote) => q.bid != null && q.ask != null && q.bid > 0 && q.ask < 1 && q.ask > q.bid;

/** The gap either way after fees, flagged or not. */
export function gapOf(venue: string, ref: { p: number }, q: Quote): Gap {
  if (!usable(q)) return { lean: null, raw: null, yesAfterFees: null, noAfterFees: null };
  const bid = q.bid as number;
  const ask = q.ask as number;
  const mid = (bid + ask) / 2;
  const yes = ref.p - ask - feePerShare(venue, ask, q.feeRate);
  const no = 1 - ref.p - (1 - bid) - feePerShare(venue, 1 - bid, q.feeRate);
  return { lean: ref.p >= mid ? "yes" : "no", raw: ref.p - mid, yesAfterFees: yes, noAfterFees: no };
}

/** The flag a reference and a quote trigger, or null. `margin` is the registered 2 cents unless a reported-only variant asks otherwise. */
export function flagFor(venue: string, ref: { p: number; low: number; high: number }, q: Quote, margin = MARGIN): Flag | null {
  if (!usable(q)) return null;
  const bid = q.bid as number;
  const ask = q.ask as number;
  if (ask - bid > MAX_SPREAD + EPS) return null;
  if (!(ref.low <= ref.p + EPS && ref.p <= ref.high + EPS)) return null;
  const make = (side: "yes" | "no", price: number, chance: number, near: number): Flag | null => {
    const fee = feePerShare(venue, price, q.feeRate);
    const cost = price + fee;
    const edgeNear = near - cost;
    if (edgeNear < margin - EPS || !(cost > 0 && cost < 1)) return null;
    return { side, price, fee, cost, chance, near, edge: chance - cost, edgeNear, ev: (chance - cost) / cost };
  };
  return make("yes", ask, ref.p, ref.low) ?? make("no", 1 - bid, 1 - ref.p, 1 - ref.high);
}

/** What a flagged share returned once the bet settled: 1 or 0 less the cost. */
export const flagResult = (f: Pick<Flag, "side" | "cost">, yes: boolean) => ((f.side === "yes") === yes ? 1 : 0) - f.cost;

/**
 * Ranked for the page: by expected return per $1 first, then by what is left at the near end of the range (how sure).
 * Returns a new list.
 */
export function rank<T extends { flag: Flag }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.flag.ev - a.flag.ev || b.flag.edgeNear - a.flag.edgeNear);
}

/**
 * What a matched pair on the two exchanges leaves per $1 after both fees: Yes on one and No on the other, the better
 * of the two ways. bet-value.ts pairAfterFees (math audit 3) is the one arithmetic for this on the site.
 */
export const crossAfterFees = (a: { venue: string } & Quote, b: { venue: string } & Quote): number | null => pairAfterFees(a, b);

// learn6 item 3 (register 2026-12-21-learn6-bets-why-study, described only): why the bets history backtests lost after
// fees. Pure: reads the frozen time-decay grid (kv bets7-history-v2-judged, every exchange x price band x hours band cell)
// and splits each group's result into the price edge against the mark (how often the side won, less the price it was
// marked at: the favourite-longshot reading) and what the spread and the fee took. Nothing is re-scored or judged here.
import { legFee } from "./bets-strategy.ts";

export const WHY_ID = "2026-12-21-learn6-bets-why-study";
export const PRICE_BANDS = ["2-10¢", "10-25¢", "25-50¢", "50-75¢", "75-90¢", "90-98¢"] as const;
export const HOURS = ["6 to 24 hours", "1 to 3 days", "3 to 7 days", "7 to 14 days", "14 to 45 days"] as const;

/** One cell of the frozen grid as kept in kv (bets7.ts GridCell, rounded). */
export type Cell = {
  venue: string; pb: number; hb: number; sides: number; questions: number; price: number; won: number;
  gap: number | null; mean: number | null; t: number | null; eligible: boolean;
  early: { mean: number | null; questions: number }; late: { mean: number | null; questions: number };
};

export type Group = {
  venue: string; by: "price" | "hours"; band: number; label: string; cells: number; sides: number; questions: number;
  /** Sides-weighted: the average mark price, how often the side won, won less the mark (cents a share before costs), the mean after the spread and the fee. */
  price: number; won: number; edge: number; mean: number;
  /** What the spread and the fee took (edge less mean), and the fee part estimated at each cell's average price on a
   *  100-contract order. By hours band both sides of every question are counted, so won less the mark is close to 0 by
   *  construction there: the hours view reads the cost, not the edge. */
  cost: number; fee: number; spread: number;
  /** Question-weighted means of the cells' early and late halves. */
  early: number | null; late: number | null;
  qualifies: boolean;
};

const wavg = (xs: ReadonlyArray<[number, number]>) => {
  let s = 0, w = 0;
  for (const [x, k] of xs) if (Number.isFinite(x) && k > 0) { s += x * k; w += k; }
  return w > 0 ? s / w : null;
};

/** The registered forward trigger (b): mean > 0, edge > 0, at least 120 questions summed, early and late halves both > 0. */
export const TRIGGER = { minQuestions: 120 } as const;

export function groupsOf(cells: readonly Cell[], by: "price" | "hours"): Group[] {
  const key = (c: Cell) => `${c.venue}|${by === "price" ? c.pb : c.hb}`;
  const m = new Map<string, Cell[]>();
  for (const c of cells) if (c.sides > 0 && c.mean != null) m.set(key(c), [...(m.get(key(c)) ?? []), c]);
  const out: Group[] = [];
  for (const cs of m.values()) {
    const venue = cs[0].venue, band = by === "price" ? cs[0].pb : cs[0].hb;
    const w = (f: (c: Cell) => number | null) => wavg(cs.map((c) => [f(c) ?? NaN, c.sides]))!;
    const price = w((c) => c.price), won = w((c) => c.won), mean = w((c) => c.mean);
    const edge = won - price;
    // the fee at each cell's average price (a 100-contract order at the exchange's standard rate), sides-weighted
    const fee = w((c) => legFee(venue, Math.min(0.99, Math.max(0.01, c.price)), null, 100));
    const early = wavg(cs.map((c) => [c.early.mean ?? NaN, c.early.questions]));
    const late = wavg(cs.map((c) => [c.late.mean ?? NaN, c.late.questions]));
    const questions = cs.reduce((a, c) => a + c.questions, 0);
    const cost = edge - mean;
    out.push({
      venue, by, band, label: by === "price" ? PRICE_BANDS[band] : HOURS[band], cells: cs.length, sides: cs.reduce((a, c) => a + c.sides, 0), questions,
      price, won, edge, mean, cost, fee, spread: cost - fee, early, late,
      qualifies: by === "price" && mean > 0 && edge > 0 && questions >= TRIGGER.minQuestions && (early ?? 0) > 0 && (late ?? 0) > 0,
    });
  }
  return out.sort((a, b) => a.venue.localeCompare(b.venue) || a.band - b.band);
}

/** Trigger (a): an eligible grid cell with a mean after fees above 0. */
export const eligiblePositive = (cells: readonly Cell[]) => cells.filter((c) => c.eligible && (c.mean ?? 0) > 0);

export function study(cells: readonly Cell[]) {
  const price = groupsOf(cells, "price"), hours = groupsOf(cells, "hours");
  const cellsA = eligiblePositive(cells);
  const bandsB = price.filter((g) => g.qualifies);
  return { registerId: WHY_ID, price, hours, trigger: { cells: cellsA, bands: bandsB, fires: cellsA.length + bandsB.length > 0 } };
}

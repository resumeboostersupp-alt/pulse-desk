// tabs35: a row of the shared change-and-range table (Futures and Currencies "in context") whose later figures are not
// given for one reason drew a dash in each of four to six cells and put the reason under the market's name. The live
// check counted fx/context 13.6% and futures/context 10.1% empty cells, most of them these. Such a row now has one cell
// that spans the figures it lacks and says why, once; a row with every figure is drawn as before.
import { emptyRowNote, type Changes } from "../tab-extras.ts";
import type { SourceCheck } from "../tab-extras.ts";

/**
 * The first figure a row lacks: "price" (no close at all), "d1" (no change at all) or "w1" (only the day change).
 * `span` counts the cells the reason takes; `place` is true when the row still has its 52-week place, which is then
 * drawn in its own cell after the span.
 */
export type RowGap = { from: "price" | "d1" | "w1"; span: number; place: boolean; why: string };

/** Columns from each starting point to the 52-week place, inclusive (Last close, 1 day, 1 week, 1 month, 1 year, Place). */
const SPAN = { price: 6, d1: 5, w1: 4 } as const;

function gap(from: RowGap["from"], place52: number | null, why: string): RowGap {
  const place = place52 != null;
  return { from, span: SPAN[from] - (place ? 1 : 0), place, why };
}

export function rowGap(c: Pick<Changes, "price" | "closes" | "d1" | "w1" | "m1" | "y1" | "place52" | "barOff" | "d1From">, source?: Pick<SourceCheck, "feed" | "at" | "none"> | null): RowGap | null {
  if (c.barOff && c.d1 == null && c.w1 == null && c.m1 == null && c.y1 == null) {
    return gap("d1", c.place52, "the newest daily bar is over 2% from the live price, so no change is worked out from the bars");
  }
  const note = emptyRowNote(c, source);
  if (note && c.price == null) return gap("price", c.place52, note);
  if (note) return gap("d1", c.place52, note);
  if (c.d1From === "board" && c.w1 == null && c.m1 == null && c.y1 == null && c.place52 == null) {
    return gap("w1", null, "daily history jumps at its last step: no week, month, year or 52-week figure; the day change is the price list's");
  }
  return null;
}

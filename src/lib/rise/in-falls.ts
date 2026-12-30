// rise5: what one stock did in each past market fall of 10% or more, against SPY, and how long both took to come back.
// The falls are crashes.ts's own, by SPY's closes. Prices only, on today's share basis, dividends left out on both sides.
// The past, described: nothing here is a chance, a rating or a reason to buy. Pure.
import type { Bars } from "./bars.ts";
import { sessionNumber, windowDoubt } from "./bars.ts";
import { fallsOf } from "./crashes.ts";
import type { InFall } from "./in-falls-words.ts";

export type Closes = Pick<Bars, "d" | "c" | "doubts">;
/** A close at most this many sessions old stands for a day without one. */
const NEAR = 3;
/** So many sessions missing in a row may mean another company under the same ticker: nothing before it is shown. */
export const LONG_GAP = 60;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function at(x: Closes, day: string): number {
  let lo = 0, hi = x.d.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (x.d[m] <= day) lo = m + 1; else hi = m; }
  return lo > 0 && sessionNumber(day) - sessionNumber(x.d[lo - 1]) <= NEAR ? lo - 1 : -1;
}
/** The first day whose prices are this company's own, as far as the stored days can tell. */
export function ownFrom(x: Closes, first: string | null): string {
  let from = first ?? "";
  for (const z of x.doubts) if (z.kind === "hole" && (z.sessions ?? 0) >= LONG_GAP && z.day > from) from = z.day;
  return from;
}

/** Newest fall first. `first`: the day today's company began under this ticker, where known. */
export function inFalls(stock: Closes, spy: Closes, first: string | null = null): InFall[] {
  const from = ownFrom(stock, first);
  return fallsOf(spy.c).map((f): InFall => {
    const high = spy.d[f.high], low = spy.d[f.low], end = f.back == null ? null : spy.d[f.back];
    const row: InFall = { high, low, open: end == null, spy: f.depth, spyBack: end, spyDays: end == null ? null : daysBetween(low, end), why: null, stock: null, back: null, days: null, held: false, backWhy: null };
    const a = high < from ? -1 : at(stock, high), z = at(stock, low);
    if (a < 0 || z < 0 || stock.d[a] < from) return { ...row, why: stock.d.length && high >= from && stock.d[0] <= high ? "price in doubt" : "not trading yet" };
    if (windowDoubt(stock, stock.d[a], low)) return { ...row, why: "price in doubt" };
    row.stock = stock.c[z] / stock.c[a] - 1;
    if (stock.c[z] >= stock.c[a]) return { ...row, held: true };
    for (let t = z + 1; t < stock.d.length; t++) if (stock.c[t] >= stock.c[a]) {
      if (windowDoubt(stock, low, stock.d[t])) return { ...row, backWhy: "price in doubt" };
      return { ...row, back: stock.d[t], days: daysBetween(low, stock.d[t]) };
    }
    return windowDoubt(stock, low, stock.d[stock.d.length - 1]) ? { ...row, backWhy: "price in doubt" } : row;
  }).reverse();
}

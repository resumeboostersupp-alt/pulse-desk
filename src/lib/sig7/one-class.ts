// sig7 (owner yes 2026-12-24, decision A; register 2026-12-24-sig7-one-class-per-company): Best buys and Opportunities
// hold one share class per company. Two classes of one company (BH-A and BH, GOOG and GOOGL) are one bet, so a list,
// a top 10 and a placebo pool that hold both count it twice. The company is the SEC's CIK for the ticker, from the
// stored SEC ticker list (kv 'sec-tickers', no new request); a ticker the list does not hold is a company of its own.
// Of a company's BUYs the most liquid class stays: a tradable one ($1M a day or more, the "liquid" reading) before
// one that is not, then the larger dollar volume, then the symbol. Pure; the store read is in one-class.server.ts.

export type ClassInput = { symbol: string; liquidity: string | null; dollarVol: number | null };
/** [dropped symbol, the class kept in its place]. */
export type ClassDrop = [dropped: string, kept: string];

/** The SEC list's spelling of a site symbol (BRK.B and BRK-B -> BRK-B). */
export const secKey = (symbol: string): string => String(symbol ?? "").trim().toUpperCase().replace(/\./g, "-");

/** True when `a` is the more liquid class of the two (the order fixed in the register entry). */
export function moreLiquid(a: ClassInput, b: ClassInput): boolean {
  const ta = a.liquidity === "liquid" ? 1 : 0;
  const tb = b.liquidity === "liquid" ? 1 : 0;
  if (ta !== tb) return ta > tb;
  const da = a.dollarVol != null && Number.isFinite(a.dollarVol) ? a.dollarVol : -1;
  const db = b.dollarVol != null && Number.isFinite(b.dollarVol) ? b.dollarVol : -1;
  if (da !== db) return da > db;
  return a.symbol < b.symbol;
}

/**
 * One class per company, in the list's own order: each company keeps its most liquid BUY. `cikOf` maps a secKey to
 * the company's CIK; a symbol with none stands alone. Every kept row is the same object it was.
 */
export function oneClassPerCompany<T extends ClassInput>(list: readonly T[], cikOf: ReadonlyMap<string, string>): { kept: T[]; dropped: ClassDrop[] } {
  const best = new Map<string, T>();
  for (const x of list) {
    const cik = cikOf.get(secKey(x.symbol));
    if (!cik) continue;
    const had = best.get(cik);
    if (!had || moreLiquid(x, had)) best.set(cik, x);
  }
  const kept: T[] = [];
  const dropped: ClassDrop[] = [];
  for (const x of list) {
    const cik = cikOf.get(secKey(x.symbol));
    const keep = cik ? best.get(cik)! : x;
    if (keep === x) kept.push(x);
    else dropped.push([x.symbol, keep.symbol]);
  }
  return { kept, dropped };
}

/** The page's sentence, or null when no class was left out. */
export function oneClassLine(dropped: readonly ClassDrop[]): string | null {
  if (!dropped.length) return null;
  const shown = dropped.slice(0, 5).map(([d, k]) => `${d} (kept ${k})`).join(", ");
  const more = dropped.length > 5 ? ` and ${dropped.length - 5} more` : "";
  return `One share class per company: ${dropped.length} other class${dropped.length === 1 ? " is" : "es are"} left out, the more liquid one kept: ${shown}${more}.`;
}

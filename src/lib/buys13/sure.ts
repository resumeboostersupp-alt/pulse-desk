// buys13 item 4: how sure a shown past figure is, in plain words, from the error its own study stored (t: the figure over
// its standard error). It words a stored number and never changes a verdict. Small: pages load it.
export function sureWords(t: number | null | undefined): string {
  if (t == null || !Number.isFinite(t)) return "we have not worked out how sure this is";
  const x = `t ${(Math.abs(t) < 0.05 ? "0.0" : t.toFixed(1)).replace("-", "−")}`;
  return Math.abs(t) < 2 ? `too small to tell from chance, ${x}` : `more than chance alone usually gives, ${x}`;
}
/** Two halves of history, each with its own t: the weaker one decides the words. */
export const sureHalves = (a: number | null | undefined, b: number | null | undefined): string => sureWords(a == null || b == null ? null : Math.abs(a) < Math.abs(b) ? a : b).replace(/, t /, ", weaker half t ");

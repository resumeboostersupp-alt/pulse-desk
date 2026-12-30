// algo22: the bets pages' line on the cheap "yes" test. Pure, with no import, because the page loads it.
/** What the bets pages hold of the kept answer; `figures` only while the test still fills in. */
export type CheapTally = { since: string; settled: number; needed: number; figures?: { said: number; asked: number; came: number; result: number; t: number } | null; kept?: { word: string; mean: number; t: number; priced: number; asked: number; cameTrue: number; bets: number } | null };
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const cents = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}¢ a share`;
/** The page's one line. Past the count it holds no running figure and no word of its own: the kept answer, or that it is not read yet. */
export function cheapLine(c: CheapTally): string {
  if (c.kept) return `Read once, on the first ${c.kept.bets} to settle: ${c.kept.word === "USABLE" ? "it paid by the bar written down beforehand" : "not usable"}. Priced ${pct(c.kept.priced)}, cost ${pct(c.kept.asked)} to buy, came true ${pct(c.kept.cameTrue)}. Result ${cents(c.kept.mean)} before fees (${c.kept.t.toFixed(1)} standard errors; three were needed).`;
  if (c.settled >= c.needed) return `More than the ${c.needed} settled bets it needs are in. The first ${c.needed} are read once, and the answer will stand here.`;
  if (!c.settled) return `No scored bet has settled yet. The tally counts bets whose price was written down from ${c.since}. It decides nothing until ${c.needed} have settled.`;
  const f = c.figures;
  return `${c.settled} settled of the ${c.needed} needed.${f ? ` Priced ${pct(f.said)}, cost ${pct(f.asked)} to buy, came true ${pct(f.came)}. Result ${cents(f.result)} (${f.t.toFixed(1)} standard errors; three are needed, and bets on one question are not grouped, so the true uncertainty is wider).` : ""} Still filling in: this decides nothing yet.`;
}

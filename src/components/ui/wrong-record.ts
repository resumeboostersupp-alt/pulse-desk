// How often the favourite lost, from a results file's bands of "yes" prices. Pure, tested in wrong-record.test.ts.
//
// A band of "yes" priced 90 to 100 and a band priced 0 to 10 both hold favourites at 90 to 100: "yes" in the first,
// "no" in the second. Folding them together gives, for each level of favourite, how many bets there were, how often
// the price said the favourite would lose, and how often it did. Nothing here is a new test: it re-reads the
// registered results in the plainer terms of "how often was the market wrong".

export type YesBand = { from: number; to: number; n: number; said: number; came: number };
export type FavouriteRow = { from: number; to: number; n: number; saidLose: number; lost: number; se: number; z: number };

export function favouriteRows(bands: YesBand[]): FavouriteRow[] {
  const rows: FavouriteRow[] = [];
  for (const hi of bands) {
    if (hi.from < 0.5 - 1e-9) continue;
    // The mirror band: "yes" at 0 to 10 is "no" at 90 to 100.
    const lo = bands.find((b) => Math.abs(b.from - (1 - hi.to)) < 1e-9 && Math.abs(b.to - (1 - hi.from)) < 1e-9);
    const parts = [
      { n: hi.n, said: 1 - hi.said, came: 1 - hi.came },
      ...(lo ? [{ n: lo.n, said: lo.said, came: lo.came }] : []),
    ].filter((p) => p.n > 0);
    const n = parts.reduce((a, p) => a + p.n, 0);
    if (!n) continue;
    const saidLose = parts.reduce((a, p) => a + p.n * p.said, 0) / n;
    const lost = parts.reduce((a, p) => a + p.n * p.came, 0) / n;
    // The spread chance alone would give, if every price were right: each bet loses with the chance its price said.
    const se = Math.sqrt(parts.reduce((a, p) => a + p.n * p.said * (1 - p.said), 0)) / n;
    rows.push({ from: hi.from, to: hi.to, n, saidLose, lost, se, z: se > 0 ? (lost - saidLose) / se : 0 });
  }
  return rows.sort((a, b) => b.from - a.from);
}

/** All bets together: how many favourites lost, against how many the prices said would. */
export function favouriteTotals(rows: FavouriteRow[]): { n: number; lost: number; saidLose: number } {
  const n = rows.reduce((a, r) => a + r.n, 0);
  return {
    n,
    lost: n ? rows.reduce((a, r) => a + r.n * r.lost, 0) : 0,
    saidLose: n ? rows.reduce((a, r) => a + r.n * r.saidLose, 0) : 0,
  };
}

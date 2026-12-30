// sig24 (register 2026-12-30-sig24-reread-result): the strict BUY's history test run again on 2026-12-30 with the missing
// price days put back. Copied from the Actions artifact of run 52702169918 (24/buys1-results.json, strict.confirmation).
// The scored figures (buys1/results.ts) and the verdict stand; this only says how sure one of them is.
export const STRICT_REREAD = { registerId: "2026-12-30-sig24-reread-result", spy: { mean: -0.003548, t: -0.935972 }, any: { mean: 0.00508, t: 1.729931 } } as const;

/** Stands after any sentence that prints the strict BUY's lead over stocks as easy to trade. */
export const NOT_CLEAR = `That lead over stocks as easy to trade is not clear of chance: with missing price days put back it is ${STRICT_REREAD.any.mean > 0 ? "+" : "−"}${Math.abs(STRICT_REREAD.any.mean * 100).toFixed(2)}% (t ${STRICT_REREAD.any.t.toFixed(1)}, and 2 is needed)`;

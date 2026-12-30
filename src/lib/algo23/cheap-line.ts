// algo23: the line beside any lean to a cheap Yes. The test 2026-12-01-cheap-yes-forward was read once, on 2026-12-30.
// The figures are the ones the Tests list holds (test-ledger.ts); cheap-line.test.ts fails if the two ever differ.
// The line changes no call, rule or record. It says nothing for a No: that test never looked at buying No.
// Pure, with no import, because the pages load it.
export const cheapRead = {
  id: "2026-12-01-cheap-yes-forward", on: "2026-12-30", bets: 300, from: 0.02, to: 0.2,
  kalshi: { name: "Kalshi", asked: 12.3, came: 5.7 },
  polymarket: { name: "Polymarket", asked: 12.5, came: 7.3 },
} as const;

/** True for a Yes whose price is 2 to 20 in 100, both ends in. */
export const isCheapYes = (side: string | null | undefined, price: number | null | undefined): boolean =>
  side === "yes" && price != null && Number.isFinite(price) && price >= cheapRead.from - 1e-9 && price <= cheapRead.to + 1e-9;

/** The line, or null where it has nothing to say. `pair`: the Yes is one half of a two-sided trade, which the test did not cover. */
export function cheapYesLine(x: { venue: string; side: string | null | undefined; price: number | null | undefined; pair?: boolean }): string | null {
  const v = x.venue === "kalshi" ? cheapRead.kalshi : x.venue === "polymarket" ? cheapRead.polymarket : null;
  if (!v || !isCheapYes(x.side, x.price)) return null;
  return `Cheap Yes bets lost money in our test: ${cheapRead.bets} on ${v.name}, asked about ${Math.round(v.asked)}¢, came true ${Math.round(v.came)}% of the time.${x.pair ? " It tested Yes alone, not a pair like this one." : ""}`;
}

/** The test's own limits, in one line. */
export const cheapLimits = "Limits: a few days in early December, bets on one question counted separately, no fee taken off. Buying No was not tested there.";

/** What a shown verdict's call pays for its side, and whether the call is half of a pair. Null for NO BET. */
export function calledPrice(v: { call: string; kind: string | null; edges?: ReadonlyArray<{ kind: string; side: string; price: number; other?: unknown }> } | null | undefined): { side: "yes" | "no"; price: number; pair: boolean } | null {
  if (!v || v.call === "NO BET" || !v.kind) return null;
  const side = v.call === "BUY YES" ? "yes" : "no";
  const e = v.edges?.find((x) => x.kind === v.kind && x.side === side);
  return e ? { side, price: e.price, pair: e.other != null } : null;
}

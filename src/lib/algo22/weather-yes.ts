// algo22: the Weather card on the day one of its two forecast tests passes. The server puts the passed version's centre and
// chances beside the board's own (weather-yes.server.ts, off until switched on); the page shows them in place of ours.
// The board's own `ours` is never changed, because the ledger writes it and every open Weather test is measured against it.
// Nothing here says to buy: the after-fee test is a test of its own, and its entry opens nothing by itself. Pure.

/** The tests that may change the card, in the order they are read. */
export const CARD_TESTS = [
  { id: "2026-12-26-bp5-weather-nbm-centre-forward", name: "the National Weather Service's blended forecast for the station" },
  { id: "2026-12-28-algo6-weather-joint-forward", name: "our three models adjusted together for rain, wind and how far they disagree" },
] as const;
/** What the switch takes for a test's card (its judge, where it has a switch, is a different one). */
export const cardSwitch = (id: string) => `card:${id}`;
export const CARD_SWITCHES: readonly string[] = CARD_TESTS.map((t) => cardSwitch(t.id));

export type PassedDay = { registerId: string; name: string; /** contracts the passing look read */ rows: number; centre: number; chances: Record<string, number> };
type Row = { ticker: string; ours: number | null };
type Day<R extends Row> = { center: number | null; rows: R[]; passed?: PassedDay };

/** A board as the page draws it: on a day that carries a passed version, its centre and chances stand where ours stood. */
export function asShown<R extends Row, D extends Day<R>, C extends { days: D[] }>(cities: C[]): C[] {
  if (!cities.some((c) => c.days.some((d) => d.passed))) return cities;
  return cities.map((c) => ({ ...c, days: c.days.map((d) => (d.passed ? { ...d, center: d.passed.centre, rows: d.rows.map((r) => ({ ...r, ours: d.passed!.chances[r.ticker] ?? null })) } : d)) }));
}
/** The words under a changed pick: what it is, what it passed, and what that does not show. */
export function passedWords(p: PassedDay): { by: string; how: string; note: string } {
  return {
    by: `by ${p.name}`,
    how: `Our figure for this day is ${p.name}.`,
    note: `Our pick changed after a passed test: on ${p.rows.toLocaleString("en-US")} settled contracts this forecast was closer than the one we showed before. It was measured against our own earlier forecast, not against the price, so it is no reason to bet.`,
  };
}

// card7: made-up basketball bets for the tests and the reading test. No game, price or chance here is real.
import type { CardIn } from "../kpm157/card.ts";
export const N0 = Date.parse("2030-01-10T21:00:00Z");
const at = (m: number, now = N0) => new Date(now + m * 60_000).toISOString();
/** A made-up game three hours away: we say 62 in 100, the price is 50 cents. */
export const madeNba = (over: Partial<CardIn> = {}, now = N0): CardIn => ({
  kind: "nba-spread", venue: "kalshi", id: "MADE-UP-N1", eventKey: "NBA|made-up-1", eventDay: "2030-01-10", event: "Foxes at Bears",
  what: { yes: "Will the Bears beat the Foxes by 4 points or more?", no: "Will the Bears beat the Foxes by 4 points or more?" }, pick: { yes: "YES", no: "NO" },
  chance: 0.64, low: 0.56, high: 0.72, chanceAt: at(0, now), bid: 0.48, ask: 0.5, bidSize: 900, askSize: 900, feeRate: null, priceAt: at(-5, now),
  startsAt: at(180, now), endsAt: at(360, now), ...over,
});

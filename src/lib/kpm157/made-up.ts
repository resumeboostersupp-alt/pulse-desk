// kpm159: made-up questions for the tests and the reading test. No game, price or chance here is real.
import type { CardIn } from "./card.ts";
export const T0 = Date.parse("2030-01-10T23:00:00Z");
const at = (m: number, now = T0) => new Date(now + m * 60_000).toISOString();
/** A made-up hockey game an hour away: our range 58% to 74%, the price 50 cents. */
export const madeUp = (over: Partial<CardIn> = {}, now = T0): CardIn => ({
  kind: "nhl-spread-before", venue: "kalshi", id: "MADE-UP-1", eventKey: "NHL|made-up-1", eventDay: "2030-01-10", event: "Foxes at Bears",
  what: { yes: "Will the Bears win by 2 goals or more?", no: "Will the Bears win by 2 goals or more?" }, pick: { yes: "YES", no: "NO" },
  chance: 0.66, low: 0.58, high: 0.74, chanceAt: at(-10, now), bid: 0.48, ask: 0.5, bidSize: 900, askSize: 900, feeRate: null, priceAt: at(-5, now),
  startsAt: at(60, now), endsAt: at(230, now), ...over,
});
export const madeUpLive = (over: Partial<CardIn> = {}, now = T0): CardIn => madeUp({
  kind: "nhl-winner-live", what: { yes: "Will the Bears win?", no: "Will the Bears win?" }, chance: 0.63, low: 0.58, high: 0.68, chanceAt: at(-4, now),
  startsAt: at(-70, now), endsAt: at(100, now), score: "Bears 2, Foxes 1", scoreAt: at(-4, now), priceAt: at(-3, now), ...over,
}, now);

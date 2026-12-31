// card2: made-up questions with bookmakers' odds for the tests, the pictures and the reading test. No team, price or chance here is real.
import type { CardIn } from "../kpm157/card.ts";
import { LINE, type League } from "./ids.ts";
export const L0 = Date.parse("2030-01-10T23:10:00Z");
const at = (m: number, now = L0) => new Date(now + m * 60_000).toISOString();
/** A game 45 minutes away: the bookmakers give the Bears 62 in 100, the price is 45 cents. */
export const madeLine = (over: Partial<CardIn> = {}, league: League = "NBA", now = L0): CardIn => {
  const chance = over.chance ?? 0.62;
  return {
    kind: "line-winner", venue: "kalshi", id: "MADE-UP-L1", eventKey: "GAME|NBA|2030-01-10|BEA|FOX", eventDay: "2030-01-10", event: "Foxes at Bears",
    what: { yes: "Will the Bears beat the Foxes?", no: "Will the Bears beat the Foxes?" }, pick: { yes: "YES", no: "NO" },
    chance, low: chance - LINE.half, high: chance + LINE.half, chanceAt: at(-2, now), bid: 0.43, ask: 0.45, bidSize: 900, askSize: 900, feeRate: null, priceAt: at(-4, now),
    startsAt: at(45, now), endsAt: at(225, now), line: { books: 7, said: at(-2, now), league }, ...over,
  };
};

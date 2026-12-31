// card13: made-up weather bets for the tests and the reading test. No place, forecast, price or chance here is real.
import type { CardIn } from "../kpm157/card.ts";
export const W0 = Date.parse("2030-01-10T01:35:00Z");
const at = (m: number, now = W0) => new Date(now + m * 60_000).toISOString();
/** The evening before in a made-up city: the price is 10 cents, our own sum says 33 in 100. */
export const madeWx = (over: Partial<CardIn> = {}, now = W0): CardIn => ({
  kind: "wx-high", venue: "kalshi", id: "MADE-UP-W1", eventKey: "WX|KXYZ|2030-01-10", eventDay: "2030-01-10", event: "the high in Lakeside",
  what: { yes: "Will the day's high at Lakeside Airport on Thursday, January 10 be 44 to 45 degrees?", no: "Will the day's high at Lakeside Airport on Thursday, January 10 be 44 to 45 degrees?" }, pick: { yes: "YES", no: "NO" },
  chance: 0.33, low: 0.26, high: 0.4, chanceAt: at(0, now), bid: 0.08, ask: 0.1, bidSize: 900, askSize: 900, feeRate: null, priceAt: at(-5, now),
  startsAt: "2030-01-10T05:00:00.000Z", endsAt: "2030-01-11T06:00:00.000Z",
  weather: { city: "Lakeside", place: "Lakeside Airport", day: "2030-01-10", lo: 44, hi: 45, nws: 42, nwsAt: at(-20, now), forecastAt: at(-30, now) }, ...over,
});

// card1: made-up coin questions for the tests, the pictures and the reading test. No price or chance here is real.
import type { Past } from "../kpm158/chance.ts";
import type { CoinRead } from "../kpm158/question.ts";
import type { CoinAsk } from "./coins.ts";
const MIN = 60_000, HOUR = 60 * MIN;
/** 2027-01-10, 8 p.m. in New York; the bets below settle at 5 p.m. the next day, 21 hours on. */
export const C0 = Date.parse("2027-01-11T01:00:00Z"), END = Date.parse("2027-01-11T22:00:00Z");
/** Thirty made-up days that swing about 0.4% an hour, ending at `last` some minutes ago. */
export const madePast = (last: number, now = C0, minutesOld = 3): Past => ({ at: now - minutesOld * MIN, hourly: Array.from({ length: 721 }, (_, k) => Math.log(k ? last * (1 + 0.004 * Math.sin(k * 1.7) + 0.002 * Math.cos(k * 0.61)) : last)) });
export const madeRead = (over: Partial<CoinRead> = {}): CoinRead => ({ coin: "BTC", lo: 49_999.99, hi: null, end: END, source: "cf", ...over });
/** Bitcoin at 50,600, asked whether it ends at 50,000 or more, for 50 cents. */
export const madeCoin = (over: Partial<CoinAsk> = {}, now = C0): CoinAsk => ({
  venue: "kalshi", id: "MADE-UP-C1", read: madeRead(), past: madePast(50_600, now), bid: 0.48, ask: 0.5, bidSize: 900, askSize: 900, feeRate: null, seenAt: new Date(now - 2 * MIN).toISOString(), ...over,
});
export const hoursOn = (h: number, now = C0) => now + h * HOUR;

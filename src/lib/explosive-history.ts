// The direction readings of the Explosive tab's assets list from a plain series of daily closes (owner 2026-12-07:
// "still too many can't tells, make sure all data is accurate"). Until now the 3-month trend, the year's momentum, the
// over-stretched move and (coins) volume were read only for the coins and futures on the breakout collector's frozen
// list; every other row showed them "not read". Here the same lines (src/lib/explosive-v3.ts ret, mom12_1, dailySd,
// rvolAt, imported, never copied) are read from the closes a loader already holds: the Futures and Currencies tabs'
// two years of Yahoo closes, and the Crypto tab's Coinbase daily candles (feed:coin-daily, 300 days). A series too
// short for a reading says how short. Pure: no network, no clock.
import { dailySd, mom12_1, ret, rvolAt } from "./explosive-v3.ts";
import { DIR_RULE } from "./explosive-direction.ts";

/** Bars a reading needs: the registered eligibility (272), the year's momentum (253) and the 250-day swing (251). */
export const NEEDS = Object.freeze({ all: DIR_RULE.minBars, trend: 64, year: 253, swing: 251, volume: 105, usualVolume: 30 });

export type HistReadings = {
  /** Daily bars the readings rest on. */
  bars: number;
  r63: number | null;
  mom12: number | null;
  /** sd of the last 250 daily log returns (explosive-v3 dailySd). */
  sd250: number | null;
  /** Coins: explosive-v3 rvolAt (null without volume or with too few bars). */
  rvol: boolean | null;
  /** Coins: mean volume of the last 30 full days (in coins), the "usual" a rolling 24 hours is set against (the
   *  registered event: volume(t) against the mean over t-30..t-1); null with fewer than 30 full days. */
  usualVol30: number | null;
  /** The source, for the page's as-of line. */
  source: "yahoo" | "coinbase";
  /** The newest bar's UTC day. */
  lastDay: string | null;
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const nn = (x: number) => (fin(x) ? x : null);

/** The readings at the last of `closes` (oldest first); `volume` aligned with it, or null. */
export function histReadings(closes: readonly number[], volume: readonly number[] | null, source: HistReadings["source"], lastDay: string | null): HistReadings {
  const c = closes.filter((x) => fin(x) && x > 0);
  const n = c.length;
  const i = n - 1;
  const v = volume && volume.length === closes.length && c.length === closes.length ? volume : null;
  let usual: number | null = null;
  if (v && n >= NEEDS.usualVolume) {
    const prior = v.slice(n - NEEDS.usualVolume, n);
    if (prior.every((x) => fin(x) && x >= 0)) usual = prior.reduce((s, x) => s + x, 0) / prior.length;
  }
  return {
    bars: n,
    r63: n >= NEEDS.trend ? nn(ret(c, i, 63)) : null,
    mom12: n >= NEEDS.year ? nn(mom12_1(c, i)) : null,
    sd250: n >= NEEDS.swing ? nn(dailySd(c, i)) : null,
    rvol: v && n >= NEEDS.volume ? rvolAt({ c, h: null, l: null, o: null, v }, i) : null,
    usualVol30: usual,
    source,
    lastDay,
  };
}

/** "too new: 41 days of history, needs 272" (coins count days; futures and currencies sessions). */
export function tooNewWords(bars: number, coin: boolean): string {
  return `too new: ${bars} ${coin ? (bars === 1 ? "day" : "days") : bars === 1 ? "session" : "sessions"} of history, needs ${NEEDS.all}`;
}

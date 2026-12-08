// Daily history for the Explosive tab's coins that the breakout collector does not read (owner 2026-12-07: "still too
// many can't tells"; the coins added to the list that day showed "4 not read"). Reads each coin's Coinbase daily candles
// through the Crypto tab's own kv-kept feed (crypto-drivers.server.ts loadCoinDaily: feed:coin-daily:<COIN>, 300 days,
// refreshed at most every 6 hours, a host that refuses is paused, never switched), so a page view adds no new host and
// at most one request per coin per 6 hours. Returns the readings (explosive-history.ts), never the candles.
import { histReadings, type HistReadings } from "./explosive-history.ts";

export const MAX_COINS = 40;
const DAY_MS = 86_400_000;

export type CoinHist = HistReadings & { coin: string; readAt: string | null; firstDay: string | null; note: string | null };

/** Day candles to calendar-day series (a day with no trade keeps the last close and counts zero volume). Pure. */
export function calendarSeries(candles: ReadonlyArray<{ day: number; close: number; volume: number }>): { closes: number[]; volume: number[]; first: number | null; last: number | null } {
  const xs = [...candles].filter((c) => Number.isFinite(c.day) && c.close > 0).sort((a, b) => a.day - b.day);
  if (!xs.length) return { closes: [], volume: [], first: null, last: null };
  const closes: number[] = [];
  const volume: number[] = [];
  let k = 0;
  for (let d = xs[0].day; d <= xs[xs.length - 1].day; d++) {
    if (xs[k]?.day === d) {
      closes.push(xs[k].close);
      volume.push(Number.isFinite(xs[k].volume) && xs[k].volume >= 0 ? xs[k].volume : 0);
      k++;
    } else {
      closes.push(closes[closes.length - 1]);
      volume.push(0);
    }
  }
  return { closes, volume, first: xs[0].day, last: xs[xs.length - 1].day };
}

const iso = (day: number | null) => (day == null ? null : new Date(day * DAY_MS).toISOString().slice(0, 10));

/** One coin's readings from its candles. Pure. */
export function coinHistOf(coin: string, candles: ReadonlyArray<{ day: number; close: number; volume: number }> | null, readAt: string | null, note: string | null): CoinHist {
  const s = calendarSeries(candles ?? []);
  return { ...histReadings(s.closes, s.volume, "coinbase", iso(s.last)), coin, readAt, firstDay: iso(s.first), note };
}

export async function loadCoinHistories(coins: readonly string[]): Promise<CoinHist[]> {
  const { loadCoinDaily } = await import("./crypto-drivers.server.ts");
  const list = [...new Set(coins.map((c) => c.toUpperCase()).filter((c) => /^[A-Z0-9]{1,12}$/.test(c)))].slice(0, MAX_COINS);
  const out: CoinHist[] = [];
  let next = 0;
  const work = async () => {
    while (next < list.length) {
      const coin = list[next++];
      try {
        const v = await loadCoinDaily(coin);
        out.push(coinHistOf(coin, v.data, v.readAt, v.note));
      } catch {
        out.push(coinHistOf(coin, null, null, "the daily history could not be read just now"));
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out;
}

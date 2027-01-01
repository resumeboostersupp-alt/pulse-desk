// proof1 (register 2027-01-01-proof1-what-happened-to-our-picks): from lists written day by day to picks. One stock on one list is one
// pick for each unbroken stay: the stay ends when GAP written lists in a row are without it, and back after that is a new pick. A day
// without a written list says nothing either way. Pure; no price after a pick is known here.
import type { List, Named } from "./lists.ts";

/** Written lists in a row without a stock that end its stay. */
export const GAP: Readonly<Record<List["every"], number>> = { session: 5, week: 1, month: 1 };
export type Written = { day: string; /** when the list was written, ISO */ at: string; names: readonly Named[] };
export type Pick = {
  list: string; symbol: string;
  /** The first session of the stay, when that list was written, and the price kept with it. */
  day: string; at: string; price: number | null;
  /** The last session of the stay that named it. */ last: string; /** Sessions of the stay that named it. */ named: number;
  /** On the first list kept: it may have stood there before. */ alreadyThere: boolean;
  /** Named by the newest list, or too few lists without it since to end the stay. */ open: boolean;
  /** Its place in the order of a stock's stays on this list, from 1. */ stay: number;
};

export function picksOf(list: Pick["list"], every: List["every"], written: readonly Written[]): Pick[] {
  const days = [...written].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)), gap = GAP[every];
  const live = new Map<string, { pick: Pick; at: number }>(), stays = new Map<string, number>(), out: Pick[] = [];
  days.forEach((w, i) => {
    if (i && w.day === days[i - 1].day) throw new Error(`${list}: two lists for ${w.day}`);
    const seen = new Set<string>();
    for (const [symbol, price] of w.names) {
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      const was = live.get(symbol);
      if (was && i - was.at <= gap) { was.pick.last = w.day; was.pick.named++; was.at = i; continue; }
      const stay = (stays.get(symbol) ?? 0) + 1, pick: Pick = { list, symbol, day: w.day, at: w.at, price, last: w.day, named: 1, alreadyThere: i === 0, open: true, stay };
      stays.set(symbol, stay); live.set(symbol, { pick, at: i }); out.push(pick);
    }
  });
  for (const p of out) { const l = live.get(p.symbol)!; p.open = l.pick === p && days.length - 1 - l.at < gap; }
  return out;
}

export type Spread = { least: number; middle: number; most: number };
export const spread = (xs: readonly number[]): Spread | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return { least: s[0], middle: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, most: s[s.length - 1] };
};

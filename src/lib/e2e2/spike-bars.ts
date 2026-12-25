// e2e2 (e2e1 next-round item 3): the bars the Volume spikes step measures, from Yahoo's daily chart answer.
// The step dropped a whole bar when any one of close, high, low or volume was null, then windowed by array index
// (volume.ts spikeAt: the 20 bars before). A dropped bar pulled a 21st session into the usual volume and made one
// "day" move a two-session move, which shrank or swelled the usual move that z is read against.
// Now:
// - a bar with a close and a volume is kept when only its high or low is missing (they are read for the spike day's
//   own close-in-range only, so a window bar takes its close for both; the spike day itself still needs both);
// - when a session is missing inside the 21 sessions the reading needs (20 before the day, and the one before those
//   for the first move), there is no reading for that stock (`why` says which session), never one counted across it.
// spikeAt itself, which the registered scoring reads, is unchanged. Pure.
import { previousSession } from "../nyse-calendar.ts";
import type { VolBar } from "../volume.ts";

type Quote = { close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; volume?: Array<number | null> };

const nyDay = (stampS: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(stampS * 1000));

export function spikeBarsOf(timestamps: readonly number[], q: Quote | undefined, day: string): { bars: VolBar[]; at: number; why: string | null } {
  const bars: VolBar[] = [];
  const days: string[] = [];
  let at = -1;
  timestamps.forEach((stamp, k) => {
    const c = q?.close?.[k];
    const v = q?.volume?.[k];
    if (c == null || v == null || !(c > 0) || !(v >= 0)) return;
    const h = q?.high?.[k];
    const l = q?.low?.[k];
    const d = nyDay(stamp);
    const isDay = d === day;
    if (isDay && (h == null || l == null)) return;
    bars.push({ c, h: h ?? c, l: l ?? c, v });
    days.push(d);
    if (isDay) at = bars.length - 1;
  });
  if (at < 0) return { bars, at, why: `no full bar for ${day}` };
  // The 21 sessions before the day must each be a stored bar, in order.
  let want = day;
  for (let k = 1; k <= 21; k++) {
    want = previousSession(want);
    if (days[at - k] !== want) return { bars, at: -1, why: `the session ${want} is missing inside the 20 before ${day}` };
  }
  return { bars, at, why: null };
}

// pipeline5 (tabs20's side finding, 2026-12-21): AAPL's phone page read "Marketstack real-time price $21,770.00 ...
// 226 days ago" beside a 1-minute bar near $270. Marketstack's real-time endpoint (/v2/stockprice) has answered stale
// trades before (seven months old on the probe of 2026-12-12; two hours behind the close on 12-14), and this answer was
// both stale and some eighty times the stock's price. A live price line is shown only when it is a live price: this
// screen drops Marketstack's real-time answer when its trade is too old to be called live, has no trade time, or is
// far from the bar (or, with no bar, the page's own price) read beside it. A dropped answer is never shown, never
// replaces another figure, and the reason is kept on the payload. Pure.
//
// The constants, and why:
//   maxAgeMs  4 days: a Friday trade read on Monday night (a three-day weekend plus a holiday stays inside it); any
//             older trade is not a "real-time" price, whatever the figure.
//   band      25%: no US stock's real-time trade sits a quarter away from a bar read in the same minute except on a
//             halt-and-gap day, and the line is then dropped rather than shown as a second, conflicting price; a stock
//             moving that far is still shown by the bar and the page's own price.
export const LIVE_SCREEN = { maxAgeMs: 4 * 86_400_000, band: 0.25 } as const;

export type RealtimeAnswer = { price: number; at: string | null; behind?: boolean };
export type ScreenWhy = "no trade time" | "stale trade" | "far from the bar";
export type Screened = { keep: RealtimeAnswer | null; why: ScreenWhy | null; text: string | null };

const days = (ms: number) => Math.round(ms / 86_400_000);
const money = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Screens Marketstack's real-time answer. `ref`: the price read beside it (the intraday bar's close, else the page's
 * own price), or null when nothing is. `now`: the time of the read. Pure.
 */
export function screenRealtime(rt: RealtimeAnswer | null | undefined, ref: number | null | undefined, now: number): Screened {
  if (!rt || !(rt.price > 0) || !Number.isFinite(rt.price)) return { keep: null, why: null, text: null };
  const t = rt.at ? Date.parse(rt.at) : NaN;
  if (!Number.isFinite(t)) return { keep: null, why: "no trade time", text: `Marketstack's real-time price ${money(rt.price)} left out: it carries no trade time.` };
  const age = now - t;
  if (age > LIVE_SCREEN.maxAgeMs) return { keep: null, why: "stale trade", text: `Marketstack's real-time price ${money(rt.price)} left out: its trade is ${days(age)} days old.` };
  if (ref != null && Number.isFinite(ref) && ref > 0) {
    const gap = rt.price / ref - 1;
    if (Math.abs(gap) > LIVE_SCREEN.band) return { keep: null, why: "far from the bar", text: `Marketstack's real-time price ${money(rt.price)} left out: ${Math.round(Math.abs(gap) * 100)}% from the price read beside it (${money(ref)}).` };
  }
  return { keep: rt, why: null, text: null };
}

/**
 * A kept answer (kv "ms-live:<SYM>", ten minutes) screened again on read, so a copy kept before the screen, or one
 * whose trade has aged past the limit since, never shows its real-time price. Pure.
 */
export function screenKept<T extends { price: number | null; interval: string | null; shown: boolean; why: string | null; realtime?: RealtimeAnswer | null; realtimeLeftOut?: string | null }>(v: T, now: number): T {
  if (!v || !v.realtime) return v;
  const bar = v.interval ? v.price : null;
  const s = screenRealtime(v.realtime, bar, now);
  if (s.keep) return v;
  // Only the real-time price stood as the figure: nothing is left to show.
  if (!v.interval) return { ...v, shown: false, why: s.text, price: null, realtime: null, realtimeLeftOut: s.text };
  return { ...v, realtime: null, realtimeLeftOut: s.text };
}

// The day-change base for spot gold and silver (latency round 2026-12-07). Pyth's Metal.XAU/USD and Metal.XAG/USD
// send a price but no previous close, so the Live strip's spot gold tile showed no change. Pyth's spot metals trade
// Sunday 18:00 to Friday 17:00 New York time with a daily break from 17:00 to 18:00 (Pyth's own schedule for the feed,
// benchmarks.pyth.network/v1/price_feeds, read 2026-12-07). The base is the last price before that 17:00 ET break: the
// collector reads Pyth's latest price during the break, when it is frozen at the close, and keeps it in kv
// "pyth-metal-base". The tile's change is then "since the 5 PM ET close" (New York time, not 00:00 UTC).
//
// The keyless sources tried first answered 401 on 2026-12-07 (benchmarks.pyth.network /v1/updates/price and the
// TradingView history shim, hermes.pyth.network); the read uses the site's own Pyth Pro plan on the server instead,
// the same entitlement the tile streams from, and the key never leaves pyth.server.ts.
import { PYTH_METAL } from "./pyth-feeds.ts";
import { newYorkClock } from "./live-hub.ts";

export const METAL_BASE_KEY = "pyth-metal-base";
/** The Pyth symbol of each of the site's metal ids. */
export const METAL_SYMBOL: Readonly<Record<string, string>> = { "XAUUSD=X": "Metal.XAU/USD", "XAGUSD=X": "Metal.XAG/USD" };

export type MetalBase = { id: string; base: number; /** The close's own time (ms). */ at: number; /** New York day of the close. */ day: string };
export type MetalBases = Record<string, MetalBase>;

const NY_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const nyDayOf = (ms: number) => NY_DAY.format(new Date(ms));

/** Whether New York time is inside a weekday's 17:00-18:00 break (Friday's break opens the weekend). */
export function inMetalBreak(now: number): boolean {
  const { day, minute } = newYorkClock(now);
  return day >= 1 && day <= 5 && minute >= 17 * 60 && minute < 18 * 60;
}

/**
 * The closes from one latest-price read taken during the break: a tick counts only when its own time is on the same
 * New York day, at or before 17:00:05 and after 16:00 (so a feed that stopped early is not taken as the close).
 */
export function closesFromTicks(ticks: ReadonlyArray<{ feedId: number; price: number; asOf: number }>, now: number): MetalBase[] {
  if (!inMetalBreak(now)) return [];
  const day = nyDayOf(now);
  const out: MetalBase[] = [];
  for (const [id, feed] of Object.entries(PYTH_METAL)) {
    const t = ticks.find((x) => x.feedId === feed);
    if (!t || !(t.price > 0) || nyDayOf(t.asOf) !== day) continue;
    const { minute } = newYorkClock(t.asOf);
    const secondsInto = Math.floor((t.asOf % 60_000) / 1000);
    const atOrBeforeClose = minute < 17 * 60 || (minute === 17 * 60 && secondsInto <= 5);
    if (!atOrBeforeClose || minute < 16 * 60) continue;
    out.push({ id, base: t.price, at: t.asOf, day });
  }
  return out;
}

/** The kept bases with new closes laid over them (a newer close replaces an older one, never the other way). */
export function mergeBases(kept: MetalBases | null | undefined, closes: readonly MetalBase[]): MetalBases {
  const out: MetalBases = { ...(kept ?? {}) };
  for (const c of closes) if (!out[c.id] || out[c.id].at < c.at) out[c.id] = c;
  return out;
}

/** The base a page should use now: the newest close, if it is under four days old (a weekend plus a holiday). */
export function baseFor(bases: MetalBases | null | undefined, id: string, now: number): MetalBase | null {
  const b = bases?.[id];
  return b && b.base > 0 && now - b.at >= 0 && now - b.at < 4 * 86400_000 ? b : null;
}

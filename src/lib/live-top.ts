// Pure helpers for the Live tab's top blocks: the market clock line and the pulse and sector lists.
import { easternToUtc } from "./outside/release-calendar.ts";
import { closeMinuteOf, isHalfDay, newYorkNow, nextSession, nyseHolidays, OPEN_MINUTE } from "./nyse-calendar.ts";

export type MarketClock = {
  session: "pre" | "regular" | "after" | "overnight" | "closed";
  /** The next open or close and when (ms). */
  next: { what: "opens" | "closes"; at: number };
  halfDay: boolean;
  holiday: boolean;
  day: string;
};

export function marketClock(ms: number): MarketClock {
  const { day, minute } = newYorkNow(ms);
  const close = closeMinuteOf(day);
  const holiday = nyseHolidays(Number(day.slice(0, 4))).has(day);
  const halfDay = isHalfDay(day);
  const at = (d: string, m: number) => easternToUtc(d, Math.floor(m / 60), m % 60);
  let session: MarketClock["session"] = "closed";
  if (close != null) session = minute >= 4 * 60 && minute < OPEN_MINUTE ? "pre" : minute >= OPEN_MINUTE && minute < close ? "regular" : minute >= close && minute < 20 * 60 ? "after" : "overnight";
  let next: MarketClock["next"];
  if (close != null && minute < OPEN_MINUTE) next = { what: "opens", at: at(day, OPEN_MINUTE) };
  else if (close != null && minute < close) next = { what: "closes", at: at(day, close) };
  else next = { what: "opens", at: at(nextSession(day), OPEN_MINUTE) };
  return { session, next, halfDay, holiday, day };
}

/**
 * Whether the Live tab should open in its closed-market view (tabs1 stage A): a weekend, a holiday or the overnight
 * hours, when "Right now" can only say "closed" and "nothing in the last 15 minutes". Pre-market and after hours
 * still trade, so they keep the live view.
 */
export function marketShut(c: Pick<MarketClock, "session">): boolean {
  return c.session === "closed" || c.session === "overnight";
}

/** "3 h 12 min", "45 min", "2 d 4 h". */
export function countdown(ms: number): string {
  if (!(ms > 0)) return "now";
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** The pulse strip: what each tile shows and which feed carries it. Futures where Yahoo streams them, else the fund. */
export const PULSE: ReadonlyArray<{ id: string; label: string; kind: "fund" | "future" | "index" | "fx" | "coin" }> = [
  { id: "ES=F", label: "S&P 500 futures", kind: "future" },
  { id: "NQ=F", label: "Nasdaq 100 futures", kind: "future" },
  { id: "YM=F", label: "Dow futures", kind: "future" },
  { id: "SPY", label: "SPY", kind: "fund" },
  { id: "QQQ", label: "QQQ", kind: "fund" },
  { id: "DIA", label: "DIA", kind: "fund" },
  { id: "IWM", label: "Russell 2000 (IWM)", kind: "fund" },
  { id: "^VIX", label: "VIX", kind: "index" },
  { id: "^TNX", label: "10-year yield", kind: "index" },
  { id: "DX-Y.NYB", label: "Dollar index", kind: "index" },
  { id: "CL=F", label: "Oil (WTI)", kind: "future" },
  { id: "GC=F", label: "Gold", kind: "future" },
  // Spot gold from Pyth Pro, real time (the future above is delayed 10 minutes by the exchange); Gold-API's spot while
  // Pyth sends none (sources3, 2026-12-20), and the tile then says so.
  { id: "XAUUSD=X", label: "Gold, spot", kind: "fx" },
  { id: "BTC-USD", label: "Bitcoin", kind: "coin" },
  { id: "ETH-USD", label: "Ether", kind: "coin" },
];

export const SECTORS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "XLK", label: "Tech" },
  { id: "XLC", label: "Comms" },
  { id: "XLY", label: "Discretionary" },
  { id: "XLF", label: "Financials" },
  { id: "XLV", label: "Health" },
  { id: "XLI", label: "Industrials" },
  { id: "XLE", label: "Energy" },
  { id: "XLB", label: "Materials" },
  { id: "XLP", label: "Staples" },
  { id: "XLU", label: "Utilities" },
  { id: "XLRE", label: "Real estate" },
];

/** A yield's day change in basis points, from its level and its fractional change; null when either is missing. */
export function yieldChangeBp(level: number | null, change: number | null): number | null {
  if (level == null || change == null || !Number.isFinite(level) || !Number.isFinite(change) || change <= -1) return null;
  const base = level / (1 + change);
  return Math.round((level - base) * 1000) / 10;
}

/** A tiny sparkline path (0..w, 0..h) through the values seen; null with fewer than two. */
export function sparkPath(values: readonly number[], w = 60, h = 18): string | null {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return null;
  const lo = Math.min(...v), hi = Math.max(...v);
  const span = hi - lo || 1;
  return v.map((x, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * w).toFixed(1)},${(h - ((x - lo) / span) * h).toFixed(1)}`).join(" ");
}

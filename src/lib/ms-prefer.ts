// Which price a page shows for a stock when it holds both a Marketstack intraday bar and a stored end-of-day close
// (marketstack2 round 2, 2026-12-19; fresh1 handed over "prefer intraday/latest over end of day for every shown
// price"). Pure: pages and the server use the same rule.
//
// THE RULE. The intraday bar is shown, with the bar's own time, when it is newer than the stored close's session, not
// more than LIVE_STALE_DAYS old, and within SPLIT_AWAY of the stored close. Otherwise the stored close is shown,
// labelled "end of day", with the reason. A bar more than 40% away from the close is far more often a split the close
// has not caught up with (or a bad print) than a real move, so the close wins until the next session settles it.
// The bar is never called "live": it is a 1-minute (or 15-minute) bar from IEX, one US exchange, with its time.
import { LIVE_STALE_DAYS, closeBand } from "./marketstack.ts";

export type IntradayPrint = { price: number; at: string; interval: "1min" | "15min" | null };
export type EodPrint = { close: number; day: string; source: string };
export type Preferred = {
  price: number;
  /** The figure's own time: the bar's time, or the close's session day. */
  at: string;
  basis: "intraday" | "end of day";
  /** What to print beside the figure. */
  label: string;
  /** Why the close is shown although a bar was read, or null. */
  note: string | null;
};

/** How far a bar may be from the stored close (as a ratio either way) before the close is trusted instead. */
export const SPLIT_AWAY = 1.4;
/** A bar and another source's price are compared only when they are this close in time. */
export const COMPARE_WITHIN_MS = 20 * 60_000;

export const intradayLabel = (interval: IntradayPrint["interval"]): string => (interval === "15min" ? "Marketstack 15-minute bar (IEX)" : interval === "1min" ? "Marketstack 1-minute bar (IEX)" : "Marketstack real-time price");
const pct = (x: number) => `${(100 * x).toFixed(Math.abs(x) < 0.1 ? 1 : 0)}%`;

/** A bar before this time on the close's own day is older than that close (the summer close is 20:00 UTC, the winter 21:00). */
const closeOf = (day: string) => Date.parse(`${day}T19:55:00Z`);

export function preferIntraday(a: { intraday: IntradayPrint | null; eod: EodPrint | null; now: number }): Preferred | null {
  const eod = a.eod && Number.isFinite(a.eod.close) && a.eod.close > 0 && /^\d{4}-\d{2}-\d{2}/.test(a.eod.day) ? a.eod : null;
  const bar = a.intraday && Number.isFinite(a.intraday.price) && a.intraday.price > 0 && Number.isFinite(Date.parse(a.intraday.at)) ? a.intraday : null;
  const closeShown = (note: string | null): Preferred | null => (eod ? { price: eod.close, at: eod.day.slice(0, 10), basis: "end of day", label: `${eod.source}, end of day ${eod.day.slice(0, 10)}`, note } : null);
  if (!bar) return closeShown(null);
  const t = Date.parse(bar.at);
  if (a.now - t > LIVE_STALE_DAYS * 86_400_000) return closeShown(`the newest intraday bar is from ${bar.at.slice(0, 10)}, older than ${LIVE_STALE_DAYS} days`);
  if (eod) {
    if (t < closeOf(eod.day.slice(0, 10))) return closeShown("the stored close is newer than the newest intraday bar");
    const r = bar.price / eod.close;
    if (r > SPLIT_AWAY || r < 1 / SPLIT_AWAY) return closeShown(`the intraday bar ($${bar.price.toFixed(2)}) is ${pct(r - 1)} from the stored close: a split or a bad print, so the close is shown`);
  }
  return { price: bar.price, at: new Date(t).toISOString(), basis: "intraday", label: intradayLabel(bar.interval), note: null };
}

/**
 * The truth route for an intraday bar: another source's price at about the same time. Null when they cannot be
 * compared (no other price, or more than 20 minutes apart). Agree when inside the price check's own band (0.5% for a
 * price of $5 or more, 2% under $5).
 */
export function compareBar(bar: { price: number; at: string }, other: { price: number | null; at: number | string | null; source: string }): { agree: boolean; diff: number; text: string } | null {
  if (other.price == null || !(other.price > 0) || other.at == null || !(bar.price > 0)) return null;
  const ot = typeof other.at === "number" ? other.at : Date.parse(other.at);
  const bt = Date.parse(bar.at);
  if (!Number.isFinite(ot) || !Number.isFinite(bt) || Math.abs(ot - bt) > COMPARE_WITHIN_MS) return null;
  const diff = bar.price / other.price - 1;
  const agree = Math.abs(diff) <= closeBand(other.price);
  return { agree, diff, text: agree ? `agrees with ${other.source} (${diff >= 0 ? "+" : ""}${(100 * diff).toFixed(2)}%)` : `differs from ${other.source} ($${other.price.toFixed(2)}) by ${diff >= 0 ? "+" : ""}${(100 * diff).toFixed(2)}%` };
}

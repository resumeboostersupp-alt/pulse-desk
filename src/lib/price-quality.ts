// One check for every daily bar the site reads from Yahoo's chart answer, and one sanity check for a quote against
// the last daily close (owner 2026-12-05: "the most accurate and timely prices"). Pure: no server imports, so pages,
// server readers and tests share it.
//
// What counts as a bad print, and what is done with it:
// - a close that is missing, not a number, zero or below: dropped;
// - two rows with the same timestamp: the later row in the answer is kept (Yahoo repeats the running day's row);
// - rows out of time order: put back in order;
// - a close more than three times (or under a third) of BOTH neighbouring closes, with no split between them: dropped.
//   A real jump stays, because the next close stays near it; a one-day spike that comes straight back does not.
//   Yahoo's "close" is already split-adjusted, so a split only matters when the answer itself reports one there.
// - a high under the close or a low over it is bounded by the close; a high or low of zero or below is ignored.
//
// Nothing here reads a scored list, a model or a backtest script. Readers that must match a backtest script
// exactly (src/lib/ranges.ts, src/lib/stock-ranges-live.ts, exploder, breakout, price-target) and the scored
// collectors keep their own parsers, so their recorded results do not move (docs/feed-freshness.md).

import { SPIKE } from "./pipeline12/bar-spikes.ts";

/** o (open, inside the high-low range) and v (volume) are present when the source gave them; the chart draws candles and volume from them. */
export type CleanBar = { t: number; c: number; h?: number; l?: number; o?: number; v?: number };
/** Splits and dividends the source reported with the bars: time (ms), and the split ratio (new shares per old) or the cash amount. */
export type BarEvents = { splits: Array<{ t: number; ratio: number }>; dividends: Array<{ t: number; amount: number }> };
export type DroppedBar = { t: number; c: number | null; why: "not a price" | "repeated time" | "spike" };
export type Cleaned<T> = { bars: T[]; dropped: DroppedBar[]; reordered: boolean };

/**
 * How far from both neighbours a close must be, as a ratio, to be called a bad print. formulas2: 3, the one rule every
 * high, low, range and usual move on the site reads (formulas2/spikes.ts; pipeline12's census of 2026-12-22 found 1,688
 * unconfirmed one-session spikes over 3x in the Screener's own Yahoo store, which a 5x bar left in).
 */
export const SPIKE_RATIO = SPIKE;

const finitePos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/**
 * The bad-print filter. `splits` are the times (ms) of splits the source reported; a spike next to one is kept.
 * Returns the kept bars oldest first and what was dropped, with why.
 */
export function cleanBars<T extends { t: number; c: number }>(input: readonly T[], opts: { splits?: readonly number[]; ratio?: number } = {}): Cleaned<T> {
  const ratio = opts.ratio ?? SPIKE_RATIO;
  const dropped: DroppedBar[] = [];
  const valid: T[] = [];
  for (const bar of input) {
    if (!bar || !Number.isFinite(bar.t) || !finitePos(bar.c)) {
      dropped.push({ t: Number(bar?.t), c: bar && Number.isFinite(bar.c) ? bar.c : null, why: "not a price" });
      continue;
    }
    valid.push(bar);
  }
  let reordered = false;
  for (let i = 1; i < valid.length; i++) if (valid[i].t < valid[i - 1].t) { reordered = true; break; }
  // A stable sort keeps the answer's own order among equal times, so "the later row" below is the later one sent.
  const sorted = reordered ? valid.map((bar, i) => ({ bar, i })).sort((a, b) => a.bar.t - b.bar.t || a.i - b.i).map((x) => x.bar) : valid;
  const unique: T[] = [];
  for (const bar of sorted) {
    const prev = unique[unique.length - 1];
    if (prev && prev.t === bar.t) {
      dropped.push({ t: prev.t, c: prev.c, why: "repeated time" });
      unique[unique.length - 1] = bar;
    } else unique.push(bar);
  }
  const splits = opts.splits ?? [];
  const nearSplit = (from: number, to: number) => splits.some((s) => s >= from && s <= to);
  const kept: T[] = [];
  for (let i = 0; i < unique.length; i++) {
    const bar = unique[i];
    const before = kept[kept.length - 1];
    const after = unique[i + 1];
    if (before && after) {
      const a = bar.c / before.c;
      const b = bar.c / after.c;
      const high = a > ratio && b > ratio; // formulas2: over the ratio, as spikesOf counts
      const low = a < 1 / ratio && b < 1 / ratio;
      if ((high || low) && !nearSplit(before.t, after.t)) {
        dropped.push({ t: bar.t, c: bar.c, why: "spike" });
        continue;
      }
    }
    kept.push(bar);
  }
  return { bars: kept, dropped, reordered };
}

type YahooQuoteBlock = { open?: Array<number | null>; close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; volume?: Array<number | null> };
export type YahooChartRaw = {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number; regularMarketTime?: number; chartPreviousClose?: number; previousClose?: number; exchangeTimezoneName?: string; currency?: string; instrumentType?: string };
      timestamp?: number[];
      events?: { splits?: Record<string, { date?: number; numerator?: number; denominator?: number }>; dividends?: Record<string, { date?: number; amount?: number }> };
      indicators?: { quote?: YahooQuoteBlock[] };
    }>;
  };
};

export type YahooDaily = {
  bars: CleanBar[];
  dropped: DroppedBar[];
  /** Yahoo's latest trade price and its time (ms); null when the answer gave none. */
  price: number | null;
  time: number | null;
  previousClose: number | null;
  timezone: string | null;
  currency: string | null;
  events: BarEvents;
};

/** Yahoo's chart answer read through the bad-print filter. Null when the answer has no result at all. */
export function parseYahooDaily(raw: unknown): YahooDaily | null {
  const result = (raw as YahooChartRaw)?.chart?.result?.[0];
  if (!result) return null;
  const stamps = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0];
  const rows: CleanBar[] = [];
  for (let i = 0; i < stamps.length; i++) {
    const c = q?.close?.[i];
    const bar: CleanBar = { t: stamps[i] * 1000, c: typeof c === "number" ? c : NaN };
    const h = q?.high?.[i];
    const l = q?.low?.[i];
    if (finitePos(h) && finitePos(l) && finitePos(bar.c)) {
      bar.h = Math.max(h, bar.c);
      bar.l = Math.min(l, bar.c);
      const o = q?.open?.[i];
      if (finitePos(o)) bar.o = Math.min(bar.h, Math.max(bar.l, o));
    }
    const v = q?.volume?.[i];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) bar.v = v;
    rows.push(bar);
  }
  const splits = Object.values(result.events?.splits ?? {}).map((s) => Number(s?.date) * 1000).filter(Number.isFinite);
  const events: BarEvents = {
    splits: Object.values(result.events?.splits ?? {})
      .map((s) => ({ t: Number(s?.date) * 1000, ratio: finitePos(s?.numerator) && finitePos(s?.denominator) ? s.numerator / s.denominator : NaN }))
      .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.ratio))
      .sort((a, b) => a.t - b.t),
    dividends: Object.values(result.events?.dividends ?? {})
      .map((d) => ({ t: Number(d?.date) * 1000, amount: Number(d?.amount) }))
      .filter((d) => Number.isFinite(d.t) && finitePos(d.amount))
      .sort((a, b) => a.t - b.t),
  };
  const { bars, dropped } = cleanBars(rows, { splits });
  const meta = result.meta ?? {};
  const time = finitePos(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : null;
  const prev = finitePos(meta.chartPreviousClose) ? meta.chartPreviousClose : finitePos(meta.previousClose) ? meta.previousClose : null;
  return {
    bars,
    dropped,
    price: finitePos(meta.regularMarketPrice) ? meta.regularMarketPrice : null,
    time,
    previousClose: prev,
    timezone: typeof meta.exchangeTimezoneName === "string" ? meta.exchangeTimezoneName : null,
    currency: typeof meta.currency === "string" ? meta.currency : null,
    events,
  };
}

export type QuoteCheck = { ok: true } | { ok: false; why: string };

/**
 * A live quote against the last daily close (or the previous close the quote itself gives). A price that is not a
 * positive number, or five times or more (a fifth or less) of the close it is compared with, is not shown as a price:
 * the reader falls back to the close. Moves inside that band are left alone; a small company can halve in a day.
 */
export function quoteCheck(price: unknown, close: unknown, ratio = SPIKE_RATIO): QuoteCheck {
  if (!finitePos(price)) return { ok: false, why: "The quote was not a positive number." };
  if (!finitePos(close)) return { ok: true };
  const r = price / close;
  if (r >= ratio || r <= 1 / ratio) return { ok: false, why: `The quote was ${r >= 1 ? `${r.toFixed(1)} times` : `${(r * 100).toFixed(0)}% of`} the last close, so it was treated as a bad print.` };
  return { ok: true };
}

/** A source time in ms, or null when it is missing, zero or not a number (never 1970). */
export const sourceTime = (ms: unknown): number | null => (finitePos(ms) && ms > 946684800000 ? ms : null);

/** The one way a missing number is written on the site. */
export const DASH = "–";

// ------------------------------------------------------------------ the big-move hold (sweep 3, 2026-12-06)
// The bad-print filter above only drops a close five times (or a fifth of) BOTH neighbours, so a one-day move of 40% to
// 400% that has not come back yet stays in the history. Such a move is real far more often than not (a small company
// on news), but a wrong print looks the same on its first day. So a daily bar that moved more than HOLD_MOVE from the
// close before, in the last HOLD_SESSIONS sessions, with no split or dividend reported between the two, is HELD as
// "unconfirmed" until a second read of the source gives the same close (within CONFIRM_GAP). Held bars stay in the
// history and on the chart; the page says they are unconfirmed. This extends cleanBars, it does not replace it.

/** A daily move larger than this (either way) with no event between is held as unconfirmed. */
export const HOLD_MOVE = 0.4;
/** Only the last few sessions are held; older moves have been read many times already. */
export const HOLD_SESSIONS = 10;
/** A second read within this share of the first confirms the bar. */
export const CONFIRM_GAP = 0.005;

export type HeldBar = { t: number; c: number; prev: number; move: number };

/** Bars in the last HOLD_SESSIONS with a move over HOLD_MOVE and no split or dividend (or halt day, when given) since the bar before. */
export function bigMoveHolds(bars: ReadonlyArray<{ t: number; c: number }>, events: BarEvents | null | undefined, opts: { move?: number; sessions?: number; haltDays?: ReadonlySet<string> } = {}): HeldBar[] {
  const move = opts.move ?? HOLD_MOVE;
  const from = Math.max(1, bars.length - (opts.sessions ?? HOLD_SESSIONS));
  const marks = [...(events?.splits ?? []).map((s) => s.t), ...(events?.dividends ?? []).map((d) => d.t)];
  const out: HeldBar[] = [];
  for (let i = from; i < bars.length; i++) {
    const a = bars[i - 1];
    const b = bars[i];
    if (!finitePos(a?.c) || !finitePos(b?.c)) continue;
    const m = b.c / a.c - 1;
    if (Math.abs(m) <= move) continue;
    if (marks.some((t) => t > a.t && t <= b.t)) continue;
    if (opts.haltDays?.has(new Date(b.t).toISOString().slice(0, 10))) continue;
    out.push({ t: b.t, c: b.c, prev: a.c, move: m });
  }
  return out;
}

/** The held bars a second read does not confirm. `seen` maps a bar time (ms, as a string) to the close an earlier read gave. */
export function stillHeld(holds: readonly HeldBar[], seen: Readonly<Record<string, number>> | null | undefined, gap = CONFIRM_GAP): HeldBar[] {
  return holds.filter((h) => {
    const c = seen?.[String(h.t)];
    return !(finitePos(c) && Math.abs(c / h.c - 1) <= gap);
  });
}

// Small display figures the desk pages work out from data they already hold: a market's daily bars, the board's
// quotes, the stored holdings list and the challenge account's marked history. Nothing here is a tested rule, a
// score or a forecast; each function only re-states the numbers it is given, and returns null (shown as "–") when
// they are too thin to say anything.
//
//   node --experimental-strip-types --test src/lib/desk-figures.test.ts

import { atr as wilderAtr } from "./indicators.ts";
import { lastClosedSession, newYorkNow } from "./nyse-calendar.ts";
import { finishedBars } from "./signals.ts";
import { splitFactorAfter } from "./split-after.ts";
import { ytdBars } from "./ticker-header.ts";

export type DayBar = { t: number; c: number; h?: number; l?: number };

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const clean = (bars: readonly DayBar[]) => bars.filter((bar) => ok(bar.t) && ok(bar.c) && bar.c > 0);

export type RangeStats = {
  /** The last close the figures are measured from, and its day (YYYY-MM-DD, UTC). */
  last: number;
  day: string;
  /** The highest and lowest close over the last 252 sessions (about 52 weeks), with their days. */
  high: number;
  highDay: string;
  low: number;
  lowDay: string;
  /** How far the price is from each, as a fraction (−0.1 is 10% under the high). */
  fromHigh: number;
  fromLow: number;
  /** How far the price is above (+) or below (−) its 20-, 50- and 200-day average of closes. null with too few bars. */
  vs20: number | null;
  vs50: number | null;
  vs200: number | null;
  /** The 14-day average true range, as a fraction of price; close-to-close when highs and lows are missing. */
  atr: number | null;
  /** How many daily bars the 52-week figures cover: 252 sessions for markets that close on weekends, 365 days for coins
   *  (yearBars), fewer for a young listing. */
  sessions: number;
};

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/**
 * Daily bars in a year for a market kind: coins trade every day (365), currencies every weekday (about 260), stocks and
 * futures about 252 sessions. Used for 52-week windows and for annualising daily volatility (sqrt of this).
 */
export function yearBarsOf(kind: string | null | undefined): number {
  return kind === "crypto" ? 365 : kind === "fx" ? 260 : 252;
}

/**
 * A chart span in bars for a market kind (dataaudit2 M8). The spans are named in calendar time (3M, 1Y …) and counted
 * in stock sessions (60, 250); a coin has 365 daily bars a year and a currency about 260, so their spans are scaled:
 * a coin's "1Y" was 250 bars, about eight months. YTD (-1) counts the bars since the year began (ticker-header ytdBars).
 */
export function spanBarsFor(span: number, bars: ReadonlyArray<{ t: number }>, kind: string | null | undefined): number {
  if (span < 0) return ytdBars(bars);
  return Math.round((span * yearBarsOf(kind)) / 252);
}

/** The label for a "52-week" window that may not have a full year of bars behind it. */
export function yearWindowLabel(bars: number, yearBars: number, unit = "session"): string {
  return bars >= yearBars ? "52-week" : `${bars}-${unit}`;
}

/**
 * The 52-week high and low, distance to the 20/50/200-day averages and the 14-day ATR, from daily bars.
 * `price` (the live print) is used for the distances when given; the averages and range come from closes only.
 */
export function rangeStats(bars: readonly DayBar[], price: number | null = null, yearBars = 252): RangeStats | null {
  const rows = clean(bars);
  if (rows.length < 20) return null;
  const closes = rows.map((bar) => bar.c);
  const last = price != null && ok(price) && price > 0 ? price : closes[closes.length - 1];
  const year = rows.slice(-yearBars);
  let hi = year[0];
  let lo = year[0];
  for (const bar of year) {
    if (bar.c > hi.c) hi = bar;
    if (bar.c < lo.c) lo = bar;
  }
  // A live print above the stored high is the new high, said as 0% from it.
  const high = Math.max(hi.c, last);
  const low = Math.min(lo.c, last);
  const vs = (n: number) => (closes.length >= n ? last / mean(closes.slice(-n)) - 1 : null);
  // Wilder's ATR over 14 sessions, the same as the chart's ATR pane and the f1 feature (dataaudit2 W6: the tile was a
  // plain mean of the last 14 true ranges and read 3.00% where the pane drew 2.29%). A bar with no usable high or low
  // stands at its close, as before.
  let atr: number | null = null;
  if (rows.length >= 15) {
    const highs = rows.map((bar) => (ok(bar.h) && bar.h >= bar.c ? bar.h : bar.c));
    const lows = rows.map((bar) => (ok(bar.l) && bar.l > 0 && bar.l <= bar.c ? bar.l : bar.c));
    const series = wilderAtr(highs, lows, rows.map((bar) => bar.c), 14);
    const a = (series[series.length - 1] ?? NaN) / closes[closes.length - 1];
    atr = ok(a) && a > 0 ? a : null;
  }
  return {
    last,
    day: dayOf(rows[rows.length - 1].t),
    high,
    highDay: high === hi.c ? dayOf(hi.t) : "now",
    low,
    lowDay: low === lo.c ? dayOf(lo.t) : "now",
    fromHigh: last / high - 1,
    fromLow: last / low - 1,
    vs20: vs(20),
    vs50: vs(50),
    vs200: vs(200),
    atr,
    sessions: year.length,
  };
}

/**
 * sig10: the Key figures from finished sessions only. A stock's chart carries the running session as its newest bar
 * (Yahoo's daily answer), and rangeStats read it as a close: its part-day high and low entered the 14-day ATR as a whole
 * day's range (an hour into the session that is a fraction of a day's, so the tile read low), and the averages and
 * the year's closes counted a price that is not a close. The running bar (a stock's session that has not closed, a
 * coin's current UTC day: signals.ts finishedBars) is left out; the distances are still measured from the live price,
 * or from the running bar's own price when no live print is in yet.
 */
export function finishedRangeStats<B extends DayBar>(bars: readonly B[], kind: "equity" | "crypto" | "fx" | "futures", price: number | null, nowMs: number, yearBars = 252): RangeStats | null {
  const rows = [...bars];
  const kept = finishedBars(rows, kind, nowMs, lastClosedSession(nowMs, 0));
  const running = kept.dropped ? rows[rows.length - 1] : null;
  const from = price != null && ok(price) && price > 0 ? price : running && ok(running.c) && running.c > 0 ? running.c : null;
  return rangeStats(kept.bars, from, yearBars);
}

/**
 * The market's price divided by a benchmark's (SPY for stocks, Bitcoin for coins), matched by day and rebased so the
 * line starts at the market's own first price in the window: it can then share the price axis. Rising means it did
 * better than the benchmark over that stretch. Days the benchmark lacks are left blank.
 */
export function relativeLine(bars: readonly DayBar[], bench: readonly DayBar[], span: number): Array<number | null> {
  const rows = bars.slice(-span);
  const byDay = new Map(clean(bench).map((bar) => [dayOf(bar.t), bar.c]));
  const ratios = rows.map((bar) => {
    const b = ok(bar.t) ? byDay.get(dayOf(bar.t)) : undefined;
    return b && ok(bar.c) && bar.c > 0 ? bar.c / b : null;
  });
  const k = ratios.findIndex((r) => r != null);
  if (k < 0) return rows.map(() => null);
  const scale = rows[k].c / (ratios[k] as number);
  return ratios.map((r) => (r == null ? null : r * scale));
}

/** The market's change over the window against the benchmark's over the same days, both as fractions. null when either is missing. */
export function relativeChange(bars: readonly DayBar[], bench: readonly DayBar[], span: number): { own: number; bench: number } | null {
  const rows = clean(bars).slice(-span);
  if (rows.length < 2) return null;
  const byDay = new Map(clean(bench).map((bar) => [dayOf(bar.t), bar.c]));
  const first = rows.find((bar) => byDay.has(dayOf(bar.t)));
  const last = [...rows].reverse().find((bar) => byDay.has(dayOf(bar.t)));
  if (!first || !last || first === last) return null;
  return { own: last.c / first.c - 1, bench: (byDay.get(dayOf(last.t)) as number) / (byDay.get(dayOf(first.t)) as number) - 1 };
}

// ---- Board sorting ----

export type SortKey = "symbol" | "change" | "age" | "ret5" | "ret20";
export type SortableQuote = { symbol: string; change: number; asOf?: number; price: number };

/**
 * Sorts board rows by a column. Missing values (no print, no stored 5- or 20-day change) always go last, whichever
 * way the column is sorted. `extra` gives the stored 5- and 20-day change by symbol.
 */
export function sortQuotes<Q extends SortableQuote>(rows: readonly Q[], key: SortKey, desc: boolean, extra: Record<string, { ret5: number | null; ret20: number | null }> = {}): Q[] {
  const value = (q: Q): number | string | null => {
    if (key === "symbol") return q.symbol;
    if (key === "change") return q.price > 0 && ok(q.change) ? q.change : null;
    if (key === "age") return ok(q.asOf) ? q.asOf : null;
    const v = extra[q.symbol]?.[key];
    return ok(v) ? v : null;
  };
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x == null && y == null) return a.symbol.localeCompare(b.symbol);
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
    return (desc ? -c : c) || a.symbol.localeCompare(b.symbol);
  });
}

/** A short age for a print: "live 4s", "12 min", "3:59 PM", or "Fri 4:00 PM" when it is from an earlier day. */
export function printAge(asOf: number | null | undefined, now: number, live = false): string {
  if (!ok(asOf)) return "no print";
  const sec = Math.max(0, Math.round((now - asOf) / 1000));
  if (live) return `live ${sec < 120 ? `${sec}s` : `${Math.round(sec / 60)} min`}`;
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))} min ago`;
  const at = new Date(asOf);
  const sameDay = at.toDateString() === new Date(now).toDateString();
  return sameDay ? at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : at.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** Rows grouped by a label, each group with its count and average change; groups with the most names first. */
export function groupAverages<Q extends { change: number; price: number }>(rows: readonly Q[], label: (q: Q) => string): Array<{ label: string; rows: Q[]; avg: number | null }> {
  const by = new Map<string, Q[]>();
  for (const q of rows) {
    const k = label(q) || "Other";
    by.set(k, [...(by.get(k) ?? []), q]);
  }
  return [...by.entries()]
    .map(([k, list]) => {
      const moves = list.filter((q) => q.price > 0 && ok(q.change)).map((q) => q.change);
      return { label: k, rows: list, avg: moves.length ? mean(moves) : null };
    })
    .sort((a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label));
}

// ---- Holdings ----

/** `currency` is null for a holding priced in US dollars, else the listing's own currency ("JPY", "GBp", "CAD" ...). */
export type HoldingValue = { id: string; value: number | null; cost: number | null; gain: number | null; weight: number | null; currency: string | null };

/**
 * Value, cost and gain for each holding that has a quantity and a price, and its weight in the priced total.
 * A holding with no quantity or no price is listed with nulls and left out of the total. A holding priced in another
 * currency (a Tokyo or London listing: `currencyOf` names it) keeps its value in that currency and is left out of the
 * dollar total and the weights: yen and pence are not dollars, and adding them as dollars made a ¥3,000 share count
 * as $3,000 (audit 2026-12-07). `cost` is the cost of exactly the holdings in `total`, or null when one of them has no
 * usable price paid, so total / cost compares like with like.
 */
export function holdingValues(rows: ReadonlyArray<{ id: string; paid: number; qty?: number | null }>, price: (id: string) => number | null, currencyOf: (id: string) => string | null = () => null): { rows: HoldingValue[]; total: number | null; cost: number | null; priced: number; otherCurrency: number } {
  const base = rows.map((h) => {
    const p = price(h.id);
    const qty = ok(h.qty) && h.qty > 0 ? h.qty : null;
    const value = qty != null && p != null && ok(p) && p > 0 ? qty * p : null;
    const cost = qty != null && ok(h.paid) && h.paid > 0 ? qty * h.paid : null;
    const cur = currencyOf(h.id);
    return { id: h.id, value, cost, gain: value != null && cost != null ? value - cost : null, currency: cur && cur.toUpperCase() !== "USD" ? cur : null };
  });
  const valued = base.filter((r) => r.value != null && r.currency == null);
  const total = valued.length ? valued.reduce((s, r) => s + (r.value as number), 0) : null;
  const cost = valued.length && valued.every((r) => r.cost != null) ? valued.reduce((s, r) => s + (r.cost as number), 0) : null;
  return {
    rows: base.map((r) => ({ ...r, weight: r.value != null && r.currency == null && total ? r.value / total : null })),
    total,
    cost,
    priced: valued.length,
    otherCurrency: base.filter((r) => r.value != null && r.currency != null).length,
  };
}

/**
 * dataaudit9 H1: the split factor since a holding was bought (new shares per old, from the events the price series
 * carries; 2 for a 2-for-1). A holding keeps its price paid and quantity on the share basis of the day it was added,
 * while the price now is on today's basis: after a 2-for-1 the 10 shares bought at $100 are 20 at $50, not 10 worth
 * half. A split on the day it was added is already in the price paid (the day's own price). 1 when there is no
 * date or no split after it.
 */
export function holdingSplitFactor(events: { splits?: ReadonlyArray<{ t: number; ratio: number }> } | null | undefined, since: string | null | undefined, today: string): number {
  if (!since || !/^\d{4}-\d{2}-\d{2}$/.test(since) || !events?.splits?.length) return 1;
  return splitFactorAfter(events.splits.filter((x) => Number.isFinite(x.t)).map((x) => ({ day: dayOf(x.t), factor: x.ratio })), since, today);
}

/** The holding on today's share basis: price paid divided, quantity multiplied, by the split factor since it was added. */
export function onTodaysShares<H extends { paid: number; qty?: number | null }>(h: H, factor: number): H {
  if (!(Number.isFinite(factor) && factor > 0) || factor === 1) return h;
  return { ...h, paid: h.paid / factor, qty: h.qty != null && Number.isFinite(h.qty) ? h.qty * factor : h.qty };
}

/** The benchmark's change from the first close on or after `since` (YYYY-MM-DD) to its latest close. null when it does not reach back that far. */
export function changeSince(bench: readonly DayBar[], since: string): { change: number; from: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return null;
  const rows = clean(bench);
  const start = rows.find((bar) => dayOf(bar.t) >= since);
  const end = rows[rows.length - 1];
  if (!start || !end || start === end) return null;
  return { change: end.c / start.c - 1, from: dayOf(start.t) };
}

/** The holdings list as a file to keep (JSON), with the date it was written. */
export function exportHoldings(rows: readonly unknown[], at: Date = new Date()): string {
  return JSON.stringify({ kind: "pulse-desk-holdings", written: at.toISOString(), holdings: rows }, null, 2);
}

/** Reads a file written by exportHoldings, or a bare list; returns the raw list for parseHoldings to check, or null. */
export function importHoldingsText(text: string): unknown[] | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { holdings?: unknown }).holdings)) return (parsed as { holdings: unknown[] }).holdings;
    return null;
  } catch {
    return null;
  }
}

// ---- Challenge account ----

export type MarkPoint = { day: string; value: number; bench?: number };

/** The highest marked value and its day, and how far the latest mark is below it; the same for the yardstick. */
export function drawdowns(history: readonly MarkPoint[]): { peak: number; peakDay: string; now: number; worst: number; benchNow: number | null; benchWorst: number | null } | null {
  const rows = history.filter((p) => ok(p.value) && p.value > 0);
  if (!rows.length) return null;
  const walk = (get: (p: MarkPoint) => number | undefined) => {
    let peak = -Infinity;
    let peakDay = "";
    let worst = 0;
    let now: number | null = null;
    for (const p of rows) {
      const v = get(p);
      if (!ok(v) || v <= 0) continue;
      if (v > peak) {
        peak = v;
        peakDay = p.day;
      }
      now = v / peak - 1;
      worst = Math.min(worst, now);
    }
    return now == null ? null : { peak, peakDay, now, worst };
  };
  const own = walk((p) => p.value);
  if (!own) return null;
  const bench = walk((p) => p.bench);
  return { peak: own.peak, peakDay: own.peakDay, now: own.now, worst: own.worst, benchNow: bench?.now ?? null, benchWorst: bench?.worst ?? null };
}

/**
 * Month by month, the account's and the yardstick's change from the last mark of the month before (or the first mark,
 * for the first month) to the month's last mark. The running month is included and flagged; "today" is the New York
 * date (a UTC date turns over at 7 or 8 p.m. Eastern, so the month's last evening would flag next month as running).
 */
export function monthlyReturns(history: readonly MarkPoint[], today: string = newYorkNow(Date.now()).day): Array<{ month: string; own: number | null; bench: number | null; running: boolean }> {
  const rows = history.filter((p) => ok(p.value) && p.value > 0 && /^\d{4}-\d{2}/.test(p.day)).sort((a, b) => (a.day < b.day ? -1 : 1));
  const out: Array<{ month: string; own: number | null; bench: number | null; running: boolean }> = [];
  let prev: MarkPoint | null = rows[0] ?? null;
  for (let i = 0; i < rows.length; i++) {
    const month = rows[i].day.slice(0, 7);
    if (i + 1 < rows.length && rows[i + 1].day.slice(0, 7) === month) continue;
    const end = rows[i];
    const from = prev;
    out.push({
      month,
      own: from && from !== end ? end.value / from.value - 1 : null,
      bench: from && from !== end && ok(from.bench) && ok(end.bench) && from.bench > 0 ? end.bench / from.bench - 1 : null,
      running: month === today.slice(0, 7),
    });
    prev = end;
  }
  return out;
}

/** Day positions for a chart drawn on a date axis: each point's x as a fraction of the calendar span. */
export function dateFractions(days: readonly string[]): number[] {
  const ts = days.map((d) => Date.parse(`${d}T00:00:00Z`));
  const lo = Math.min(...ts.filter(ok));
  const hi = Math.max(...ts.filter(ok));
  const span = hi - lo;
  return ts.map((t) => (!ok(t) || !(span > 0) ? 0 : (t - lo) / span));
}

/** Each holding's share of the account's value. */
export function weightsOf<T extends { value: number }>(rows: readonly T[], cash = 0): Array<T & { weight: number | null }> {
  const total = rows.reduce((s, r) => s + (ok(r.value) ? r.value : 0), 0) + (ok(cash) ? cash : 0);
  return rows.map((r) => ({ ...r, weight: total > 0 && ok(r.value) ? r.value / total : null }));
}

/** Plain "+1.2%" / "−3.4%", or "–" for a missing number (never NaN). */
export function signedPct(x: number | null | undefined, digits = 1): string {
  if (!ok(x)) return "–";
  // A change that rounds to zero is written "0.0%": "−0.0%" and "+0.0%" claimed a direction the figure does not have.
  const text = Math.abs(x * 100).toFixed(digits);
  if (Number(text) === 0) return `${text}%`;
  return `${x >= 0 ? "+" : "−"}${text}%`;
}

/**
 * The gap in whole percentage points between two chances shown beside it as rounded whole percents: the difference of
 * the ROUNDED figures, so 67% and 64% read "+3", never the raw gap's "+4" (0.674 − 0.635). Signed "+3" / "−3" / "0".
 */
export function shownGapPts(a: number, b: number): string {
  const d = Math.round(a * 100) - Math.round(b * 100);
  return d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : "0";
}

/** The gap in whole points as shown (shownGapPts), unsigned. */
const shownGapAbs = (a: number, b: number) => Math.abs(Math.round(a * 100) - Math.round(b * 100));
/**
 * tabs7: "ordered by the widest gap first" follows the gap the reader sees (the rounded percents' difference), the raw
 * gap only breaking a tie (the Nobel names read −5, −3, −4 when the raw gap set the order).
 */
export function byShownGap(x: { kalshi: number; poly: number; gap: number }, y: { kalshi: number; poly: number; gap: number }): number {
  return shownGapAbs(y.kalshi, y.poly) - shownGapAbs(x.kalshi, x.poly) || Math.abs(y.gap) - Math.abs(x.gap);
}
/** tabs7 (Politics filter): each pair's names whose shown gap is at least `pts` whole points; pairs left empty dropped. */
export function gapsAtLeast<M extends { shared: ReadonlyArray<{ kalshi: number; poly: number }> }>(matches: readonly M[], pts: number): M[] {
  if (pts <= 0) return [...matches];
  return matches.map((m) => ({ ...m, shared: m.shared.filter((r) => shownGapAbs(r.kalshi, r.poly) >= pts) })).filter((m) => m.shared.length > 0);
}
/** A pair's widest gap as shown, in whole points (0 for none). */
export function widestShownGap(rows: ReadonlyArray<{ kalshi: number; poly: number }>): number {
  return rows.reduce((m, r) => Math.max(m, shownGapAbs(r.kalshi, r.poly)), 0);
}

/**
 * The change between two levels as the levels are SHOWN (each rounded to `digits`), signed: 421.5 and 420.4 read
 * "+1.1" even when the unrounded change is 1.154. null when either is missing.
 */
export function shownChange(now: number | null | undefined, then: number | null | undefined, digits = 1): string | null {
  if (!ok(now) || !ok(then)) return null;
  const f = 10 ** digits;
  const d = Math.round(now * f) / f - Math.round(then * f) / f;
  const r = Math.round(d * f) / f;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(digits)}`;
}

/**
 * Whole-percent shares that add to 100 (largest remainders get the rounding), for parts of one whole given in percent.
 * A missing part (null) is left out and the rest of the whole is said as "other", so the shown figures always add up.
 */
export function wholeShares(parts: ReadonlyArray<number | null | undefined>): { shown: Array<number | null>; other: number | null } | null {
  const known = parts.map((p) => (ok(p) && p >= 0 ? p : null));
  if (known.every((p) => p == null)) return null;
  const complete = known.every((p) => p != null);
  const total = complete ? 100 : Math.min(100, Math.round(known.reduce<number>((s, p) => s + (p ?? 0), 0)));
  const floors = known.map((p) => (p == null ? null : Math.floor(p)));
  let left = total - floors.reduce<number>((s, p) => s + (p ?? 0), 0);
  const order = known.map((p, k) => ({ k, rem: p == null ? -1 : p - Math.floor(p) })).filter((x) => x.rem >= 0).sort((a, b) => b.rem - a.rem);
  const shown = [...floors];
  for (const { k } of order) {
    if (left <= 0) break;
    shown[k] = (shown[k] ?? 0) + 1;
    left--;
  }
  const sum = shown.reduce<number>((s, p) => s + (p ?? 0), 0);
  return { shown, other: complete ? null : Math.max(0, 100 - sum) };
}

// ---- US stock session ----

/**
 * Which part of the US stock day it is in New York: pre-market (4:00 to the open), the regular session, after hours
 * (the close to 20:00), or overnight / closed (weekends and holidays). Half days close at 13:00.
 */
export function stockSession(ms: number, cal: { newYorkNow: (ms: number) => { day: string; minute: number }; closeMinuteOf: (day: string) => number | null; OPEN_MINUTE: number }): "pre" | "regular" | "after" | "overnight" | "closed" {
  const { day, minute } = cal.newYorkNow(ms);
  const close = cal.closeMinuteOf(day);
  if (close == null) return "closed";
  if (minute >= 4 * 60 && minute < cal.OPEN_MINUTE) return "pre";
  if (minute >= cal.OPEN_MINUTE && minute < close) return "regular";
  if (minute >= close && minute < 20 * 60) return "after";
  return "overnight";
}

export const SESSION_WORD: Record<ReturnType<typeof stockSession>, string> = { pre: "Pre-market", regular: "Regular session", after: "After hours", overnight: "Overnight", closed: "Market closed today" };

/** The biggest risers and fallers among rows with a price and a change, n of each. */
export function topMovers<R extends { change: number | null; price: number | null }>(rows: readonly R[], n = 3): { up: R[]; down: R[] } {
  const priced = rows.filter((r) => r.price != null && r.price > 0 && ok(r.change));
  const up = [...priced].filter((r) => (r.change as number) > 0).sort((a, b) => (b.change as number) - (a.change as number)).slice(0, n);
  const down = [...priced].filter((r) => (r.change as number) < 0).sort((a, b) => (a.change as number) - (b.change as number)).slice(0, n);
  return { up, down };
}

/**
 * The range block's source line (stocks6, 2026-12-14: every figure carries its as-of and source). With stats: where
 * the daily closes came from, and the older part's source when a second one reaches further back. Without: why the
 * six figures are empty, instead of six dashes alone.
 */
export function rangeSourceText(a: { source?: string | null; olderFrom?: string | null; loading: boolean; error?: string | null; hasStats: boolean }): string {
  if (a.hasStats) return `Daily closes: ${a.source ?? "Yahoo daily chart"}${a.olderFrom ? `; the older part from ${a.olderFrom}` : ""}.`;
  if (a.loading) return "Reading the daily closes these figures are worked from…";
  if (a.error) return `No figures: the daily closes could not be read (${a.error.replace(/\.$/, "")}).`;
  return "No figures: fewer than two daily closes are held for this listing.";
}

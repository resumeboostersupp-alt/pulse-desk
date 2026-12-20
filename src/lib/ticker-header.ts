// The ticker header (owner 2026-12-07 late: "upgrade our stock and asset tickers"; "the focus being: is the price of a
// stock or asset going to go down or up"). Pure arithmetic on the bars the page already loads, shared word for word by
// the page and by scripts/backtest-ticker-header.mjs (register 2026-12-07-ticker-header-readings-history), so the
// bucket a stock shows today is the bucket the test scored. No imports with side effects; node-testable.

import { closeMinuteOf, newYorkNow } from "./nyse-calendar.ts";

/** One daily bar as the page holds it (src/lib/signals.ts Bar). */
export type HeaderBar = { t: number; c: number; h?: number; l?: number; o?: number; v?: number };

export const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** R1: where a close sits in its day's high-low range, 0 (the low) to 1 (the high); null when high = low or missing. */
export function dayRangePos(close: number, high: number | null | undefined, low: number | null | undefined): number | null {
  if (!fin(close) || !fin(high) || !fin(low) || !(high > low)) return null;
  return Math.min(1, Math.max(0, (close - low) / (high - low)));
}

/** R2: a day's volume over the mean of the 30 volumes before it; null when fewer than 30 or the mean is 0. */
export function volVsAvg(volumes: ReadonlyArray<number | null | undefined>, i: number, n = 30): number | null {
  if (i < n) return null;
  const v = volumes[i];
  if (!fin(v)) return null;
  let sum = 0;
  for (let k = i - n; k < i; k++) {
    const x = volumes[k];
    if (!fin(x)) return null;
    sum += x;
  }
  const mean = sum / n;
  return mean > 0 ? v / mean : null;
}

/** R4: where a close sits between the lowest low and highest high of the last 252 bars ending at i; null with fewer. */
export function yearRangePos(close: number, highs: readonly number[], lows: readonly number[], i: number, n = 252): { pos: number; high: number; low: number } | null {
  if (i < n - 1 || !fin(close)) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let k = i - n + 1; k <= i; k++) {
    if (fin(highs[k]) && highs[k] > hi) hi = highs[k];
    if (fin(lows[k]) && lows[k] > 0 && lows[k] < lo) lo = lows[k];
  }
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
  // A live price outside the stored range is the new edge.
  hi = Math.max(hi, close);
  lo = Math.min(lo, close);
  if (!(hi > lo)) return null;
  return { pos: (close - lo) / (hi - lo), high: hi, low: lo };
}

/**
 * Whether the newest daily bar is a US session still under way (or not yet settled) at `nowMs`, so its volume is the day
 * so far, not a full day. The registered test scored full-day volumes, so a partial day must not be put in a volume
 * bucket: at 11am almost every stock would read "half its usual volume or less". A bar dated after New York's today is
 * treated as partial too; 15 minutes after the close the bar counts as final (nyse-calendar.ts lastClosedSession's rule).
 */
export function volumeSoFar(day: string | null, nowMs: number): boolean {
  if (!day) return false;
  const ny = newYorkNow(nowMs);
  if (day !== ny.day) return day > ny.day;
  const close = closeMinuteOf(day);
  return close != null && ny.minute < close + 15;
}

/**
 * Whether the newest bar's volume is a part day, for any kind (dataaudit2 M7: a coin at 06:00 UTC read "0.25×" its
 * usual volume with no "so far"). Stocks and funds: the session rule above. Coins: the bar is the UTC day, partial
 * until midnight UTC. Futures and currencies: the bar is the New York trade date, whole after the 17:00 ET break (a bar
 * dated after today is the next session's, already trading).
 */
export function volumeSoFarFor(kind: string | null | undefined, day: string | null, nowMs: number): boolean {
  if (!day) return false;
  if (kind === "crypto") return day >= new Date(nowMs).toISOString().slice(0, 10);
  if (kind === "futures" || kind === "fx") {
    const ny = newYorkNow(nowMs);
    return day > ny.day || (day === ny.day && ny.minute < 17 * 60);
  }
  return volumeSoFar(day, nowMs);
}

/** The readings the header may bucket at `nowMs`: the volume reading is withheld while the session's volume is partial. */
export function bucketReadings(f: Pick<HeaderFigures, "dayRange" | "volVsAvg" | "dayChange" | "yearBars" | "yearRange" | "day">, nowMs: number) {
  return { dayRange: f.dayRange, volume: volumeSoFar(f.day, nowMs) ? null : f.volVsAvg, dayChange: f.dayChange, yearRange: f.yearBars >= 252 ? f.yearRange : null };
}

/** The bucket rules, exactly as registered. */
export const BUCKET_RULES = {
  dayRange: { top: 0.8, bottom: 0.2 },
  volume: { top: 2, bottom: 0.5 },
  dayChange: { top: 0.05, bottom: -0.05 },
  yearRange: { top: 0.8, bottom: 0.2 },
  /** YTD is ranked among stocks on the same date: top and bottom fifth. */
  ytdFifth: 0.2,
} as const;

export type ReadingId = "dayRange" | "volume" | "dayChange" | "yearRange" | "ytd";
export type Side = "top" | "bottom";
export type BucketId = `${ReadingId}-${Side}`;

export const READING_WORDS: Record<ReadingId, { name: string; hover: string; top: string; bottom: string }> = {
  dayRange: { name: "Where it closed in today's range", hover: "0% means it is at the day's low, 100% at the day's high.", top: "closed near the day's high (top fifth of the range)", bottom: "closed near the day's low (bottom fifth of the range)" },
  volume: { name: "Volume against its usual", hover: "Today's shares traded divided by the average of the 30 sessions before.", top: "traded at least twice its usual volume", bottom: "traded half its usual volume or less" },
  dayChange: { name: "Today's move", hover: "The change from the previous session's close.", top: "rose 5% or more today", bottom: "fell 5% or more today" },
  // tabs9 (dataaudit11 O7): the site's plain "52-week range" is the daily closes over the last 52 weeks; this one is
  // the bars' intraday highs and lows, so it says so.
  yearRange: { name: "Where it sits in its 52-week intraday range", hover: "0% means at the lowest intraday low of the past 52 weeks, 100% at the highest intraday high.", top: "sits in the top fifth of its 52-week intraday range", bottom: "sits in the bottom fifth of its 52-week intraday range" },
  ytd: { name: "This year's change against other stocks", hover: "The change since the last close of last year, ranked against other US stocks.", top: "is among the best fifth of stocks this year", bottom: "is among the worst fifth of stocks this year" },
};

/** Which registered buckets a set of readings falls in (YTD needs the same-date rank, so the page passes it when known). */
export function bucketsOf(r: { dayRange: number | null; volume: number | null; dayChange: number | null; yearRange: number | null; ytdRank?: number | null }): BucketId[] {
  const out: BucketId[] = [];
  const B = BUCKET_RULES;
  if (r.dayRange != null) {
    if (r.dayRange >= B.dayRange.top) out.push("dayRange-top");
    else if (r.dayRange <= B.dayRange.bottom) out.push("dayRange-bottom");
  }
  if (r.volume != null) {
    if (r.volume >= B.volume.top) out.push("volume-top");
    else if (r.volume <= B.volume.bottom) out.push("volume-bottom");
  }
  if (r.dayChange != null) {
    if (r.dayChange >= B.dayChange.top) out.push("dayChange-top");
    else if (r.dayChange <= B.dayChange.bottom) out.push("dayChange-bottom");
  }
  if (r.yearRange != null) {
    if (r.yearRange >= B.yearRange.top) out.push("yearRange-top");
    else if (r.yearRange <= B.yearRange.bottom) out.push("yearRange-bottom");
  }
  if (r.ytdRank != null) {
    if (r.ytdRank >= 1 - B.ytdFifth) out.push("ytd-top");
    else if (r.ytdRank < B.ytdFifth) out.push("ytd-bottom");
  }
  return out;
}

export type HeaderFigures = {
  /** The price used (live when given, else the newest close). */
  price: number | null;
  prevClose: number | null;
  dayChange: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  dayRange: number | null;
  yearHigh: number | null;
  yearLow: number | null;
  yearRange: number | null;
  /** Bars behind the year range (fewer than 252 means less than a year). */
  yearBars: number;
  volume: number | null;
  avgVolume30: number | null;
  volVsAvg: number | null;
  ytd: number | null;
  /** The newest bar's day (YYYY-MM-DD, UTC), the as-of of every figure here. */
  day: string | null;
};

/** "Today's range" only when the newest bar is today's (New York or UTC date); else the bar's own day is named. */
export function dayRangeLabel(barDay: string | null, now: number): string {
  if (!barDay) return "Today's range";
  const ny = new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const utc = new Date(now).toISOString().slice(0, 10);
  if (barDay === ny || barDay === utc) return "Today's range";
  return `Range on ${new Date(`${barDay}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}`;
}

/**
 * The header's figures from daily bars plus an optional live price. The live price moves the day's change, the day's
 * high and low (when it is outside them) and both range positions; the volumes stay the newest bar's.
 */
export function headerFigures(bars: readonly HeaderBar[], liveIn: number | null = null, yearN = 252, liveAt: number | null = null): HeaderFigures {
  const rows = bars.filter((b) => fin(b.c) && b.c > 0);
  const n = rows.length;
  // A live print from more than a day BEFORE the newest daily bar is older than that bar's own close: it is not
  // today's price and must not move the day's change or stretch the day's range (dataaudit W8: cocoa's Dec 4 print
  // under a Dec 11 bar). The day of margin covers feeds that stamp a bar with its last trade.
  const live = n && fin(liveAt) && liveAt > 0 && liveAt < rows[n - 1].t - 86_400_000 ? null : liveIn;
  const empty: HeaderFigures = { price: fin(live) && live > 0 ? live : null, prevClose: null, dayChange: null, dayHigh: null, dayLow: null, dayRange: null, yearHigh: null, yearLow: null, yearRange: null, yearBars: 0, volume: null, avgVolume30: null, volVsAvg: null, ytd: null, day: null };
  if (!n) return empty;
  const last = rows[n - 1];
  const price = fin(live) && live > 0 ? live : last.c;
  const prev = n > 1 ? rows[n - 2].c : null;
  let dayHigh = fin(last.h) ? last.h : null;
  let dayLow = fin(last.l) ? last.l : null;
  if (dayHigh != null && price > dayHigh) dayHigh = price;
  if (dayLow != null && price < dayLow) dayLow = price;
  const highs = rows.map((b) => (fin(b.h) ? b.h : b.c));
  const lows = rows.map((b) => (fin(b.l) ? b.l : b.c));
  const yN = Math.min(n, yearN);
  const yr = yearRangePos(price, highs, lows, n - 1, yN);
  const vols = rows.map((b) => (fin(b.v) ? b.v : null));
  const vva = volVsAvg(vols, n - 1);
  let avg: number | null = null;
  if (n > 30 && vols.slice(n - 31, n - 1).every(fin)) avg = (vols.slice(n - 31, n - 1) as number[]).reduce((a, b) => a + b, 0) / 30;
  const year = new Date(last.t).getUTCFullYear();
  let base: number | null = null;
  for (let k = n - 1; k >= 0; k--)
    if (new Date(rows[k].t).getUTCFullYear() < year) {
      base = rows[k].c;
      break;
    }
  return {
    price,
    prevClose: prev,
    dayChange: prev ? price / prev - 1 : null,
    dayHigh,
    dayLow,
    dayRange: dayRangePos(price, dayHigh, dayLow),
    yearHigh: yr?.high ?? null,
    yearLow: yr?.low ?? null,
    yearRange: yr?.pos ?? null,
    yearBars: yN,
    // During the session the newest bar's volume is the day so far, so volVsAvg reads low until the close; the registered
    // test used full-day volumes (the page says the figures are "so far" while the market is open).
    volume: vols[n - 1],
    avgVolume30: avg,
    volVsAvg: vva,
    ytd: base ? price / base - 1 : null,
    day: new Date(last.t).toISOString().slice(0, 10),
  };
}

/** One bucket-horizon's scored record (the shape scripts/backtest-ticker-header.mjs writes). */
export type BucketRecord = {
  bucket: BucketId;
  h: 5 | 20;
  n: number;
  months: number;
  meanExcess: number | null;
  t: number | null;
  early: number | null;
  late: number | null;
  upShare: number | null;
  allUpShare: number | null;
  verdict: "PASSED" | "NO EDGE" | "TOO FEW TO TELL";
};

export type HeaderResults = {
  registerId: string;
  status: "scored" | "not run";
  verdict: "passed" | "passed in part" | "did not pass" | "not run";
  headline: string;
  coverage: { from: string | null; to: string | null; stocks: number; stockDates: number; sampleDates: number };
  rows: BucketRecord[];
};

const pct100 = (x: number) => Math.round(x * 100);

/**
 * The plain line for one bucket a stock is in today: "After stocks rose 5% or more in a day, they were higher 20
 * sessions later 52 times in 100; all stocks: 54 in 100." plus the verdict in everyday words. Null when unscored.
 */
export function bucketLine(rec: BucketRecord | undefined): { text: string; trust: "passed" | "no edge" | "too few" } | null {
  if (!rec || rec.upShare == null || rec.allUpShare == null) return null;
  const [reading, side] = rec.bucket.split("-") as [ReadingId, Side];
  const words = READING_WORDS[reading][side];
  const base = `When a stock ${words}, it was higher ${rec.h} sessions later ${pct100(rec.upShare)} times in 100; any stock on the same days: ${pct100(rec.allUpShare)} in 100.`;
  if (rec.verdict === "PASSED") return { text: `${base} This passed the site's registered test (${rec.meanExcess != null && rec.meanExcess < 0 ? "it points down" : "it points up"}).`, trust: "passed" };
  if (rec.verdict === "TOO FEW TO TELL") return { text: `${base} Too few cases to tell.`, trust: "too few" };
  return { text: `${base} Tested: no edge, so this cannot tell you which way it goes.`, trust: "no edge" };
}

/**
 * The header's lead: the plain answer to "is it going up or down?" for the buckets this stock is in today. When no
 * bucket passed (or none applies) it says so first, in everyday words.
 */
export function headerLead(results: HeaderResults | null, buckets: readonly BucketId[], h: 5 | 20 = 20): { answer: string; trust: "passed" | "no edge" | "untested"; lines: string[] } {
  if (!results || results.status !== "scored") return { answer: "Up or down? Untested: the site has not scored these readings yet, so nothing here says which way it goes.", trust: "untested", lines: [] };
  const recs = buckets.map((b) => results.rows.find((r) => r.bucket === b && r.h === h)).filter((r): r is BucketRecord => !!r);
  const lines = recs.map(bucketLine).filter((l): l is NonNullable<ReturnType<typeof bucketLine>> => !!l).map((l) => l.text);
  const passed = recs.filter((r) => r.verdict === "PASSED");
  if (passed.length) {
    const down = passed.filter((r) => (r.meanExcess ?? 0) < 0).length;
    const up = passed.length - down;
    const dir = up && down ? "mixed (one tested reading points up, another down)" : up ? "a tested lean up" : "a tested lean down";
    return { answer: `Up or down? ${dir[0].toUpperCase()}${dir.slice(1)} over ${h} sessions, from readings that passed a registered test. A lean, not a promise; most such stocks still go the other way often.`, trust: "passed", lines };
  }
  if (!recs.length) return { answer: `Up or down? None of today's readings is in a tested extreme, so the header has nothing to say about direction. On the tests so far, these readings cannot tell you either way.`, trust: "no edge", lines };
  return { answer: `Up or down? These readings cannot tell you: after them, stocks were higher about as often as any stock (tested on ${results.coverage.stockDates.toLocaleString("en-US")} stock-days, no edge).`, trust: "no edge", lines };
}

/**
 * The chart's YTD span in bars: bars dated in the newest bar's calendar year, plus the last bar of the year before when
 * there is one, so the window starts from the same close as the header's "This year" (dataaudit2 W5: Dec 31 110,
 * Jan 2 90, Jan 6 99 read +10.0% over the window against −10.0% in the header). At least 2.
 */
export function ytdBars(bars: ReadonlyArray<{ t: number }>): number {
  if (!bars.length) return 0;
  const year = new Date(bars[bars.length - 1].t).getUTCFullYear();
  let k = 0;
  for (let i = bars.length - 1; i >= 0 && new Date(bars[i].t).getUTCFullYear() === year; i--) k++;
  if (k < bars.length) k += 1;
  return Math.max(2, k);
}

/** A share link for one opened market: the page's own URL with the market in its query (desk.tsx reads s, k, sym, n). */
export function shareUrl(base: string, m: { id: string; kind: string; symbol: string; name: string }): string {
  const p = new URLSearchParams({ tab: "markets", s: m.id, k: m.kind });
  if (m.symbol !== m.id) p.set("sym", m.symbol);
  if (m.name !== m.id) p.set("n", m.name);
  return `${base.split("?")[0].split("#")[0]}?${p.toString()}`;
}

/** Big counts in plain words: 1.2 billion, 34.5 million, 12,300. */
export function bigWords(x: number | null | undefined): string {
  if (!fin(x)) return "–";
  const a = Math.abs(x);
  if (a >= 1e12) return `${(x / 1e12).toFixed(2)} trillion`;
  if (a >= 1e9) return `${(x / 1e9).toFixed(2)} billion`;
  if (a >= 1e6) return `${(x / 1e6).toFixed(1)} million`;
  return Math.round(x).toLocaleString("en-US");
}

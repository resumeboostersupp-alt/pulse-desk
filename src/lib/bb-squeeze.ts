/**
 * "Tightest Bollinger bands" on the Swing setups tab (bbsqueeze stage a, 2026-12-14; owner: "give me a list of stocks
 * in the swing trads tab that displays stocks with the tightest bollinger bands"). Pure: no database, network or clock.
 * bb-squeeze.server.ts reads the stored closes and writes the view; the page reads its shape.
 *
 * Descriptive, not a signal. The register already says %b does not tell next week's direction
 * (2026-12-06-indicator-direction-baselines, "NO EDGE") and the tight-range breakout setup did not beat costs
 * (2026-12-08-swing-setups-history). This list only says which stocks are unusually quiet against their own past year.
 *
 * Definitions (indicators.ts, the site's one Bollinger): bands = 20-session simple average +/- 2 population standard
 * deviations of the close. Width = (upper - lower) / middle, a share of the average price. Percentile = the share of
 * the stock's own previous 250 widths that are narrower than today's (0 = the narrowest of its past year). Days in the
 * squeeze = consecutive sessions, ending today, with the percentile at or under 20%. %b = where the close sits in the
 * band (0 = on the lower band, 1 = on the upper band).
 */
import { bollinger, bollingerWidthPercentile } from "./indicators.ts";
import { splitSuspect } from "./swing2-live.ts";

export const BB_VIEW_KEY = "bb-squeeze";
export const BB = {
  n: 20,
  k: 2,
  /** The stock's own past: 250 sessions, about a year. */
  window: 250,
  /** A percentile needs the full year of earlier widths, so "vs its own past year" is true of every row. */
  minPast: 250,
  /** "In the squeeze": the narrowest 20% of its own past year. */
  squeezeAt: 0.2,
  /** The same $5 floor the Swing ranking uses (swing2.ts R2.minPrice). */
  minPrice: 5,
  /** How many of the tightest rows the stored view keeps. */
  keep: 300,
} as const;

export type BbSeries = { d: readonly string[]; c: readonly number[] };

/** One stock's reading on its last stored session. */
export type BbReading = { close: number; width: number; pct: number; days: number; pctB: number };

/** A row of the list: the reading plus the universe file's facts and the stored volume. */
export type BbRow = BbReading & { s: string; n: string; sec: string; /** Mean shares a day over the last 20 stored sessions; null when no volume is stored. */ vol20: number | null; /** dataaudit8 A2: set when vol20 is FINRA's average daily volume from its newest short-interest report ("FINRA <settlement day>"), not Marketstack's 20 days. */ volFrom?: string };

/** FINRA's average daily volume by symbol from its newest short-interest report, with the report's settlement day. */
export type VolumeFallback = ReadonlyMap<string, { v: number; day: string }>;

export type BbView = {
  /** The stored session the readings are from. */
  day: string;
  builtAt: string;
  /** Stocks with a close on `day` in the universe file. */
  scanned: number;
  /** Of those, the ones with a full year of widths, $5 or more, and no unexplained 30% one-day jump. */
  eligible: number;
  short: number;
  under5: number;
  suspect: number;
  /** Eligible stocks in the squeeze (percentile at or under 20%). */
  inSqueeze: number;
  /** The tightest rows, sorted (at most BB.keep). */
  rows: BbRow[];
};

/**
 * The reading on the series' last bar, or why there is none. Every bar of `c` is a close (the stored union has no
 * gaps); `day` must be the last stored day.
 */
export function readingOf(ser: BbSeries, day: string): { ok: true; r: BbReading } | { ok: false; why: "not today" | "short" | "under5" | "suspect" } {
  const t = ser.c.length - 1;
  if (t < 0 || ser.d[t] !== day) return { ok: false, why: "not today" };
  if (!(ser.c[t] >= BB.minPrice)) return { ok: false, why: "under5" };
  if (splitSuspect(ser.c)) return { ok: false, why: "suspect" };
  const b = bollinger(ser.c, BB.n, BB.k);
  const p = bollingerWidthPercentile(ser.c, BB.n, BB.k, BB.window, BB.minPast);
  const width = b.width[t];
  const pct = p[t];
  const pctB = b.pctB[t];
  if (width == null || pct == null || pctB == null) return { ok: false, why: "short" };
  let days = 0;
  for (let i = t; i >= 0; i--) {
    const v = p[i];
    if (v == null || v > BB.squeezeAt) break;
    days++;
  }
  return { ok: true, r: { close: ser.c[t], width, pct, days, pctB } };
}

/** The list's order: the lowest percentile first, then the narrowest width, then the symbol. */
export function byTightest(a: Pick<BbRow, "pct" | "width" | "s">, b: Pick<BbRow, "pct" | "width" | "s">): number {
  return a.pct - b.pct || a.width - b.width || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0);
}

/** Mean of the last 20 volumes (null with fewer than 20 stored). */
export function meanVolume20(vols: readonly number[]): number | null {
  const v = vols.filter((x) => Number.isFinite(x) && x >= 0);
  if (v.length < 20) return null;
  const last = v.slice(-20);
  return last.reduce((s, x) => s + x, 0) / 20;
}

type Market = { s: string; n: string; sec: string };

/** The whole view from the stored closes (and stored volumes where there are any). */
export function buildView(series: ReadonlyMap<string, BbSeries>, markets: readonly Market[], day: string, volumes: ReadonlyMap<string, readonly number[]>, now: Date, fallback: VolumeFallback = new Map()): BbView {
  const info = new Map(markets.map((m) => [m.s, m]));
  const rows: BbRow[] = [];
  let scanned = 0, short = 0, under5 = 0, suspect = 0;
  for (const [s, ser] of series) {
    const m = info.get(s);
    if (!m) continue;
    const got = readingOf(ser, day);
    if (!got.ok) {
      if (got.why === "not today") continue;
      scanned++;
      if (got.why === "short") short++;
      else if (got.why === "under5") under5++;
      else suspect++;
      continue;
    }
    scanned++;
    // dataaudit8 A2: Marketstack's daily store skips stocks a free source prices, so most rows had no 20 stored volumes
    // (the column was empty in all 50 rows shown); FINRA's average daily volume from the newest short-interest report
    // fills them, named and dated on the page.
    const own = meanVolume20(volumes.get(s) ?? []);
    const alt = own == null ? fallback.get(s) : undefined;
    rows.push({ s, n: m.n, sec: m.sec, ...got.r, vol20: own ?? (alt && Number.isFinite(alt.v) && alt.v > 0 ? alt.v : null), ...(own == null && alt && Number.isFinite(alt.v) && alt.v > 0 ? { volFrom: `FINRA ${alt.day}` } : {}) });
  }
  rows.sort(byTightest);
  return {
    day,
    builtAt: now.toISOString(),
    scanned,
    eligible: rows.length,
    short,
    under5,
    suspect,
    inSqueeze: rows.filter((r) => r.pct <= BB.squeezeAt).length,
    rows: rows.slice(0, BB.keep).map(roundRow),
  };
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const roundRow = (r: BbRow): BbRow => ({ ...r, width: r6(r.width), pct: r6(r.pct), pctB: r6(r.pctB), vol20: r.vol20 == null ? null : Math.round(r.vol20) });

/** The page's price filter. */
export const BB_PRICE = ["any", "5-20", "20-100", "100+"] as const;
export type BbPrice = (typeof BB_PRICE)[number];
export function inPrice(close: number, band: BbPrice): boolean {
  if (band === "5-20") return close < 20;
  if (band === "20-100") return close >= 20 && close < 100;
  if (band === "100+") return close >= 100;
  return true;
}

/** Where the close sits in its band, in words. */
export function bandPlace(pctB: number): string {
  if (pctB > 1) return "above the upper band";
  if (pctB < 0) return "below the lower band";
  if (pctB >= 0.8) return "near the upper band";
  if (pctB <= 0.2) return "near the lower band";
  return "mid-band";
}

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
import { bollinger, bollingerWidthPercentile, sma } from "./indicators.ts";
import { splitSuspect } from "./swing2-live.ts";
import { cardReading, verdictOf, type RuleRecord, type RuleReading, type VerdictCode } from "./signals/asset-signal.ts";

export const BB_VIEW_KEY = "bb-squeeze";
/**
 * tabs11: the stored view's shape. Raise it whenever a row gains a field the page reads (catboll added the verdict, the
 * break, the band distances): the collector then rebuilds a view an older writer stored for the same session instead of
 * keeping it until the next session (on 2026-12-20 all 50 rows read "not read" with four empty columns for that reason).
 */
export const BB_VIEW_SHAPE = 2;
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
  /** catboll: a break is looked for over the last 20 sessions (a month); older breaks read "no break in 20 sessions". */
  breakLook: 20,
  /** The registered break: a squeeze on at least one of the 5 sessions before the first close outside the band. */
  squeezeBefore: 5,
  /** BUY rule (register 2026-12-19-catboll-squeeze-volume-break-history): volume on the break at least 1.5x its 20-day mean. */
  volumeX: 1.5,
  /** BUY rule: the break is fresh, on one of the last 3 sessions (0, 1 or 2 sessions ago). */
  freshAgo: 2,
  /** The test's liquidity floor: mean close x volume over 20 sessions of $20 million (where volume is stored). */
  minDollarVolume: 20e6,
  /** Rows outside the tightest `keep` that the view also keeps: every break in the window, BUY rows first. */
  keepExtra: 1200,
} as const;

export type BbSeries = { d: readonly string[]; c: readonly number[] };

/** catboll: the most recent first close outside the band after a squeeze, within BB.breakLook sessions. */
export type BbBreak = {
  dir: "up" | "down";
  /** The session of the first close outside the band. */
  day: string;
  /** Sessions since (0 = the last stored session). */
  ago: number;
  /** Volume that session over the mean of the 20 sessions before; null when any of the 21 volumes is not stored. */
  volX: number | null;
  /** At the break: close above its 50-session average AND 63-session return above SPY's (null: SPY or 63 sessions missing). */
  trend: boolean | null;
};

/** One stock's reading on its last stored session. catboll fields are optional so views stored before them still read. */
export type BbReading = {
  close: number; width: number; pct: number; days: number; pctB: number;
  /** The bands on the last session. */
  upper?: number; mid?: number; lower?: number;
  /** (upper - close) / close: how far the close must rise to touch the upper band (negative when above it). */
  toUpper?: number;
  /** (close - lower) / close: how far it must fall to touch the lower band (negative when below it). */
  toLower?: number;
  /** null: no first close outside the band after a squeeze in the last BB.breakLook sessions ("not yet"). */
  brk?: BbBreak | null;
  /** Mean close x volume over the last 20 sessions, when 20 volumes are stored. */
  dv20?: number | null;
  /** The verdict (signals1's verdictOf): 1 or 2 BUY, a negative code NOT A BUY. */
  v?: VerdictCode;
  /** NOT A BUY: the one short reason; BUY: "". */
  why?: string;
};

/** What kind of market a row is. */
export type BbKind = "stock" | "etf" | "crypto" | "futures";

/** A row of the list: the reading plus the universe file's facts and the stored volume. */
export type BbRow = BbReading & { s: string; n: string; sec: string; /** catboll; absent on older rows (stocks). */ k?: BbKind; /** Mean shares a day over the last 20 stored sessions; null when no volume is stored. */ vol20: number | null; /** dataaudit8 A2: set when vol20 is FINRA's average daily volume from its newest short-interest report ("FINRA <settlement day>"), not Marketstack's 20 days. */ volFrom?: string };

/** FINRA's average daily volume by symbol from its newest short-interest report, with the report's settlement day. */
export type VolumeFallback = ReadonlyMap<string, { v: number; day: string }>;

export type BbView = {
  /** tabs11: BB_VIEW_SHAPE when written; absent on a view from before catboll's fields. */
  shape?: number;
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
  /** catboll: rows outside the tightest BB.keep with a break in the window (BUY rows first), at most BB.keepExtra. */
  extra?: BbRow[];
  /** catboll: how many readings had a break up / down in the window, and how many meet the BUY rule. */
  broke?: { up: number; down: number; ruleMet: number; buy: number };
  /** catboll: the rule's record the verdicts were read with. */
  record?: RuleRecord;
  /** catboll: where SPY's closes came from for the trend filter (null: not stored, trend not read). */
  spyFrom?: string | null;
};

/** Stored daily volumes by session (marketstack_eod, or a chart's own volumes). */
export type VolSeries = { d: readonly string[]; v: readonly (number | null)[] };

/** What a reading may also be given: the stock's volumes by session and SPY's closes by session (for the trend). */
export type ReadExtras = { vol?: VolSeries | null; spy?: ReadonlyMap<string, number> | null };

/** SPY's close on `day`, else on the nearest stored session before it (up to 5 calendar days back). */
function spyAt(spy: ReadonlyMap<string, number>, day: string): number | null {
  const t = Date.parse(`${day}T00:00:00Z`);
  for (let k = 0; k <= 5; k++) {
    const v = spy.get(new Date(t - k * 86400_000).toISOString().slice(0, 10));
    if (v != null && v > 0) return v;
  }
  return null;
}

/** Volume on series index `t` over the mean of the 20 sessions before, matched by date; null when any is missing or 0. */
export function breakVolumeX(d: readonly string[], t: number, vol: VolSeries | null | undefined): number | null {
  if (!vol || t < 20) return null;
  const at = new Map<string, number | null>();
  vol.d.forEach((day, i) => at.set(day, vol.v[i]));
  const get = (i: number) => {
    const x = at.get(d[i]);
    return x != null && Number.isFinite(x) && x > 0 ? x : null;
  };
  const now = get(t);
  if (now == null) return null;
  let sum = 0;
  for (let i = t - 20; i < t; i++) {
    const x = get(i);
    if (x == null) return null;
    sum += x;
  }
  return now / (sum / 20);
}

/**
 * The most recent first close outside the band, within BB.breakLook sessions, with a squeeze (percentile <= 20%) on at
 * least one of the 5 sessions before: the registered break of 2026-12-14-bb-squeeze-direction-history, up or down.
 */
export function lastBreak(ser: BbSeries, upper: readonly (number | null)[], lower: readonly (number | null)[], pct: readonly (number | null)[], extras: ReadExtras = {}): BbBreak | null {
  const c = ser.c;
  const t = c.length - 1;
  const s50 = sma(c, 50);
  for (let i = t; i >= Math.max(1, t - BB.breakLook + 1); i--) {
    const u = upper[i], up = upper[i - 1], l = lower[i], lp = lower[i - 1];
    if (u == null || up == null || l == null || lp == null) continue;
    const upBreak = c[i] > u && c[i - 1] <= up;
    const downBreak = c[i] < l && c[i - 1] >= lp;
    if (!upBreak && !downBreak) continue;
    let was = false;
    for (let k = i - BB.squeezeBefore; k <= i - 1; k++) if (k >= 0 && pct[k] != null && pct[k]! <= BB.squeezeAt) was = true;
    if (!was) continue;
    let trend: boolean | null = null;
    if (extras.spy && i >= 63 && s50[i] != null) {
      const s0 = spyAt(extras.spy, ser.d[i]);
      const s63 = spyAt(extras.spy, ser.d[i - 63]);
      trend = s0 != null && s63 != null ? c[i] > s50[i]! && c[i] / c[i - 63] - 1 - (s0 / s63 - 1) > 0 : null;
    }
    return { dir: upBreak ? "up" : "down", day: ser.d[i], ago: t - i, volX: breakVolumeX(ser.d, i, extras.vol), trend };
  }
  return null;
}

/** Mean close x volume over the last 20 sessions (matched by date); null without 20 stored volumes. */
function dollarVolume20(ser: BbSeries, vol: VolSeries | null | undefined): number | null {
  if (!vol) return null;
  const at = new Map<string, number | null>();
  vol.d.forEach((day, i) => at.set(day, vol.v[i]));
  const t = ser.c.length - 1;
  if (t < 19) return null;
  let sum = 0;
  for (let i = t - 19; i <= t; i++) {
    const x = at.get(ser.d[i]);
    if (x == null || !Number.isFinite(x) || x < 0) return null;
    sum += x * ser.c[i];
  }
  return sum / 20;
}

/**
 * The reading on the series' last bar, or why there is none. Every bar of `c` is a close (the stored union has no
 * gaps); `day` must be the last stored day. `minPrice` is the list's $5 floor (0 for coins and futures, whose prices
 * are not share prices).
 */
export function readingOf(ser: BbSeries, day: string, extras: ReadExtras = {}, minPrice: number = BB.minPrice): { ok: true; r: BbReading } | { ok: false; why: "not today" | "short" | "under5" | "suspect" } {
  const t = ser.c.length - 1;
  if (t < 0 || ser.d[t] !== day) return { ok: false, why: "not today" };
  if (!(ser.c[t] >= minPrice) || !(ser.c[t] > 0)) return { ok: false, why: "under5" };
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
  const close = ser.c[t];
  const upper = b.upper[t]!, lower = b.lower[t]!, mid = b.mid[t]!;
  const brk = lastBreak(ser, b.upper, b.lower, p, extras);
  return { ok: true, r: { close, width, pct, days, pctB, upper, mid, lower, toUpper: (upper - close) / close, toLower: (close - lower) / close, brk, dv20: dollarVolume20(ser, extras.vol) } };
}

/** Whether the BUY rule's conditions hold, else the first that does not, in a few words. */
export function ruleCheck(r: BbReading, kind: BbKind = "stock"): { met: true } | { met: false; why: string } {
  const b = r.brk;
  if (b === undefined) return { met: false, why: "break not read (older stored view)" };
  if (!b) return { met: false, why: r.pct <= BB.squeezeAt ? "in a squeeze, no break yet" : `no squeeze break in ${BB.breakLook} sessions` };
  if (b.dir === "down") return { met: false, why: `broke down on ${b.day}` };
  if (b.ago > BB.freshAgo) return { met: false, why: `broke up ${b.ago} sessions ago (BUY reads for ${BB.freshAgo + 1} sessions)` };
  if (r.mid != null && !(r.close > r.mid)) return { met: false, why: "broke up, then fell back below the middle band" };
  if (b.volX == null) return { met: false, why: "broke up; volume on the break not stored" };
  if (b.volX < BB.volumeX) return { met: false, why: `broke up on ${b.volX.toFixed(1)}x volume (needs ${BB.volumeX}x)` };
  if (b.trend == null) return { met: false, why: "broke up; trend not read (SPY's closes missing)" };
  if (!b.trend) return { met: false, why: "broke up against the trend (below its 50-day average or weaker than SPY)" };
  if (kind !== "stock" && kind !== "etf") return { met: false, why: "rule tested on US stocks only" };
  if (r.close < BB.minPrice) return { met: false, why: `under $${BB.minPrice} (the test read $${BB.minPrice} and up)` };
  if (r.dv20 != null && r.dv20 < BB.minDollarVolume) return { met: false, why: "under $20M traded a day (the test's floor)" };
  return { met: true };
}

export const BREAK_RULE_ID = "2026-12-19-catboll-squeeze-volume-break-history";
export const BREAK_RULE_NAME = "Squeeze break on 1.5x volume with the trend";

/**
 * The row's BUY / NOT A BUY through signals1's verdictOf (not a fork). A row meeting the rule is handed over as a firing
 * board rule with its record: a passing record reads BUY; "not tested yet" or a failed record reads NOT A BUY with
 * verdictOf's reason (the failed relative's kill clause bars a direction word before a pass). A row not meeting the
 * rule reads NOT A BUY with the first condition that fails.
 */
export function bbVerdict(r: BbReading, record: RuleRecord, kind: BbKind = "stock"): { v: VerdictCode; why: string; met: boolean } {
  const check = ruleCheck(r, kind);
  if (check.met) {
    const card = cardReading(null, [{ id: BREAK_RULE_ID, name: BREAK_RULE_NAME, record }], record);
    const v = verdictOf(card, null, null);
    const why = v.buy ? "" : record.tested ? `meets the breakout rule; ${v.reason}` : "meets the breakout rule; its test has not run yet";
    return { v: v.code, why, met: true };
  }
  const none: RuleReading = { reading: "none", why: check.why, score: 0 };
  const v = verdictOf(cardReading(none, [], record), none, null);
  return { v: v.code, why: check.why, met: false };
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

export type ViewOpts = {
  /** The BUY rule's record the verdicts are read with (default: not tested yet). */
  record?: RuleRecord;
  /** SPY's closes by session, for the trend filter, and where they came from. */
  spy?: ReadonlyMap<string, number> | null;
  spyFrom?: string | null;
  /** catboll coverage: read every stored series, naming those outside `markets` with this (null: the symbol alone). */
  everyStored?: boolean;
  nameOf?: (s: string) => { n: string; sec: string; k: BbKind } | null;
};

const asVol = (x: readonly number[] | VolSeries | undefined): { list: readonly number[]; ser: VolSeries | null } =>
  !x ? { list: [], ser: null } : Array.isArray(x) ? { list: x as readonly number[], ser: null } : { list: ((x as VolSeries).v.filter((v) => v != null) as number[]), ser: x as VolSeries };

/** The whole view from the stored closes (and stored volumes where there are any). */
export function buildView(series: ReadonlyMap<string, BbSeries>, markets: readonly Market[], day: string, volumes: ReadonlyMap<string, readonly number[] | VolSeries>, now: Date, fallback: VolumeFallback = new Map(), opts: ViewOpts = {}): BbView {
  const info = new Map(markets.map((m) => [m.s, m]));
  const record = opts.record ?? untestedBreak();
  const rows: BbRow[] = [];
  let scanned = 0, short = 0, under5 = 0, suspect = 0;
  for (const [s, ser] of series) {
    const m = info.get(s);
    const other = !m && opts.everyStored ? opts.nameOf?.(s) ?? { n: s, sec: "", k: "stock" as BbKind } : null;
    if (!m && !other) continue;
    const vols = asVol(volumes.get(s));
    const got = readingOf(ser, day, { vol: vols.ser, spy: opts.spy ?? null });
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
    const own = meanVolume20(vols.list);
    const alt = own == null ? fallback.get(s) : undefined;
    const k: BbKind = other?.k ?? "stock";
    const verdict = bbVerdict(got.r, record, k);
    rows.push({ s, n: m?.n ?? other!.n, sec: m?.sec ?? other!.sec, k, ...got.r, v: verdict.v, why: verdict.why, vol20: own ?? (alt && Number.isFinite(alt.v) && alt.v > 0 ? alt.v : null), ...(own == null && alt && Number.isFinite(alt.v) && alt.v > 0 ? { volFrom: `FINRA ${alt.day}` } : {}) });
  }
  rows.sort(byTightest);
  const tight = rows.slice(0, BB.keep);
  const isBuy = (r: BbRow) => r.v === 1 || r.v === 2;
  const met = (r: BbRow) => ruleCheck(r, r.k).met;
  const extra = rows.slice(BB.keep).filter((r) => r.brk).sort((a, b) => Number(isBuy(b)) - Number(isBuy(a)) || Number(met(b)) - Number(met(a)) || (a.brk!.ago - b.brk!.ago) || byTightest(a, b)).slice(0, BB.keepExtra);
  return {
    shape: BB_VIEW_SHAPE,
    day,
    builtAt: now.toISOString(),
    scanned,
    eligible: rows.length,
    short,
    under5,
    suspect,
    inSqueeze: rows.filter((r) => r.pct <= BB.squeezeAt).length,
    rows: tight.map(roundRow),
    extra: extra.map(roundRow),
    broke: { up: rows.filter((r) => r.brk?.dir === "up").length, down: rows.filter((r) => r.brk?.dir === "down").length, ruleMet: rows.filter(met).length, buy: rows.filter(isBuy).length },
    record,
    spyFrom: opts.spy ? opts.spyFrom ?? "stored" : null,
  };
}

/** The BUY rule's record before its run (no results file): not tested yet. */
export const untestedBreak = (): RuleRecord => ({ registerId: BREAK_RULE_ID, tested: false, verdict: "not tested yet", hit: null, baseHit: null, cases: null, effect: null, horizon: "10 trading days", judged: null });

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const r4 = (x: number | undefined) => (x == null ? x : Math.round(x * 1e4) / 1e4);
const sig = (x: number | undefined) => (x == null ? x : Number(x.toPrecision(7)));
const roundRow = (r: BbRow): BbRow => ({
  ...r,
  width: r6(r.width), pct: r6(r.pct), pctB: r6(r.pctB), vol20: r.vol20 == null ? null : Math.round(r.vol20),
  upper: sig(r.upper), mid: sig(r.mid), lower: sig(r.lower), toUpper: r4(r.toUpper), toLower: r4(r.toLower),
  dv20: r.dv20 == null ? r.dv20 : Math.round(r.dv20),
  brk: r.brk ? { ...r.brk, volX: r.brk.volX == null ? null : Math.round(r.brk.volX * 100) / 100 } : r.brk,
});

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

/**
 * tabs13 stage b (2026-12-20): what the "Vol on break" cell says when there is no ratio. On the live Bollinger list
 * (live check 50596699228) the column was a bare dash on all 50 rows: 36 had no break to measure, and the other 14 broke
 * on a stock whose daily volumes are not stored (each shows FINRA's average daily volume, marked F, which has no
 * break-day figure). The cell now says which, and the hover says what it means for the BUY rule.
 */
export function volXGap(r: Pick<BbRow, "brk" | "volFrom">): { text: string; title: string } | null {
  if (!r.brk) return { text: "no break", title: `No first close outside the band after a squeeze in the last ${BB.breakLook} sessions, so there is no break-day volume to compare.` };
  if (r.brk.volX != null) return null;
  const rule = r.brk.dir === "up" ? ` The BUY rule needs ${BB.volumeX}x, so this break reads NOT A BUY for want of it.` : "";
  return r.volFrom
    ? { text: "not stored", title: `Daily volumes for this stock are not stored: only FINRA's average daily volume (${r.volFrom}), which has no figure for the break day.${rule}` }
    : { text: "not stored", title: `The break day and the 20 sessions before it do not all have a stored volume, so the break's volume is not compared with its usual.${rule}` };
}

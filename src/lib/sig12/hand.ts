// sig12 (buy signals and indicators, round 12 of 40): two read-only checks, worked out by code that shares nothing with
// the figures it checks (no import from screen-all.ts, indicators.ts, formulas2/spikes.ts or screener-every.ts).
//
// 1. Screen everything's history fields (screen-all.server.ts computeHistory, kept in kv "screen-all-history"): the
//    3-month change, this year's change, the distance below the 1-year high, Wilder's RSI over 14 changes and the usual
//    daily swing, worked out a second time from the stock's stored closes, as the page states them:
//      history  the long store's closes on today's share basis (close x adj_factor) when the long store reaches the
//               newest scanned session, else the nightly scan's closes with the recorded splits applied; the last 380
//               calendar days; a one-session spike (more than 3x above, or below, both neighbours) left out unless
//               another store confirmed that close;
//      ret63    the newest close against the 64th newest;
//      ytd      the newest close against the last close before 1 January of the newest session's year;
//      off52    the newest close against the highest of the newest 252 closes, read only with 240 closes kept;
//      rsi14    Wilder's RSI over the newest 100 closes (seeded with the plain mean of the first 14 changes; a flat run
//               reads 50; no losses reads 100), read only with 14 changes among the newest 14 closes;
//      swing    the mean absolute day move of the scan's newest 14 rows of the last 40 calendar days.
//    The swing is also worked out from the history's closes (spikes left out, as every other usual move is): a
//    description beside the shown figure, not a second rule.
// 2. Blank-check (SPAC-like) listings that the Screener reads BUY: trust shares near the cash held in trust drift up a
//    few tenths of a percent a month with almost no swing, which an uptrend rule reads as strength. The count names
//    each such BUY, whether a forward record holds it, and the newest Best buys and Opportunities records' members.

export type HistBar = { day: string; close: number };
export type HandHistory = { kept: number; lastClose: number | null; ret63: number | null; ytd: number | null; off52: number | null; rsi14: number | null; swing: number | null; swingFromCloses: number | null; spikesLeftOut: string[] };
export const HAND_FIELDS = ["ret63", "ytd", "off52", "rsi14", "swing"] as const;
export type HandField = (typeof HAND_FIELDS)[number];

const SPIKE_TIMES = 3;
const KEEP_FOR_HIGH = 240;
const HIGH_SESSIONS = 252;
const RSI_CLOSES = 100;
const RSI_N = 14;
const SWING_ROWS = 14;
const SWING_DAYS = 40;
const HISTORY_DAYS = 380;

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The days of the interior one-session spikes of a day-sorted series, less the confirmed ones. */
export function spikesOf(bars: readonly HistBar[], confirmed: readonly string[] = []): string[] {
  const ok = new Set(confirmed);
  const out: string[] = [];
  for (let i = 1; i + 1 < bars.length; i++) {
    const p = bars[i - 1].close;
    const c = bars[i].close;
    const q = bars[i + 1].close;
    if (!(p > 0 && c > 0 && q > 0)) continue;
    const up = c > SPIKE_TIMES * p && c > SPIKE_TIMES * q;
    const down = c * SPIKE_TIMES < p && c * SPIKE_TIMES < q;
    if ((up || down) && !ok.has(bars[i].day)) out.push(bars[i].day);
  }
  return out;
}

/** Wilder's RSI of the last close of a series (oldest first), by hand. */
export function wilderByHand(closes: readonly number[], n = RSI_N): number | null {
  const c = closes.filter((x) => Number.isFinite(x) && x > 0);
  if (c.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    gain = (gain * (n - 1) + (d > 0 ? d : 0)) / n;
    loss = (loss * (n - 1) + (d < 0 ? -d : 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/**
 * The five fields from one stock's history (day-sorted, on one share basis, the last 380 calendar days or more; extra
 * days are cut here) and the scan's own day moves (day, ret1) for the swing.
 */
export function historyByHand(a: { newest: string; bars: readonly HistBar[]; scanMoves: ReadonlyArray<{ day: string; ret1: number | null }>; confirmed?: readonly string[] }): HandHistory {
  const from = addDays(a.newest, -HISTORY_DAYS);
  const window = a.bars.filter((b) => b.day > from && b.day <= a.newest).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
  const spikes = spikesOf(window, a.confirmed ?? []);
  const out = new Set(spikes);
  const hist = window.filter((b) => !out.has(b.day));
  const n = hist.length;
  const at = (fromNewest: number): number | null => (n - fromNewest >= 0 ? hist[n - fromNewest].close : null);
  const last = at(1);
  const c63 = at(64);
  const before = hist.filter((b) => b.day < `${a.newest.slice(0, 4)}-01-01`);
  const cy = before.length ? before[before.length - 1].close : null;
  const top = hist.slice(-HIGH_SESSIONS).reduce((m, b) => Math.max(m, b.close), -1);
  // computeHistory's count of changes: the newest 14 closes, each with a close before it in the history.
  const changes = Math.min(SWING_ROWS, Math.max(0, n - 1));
  const scan = a.scanMoves.filter((m) => m.day > addDays(a.newest, -SWING_DAYS) && m.day <= a.newest).sort((x, y) => (x.day < y.day ? 1 : -1)).slice(0, SWING_ROWS);
  const scanVals = scan.map((m) => m.ret1).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const recent = hist.filter((b) => b.day > addDays(a.newest, -SWING_DAYS));
  const fromCloses: number[] = [];
  for (let i = recent.length - 1; i >= 1 && fromCloses.length < SWING_ROWS; i--) fromCloses.push(Math.abs(recent[i].close / recent[i - 1].close - 1));
  return {
    kept: n,
    lastClose: last,
    ret63: last != null && c63 != null && c63 > 0 ? last / c63 - 1 : null,
    ytd: last != null && cy != null && cy > 0 ? last / cy - 1 : null,
    off52: last != null && top > 0 && n >= KEEP_FOR_HIGH ? last / top - 1 : null,
    rsi14: changes >= RSI_N ? wilderByHand(hist.slice(-RSI_CLOSES).map((b) => b.close)) : null,
    swing: scanVals.length ? scanVals.reduce((s, x) => s + Math.abs(x), 0) / scanVals.length : null,
    swingFromCloses: fromCloses.length ? fromCloses.reduce((s, x) => s + x, 0) / fromCloses.length : null,
    spikesLeftOut: spikes,
  };
}

export type FieldCheck = { field: HandField; shown: number | null; hand: number | null; state: "same" | "differs" | "blank both" | "shown only" | "hand only"; diff: number | null };

/** Each field: the shown figure against the hand one. RSI within 1e-6 points, the rest within 1e-9. */
export function compareFields(shown: Partial<Record<HandField, number>> | null | undefined, hand: HandHistory): FieldCheck[] {
  return HAND_FIELDS.map((field) => {
    const s = shown && typeof shown[field] === "number" && Number.isFinite(shown[field]) ? (shown[field] as number) : null;
    const h = hand[field];
    if (s == null && h == null) return { field, shown: s, hand: h, state: "blank both", diff: null };
    if (s == null) return { field, shown: s, hand: h, state: "hand only", diff: null };
    if (h == null) return { field, shown: s, hand: h, state: "shown only", diff: null };
    const diff = s - h;
    return { field, shown: s, hand: h, state: Math.abs(diff) <= (field === "rsi14" ? 1e-6 : 1e-9) ? "same" : "differs", diff };
  });
}

// ------------------------------------------------------------------ blank-check listings

/**
 * A blank-check company by its listed name: "Acquisition" anywhere in it ("Armada Acquisition Corp. III",
 * "KRAKacquisition Corp", "Jones Ventures INTL Acquisition1 Corp"), "... Merger Corp", "SPAC" or "blank check"; never a
 * fund ("SPAC and New Issue ETF"). Of the 13,274 rows of the listed directory (listed-directory-data.ts) the rule
 * marks 763 (254 shares, 244 units, 158 warrants, 107 rights; the corpus the name rule was written on). A name alone does not make a
 * row a trust share: a company that merged keeps the name for a while, so the count also reads the price band.
 */
export const BLANK_CHECK_NAME = /acquisition|\bmerger\s+corp|\bspac\b|\bblank[- ]check\b/i;
const FUND_NAME = /\b(etf|fund)\b/i;
/** Trust shares: a cash value of $10 a share at the listing, plus the interest earned since (about $10 to $12.50 now). */
export const TRUST_LOW = 9.5;
export const TRUST_HIGH = 12.5;

export const blankCheckName = (name: string | null | undefined): boolean => BLANK_CHECK_NAME.test(String(name ?? "")) && !FUND_NAME.test(String(name ?? ""));
export const inTrustBand = (close: number | null | undefined): boolean => typeof close === "number" && Number.isFinite(close) && close >= TRUST_LOW && close <= TRUST_HIGH;

export type BlankRow = { symbol: string; name: string; close: number | null; verdict: number | null; kind: string; inScan: boolean; liquidity: string | null; outside: boolean; ret20: number | null; z: number | null };
export type BlankCount = {
  day: string | null;
  rows: number;
  buys: number;
  blankNamed: number;
  blankNamedBuys: number;
  trustBandBuys: number;
  /** Of the BUYs named and priced like trust shares: outside any record, described only (thin), or under a forward record. */
  byStatus: { outside: number; described: number; forward: number };
  /** The share of the trust-band BUYs whose 20-session move is within 2%: what an uptrend on a near-flat price looks like. */
  flat20: number;
  /** BUYs in the trust band with a 20-session move within 2% whose name the rule does not mark (what the name rule may miss). */
  flatUnnamedBuys: number;
  inRecords: Record<string, { slot: string | null; members: string[] }>;
  names: Array<[string, string, number | null, string, number | null]>;
};

export function countBlankChecks(day: string | null, rows: readonly BlankRow[], records: Record<string, { slot: string | null; symbols: ReadonlySet<string> }>, keep = 80): BlankCount {
  const buy = (r: BlankRow) => r.verdict === 1 || r.verdict === 2;
  const flat = (r: BlankRow) => typeof r.ret20 === "number" && Math.abs(r.ret20) <= 0.02;
  const named = rows.filter((r) => blankCheckName(r.name));
  const trust = named.filter((r) => buy(r) && inTrustBand(r.close));
  const status = (r: BlankRow): "outside" | "described" | "forward" => (r.outside || (!r.inScan && r.kind !== "stock" && r.kind !== "adr") ? "outside" : !r.inScan && r.liquidity !== "liquid" ? "described" : "forward");
  const byStatus = { outside: 0, described: 0, forward: 0 };
  for (const r of trust) byStatus[status(r)] += 1;
  const inRecords: BlankCount["inRecords"] = {};
  for (const [kind, rec] of Object.entries(records)) inRecords[kind] = { slot: rec.slot, members: trust.filter((r) => rec.symbols.has(r.symbol)).map((r) => r.symbol).sort() };
  return {
    day,
    rows: rows.length,
    buys: rows.filter(buy).length,
    blankNamed: named.length,
    blankNamedBuys: named.filter(buy).length,
    trustBandBuys: trust.length,
    byStatus,
    flat20: trust.filter(flat).length,
    flatUnnamedBuys: rows.filter((r) => buy(r) && inTrustBand(r.close) && flat(r) && !blankCheckName(r.name) && (r.kind === "stock" || r.kind === "adr")).length,
    inRecords,
    names: trust.slice(0, keep).map((r) => [r.symbol, r.name, r.close, status(r), r.ret20]),
  };
}

/** Every string of a stored record's detail that is a listed symbol of the given set (records store symbols as strings). */
export function symbolsIn(detail: unknown, wanted: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || v == null) return;
    if (typeof v === "string") {
      if (wanted.has(v)) out.add(v);
      return;
    }
    if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) walk(x, depth + 1);
  };
  walk(typeof detail === "string" ? safeJson(detail) : detail, 0);
  return out;
}
const safeJson = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

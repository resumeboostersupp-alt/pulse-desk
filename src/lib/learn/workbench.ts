// learn3 stage C (learn4-brief.md item 1; owner 2026-12-20: "upgrade how we handle and analyze this data for the best
// indicators and buy signals"): the indicator workbench. One point-in-time feature table joining each stock's clean
// closes (the learn export after the second-source split check and the split repair) with its event data. Every value
// is a stamp {m, k, v}: m the session it is about, k the first session at whose close it was public (never earlier),
// v the value. A reader asks for a feature AS OF a session and gets only stamps with k at or before it. Pure: no I/O.

export const WB_VERSION = 1;
export const WB = {
  /** An earnings report is one event per this many sessions: a second date inside it (the calendar and the 8-K for the
   * same report) is the same event. */
  earnSame: 5,
  insiderDays: 30,
  /** Two short-interest reports more than this many calendar days apart are not compared. */
  siMaxGapDays: 45,
  /** FINRA publishes short interest about 7 business days after the settlement date (wl-challengers S.finraLag). */
  finraLag: 8,
  /** Relative-strength lookback (sessions): the 6-month return beside SPY's. */
  rel: 126,
  /** How long a stamp stays fresh for a reader (sessions). */
  fresh: { earnGap: 60, insiderBuys30: 60, siChange: 30 } as Record<string, number>,
  /** Values past these are outliers (counted by the coverage report and the quality check, never silently clipped). */
  bounds: { earnGap: [-0.9, 3], insiderBuys30: [1, 50], siChange: [-0.99, 20] } as Record<string, readonly [number, number]>,
} as const;

export type Stamp = { m: number; k: number; v: number };
export const STAMPED = ["earnGap", "insiderBuys30", "siChange"] as const;
export type Stamped = (typeof STAMPED)[number];
/** Features the brief names that the stores cannot give point in time, with the reason (reported, never tested). */
export const NOT_POINT_IN_TIME: Record<string, string> = {
  analystRevisions: "The site stores the latest analyst reading per stock (kv analyst-target:*, analyst-insider) with no dated history; dated upgrades and downgrades exist only in the headlines stored since December 2026 (news_items), weeks, not years, so an upgrade cluster has no history to test. Its forward record is 2026-12-13-sentiment3-analyst-trend-forward.",
  earningsSurprise: "No stored history of consensus forecasts beside reported results for the whole period, so the surprise is measured by the price reaction (earnGap), not by the forecast miss.",
};

/** Series arrays: `at[m]` the series index at master session m (-1 when the stock has no close that session). */
export type Series = { at: ArrayLike<number>; c: ArrayLike<number> };

const ret = (s: Series, m0: number, m1: number): number => {
  const i = s.at[m0], j = s.at[m1];
  return i >= 0 && j >= 0 && s.c[i] > 0 ? s.c[j] / s.c[i] - 1 : Number.NaN;
};

/**
 * Earnings reaction: the stock's return minus SPY's over the report's reaction window. `timed` events (an 8-K item 2.02
 * dated by its acceptance time: the first session whose close could reflect it) use the close before that session to
 * its close; calendar dates with no time (before the open or after the close) use the close before the date to the close
 * of the session after it, so both cases are inside the window. Knowable at the window's last close. One event per
 * report: a date within WB.earnSame sessions of an earlier one is dropped (timed dates sort first on a tie).
 */
export function earnGapStamps(s: Series, spy: ArrayLike<number>, events: ReadonlyArray<{ m: number; timed: boolean }>, n: number): Stamp[] {
  const ev = [...events].filter((e) => e.m > 0 && e.m < n).sort((a, b) => a.m - b.m || Number(b.timed) - Number(a.timed));
  const out: Stamp[] = [];
  let last = -Infinity;
  for (const e of ev) {
    if (e.m - last < WB.earnSame) continue;
    const m0 = e.m - 1, m1 = e.timed ? e.m : e.m + 1;
    if (m1 >= n) continue;
    const r = ret(s, m0, m1);
    if (!Number.isFinite(r) || !(spy[m0] > 0) || !(spy[m1] > 0)) continue;
    last = e.m;
    out.push({ m: e.m, k: m1, v: r - (spy[m1] / spy[m0] - 1) });
  }
  return out;
}

/** Insider buying: on each open-market purchase session, how many purchase records were public in the 30 calendar days
 * up to it (itself included). `days[m]` the master session's day number (days since 1970). */
export function insiderStamps(buys: readonly number[], days: ArrayLike<number>): Stamp[] {
  const b = [...buys].sort((x, y) => x - y);
  const out: Stamp[] = [];
  let lo = 0;
  for (let q = 0; q < b.length; q++) {
    while (days[b[q]] - days[b[lo]] >= WB.insiderDays) lo++;
    out.push({ m: b[q], k: b[q], v: q - lo + 1 });
  }
  return out;
}

/** Short interest: days to cover against the report before it (dtc / previous - 1), from the settlement session; public
 * WB.finraLag sessions later. Reports given as [settlement master session, days to cover]; `prev` the earlier report's. */
export function siStamps(reports: ReadonlyArray<readonly [number, number]>, days: ArrayLike<number>, n: number): Array<Stamp & { prev: number }> {
  const r = [...reports].filter((x) => x[1] >= 0 && Number.isFinite(x[1])).sort((a, b) => a[0] - b[0]);
  const out: Array<Stamp & { prev: number }> = [];
  for (let q = 1; q < r.length; q++) {
    const [m0, d0] = r[q - 1], [m, d] = r[q];
    if (m === m0 || !(d0 > 0) || days[m] - days[m0] > WB.siMaxGapDays) continue;
    const k = m + WB.finraLag;
    if (k >= n) continue;
    out.push({ m, k, v: d / d0 - 1, prev: d0 });
  }
  return out;
}

/** The latest stamp public at session m's close (k <= m) and at most maxAge sessions old, or null. Stamps sorted by k. */
export function asOf(stamps: readonly Stamp[], m: number, maxAge: number): Stamp | null {
  let lo = 0, hi = stamps.length;
  while (lo < hi) { const md = (lo + hi) >> 1; if (stamps[md].k <= m) lo = md + 1; else hi = md; }
  const s = lo > 0 ? stamps[lo - 1] : null;
  return s && m - s.k <= maxAge ? s : null;
}

/** Relative strength at m: the stock's WB.rel-session return minus SPY's (price only, knowable at m's close). */
export function relAt(s: Series, spy: ArrayLike<number>, m: number): number {
  if (m - WB.rel < 0) return Number.NaN;
  const r = ret(s, m - WB.rel, m);
  return Number.isFinite(r) && spy[m - WB.rel] > 0 ? r - (spy[m] / spy[m - WB.rel] - 1) : Number.NaN;
}

export const byKnown = (a: Stamp, b: Stamp) => a.k - b.k || a.m - b.m;

export type Coverage = {
  feature: string; series: number; stamps: number; first: number | null; last: number | null;
  /** Share of (stock, month-end) pairs, among stocks with a close then, where the feature has a fresh value. */
  freshShare: number | null; outliers: number; lookAhead: number;
  /** Sessions from the newest stamp of any stock to the panel's last session. */
  staleSessions: number | null;
};

/** The coverage report of one feature over all series. `monthEnds` master sessions; `has(series, m)` a close then. */
export function coverage(feature: Stamped, all: ReadonlyArray<readonly Stamp[]>, monthEnds: readonly number[], has: (q: number, m: number) => boolean, n: number): Coverage {
  let series = 0, stamps = 0, outliers = 0, lookAhead = 0, first: number | null = null, last: number | null = null, pairs = 0, fresh = 0;
  const [lo, hi] = WB.bounds[feature];
  all.forEach((st, q) => {
    if (st.length) series++;
    stamps += st.length;
    for (const x of st) {
      if (x.k < x.m) lookAhead++;
      if (x.v < lo || x.v > hi) outliers++;
      if (first == null || x.k < first) first = x.k;
      if (last == null || x.k > last) last = x.k;
    }
    for (const m of monthEnds) {
      if (!has(q, m)) continue;
      pairs++;
      if (asOf(st, m, WB.fresh[feature]) != null) fresh++;
    }
  });
  return { feature, series, stamps, first, last, freshShare: pairs ? fresh / pairs : null, outliers, lookAhead, staleSessions: last == null ? null : n - 1 - last };
}

/** Rule for the feature-quality check (item 5): a feature is OFF when it went stale, lost coverage, or filled with outliers. */
export const QUALITY = { maxStaleSessions: 10, minCoverageOfBaseline: 0.5, maxOutlierShare: 0.01 } as const;
export type Quality = { feature: string; ok: boolean; reasons: string[] };

/** `baselineFresh`: the feature's fresh share in its recorded baseline (the workbench run), or null for none. */
export function quality(c: Pick<Coverage, "feature" | "stamps" | "freshShare" | "outliers" | "staleSessions" | "lookAhead">, baselineFresh: number | null): Quality {
  const reasons: string[] = [];
  if (!c.stamps) reasons.push("no values");
  if (c.lookAhead > 0) reasons.push(`${c.lookAhead} values dated before they were public`);
  if (c.staleSessions != null && c.staleSessions > QUALITY.maxStaleSessions) reasons.push(`newest value ${c.staleSessions} sessions old`);
  if (baselineFresh != null && c.freshShare != null && c.freshShare < QUALITY.minCoverageOfBaseline * baselineFresh) reasons.push(`covers ${(100 * c.freshShare).toFixed(1)}% of stocks, under half its usual ${(100 * baselineFresh).toFixed(1)}%`);
  if (c.stamps && c.outliers / c.stamps > QUALITY.maxOutlierShare) reasons.push(`${c.outliers} of ${c.stamps} values out of range`);
  return { feature: c.feature, ok: reasons.length === 0, reasons };
}

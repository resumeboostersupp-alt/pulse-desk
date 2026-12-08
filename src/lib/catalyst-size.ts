// How big a dated catalyst is likely to be for THIS stock (owner 2026-12-07: "We need to upgrade the way we identify
// good catalysts"). Pure: the size maths, the plain words, the ranking and filters, and the forward record's rows and
// tally. The history test (scripts/backtest-catalyst-size.mjs) imports the same maths, so the site shows exactly what
// was tested.
//
// Honest frame: catalysts predict the SIZE of a move (volatility), not its direction. A "good catalyst" here is an
// upcoming dated event likely to move this stock a lot. Per (stock, earnings report):
//   typical  M8 = the median move over the stock's last up to 8 reports (close the session before the report day to
//            close the session after it, so a report before the open and one after the close are measured alike);
//   vol      V = the standard deviation of the stock's last 20 daily log returns;
//   implied  the options market's straddle / price for the first stored expiry on or after the session after the
//            report (a move to that expiry, so it includes ordinary days too);
//   score    sqrt((m x M8^2 + 4 x (c x V)^2) / (m + 4)): the stock's own history shrunk toward its volatility scaled by c,
//            the typical report-to-volatility ratio (walk-forward in the test, frozen at its last value on the site).
// Register 2026-12-07-catalyst-size-history asks whether the score ranks realised report moves better than V alone and
// M8 alone; 2026-12-07-catalyst-size-forward records it before each report. Until a part passes every size figure says
// "Untested — shown as context".

export const SIZE_HISTORY_ID = "2026-12-07-catalyst-size-history";
export const SIZE_FORWARD_ID = "2026-12-07-catalyst-size-forward";
export const SIZE_UNTESTED = "Untested — shown as context";

export const SIZE_RULE = Object.freeze({
  maxEvents: 8,
  minEvents: 4,
  volDays: 20,
  shrink: 4,
  repeatDays: 20,
  minPrice: 1,
  minGroup: 30,
  tMin: 2,
  forwardFirst: "2026-12-08",
  forwardJudgeAt: 1500,
  forwardEnd: "2027-12-31",
  forwardMinGroups: 6,
});

// ------------------------------------------------------------------ small maths

export function median(a: readonly number[]): number | null {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function sampleSd(a: readonly number[]): number | null {
  if (a.length < 2) return null;
  const m = a.reduce((x, y) => x + y, 0) / a.length;
  const v = a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1);
  return Number.isFinite(v) ? Math.sqrt(v) : null;
}

/** V: the sd of the last `days` daily log returns of `closes` (oldest first, the last close is the newest). Null when a close is missing or not positive. */
export function volOf(closes: readonly number[], days: number = SIZE_RULE.volDays): number | null {
  if (closes.length < days + 1) return null;
  const tail = closes.slice(-(days + 1));
  if (!tail.every((c) => Number.isFinite(c) && c > 0)) return null;
  const r: number[] = [];
  for (let i = 1; i < tail.length; i++) r.push(Math.log(tail[i] / tail[i - 1]));
  return sampleSd(r);
}

/** A report's move: |ln(close after / close before)|. */
export function reportMove(before: number, after: number): number | null {
  return before > 0 && after > 0 && Number.isFinite(before) && Number.isFinite(after) ? Math.abs(Math.log(after / before)) : null;
}

/** M8 and m from a stock's past report moves, oldest first. */
export function typicalOf(moves: readonly number[]): { m8: number | null; m: number } {
  const last = moves.filter(Number.isFinite).slice(-SIZE_RULE.maxEvents);
  return { m8: median(last), m: last.length };
}

/** The registered blend. Null when neither part is known; with no history it is c x V; with no volatility, M8. */
export function sizeScore(m8: number | null, m: number, v: number | null, c: number): number | null {
  const hist = m8 != null && m > 0 ? m8 : null;
  const prior = v != null && v > 0 && c > 0 ? c * v : null;
  if (hist == null && prior == null) return null;
  if (hist == null) return prior;
  if (prior == null) return hist;
  return Math.sqrt((m * hist * hist + SIZE_RULE.shrink * prior * prior) / (m + SIZE_RULE.shrink));
}

/** Average ranks (1-based), ties share their mean rank. */
export function ranks(a: readonly number[]): number[] {
  const idx = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const out = new Array<number>(a.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}

/** Spearman rank correlation (average ranks for ties); null under 3 pairs or with no spread. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 3) return null;
  const rx = ranks(x.slice(0, n));
  const ry = ranks(y.slice(0, n));
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Of the ceil(10%) items ranked highest by `pred`, the share among the ceil(10%) largest `out`. Ties broken by position. */
export function topDecileHit(pred: readonly number[], out: readonly number[]): number | null {
  const n = Math.min(pred.length, out.length);
  if (n < 10) return null;
  const k = Math.ceil(n / 10);
  const top = (a: readonly number[]) => new Set(a.slice(0, n).map((v, i) => [v, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]).slice(0, k).map((p) => p[1]));
  const a = top(pred);
  const b = top(out);
  let hit = 0;
  for (const i of a) if (b.has(i)) hit++;
  return hit / k;
}

export type Gain = { mean: number | null; t: number | null; groups: number; halves: [number | null, number | null] };

/** Mean of per-group gains, t = mean / (sd / sqrt(groups)), and each half's mean (groups split at the median group, in order). */
export function gainStat(gains: readonly number[]): Gain {
  const g = gains.filter(Number.isFinite);
  const mean = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const m = mean(g);
  const sd = sampleSd(g);
  const half = Math.floor(g.length / 2);
  return { mean: m, t: m != null && sd != null && sd > 0 ? m / (sd / Math.sqrt(g.length)) : null, groups: g.length, halves: [mean(g.slice(0, half)), mean(g.slice(half))] };
}

/** A part holds when the mean gain is above 0 with t >= 2 and both halves are above 0. */
export const partHolds = (g: Gain): boolean => g.mean != null && g.mean > 0 && g.t != null && g.t >= SIZE_RULE.tMin && g.halves.every((h) => h != null && h > 0);

export type Scored = { group: string; move: number; score: number; vol: number; m8: number };

export type GroupedResult = {
  groups: number;
  events: number;
  rho: { score: number | null; vol: number | null; m8: number | null };
  hit: { score: number | null; vol: number | null; m8: number | null };
  vsVol: Gain;
  vsM8: Gain;
  partA: boolean;
  partB: boolean;
};

/** The registered test over scored events: per group (with at least SIZE_RULE.minGroup events) rho and hit rates, then the gains. */
export function judge(rows: readonly Scored[], minGroup: number = SIZE_RULE.minGroup): GroupedResult {
  const by = new Map<string, Scored[]>();
  for (const r of rows) by.set(r.group, [...(by.get(r.group) ?? []), r]);
  const keys = [...by.keys()].filter((k) => by.get(k)!.length >= minGroup).sort();
  const per = keys.map((k) => {
    const g = by.get(k)!;
    const move = g.map((r) => r.move);
    const col = (f: (r: Scored) => number) => g.map(f);
    return {
      n: g.length,
      rho: { score: spearman(col((r) => r.score), move), vol: spearman(col((r) => r.vol), move), m8: spearman(col((r) => r.m8), move) },
      hit: { score: topDecileHit(col((r) => r.score), move), vol: topDecileHit(col((r) => r.vol), move), m8: topDecileHit(col((r) => r.m8), move) },
    };
  });
  const avg = (a: Array<number | null>) => {
    const v = a.filter((x): x is number => x != null);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const gains = (other: "vol" | "m8") => per.filter((p) => p.rho.score != null && p.rho[other] != null).map((p) => (p.rho.score as number) - (p.rho[other] as number));
  const vsVol = gainStat(gains("vol"));
  const vsM8 = gainStat(gains("m8"));
  return {
    groups: keys.length,
    events: per.reduce((a, p) => a + p.n, 0),
    rho: { score: avg(per.map((p) => p.rho.score)), vol: avg(per.map((p) => p.rho.vol)), m8: avg(per.map((p) => p.rho.m8)) },
    hit: { score: avg(per.map((p) => p.hit.score)), vol: avg(per.map((p) => p.hit.vol)), m8: avg(per.map((p) => p.hit.m8)) },
    vsVol,
    vsM8,
    partA: partHolds(vsVol),
    partB: partHolds(vsM8),
  };
}

export const verdictOf = (a: boolean, b: boolean): "passed" | "passed in part" | "did not pass" => (a && b ? "passed" : a || b ? "passed in part" : "did not pass");

// ------------------------------------------------------------------ the live view per stock

/**
 * One stock's size row in kv "catalyst-size", compact: [typical M8, m, V, implied move or null, implied expiry or null,
 * score, last close or null, V's day or null]. Moves are fractions (0.041 = 4.1%).
 */
export type SizeRow = [number | null, number, number | null, number | null, string | null, number | null, number | null, string | null];

export type SizeInfo = { typical: number | null; m: number; vol: number | null; implied: number | null; impliedExpiry: string | null; score: number | null; close: number | null; volDay: string | null };

export const sizeOfRow = (r: SizeRow | null | undefined): SizeInfo | null =>
  r ? { typical: r[0], m: r[1], vol: r[2], implied: r[3], impliedExpiry: r[4], score: r[5], close: r[6], volDay: r[7] ?? null } : null;

/** The size the calendar ranks by and the chip shows: the score. */
export const expectedSize = (s: SizeInfo | null | undefined): number | null => s?.score ?? null;

/** "±4.1%" (or "±12%" from 10% up). */
export function pctMove(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const p = (Math.exp(x) - 1) * 100;
  return `±${p >= 10 ? p.toFixed(0) : p.toFixed(1)}%`;
}

/** Implied ÷ typical, or null. */
export const impliedRatio = (s: SizeInfo | null | undefined): number | null => (s?.implied != null && s.typical != null && s.typical > 0 ? s.implied / s.typical : null);

/** "typically moves ±4.1% (last 8), options imply ±5.0% to Dec 18" — the size half of the plain sentence. */
export function sizeWords(s: SizeInfo | null | undefined): string {
  if (!s) return "size –";
  const parts: string[] = [];
  if (s.typical != null && s.m > 0) parts.push(`typically moves ${pctMove(s.typical)} (last ${s.m})`);
  else parts.push("no past reports stored");
  if (s.implied != null) parts.push(`options imply ${pctMove(s.implied)}${s.impliedExpiry ? ` to ${shortDay(s.impliedExpiry)}` : ""}`);
  if (s.typical == null && s.vol != null) parts.push(`20-day volatility ${(s.vol * 100).toFixed(1)}% a day`);
  return parts.join(", ");
}

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** The chip's size words: "±6% typical", else "±6% expected" when only the volatility prior is known. */
export function chipSize(s: SizeInfo | null | undefined): string | null {
  if (!s) return null;
  if (s.typical != null && s.m > 0) return `${pctMove(s.typical)} typical`;
  if (s.score != null) return `${pctMove(s.score)} expected`;
  return null;
}

// ------------------------------------------------------------------ ranking and filters

export type SizedEvent = { symbol: string; kind: string; date: string; days: number; confidence: string; size: SizeInfo | null };

export type SizeFilter = { kinds?: readonly string[] | null; minSize?: number | null; maxDays?: number | null; under10?: boolean };

/** Filter, then order by expected size (largest first; unknown size last, by date), then date. */
export function rankBySize<T extends SizedEvent>(list: readonly T[], f: SizeFilter = {}): T[] {
  const out = list.filter((e) => {
    if (f.kinds?.length && !f.kinds.includes(e.kind)) return false;
    if (f.maxDays != null && e.days > f.maxDays) return false;
    const sz = expectedSize(e.size);
    if (f.minSize != null && f.minSize > 0 && (sz == null || sz < f.minSize)) return false;
    if (f.under10 && !(e.size?.close != null && e.size.close < 10)) return false;
    return true;
  });
  return out.sort((a, b) => {
    const x = expectedSize(a.size), y = expectedSize(b.size);
    if (x != null && y != null && x !== y) return y - x;
    if (x != null && y == null) return -1;
    if (x == null && y != null) return 1;
    return a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol);
  });
}

/**
 * Date confidence rules (shared with catalysts.ts): "confirmed" only when the company or two independent sources give
 * the same day; one vendor's date is "estimated"; an agency's published calendar is "scheduled"; a fixed rule
 * (third Friday, 180-day lock-up) is "computed" or "estimated" when the rule is an assumption. A size is shown for
 * either confirmed or estimated dates, with the word beside it.
 */
export function confidenceOfEarnings(sources: readonly string[], dates: readonly (string | null)[]): "confirmed" | "estimated" {
  const d = dates.filter((x): x is string => !!x);
  return sources.length >= 2 && d.length >= 2 && d.every((x) => x === d[0]) ? "confirmed" : "estimated";
}

// ------------------------------------------------------------------ the forward record (register 2026-12-07-catalyst-size-forward)

export type ForwardRow = {
  /** The session after whose close the row was written (S); the window is close S to close of the session after the report. */
  written: string;
  symbol: string;
  date: string;
  confirmed: boolean;
  m8: number | null;
  m: number;
  vol: number | null;
  implied: number | null;
  score: number | null;
  /** Filled once, at grading. */
  move?: number | null;
  gradedAt?: string;
  noPrice?: boolean;
};

export type ForwardTally = {
  written: number;
  graded: number;
  noPrice: number;
  confirmed: number;
  withImplied: number;
  result: GroupedResult | null;
  impliedRho: { implied: number | null; score: number | null; n: number };
  status: "running" | "passed" | "passed in part" | "did not pass" | "too few to tell";
  note: string;
};

/** Groups of the forward record: calendar month of the report date. */
export const monthOf = (d: string) => d.slice(0, 7);

export function forwardTally(rows: readonly ForwardRow[], today: string): ForwardTally {
  const graded = rows.filter((r) => typeof r.move === "number");
  const usable = graded.filter((r) => r.score != null && r.vol != null && r.m8 != null && r.m >= SIZE_RULE.minEvents);
  const scored: Scored[] = usable.map((r) => ({ group: monthOf(r.date), move: r.move as number, score: r.score as number, vol: r.vol as number, m8: r.m8 as number }));
  const result = scored.length ? judge(scored) : null;
  const withImp = graded.filter((r) => r.implied != null && r.score != null);
  const impliedRho = { implied: spearman(withImp.map((r) => r.implied as number), withImp.map((r) => r.move as number)), score: spearman(withImp.map((r) => r.score as number), withImp.map((r) => r.move as number)), n: withImp.length };
  const due = graded.length >= SIZE_RULE.forwardJudgeAt || today >= SIZE_RULE.forwardEnd;
  let status: ForwardTally["status"] = "running";
  if (due) status = !result || result.groups < SIZE_RULE.forwardMinGroups ? "too few to tell" : verdictOf(result.partA, result.partB);
  const r2 = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(2));
  const note =
    status === "running"
      ? `Collecting: ${graded.length} of ${SIZE_RULE.forwardJudgeAt.toLocaleString("en-US")} graded reports (or ${SIZE_RULE.forwardEnd}).${result && result.groups ? ` So far, not judged: rank correlation with the report move ${r2(result.rho.score)} for the score, ${r2(result.rho.vol)} for 20-day volatility, ${r2(result.rho.m8)} for the past median, over ${result.groups} month${result.groups === 1 ? "" : "s"}.` : ""}`
      : `${status}: rank correlation ${r2(result?.rho.score)} for the score against ${r2(result?.rho.vol)} (volatility) and ${r2(result?.rho.m8)} (past median).`;
  return {
    written: rows.length,
    graded: graded.length,
    noPrice: rows.filter((r) => r.noPrice).length,
    confirmed: rows.filter((r) => r.confirmed).length,
    withImplied: rows.filter((r) => r.implied != null).length,
    result,
    impliedRho,
    status,
    note,
  };
}

// ------------------------------------------------------------------ the two parts in plain words (math fix 2026-12-07)

export const SIZE_NET_ID = "2026-12-07-catalyst-size-partb-net";
type PartRes = { main: { rho: { score: number; vol: number; m8: number }; vsVol: { mean: number | null; t: number | null }; vsM8: { mean: number | null; t: number | null } }; parts: ReadonlyArray<{ id: string; ok: boolean }>; placebo: { vsM8: { mean: number | null; t: number | null } } };
type NetRes = { verdict: string; net: { mean: number | null; t: number | null }; gainReport: { mean: number | null }; gainNoReport: { mean: number | null }; groups: number; p: number | null; bhP: number | null } | null;

/**
 * The size score's standing, one line per part, for the visible part of the Catalysts tab (owner 2026-12-07: show both
 * parts; Part B with its caveat beside it and the net check beside that). Part A: beats 20-day volatility. Part B:
 * beats the stock's median past report move, but by more in no-report weeks, so it mostly measures general swing; the
 * net check (report-week gain minus no-report-week gain) is its own registered entry.
 */
export function sizePartLines(r: PartRes, net: NetRes): { partA: string; partB: string; caveat: string; net: string | null } {
  const f = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(3));
  const t = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(1));
  const ok = (id: string) => r.parts.find((p) => p.id === id)?.ok === true;
  return {
    partA: `Part A, ${ok("A") ? "passed" : "did not pass"}: the size score ranks report moves better than 20-day volatility alone (rank correlation ${f(r.main.rho.score)} against ${f(r.main.rho.vol)}; gain ${f(r.main.vsVol.mean)}, t ${t(r.main.vsVol.t)}).`,
    partB: `Part B, ${ok("B") ? "passed" : "did not pass"}: it also ranks them better than the stock's median past report move alone (${f(r.main.rho.score)} against ${f(r.main.rho.m8)}; gain ${f(r.main.vsM8.mean)}, t ${t(r.main.vsM8.t)}).`,
    caveat: `But the same score beats the median past move by even more in weeks with no report (gain ${f(r.placebo.vsM8.mean)}, t ${t(r.placebo.vsM8.t)}), so Part B mostly measures how much a stock swings in general, not the report.`,
    net: net
      ? `Net check (${SIZE_NET_ID}), ${net.verdict}: report-week gain ${f(net.gainReport.mean)} minus no-report-week gain ${f(net.gainNoReport.mean)} = ${f(net.net.mean)} (t ${t(net.net.t)}, ${net.groups} quarters${net.p != null ? `, randomization p ${net.p >= 0.9995 ? "1.00" : net.p.toFixed(3)}` : ""}). ${net.verdict === "passed" ? "The edge over past report moves belongs to report weeks." : "So the size ranking's tested edge is Part A's: it beats 20-day volatility."}`
      : null,
  };
}

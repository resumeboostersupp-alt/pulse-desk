/**
 * Swing round 2, the live list's pure parts (register 2026-12-08-sw2-ensemble-forward): the close-only prescreen, a
 * candidate's row from its bars and the frozen model, the forward record's rows, grading and the tally. No database,
 * network or clock; swing2.server.ts does the reads and writes with these, and the page reads their shapes.
 */
import { neweyWestT } from "./harness.ts";
import { tradeAt } from "./swing-rules.ts";
import * as S from "./swing2.ts";

export const FIRST_RECORD_DAY2 = "2026-12-09";
export const JUDGE_SESSIONS = 60;
export const JUDGE_DAY2 = "2027-12-31";
export const MIN_SESSIONS_AT_JUDGE = 30;
/** Symbols read once a session for the context readings. */
export const CONTEXT_SYMBOLS = [...S.SECTOR_FUNDS, "^VIX", "HYG", "IEF", "^TNX"] as const;

export type Series = { d: string[]; c: number[] };

export type Cand2 = {
  s: string;
  n: string;
  sec: string;
  /** Market value in $ millions when the universe file has it. */
  cap: number | null;
  day: string;
  close: number;
  atr: number;
  stop: number;
  target: number;
  dv: number;
  /** The ensemble's calibrated chance that the reference target (3 ATR) is reached before the stop (2 ATR) within 20 sessions; `raw` ranks. */
  p: number;
  raw: number;
  /** The close-only baseline's chance (what chose the stock for reading). */
  baseP: number;
  rank: number;
  top: boolean;
  score: number;
  parts: Array<{ id: string; name: string; got: number; max: number }>;
  engines: Array<{ id: S.EngineId; p: number }>;
  firing: S.Family2Id[];
  confirm: boolean;
  reasons: string[];
  against: string[];
  /** Calibrated chances by HORIZON_TARGETS id. */
  horizons: Record<string, number>;
  /** Expected 20-session return and its 80% interval. */
  ret: { exp: number; lo: number; hi: number } | null;
  /** Expected 20-session swing: the standard deviation of the 20-session return implied by HAR. */
  swing20: number | null;
  /** The next report date on file, and whether it falls inside the 20-session window (28 calendar days). */
  earn: string | null;
  earnIn: boolean;
  earnRead: boolean;
  /** Every reading (FEATURES order), null when not read. */
  values: Array<number | null>;
  /** The last bar of the chart read, to show a stale feed. */
  barsTo: string;
};

export type View2 = {
  day: string | null;
  builtAt: string;
  complete: boolean;
  modelThrough: string;
  scanned: number;
  /** Scanned stocks at $5 or more with 252 stored closes (the baseline ranked these). */
  eligible: number;
  read: number;
  notRead: number;
  /** Read stocks that also trade $20M a day. */
  qualified: number;
  /** Stocks left out because their stored closes hold a split-sized one-session jump (stored closes are not split-adjusted). */
  suspect?: number;
  rows: Cand2[];
  market: S.MarketDay | null;
  /** Where each kind of reading was as of. */
  asOf: { closes: string | null; context: string | null; shortInterest: string | null; earnings: string | null };
  notes: string[];
};

/** Bars from the stored closes alone (open, high, low and volume unread). */
export const closesOnly = (ser: Series): S.Bars2 => ({ days: ser.d, close: ser.c, open: ser.c.map(() => null), high: ser.c.map(() => null), low: ser.c.map(() => null), volume: ser.c.map(() => null) });

/**
 * A one-session move this large in the stored closes is treated as a possible split: the nightly scan's closes are not
 * split-adjusted (math audit 3 found a 3-for-1 split read as a fall), and a real move of this size is rare enough in
 * $1 billion stocks that leaving such a stock out of a day's ranking costs little.
 */
export const SPLIT_JUMP = 0.3;
/** Whether closes[from..to] hold a one-session move beyond SPLIT_JUMP either way. */
export function splitSuspect(c: readonly number[], from = 1, to = c.length - 1): boolean {
  for (let i = Math.max(1, from); i <= to; i++) {
    if (!(c[i - 1] > 0) || !(c[i] > 0)) continue;
    const r = c[i] / c[i - 1];
    if (r > 1 + SPLIT_JUMP || r < 1 - SPLIT_JUMP) return true;
  }
  return false;
}

/**
 * The stored closes with a chart's bars laid over the days the chart covers. The chart is split-adjusted and the
 * stored closes are not, so the stored closes before the chart's first day are scaled by chart close / stored close
 * on that day (1 when they agree). `suspect` is true when the closes before the chart still hold a split-sized jump
 * (a split older than the chart): the stock is then left out of the day's list.
 */
export function mergeBars(ser: Series, chart: { days: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] } | null): S.Bars2 & { suspect: boolean; scaled: number } {
  const b = closesOnly(ser);
  if (!chart) return { ...b, suspect: splitSuspect(ser.c), scaled: 1 };
  const at = new Map(chart.days.map((d, i) => [d, i]));
  b.close = [...ser.c];
  let first = -1;
  for (let i = 0; i < b.days.length; i++) {
    const k = at.get(b.days[i]);
    if (k == null) continue;
    if (first < 0) first = i;
    b.open[i] = chart.open[k];
    b.high[i] = chart.high[k];
    b.low[i] = chart.low[k];
    b.volume[i] = chart.volume[k];
    b.close[i] = chart.close[k];
  }
  let scaled = 1;
  if (first > 0 && ser.c[first] > 0) {
    scaled = b.close[first] / ser.c[first];
    if (Math.abs(scaled - 1) > 1e-9) for (let i = 0; i < first; i++) b.close[i] = ser.c[i] * scaled;
  }
  return { ...b, suspect: first < 0 ? splitSuspect(ser.c) : splitSuspect(ser.c, 1, first), scaled };
}

export type Prescreen = { ranked: Array<{ s: string; raw: number; p: number }>; eligible: number; breadth50: number | null; pct63: Record<string, number>; /** Stocks left out for a split-sized jump in their stored closes. */ suspect: number };

/**
 * Stage A: the frozen baseline on stored closes. Every stock whose last close is `day`, at $5 or more with 252 closes,
 * is ranked by the baseline's chance. Also the day's breadth and, for F5, each stock's percentile by 63-session return
 * among its sector's stocks (`sectorOf` gives the sector fund).
 */
export function prescreen(model: S.FrozenModel, series: ReadonlyMap<string, Series>, day: string, spy: ReadonlyMap<string, number>, sectorOf: (s: string) => string | null): Prescreen {
  const ranked: Prescreen["ranked"] = [];
  let above = 0, counted = 0, suspect = 0;
  const bySector = new Map<string, Array<[string, number]>>();
  const ext: S.Ext = { spy, sector: null, market: () => null, earnings: [], earningsPastUnknown: true };
  for (const [s, ser] of series) {
    const t = ser.c.length - 1;
    if (t < 0 || ser.d[t] !== day) continue;
    if (t >= 49) {
      let m = 0;
      for (let i = t - 49; i <= t; i++) m += ser.c[i];
      counted++;
      if (ser.c[t] > m / 50) above++;
    }
    const fund = sectorOf(s);
    if (fund && t >= 63 && ser.c[t - 63] > 0) bySector.set(fund, [...(bySector.get(fund) ?? []), [s, ser.c[t] / ser.c[t - 63] - 1]]);
    if (t + 1 < S.R2.minBars || !(ser.c[t] >= S.R2.minPrice)) continue;
    if (splitSuspect(ser.c)) {
      suspect++;
      continue;
    }
    const f = S.featuresAt(S.prepare(closesOnly(ser)), t, ext);
    const x = S.BASELINE.map((nm) => f[S.FI[nm]]);
    const raw = S.logitP(model.baseline, x);
    ranked.push({ s, raw, p: S.isoApply(model.baselineIso, raw) });
  }
  ranked.sort((a, b) => b.raw - a.raw || (a.s < b.s ? -1 : 1));
  const pct63: Record<string, number> = {};
  for (const list of bySector.values()) {
    const sorted = list.map((x) => x[1]).sort((a, b) => a - b);
    for (const [s, r] of list) {
      let lo = 0;
      while (lo < sorted.length && sorted[lo] < r) lo++;
      pct63[s] = sorted.length > 1 ? lo / (sorted.length - 1) : 0;
    }
  }
  return { ranked, eligible: ranked.length, breadth50: counted ? above / counted : null, pct63, suspect };
}

/** The sector funds' rank by 63-session return against SPY on `day` (1 = strongest). */
export function sectorRanks(funds: ReadonlyMap<string, ReadonlyMap<string, number>>, spy: ReadonlyMap<string, number>, spyDays: readonly string[], day: string): Map<string, number> {
  const i = spyDays.indexOf(day);
  const out = new Map<string, number>();
  if (i < 63) return out;
  const d0 = spyDays[i - 63];
  const a = spy.get(d0), b = spy.get(day);
  if (!a || !b) return out;
  const xs: Array<[string, number]> = [];
  for (const [f, m] of funds) {
    const x = m.get(d0), y = m.get(day);
    if (x && y) xs.push([f, y / x - 1 - (b / a - 1)]);
  }
  xs.sort((p, q) => q[1] - p[1]);
  xs.forEach(([f], k) => out.set(f, k + 1));
  return out;
}

/** One read stock's row; null when it does not qualify ($20M a day, ATR) with `why`. */
export function candidate(args: {
  model: S.FrozenModel;
  symbol: string;
  name: string;
  sector: string;
  cap?: number | null;
  bars: S.Bars2 & { suspect?: boolean };
  ext: S.Ext;
  baseP: number;
  xs: S.CrossSection | null;
  earnDate: string | null;
  earnRead: boolean;
  barsTo: string;
}): { row: Omit<Cand2, "rank" | "top"> | null; why: string | null } {
  const { model, bars } = args;
  if (bars.suspect) return { row: null, why: "a split-sized jump in the stored closes" };
  const p = S.prepare(bars);
  const t = bars.close.length - 1;
  const q = S.qualifies2(p, t);
  if (!q.ok || q.atr == null || q.dollarVolume == null) return { row: null, why: q.why };
  const f = S.featuresAt(p, t, args.ext);
  const fPrev = S.featuresAt(p, t - 1, args.ext);
  const sc = S.score(model, f);
  const ck = S.checklist(f);
  const firing = S.FAMILIES2.filter((fam) => S.fires(fam.id, p, t, f, fPrev, args.xs)).map((fam) => fam.id);
  const hx = S.HORIZON_FEATURES.map((nm) => f[S.FI[nm]]);
  const horizons: Record<string, number> = {};
  for (const h of model.horizons) horizons[h.id] = S.isoApply(h.iso, S.logitP(h.logit, hx));
  const close = bars.close[t];
  const atrPct = q.atr / close;
  let ret: Cand2["ret"] = null;
  if (model.ret) {
    let e = model.ret.w[0];
    hx.forEach((v, j) => {
      if (Number.isFinite(v)) e += model.ret!.w[j + 1] * Math.max(-5, Math.min(5, (v - model.ret!.mu[j]) / model.ret!.sd[j]));
    });
    const k = atrPct * Math.sqrt(20);
    ret = { exp: e, lo: e + model.ret.q10 * k, hi: e + model.ret.q90 * k };
  }
  let swing20: number | null = null;
  if (model.har) {
    const a = S.lnRv(bars.close, t, 1), b = S.lnRv(bars.close, t, 5), c = S.lnRv(bars.close, t, 22);
    if (a != null && b != null && c != null) swing20 = Math.sqrt(Math.exp(model.har[0] + model.har[1] * a + model.har[2] * b + model.har[3] * c) * 20);
  }
  const day = bars.days[t];
  const earnIn = args.earnDate != null && args.earnDate > day && Date.parse(`${args.earnDate}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`) <= 28 * 86400_000;
  return {
    why: null,
    row: {
      s: args.symbol, n: args.name, sec: args.sector, cap: args.cap ?? null, day, close, atr: q.atr,
      stop: close - 2 * q.atr, target: close + 3 * q.atr, dv: q.dollarVolume,
      p: sc.p, raw: sc.raw, baseP: args.baseP,
      score: ck.score, parts: ck.parts.map((x) => ({ id: x.id, name: x.name, got: x.got, max: x.max })),
      engines: sc.engines, firing, confirm: S.confirmation(f),
      reasons: sc.reasons, against: sc.against,
      horizons, ret, swing20,
      earn: args.earnDate && args.earnDate > day ? args.earnDate : null, earnIn, earnRead: args.earnRead,
      values: Array.from(f, (v) => (Number.isFinite(v) ? Math.round(v * 1e5) / 1e5 : null)),
      barsTo: args.barsTo,
    },
  };
}

/** Rank read stocks by the ensemble's uncalibrated chance (ties by symbol); the first R2.top are the list. */
export function rankRows(rows: Array<Omit<Cand2, "rank" | "top">>): Cand2[] {
  return [...rows].sort((a, b) => b.raw - a.raw || (a.s < b.s ? -1 : 1)).map((r, k) => ({ ...r, rank: k + 1, top: k < S.R2.top }));
}

// ------------------------------------------------------------------ the forward record

/** [symbol, in the top 20 (1/0), chance, close, ATR, sector, checklist score, baseline chance] */
export type Rec2Row = [string, 0 | 1, number, number, number, string, number, number];
export type Day2 = { day: string; version: 1; writtenAt: string; model: string; rows: Rec2Row[]; notRead: number };
/** [symbol, top (1/0), entry day, exit day, how (T target, S stop, W window end), net, SPY's return over the same days] */
export type Graded2 = [string, 0 | 1, string, string, "T" | "S" | "W", number, number];
/** `ungraded` names each row left without a grade and why (swing-grade.ts; records closed from 2026-12-09). */
export type Outcome2 = { gradedAt: string; trades: Graded2[]; missing: number; ungraded?: Array<[string, string | number, string]> };

export const recordRows = (rows: readonly Cand2[]): Rec2Row[] => rows.map((c) => [c.s, c.top ? 1 : 0, Math.round(c.p * 1e4) / 1e4, c.close, Math.round(c.atr * 1e6) / 1e6, c.sec, c.score, Math.round(c.baseP * 1e4) / 1e4]);

/** Grade one written row from closes starting at its day (index 0): the registered trade, 20 sessions. Null until the window is stored. */
export function gradeRow2(row: Rec2Row, days: readonly string[], closes: readonly number[], spy: ReadonlyMap<string, number>): Graded2 | null {
  const tr = tradeAt(days, closes, 0, row[4], S.R2.hold);
  if (!tr) return null;
  const a = spy.get(tr.entryDay), b = spy.get(tr.exitDay);
  if (!a || !b) return null;
  return [row[0], row[1], tr.entryDay, tr.exitDay, tr.reason === "target" ? "T" : tr.reason === "stop" ? "S" : "W", Math.round(tr.net * 1e5) / 1e5, Math.round((b / a - 1) * 1e5) / 1e5];
}

export type Tally2 = {
  asOf: string;
  firstDay: string | null;
  sessions: number;
  gradedSessions: number;
  picks: number;
  hitRate: number | null;
  stopRate: number | null;
  meanNet: number | null;
  /** Mean over graded sessions of (top 20 mean net - SPY over each trade's own days), Newey-West lag 20. */
  vsSpy: { mean: number | null; t: number | null };
  /** The same against the other stocks read that session. */
  vsOthers: { mean: number | null; n: number };
  worstSession: { day: string; net: number } | null;
  longestLosing: number;
  judged: boolean;
  verdict: "running" | "too few to tell" | "passed" | "no edge";
};

/** The forward record's running tally and, once due, its verdict by the registered rule. */
export function tally2(records: ReadonlyArray<{ rec: Day2; out: Outcome2 | null }>, today: string): Tally2 {
  const sessions = records.length;
  const perDay: Array<{ day: string; top: number; spy: number; others: number | null }> = [];
  let picks = 0, hit = 0, stop = 0, netSum = 0;
  for (const { rec, out } of records) {
    if (!out) continue;
    const top = out.trades.filter((t) => t[1] === 1);
    const rest = out.trades.filter((t) => t[1] === 0);
    if (!top.length) continue;
    const m = (xs: Graded2[], k: 5 | 6) => xs.reduce((s, t) => s + t[k], 0) / xs.length;
    perDay.push({ day: rec.day, top: m(top, 5), spy: m(top, 6), others: rest.length ? m(rest, 5) : null });
    for (const t of top) {
      picks++;
      netSum += t[5];
      if (t[4] === "T") hit++;
      if (t[4] === "S") stop++;
    }
  }
  perDay.sort((a, b) => (a.day < b.day ? -1 : 1));
  const diff = perDay.map((d) => d.top - d.spy);
  const nw = diff.length >= 3 ? neweyWestT(diff, 20) : null;
  const others = perDay.filter((d) => d.others != null).map((d) => d.top - (d.others as number));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const due = perDay.length >= JUDGE_SESSIONS || today >= JUDGE_DAY2;
  let verdict: Tally2["verdict"] = "running";
  if (due) {
    if (perDay.length < MIN_SESSIONS_AT_JUDGE) verdict = "too few to tell";
    else {
      const half = Math.floor(diff.length / 2);
      const h1 = mean(diff.slice(0, half)), h2 = mean(diff.slice(half));
      const o = mean(others);
      verdict = nw && nw.mean > 0 && nw.t != null && nw.t >= 2 && h1 != null && h1 > 0 && h2 != null && h2 > 0 && o != null && o > 0 ? "passed" : "no edge";
    }
  }
  let longest = 0, cur = 0;
  for (const x of diff) {
    cur = x < 0 ? cur + 1 : 0;
    longest = Math.max(longest, cur);
  }
  const worst = perDay.length ? perDay.reduce((a, b) => (b.top < a.top ? b : a)) : null;
  return {
    asOf: today,
    firstDay: records.length ? records.map((r) => r.rec.day).sort()[0] : null,
    sessions,
    gradedSessions: perDay.length,
    picks,
    hitRate: picks ? hit / picks : null,
    stopRate: picks ? stop / picks : null,
    meanNet: picks ? netSum / picks : null,
    vsSpy: { mean: nw ? nw.mean : mean(diff), t: nw?.t ?? null },
    vsOthers: { mean: mean(others), n: others.length },
    worstSession: worst ? { day: worst.day, net: worst.top } : null,
    longestLosing: longest,
    judged: due,
    verdict,
  };
}

/** Plain words for the market KPI. */
export function regimeWords(m: S.MarketDay | null): string {
  if (!m || m.spy200 == null) return "not read";
  const trend = m.spy200 > 0 ? "SPY above its 200-day average" : "SPY below its 200-day average";
  const vix = m.vixLn == null ? "" : `, VIX ${Math.exp(m.vixLn).toFixed(0)}`;
  return `${trend}${vix}`;
}

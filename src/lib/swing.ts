/**
 * The Swing setups tab's pure parts (swing round, 2026-12-08): the nightly list's rows, the market backdrop line, the
 * forward record's trades and tally, and each family's status on the page. No database, no network, no clock; the
 * collector step (swing.server.ts) and the tab (components/swing-tab.tsx) call these, and swing.test.ts pins them.
 *
 * What the tab may say. A family's candidates are "Passed a test" only when its history test
 * (2026-12-08-swing-setups-history) AND its forward record (2026-12-08-swing-setups-forward) both passed. Until then
 * every candidate sits under "Watching (untested)" and no row says up or down: the reference stop and target are
 * descriptive levels (owner D5), never orders, and nothing here sizes a position.
 */
import { neweyWest } from "./model-eval.ts";
import { bh, normCdf } from "./squeeze.ts";
import { CLOSE_BARS, FAMILIES, closeTrigger, levels, nwLag, ohlcvPart, qualifies, tradeAt, weeklyMeans, type Bars, type ExitReason, type FamilyId } from "./swing-rules.ts";

export const HISTORY_ID = "2026-12-08-swing-setups-history";
export const FORWARD_ID = "2026-12-08-swing-setups-forward";
/** The forward record's rows are written from this session on. */
export const FIRST_RECORD_DAY = "2026-12-09";
/** Judged at this many graded trades a family, or on this day (register entry). */
export const JUDGE_TRADES = 300;
export const JUDGE_DAY = "2027-12-31";
export const MIN_TRADES_AT_JUDGE = 150;
/** The live step reads a 3-month chart (about 63 bars): ATR, 20-day dollar volume and the 50-session volume average fit. */
export const LIVE_MIN_BARS = 52;

export type Candidate = {
  /** Symbol, name, sector. */
  s: string;
  n: string;
  sec: string;
  fam: FamilyId;
  /** The trigger session (t). */
  day: string;
  /** Reference entry: close(t). The tested trade enters at the NEXT close. */
  close: number;
  atr: number;
  stop: number;
  target: number;
  rr: number;
  /** Mean close x volume over 20 sessions. */
  dv: number;
  /** Next earnings date on file when it falls inside the holding window; null when none is on file. */
  earn: string | null;
  /** Whether the stock's earnings date was read at all (false: the warning cannot be given). */
  earnRead: boolean;
  /** What triggered it, in plain words with its figures. */
  why: string;
};

export type Regime = {
  /** Share of scanned stocks closing above their 50-session average. */
  breadth50: number | null;
  /** Median 20-session move of the scanned stocks. */
  median20: number | null;
  /** SPY against its 200-session average, and its 20-session realised volatility (annualised). */
  spyAbove200: boolean | null;
  spyVol20: number | null;
  spyRet20: number | null;
};

export type SwingView = {
  day: string | null;
  builtAt: string;
  /** Every prefiltered stock was read (or the read gave up at the next session's morning). */
  complete: boolean;
  scanned: number;
  /** Stocks whose closes met a family's close-only part, and of those how many charts were read. */
  prefiltered: number;
  read: number;
  notRead: number;
  /** Stocks whose stored closes are too short for a family (counted per family). */
  shortHistory: Partial<Record<FamilyId, number>>;
  /** Triggers skipped because an earlier setup in the same stock and family is still open (the overlap rule). */
  skippedOpen: number;
  candidates: Candidate[];
  regime: Regime;
  /** Median 20-session move by sector (for "sector weakness"). */
  sectors: Record<string, number>;
  notes: string[];
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;

/** The close-only families a stock's stored closes trigger at its last close. */
export function prefilter(close: readonly number[], days: readonly string[], spy: ReadonlyMap<string, number> | null): { hits: FamilyId[]; short: FamilyId[] } {
  const t = close.length - 1;
  const hits: FamilyId[] = [];
  const short: FamilyId[] = [];
  if (t < 1) return { hits, short };
  for (const f of FAMILIES) {
    if ((f.id === "M" || f.id === "RS") && !spy) continue;
    if (t + 1 < CLOSE_BARS[f.id]) {
      short.push(f.id);
      continue;
    }
    if (closeTrigger(f.id, close, days, t, spy)) hits.push(f.id);
  }
  return { hits, short };
}

/** The holding window's last session: t + 1 + H sessions (the calendar function is passed in). */
export function windowEnd(day: string, hold: number, next: (d: string) => string): string {
  let d = day;
  for (let k = 0; k < hold + 1; k++) d = next(d);
  return d;
}

/** What triggered a family at t, in plain words with its figures (from the chart read). */
export function whyText(fam: FamilyId, bars: Bars, t: number, spy: ReadonlyMap<string, number> | null): string {
  const c = bars.close;
  const volX = (() => {
    let s = 0;
    let n = 0;
    for (let i = Math.max(0, t - 50); i < t; i++) {
      s += bars.volume[i];
      n++;
    }
    return n && s > 0 ? bars.volume[t] / (s / n) : null;
  })();
  const spyMove = (k: number) => {
    const a = spy?.get(bars.days[t - k]);
    const b = spy?.get(bars.days[t]);
    return fin(a) && fin(b) && a > 0 ? b / a - 1 : null;
  };
  switch (fam) {
    case "P": {
      const two = c[t] / c[t - 2] - 1;
      return `Fell ${Math.abs(two * 100).toFixed(1)}% over 2 sessions while above its 50- and 200-day averages`;
    }
    case "V":
      return `Closed above its upper band after one of the year's tightest ranges${volX ? `, on ${volX.toFixed(1)}x usual volume` : ""}`;
    case "G":
      return `Opened ${pct(bars.open[t] / c[t - 1] - 1)} and closed ${pct(c[t] / c[t - 1] - 1)}${volX ? ` on ${volX.toFixed(1)}x usual volume` : ""}`;
    case "M": {
      const s = spyMove(5);
      return `Moved ${pct(c[t] / c[t - 5] - 1)} over 5 sessions${s != null ? ` against SPY ${pct(s)}` : ""}`;
    }
    case "RS": {
      const s = t >= 63 ? spyMove(63) : null;
      return t >= 63 ? `Moved ${pct(c[t] / c[t - 63] - 1, 0)} over 63 sessions${s != null ? ` against SPY ${pct(s, 0)}` : ""}; a 20-day closing high` : "A 20-day closing high, far ahead of SPY";
    }
  }
}

/**
 * The candidate rows a stock's chart read makes for session `day`: the chart's last bar must be that session; the stock
 * must qualify (price, liquidity, ATR; the chart is 3 months, so minBars is LIVE_MIN_BARS); each family the closes
 * triggered must also meet its volume / open / range part. Null with a reason when the chart cannot be used.
 */
export function candidatesFrom(args: {
  symbol: string;
  name: string;
  sector: string;
  fams: readonly FamilyId[];
  bars: Bars;
  day: string;
  spy: ReadonlyMap<string, number> | null;
  earnDate: string | null;
  earnRead: boolean;
  next: (d: string) => string;
}): { rows: Candidate[]; why: string | null } {
  const { bars, day } = args;
  const t = bars.days.length - 1;
  if (t < 0 || bars.days[t] !== day) return { rows: [], why: "chart not for this session" };
  const q = qualifies(bars, t, LIVE_MIN_BARS);
  if (!q.ok || q.atr == null || q.dollarVolume == null) return { rows: [], why: q.why ?? "did not qualify" };
  const rows: Candidate[] = [];
  for (const fam of args.fams) {
    // Math audit 3: the families were found on the stored scan's closes, which are not split-adjusted, while the chart
    // is. A split inside the window made a fake fall (SITM, 2026-12-08: listed as an extreme fall on a 3-for-1 split,
    // its own line reading -13.5% against SPY -2.0%, short of the -15% rule). Where the chart is long enough to read the
    // family's close-only rule, it must hold on the chart's own closes too.
    const spyNeeded = fam === "M" || fam === "RS";
    const spyReadable = !spyNeeded || (args.spy != null && args.spy.has(bars.days[t]) && args.spy.has(bars.days[Math.max(0, t - (fam === "M" ? 5 : 63))]));
    if (bars.close.length >= CLOSE_BARS[fam] && spyReadable && !closeTrigger(fam, bars.close, bars.days, t, args.spy)) continue;
    if (!ohlcvPart(fam, bars, t)) continue;
    const hold = FAMILIES.find((f) => f.id === fam)!.hold;
    const end = windowEnd(day, hold, args.next);
    const lv = levels(bars.close[t], q.atr);
    rows.push({
      s: args.symbol,
      n: args.name,
      sec: args.sector,
      fam,
      day,
      close: bars.close[t],
      atr: q.atr,
      stop: lv.stop,
      target: lv.target,
      rr: lv.rr,
      dv: q.dollarVolume,
      earn: args.earnDate && args.earnDate > day && args.earnDate <= end ? args.earnDate : null,
      earnRead: args.earnRead,
      why: whyText(fam, bars, t, args.spy),
    });
  }
  return { rows, why: rows.length ? null : "close rule on the chart, or volume, open or range part, not met" };
}

/** Parse a Yahoo v8 daily chart into Bars (positive close and a volume, the same rule as the history's reader). */
export function barsFromChart(json: unknown): Bars | null {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, Array<number | null> | undefined>> } }> } })?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const out: Bars = { days: [], open: [], high: [], low: [], close: [], volume: [] };
  ts.forEach((stamp, k) => {
    const c = q.close?.[k];
    const v = q.volume?.[k];
    if (!fin(c) || !(c > 0) || !fin(v) || v < 0) return;
    const day = new Date(stamp * 1000).toISOString().slice(0, 10);
    const h = fin(q.high?.[k]) && (q.high![k] as number) > 0 ? Math.max(q.high![k] as number, c) : c;
    const l = fin(q.low?.[k]) && (q.low![k] as number) > 0 ? Math.min(q.low![k] as number, c) : c;
    const prev = out.close.length ? out.close[out.close.length - 1] : c;
    const o = fin(q.open?.[k]) && (q.open![k] as number) > 0 ? (q.open![k] as number) : prev;
    if (out.days.length && out.days[out.days.length - 1] === day) {
      const i = out.days.length - 1;
      out.open[i] = o;
      out.high[i] = h;
      out.low[i] = l;
      out.close[i] = c;
      out.volume[i] = v;
      return;
    }
    out.days.push(day);
    out.open.push(o);
    out.high.push(h);
    out.low.push(l);
    out.close.push(c);
    out.volume.push(v);
  });
  return out.days.length ? out : null;
}

/** The market backdrop from the scan's closes and SPY's: breadth, the median stock's month, SPY's trend and swing. */
export function regimeOf(stocks: ReadonlyArray<{ close: readonly number[] }>, spyCloses: readonly number[] | null): Regime {
  let above = 0;
  let counted = 0;
  const r20: number[] = [];
  for (const s of stocks) {
    const c = s.close;
    const t = c.length - 1;
    if (t >= 49) {
      let m = 0;
      for (let i = t - 49; i <= t; i++) m += c[i];
      counted++;
      if (c[t] > m / 50) above++;
    }
    if (t >= 20 && c[t - 20] > 0) r20.push(c[t] / c[t - 20] - 1);
  }
  r20.sort((a, b) => a - b);
  const median20 = r20.length ? (r20.length % 2 ? r20[(r20.length - 1) / 2] : (r20[r20.length / 2 - 1] + r20[r20.length / 2]) / 2) : null;
  let spyAbove200: boolean | null = null;
  let spyVol20: number | null = null;
  let spyRet20: number | null = null;
  if (spyCloses && spyCloses.length >= 21) {
    const c = spyCloses;
    const t = c.length - 1;
    if (t >= 199) {
      let m = 0;
      for (let i = t - 199; i <= t; i++) m += c[i];
      spyAbove200 = c[t] > m / 200;
    }
    const lr: number[] = [];
    for (let i = t - 19; i <= t; i++) lr.push(Math.log(c[i] / c[i - 1]));
    const mu = lr.reduce((a, b) => a + b, 0) / lr.length;
    spyVol20 = Math.sqrt((lr.reduce((a, b) => a + (b - mu) ** 2, 0) / (lr.length - 1)) * 252);
    spyRet20 = c[t] / c[t - 20] - 1;
  }
  return { breadth50: counted ? above / counted : null, median20, spyAbove200, spyVol20, spyRet20 };
}

/** One line on the market backdrop, in plain words. */
export function regimeLine(r: Regime): string {
  const parts: string[] = [];
  if (r.spyAbove200 != null) parts.push(r.spyAbove200 ? "SPY above its 200-day average" : "SPY below its 200-day average");
  if (r.spyVol20 != null) parts.push(`SPY's 20-day swing ${(r.spyVol20 * 100).toFixed(0)}% a year${r.spyVol20 >= 0.25 ? " (high)" : r.spyVol20 <= 0.12 ? " (calm)" : ""}`);
  if (r.breadth50 != null) parts.push(`${Math.round(r.breadth50 * 100)}% of stocks above their 50-day average`);
  return parts.length ? parts.join("; ") : "Backdrop not read yet";
}

// ------------------------------------------------------------------ the forward record

/** A record row: [symbol, family, close(t), ATR(t), sector]. */
export type RecordRow = [string, FamilyId, number, number, string];
export type SwingDay = { day: string; version: 1; writtenAt: string; rows: RecordRow[]; skippedOpen: number; notRead: number };
/** A graded trade: [symbol, family, entry day, exit day, how it ended, net return, net R, SPY return, excess]. */
export type GradedRow = [string, FamilyId, string, string, "T" | "S" | "W", number, number, number, number];
/** `ungraded` names each row left without a grade and why (swing-grade.ts; records closed from 2026-12-09). */
export type SwingOutcome = { gradedAt: string; trades: GradedRow[]; missing: number; ungraded?: Array<[string, string | number, string]> };

const REASON: Record<ExitReason, "T" | "S" | "W"> = { target: "T", stop: "S", time: "W" };

/** Grades one record row from stored closes starting at its own day (index 0 = the trigger session). */
export function gradeRow(row: RecordRow, days: readonly string[], closes: readonly number[], spy: ReadonlyMap<string, number>): GradedRow | null {
  const [s, fam, , atrValue] = row;
  const hold = FAMILIES.find((f) => f.id === fam)?.hold;
  if (!hold || !days.length) return null;
  const tr = tradeAt(days, closes, 0, atrValue, hold);
  if (!tr) return null;
  const a = spy.get(tr.entryDay);
  const b = spy.get(tr.exitDay);
  if (!fin(a) || !fin(b) || !(a > 0)) return null;
  const sp = b / a - 1;
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
  return [s, fam, tr.entryDay, tr.exitDay, REASON[tr.reason], r6(tr.net), r6(tr.netR), r6(sp), r6(tr.net - sp)];
}

/**
 * Whether an earlier record row of the same stock and family is still open on `day` (the overlap rule): its window
 * has not ended and no close from its entry on has reached its stop or target. Reads the stock's stored closes.
 */
export function stillOpen(prevDay: string, atrValue: number, hold: number, days: readonly string[], closes: readonly number[], day: string): boolean {
  const i = days.indexOf(prevDay);
  if (i < 0) return false;
  const t = days.indexOf(day);
  if (t <= i) return false;
  // Entry is the close after prevDay; on that session itself the trade is open.
  if (t === i + 1) return true;
  const entry = closes[i + 1];
  const lv = levels(entry, atrValue);
  const last = i + 1 + hold;
  for (let k = i + 2; k <= Math.min(t, last); k++) {
    if (closes[k] <= lv.stop || closes[k] >= lv.target) return k >= t;
  }
  return t <= last;
}

export type FamilyTally = {
  id: FamilyId;
  graded: number;
  open: number;
  winRate: number | null;
  meanNetR: number | null;
  meanExcess: number | null;
  t: number | null;
  halves: [number | null, number | null];
  target: number | null;
  stop: number | null;
  status: "running" | "passed" | "no edge" | "too few to tell";
};
export type SwingTally = { asOf: string; firstDay: string; written: number; graded: number; families: FamilyTally[]; judged: boolean };

/** The forward tally: per family, every graded trade; judged at 300 trades or on JUDGE_DAY (BH across the five). */
export function tallyOf(records: ReadonlyArray<{ rec: SwingDay; out: SwingOutcome | null }>, today: string): SwingTally {
  const trades = new Map<FamilyId, GradedRow[]>(FAMILIES.map((f) => [f.id, []]));
  const open = new Map<FamilyId, number>(FAMILIES.map((f) => [f.id, 0]));
  let written = 0;
  for (const { rec, out } of records) {
    written += rec.rows.length;
    if (!out) for (const r of rec.rows) open.set(r[1], (open.get(r[1]) ?? 0) + 1);
    else for (const g of out.trades) trades.get(g[1])?.push(g);
  }
  const rows = FAMILIES.map((f) => {
    const list = trades.get(f.id) ?? [];
    const weekly = weeklyMeans(list.map((g) => ({ entryDay: g[2], x: g[8] })), (x) => x.x);
    const nw = neweyWest(weekly.map((w) => w.mean), nwLag(f.hold));
    const mid = weekly.length ? weekly[Math.floor(weekly.length / 2)].week : "";
    const half = (first: boolean) => {
      const w = weekly.filter((x) => (first ? x.week < mid : x.week >= mid));
      return w.length ? w.reduce((s, x) => s + x.mean, 0) / w.length : null;
    };
    const n = list.length;
    return {
      f,
      nw,
      tally: {
        id: f.id,
        graded: n,
        open: open.get(f.id) ?? 0,
        winRate: n ? list.filter((g) => g[6] > 0).length / n : null,
        meanNetR: n ? list.reduce((s, g) => s + g[6], 0) / n : null,
        meanExcess: n ? list.reduce((s, g) => s + g[8], 0) / n : null,
        t: nw.t,
        halves: [half(true), half(false)] as [number | null, number | null],
        target: n ? list.filter((g) => g[4] === "T").length / n : null,
        stop: n ? list.filter((g) => g[4] === "S").length / n : null,
        status: "running" as FamilyTally["status"],
      },
    };
  });
  const judged = today >= JUDGE_DAY || rows.every((r) => r.tally.graded >= JUDGE_TRADES);
  // algo12: a family that is not yet due counts as p = 1, not at its running figure.
  const adj = bh(rows.map((r) => (r.nw.t == null || !(today >= JUDGE_DAY || r.tally.graded >= JUDGE_TRADES) ? 1 : 1 - normCdf(r.nw.t))));
  for (const [k, r] of rows.entries()) {
    const due = today >= JUDGE_DAY || r.tally.graded >= JUDGE_TRADES;
    if (!due) continue;
    if (r.tally.graded < MIN_TRADES_AT_JUDGE) r.tally.status = "too few to tell";
    else {
      const [h1, h2] = r.tally.halves;
      const ok = r.nw.mean != null && r.nw.mean > 0 && r.nw.t != null && r.nw.t >= 2 && h1 != null && h1 > 0 && h2 != null && h2 > 0 && (adj[k] ?? 1) <= 0.1;
      r.tally.status = ok ? "passed" : "no edge";
    }
  }
  return { asOf: today, firstDay: FIRST_RECORD_DAY, written, graded: rows.reduce((s, r) => s + r.tally.graded, 0), families: rows.map((r) => r.tally), judged };
}

// ------------------------------------------------------------------ what the page may say

export type HistoryFamily = { id: string; verdict: string; full: { trades: number; meanExcess: number | null; meanNetR: number | null; winRate: number | null; worstTrade: number | null; worstFall: number | null } };

export type FamilyStatus = { passed: boolean; label: string; tone: "pass" | "fail" | "open" };

/**
 * A family's standing on the tab. "Passed a test" needs the history test AND the forward record to pass (the history
 * is today's listings only). Up/Down words are allowed only when this says passed.
 */
export function familyStatus(hist: HistoryFamily | undefined, fwd: FamilyTally | undefined): FamilyStatus {
  const h = hist?.verdict ?? "not yet run";
  const f = fwd?.status ?? "running";
  if (h === "passed" && f === "passed") return { passed: true, label: "Passed a test (history and forward record)", tone: "pass" };
  if (h === "passed") return { passed: false, label: "Held on history (survivors only); forward record running", tone: "open" };
  if (h === "did not pass") return { passed: false, label: "No edge after costs on history", tone: "fail" };
  if (h === "too few to tell") return { passed: false, label: "Too few past trades to tell", tone: "open" };
  if (h === "void") return { passed: false, label: "History test void (random entries passed too)", tone: "open" };
  return { passed: false, label: "Not yet tested", tone: "open" };
}

/** Plain one-line after-cost result of a family's history (no up/down claim). */
export function afterCostLine(h: HistoryFamily): string {
  const x = h.full.meanExcess;
  if (x == null || !h.full.trades) return "No trades in the history.";
  const word = x >= 0 ? "ahead of" : "behind";
  return `${h.full.trades.toLocaleString("en-US")} past trades: ${Math.abs(x * 100).toFixed(2)}% ${word} SPY a trade after a 0.5% round trip.`;
}

// ------------------------------------------------------------------ the table's filters (kept in the address)

/**
 * src21 follow-up (owner 2026-12-28, "yes" to folding away the setups clearly behind SPY): a family is clearly behind when
 * its two halves' stored t values, put together, are 2 or more standard errors below zero. Read from the stored history,
 * so the list follows the record; display only, no rule, candidate or grade changes.
 */
export function clearlyBehindSpy(h: { halves: ReadonlyArray<{ nw?: { t?: number | null } | null }> } | null | undefined): boolean {
  const ts = (h?.halves ?? []).map((x) => x.nw?.t).filter((t): t is number => typeof t === "number" && Number.isFinite(t));
  return ts.length === 2 && (ts[0] + ts[1]) / Math.SQRT2 <= -2;
}
export const FAM_FILTER = ["any", "P", "V", "G", "M", "RS"] as const;
export const PRICE_FILTER = ["any", "5-20", "20-100", "100+"] as const;
export const LIQ_FILTER = ["any", "20m", "100m", "500m"] as const;
/** Every setup has the same reward-to-risk (3 ATR over 2 ATR, fixed in the register), so the risk filter is the stop's distance. */
export const STOP_FILTER = ["any", "near", "mid", "far"] as const;
export type SwingFilters = { fam: (typeof FAM_FILTER)[number]; sec: string; price: (typeof PRICE_FILTER)[number]; liq: (typeof LIQ_FILTER)[number]; stop: (typeof STOP_FILTER)[number] };

/** The reference stop's distance below the last close, as a share of it (2 ATR / close). */
export const stopDistance = (c: Pick<Candidate, "close" | "stop">): number => (c.close > 0 ? (c.close - c.stop) / c.close : NaN);

export function applyFilters(rows: readonly Candidate[], f: SwingFilters): Candidate[] {
  return rows.filter((c) => {
    if (f.fam !== "any" && c.fam !== f.fam) return false;
    if (f.sec && c.sec.toLowerCase() !== f.sec.toLowerCase()) return false;
    if (f.price === "5-20" && !(c.close < 20)) return false;
    if (f.price === "20-100" && !(c.close >= 20 && c.close < 100)) return false;
    if (f.price === "100+" && !(c.close >= 100)) return false;
    const minDv = f.liq === "100m" ? 100e6 : f.liq === "500m" ? 500e6 : f.liq === "20m" ? 20e6 : 0;
    if (c.dv < minDv) return false;
    const d = stopDistance(c);
    if (f.stop === "near" && !(d < 0.05)) return false;
    if (f.stop === "mid" && !(d >= 0.05 && d < 0.1)) return false;
    if (f.stop === "far" && !(d >= 0.1)) return false;
    return true;
  });
}

/** Whether a sector's median 20-session move trails the whole scan's by 3 points or more ("sector weakness"). */
export function sectorWeak(sectors: Record<string, number>, sec: string, median20: number | null): { weak: boolean; move: number | null } {
  const m = sectors[sec];
  if (!Number.isFinite(m) || median20 == null) return { weak: false, move: Number.isFinite(m) ? m : null };
  return { weak: m <= median20 - 0.03, move: m };
}

/** "12 setups fired after the close of 2026-12-08: 7 pullbacks, 3 leaders, 2 gaps." */
export function summaryLine(view: SwingView | null): string {
  if (!view?.day) return "No list yet: the first is built after the next close, once the nightly scan is stored.";
  const n = view.candidates.length;
  const by = FAMILIES.map((f) => [f, view.candidates.filter((c) => c.fam === f.id).length] as const).filter(([, k]) => k > 0);
  const parts = by.map(([f, k]) => `${k} ${f.name.toLowerCase()}`);
  const head = n === 0 ? `No setup fired after the close of ${view.day}` : `${n} setup${n === 1 ? "" : "s"} fired after the close of ${view.day}${parts.length ? `: ${parts.join(", ")}` : ""}`;
  return view.complete ? `${head}.` : `${head} so far (${view.prefiltered - view.read - view.notRead} charts still to read).`;
}

// "What people are saying", one record a session (sentiment3 stages B and C, 2026-12-13). Pure: no database, no
// network, no clock. The writer, the grader and the board reads are in sentiment3-day.server.ts.
//
// ONE RECORD, TWO USES.
//   Boards (stage B)   the Sentiment sub-tab of Stock prices, Under $10, Crypto, Futures and Currencies, and the
//                      market-wide summary on Today, read the newest record and the one five sessions before it.
//   Tests (stage C)    the forward records registered before any record existed are graded from the same rows:
//                        2026-12-12-sentiment3-media-score-forward   (M5, M20, MS)
//                        2026-12-12-sentiment3-expert-blend-forward  (E5, E20, ES)
//                        2026-12-13-sentiment3-disagreement-forward  (D20, DS)
//                        2026-12-13-sentiment3-analyst-trend-forward (A20)
//                        2026-12-13-sentiment3-priced-in-forward     (P-before, P-after)
// Every number on a board is a reading of this record, labelled untested until its entry is judged. Nothing here
// feeds the frozen confluence-v1 rule. A change to any constant in S3_RULE is a new register entry.
import type { S3View } from "./sentiment3.ts";
import { neweyWestT } from "./harness.ts";
import { mulberry32 } from "./breakout-stats.ts";

export const S3_DAY_KIND = "sentiment3-day";
export const S3_TESTS = Object.freeze({
  media: "2026-12-12-sentiment3-media-score-forward",
  blend: "2026-12-12-sentiment3-expert-blend-forward",
  disagree: "2026-12-13-sentiment3-disagreement-forward",
  analyst: "2026-12-13-sentiment3-analyst-trend-forward",
  pricedIn: "2026-12-13-sentiment3-priced-in-forward",
});
export const S3_RULE = Object.freeze({
  firstDay: "2026-12-14",
  /** Written after the session's close and before 13:30 UTC on the next session (the next open, winter time). */
  writeByUtc: "13:30",
  high: 20,
  low: -20,
  horizons: [5, 20] as const,
  /** Round trip per side, as fractions. */
  cost: { e: 0.002, c: 0.004, f: 0.0005, x: 0.0005 } as Record<S3Class, number>,
  minSide: 5,
  minSessions: 60,
  passT: 2.4,
  draws: 200,
  seed: 20261213,
  voidShare: 0.1,
  judgeOn: "2027-06-30",
  recordsBy: "2027-05-31",
  analystLean: 2,
  /** Board flags: the expert blend turned positive (at least +20 now, up 30 or more on five sessions before). */
  turnLevel: 20,
  turnChange: 30,
  /** Coverage spike: 3 or more counted stories in 7 days and at least 3 times the 30 days before's weekly rate. */
  spikeMin: 3,
  spikeTimes: 3,
});

/** e stocks and funds, c coins, f futures and commodities, x currencies quoted as pairs. */
export type S3Class = "e" | "c" | "f" | "x";
/** Flags: 1 in the graded universe, 2 on the Under $10 wide list, 4 the class's media lean is worded (stance gate). */
export const FLAG = { graded: 1, under10: 2, gate: 4 } as const;
/** Expert parts in a fixed order, each -100..+100 or null. */
export const PART_KEYS = ["options", "short", "insiders", "analyst-headlines", "cot", "funding", "etf"] as const;

/**
 * One asset in a record:
 * [symbol, class, media score (raw, -100..100, null under 3 counted), counted stories in 37 days, counted in 7 days,
 *  expert blend (-100..100 or null), live expert parts, parts (PART_KEYS order), net analyst actions in 30 days,
 *  fresh stance (sum of +1/-1 over counted stories published since the previous session's close), fresh count, flags]
 */
export type S3Row = [string, S3Class, number | null, number, number, number | null, number, Array<number | null>, number, number, number, number];
export type S3Day = { day: string; writtenAt: string; version: number; rows: S3Row[]; skipped?: string; notes?: string[] };
/** Excess returns (fractions) by symbol: 5 and 20 sessions after D, and the 5 sessions before D (for priced-in). */
export type S3Outcome = { gradedAt: string; r5: Record<string, number>; r20: Record<string, number>; pre5: Record<string, number>; dropped: string[] };

export const classOfKind = (kind: string): S3Class => (kind === "crypto" ? "c" : kind === "fx" ? "x" : kind === "futures" ? "f" : "e");
const r100 = (x: number | null | undefined): number | null => (x == null || !Number.isFinite(x) ? null : Math.round(x));

/** The record row for one built view. `since` is the previous session's close (ms): stories after it are "fresh". */
export function rowOf(view: S3View, flags: number, since: number): S3Row {
  const m = view.media;
  const byKey = new Map(view.experts.blend.parts.map((p) => [p.key, p]));
  const parts = PART_KEYS.map((k) => {
    const p = byKey.get(k);
    return p && p.value != null && !p.stale ? r100(p.value * 100) : null;
  });
  const analystNet = view.experts.analysts.reduce((a, x) => a + x.dir, 0);
  let fresh = 0;
  let freshN = 0;
  for (const i of m.all) {
    if (!i.counted || !(Date.parse(i.at) > since)) continue;
    freshN++;
    fresh += i.stance === "positive" ? 1 : i.stance === "negative" ? -1 : 0;
  }
  return [view.symbol, classOfKind(view.kind), r100(m.score.score), m.counts.independent, m.counts.last7, r100(view.experts.blend.score), view.experts.blend.used, parts, analystNet, fresh, freshN, flags | (m.gate.shown ? FLAG.gate : 0)];
}

// ------------------------------------------------------------------------------------------------ boards (stage B)

export type BoardRow = {
  symbol: string;
  cls: S3Class;
  /** Raw media score; shown as a lean only when `mediaShown`. */
  media: number | null;
  mediaShown: boolean;
  counted: number;
  last7: number;
  spike: boolean;
  expert: number | null;
  parts: number;
  /** Change in the expert blend since the record five sessions earlier (null when either is missing). */
  expertChange: number | null;
  turningPositive: boolean;
  /** Experts and media lean opposite ways, both 20 or more; null when the media lean is not worded for this class. */
  disagree: boolean | null;
  under10: boolean;
};

export const isSpike = (counted: number, last7: number): boolean => {
  const prior = Math.max(0, counted - last7);
  const weekly = (prior * 7) / 30;
  return last7 >= S3_RULE.spikeMin && last7 >= S3_RULE.spikeTimes * weekly;
};

export function boardRows(latest: S3Day, earlier: S3Day | null): BoardRow[] {
  const before = new Map((earlier?.rows ?? []).map((r) => [r[0], r]));
  return latest.rows.map((r) => {
    const [symbol, cls, media, counted, last7, expert, parts, , , , , flags] = r;
    const was = before.get(symbol);
    const change = expert != null && was && was[5] != null ? expert - was[5] : null;
    const shown = (flags & FLAG.gate) !== 0;
    return {
      symbol,
      cls,
      media,
      mediaShown: shown,
      counted,
      last7,
      spike: isSpike(counted, last7),
      expert,
      parts,
      expertChange: change,
      turningPositive: expert != null && expert >= S3_RULE.turnLevel && change != null && change >= S3_RULE.turnChange,
      disagree: !shown ? null : media != null && expert != null ? Math.sign(media) === -Math.sign(expert) && Math.abs(media) >= S3_RULE.high && Math.abs(expert) >= S3_RULE.high : false,
      under10: (flags & FLAG.under10) !== 0,
    };
  });
}

export type LeanShare = { scored: number; positive: number; negative: number; mixed: number };
export type MarketSummary = {
  day: string;
  earlierDay: string | null;
  byClass: Array<{ cls: S3Class; experts: LeanShare; expertsBefore: LeanShare | null; mediaCounted: number; mediaShown: boolean; spikes: number }>;
  bySector: Array<{ sector: string; experts: LeanShare; expertsBefore: LeanShare | null }>;
};

const share = (xs: Array<number | null>): LeanShare => {
  const s = xs.filter((x): x is number => x != null);
  return { scored: s.length, positive: s.filter((x) => x >= S3_RULE.high).length, negative: s.filter((x) => x <= S3_RULE.low).length, mixed: s.filter((x) => x > S3_RULE.low && x < S3_RULE.high).length };
};

/** What share of covered names lean which way, by class and (stocks) by sector, against the record five sessions earlier. */
export function marketSummary(latest: S3Day, earlier: S3Day | null, sectorOf: (symbol: string) => string | null): MarketSummary {
  const classes: S3Class[] = ["e", "c", "f", "x"];
  const byClass = classes.map((cls) => {
    const now = latest.rows.filter((r) => r[1] === cls);
    const was = earlier ? earlier.rows.filter((r) => r[1] === cls) : null;
    return { cls, experts: share(now.map((r) => r[5])), expertsBefore: was ? share(was.map((r) => r[5])) : null, mediaCounted: now.filter((r) => r[3] > 0).length, mediaShown: now.some((r) => (r[11] & FLAG.gate) !== 0), spikes: now.filter((r) => isSpike(r[3], r[4])).length };
  });
  const sectors = new Map<string, { now: Array<number | null>; was: Array<number | null> }>();
  for (const r of latest.rows) {
    if (r[1] !== "e") continue;
    const sec = sectorOf(r[0]);
    if (!sec) continue;
    const g = sectors.get(sec) ?? { now: [], was: [] };
    g.now.push(r[5]);
    sectors.set(sec, g);
  }
  for (const r of earlier?.rows ?? []) {
    if (r[1] !== "e") continue;
    const sec = sectorOf(r[0]);
    const g = sec ? sectors.get(sec) : undefined;
    if (g) g.was.push(r[5]);
  }
  const bySector = [...sectors.entries()]
    .map(([sector, g]) => ({ sector, experts: share(g.now), expertsBefore: earlier ? share(g.was) : null }))
    .filter((s) => s.experts.scored >= 10)
    .sort((a, b) => b.experts.scored - a.experts.scored);
  return { day: latest.day, earlierDay: earlier?.day ?? null, byClass, bySector };
}

// ------------------------------------------------------------------------------------------------ grading (stage C)

/** Excess return of one asset: its return minus the benchmark's over the same closes, or raw when there is none. */
export function excess(entry: number, exit: number, benchEntry: number | null, benchExit: number | null): number | null {
  if (!(entry > 0) || !(exit > 0)) return null;
  // A consecutive-close jump of more than 2x either way is treated as a split or a bad print and dropped.
  if (exit / entry > 2 || entry / exit > 2) return null;
  const r = exit / entry - 1;
  return benchEntry != null && benchExit != null && benchEntry > 0 && benchExit > 0 ? r - (benchExit / benchEntry - 1) : r;
}

/**
 * algo12: excess against a benchmark the entry NAMES. Without the benchmark's two closes there is no excess, so the unit is
 * left out; it was stored as the asset's raw return, which is another measure. An asset with no benchmark keeps its own.
 */
export function excessOver(named: boolean, entry: number, exit: number, benchEntry: number | null, benchExit: number | null): number | null {
  return named && !((benchEntry ?? 0) > 0 && (benchExit ?? 0) > 0) ? null : excess(entry, exit, benchEntry, benchExit);
}

type Graded = { rec: S3Day; out: S3Outcome | null };
type Pick = (r: S3Row) => number | null;
export type CellResult = { cell: string; sessions: number; mean: number | null; t: number | null; halves: [number | null, number | null]; placeboPass: number | null; verdict: "collecting" | "PASS" | "FAIL" | "TOO FEW TO TELL" | "VOID" };
export type S3Tally = { asOf: string; status: "collecting" | "judging" | "judged"; cells: Record<string, CellResult>; records: number; graded: number; skipped: number; /** Placebo shares of the primary cells, filled one cell a run from the judging day. */ placebo: Record<string, number> };
/** The six cells with a placebo (stocks and funds pooled). */
export const PRIMARY_CELLS = ["M5", "M20", "MS", "E5", "E20", "ES"] as const;

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Per-session values of a cell, every graded record in order (overlapping holding periods are left to the Newey-West lags). */
function cellSeries(days: readonly Graded[], cls: S3Class | "pool-e", horizon: number, value: (rows: Array<{ r: S3Row; ret: number }>, cost: number) => number | null, pick: Pick | null): number[] {
  const out: number[] = [];
  days.forEach((d) => {
    if (!d.out || d.rec.skipped) return;
    const rets = horizon === 5 ? d.out.r5 : horizon === 20 ? d.out.r20 : d.out.pre5;
    const rows: Array<{ r: S3Row; ret: number }> = [];
    for (const r of d.rec.rows) {
      if ((r[11] & FLAG.graded) === 0) continue;
      if (cls === "pool-e" ? r[1] !== "e" : r[1] !== cls) continue;
      const ret = rets[r[0]];
      if (ret == null || !Number.isFinite(ret)) continue;
      if (pick && pick(r) == null) continue;
      rows.push({ r, ret });
    }
    const v = value(rows, S3_RULE.cost[cls === "pool-e" ? "e" : cls]);
    if (v == null) return;
    out.push(v);
  });
  return out;
}

/** High minus low, net of a round trip on each side; null under the minimum on either side. */
const spreadOf = (pick: Pick) => (rows: Array<{ r: S3Row; ret: number }>, cost: number): number | null => {
  const hi = rows.filter((x) => (pick(x.r) ?? 0) >= S3_RULE.high).map((x) => x.ret);
  const lo = rows.filter((x) => (pick(x.r) ?? 0) <= S3_RULE.low).map((x) => x.ret);
  if (hi.length < S3_RULE.minSide || lo.length < S3_RULE.minSide) return null;
  return mean(hi)! - mean(lo)! - 2 * cost;
};
export const pickMedia: Pick = (r) => r[2];
export const pickBlend: Pick = (r) => r[5];
export const pickAnalyst: Pick = (r) => (r[7][3] == null && r[8] === 0 ? null : r[8] >= S3_RULE.analystLean ? S3_RULE.high : r[8] <= -S3_RULE.analystLean ? S3_RULE.low : 0);
/** Disagreement rows: experts and media opposite, both 20 or more; the value is the experts' side (+20 or -20). */
export const pickDisagree: Pick = (r) => (r[2] != null && r[5] != null && Math.abs(r[2]) >= S3_RULE.high && Math.abs(r[5]) >= S3_RULE.high && Math.sign(r[2]) !== Math.sign(r[5]) ? Math.sign(r[5]) * S3_RULE.high : null);
const pickAgree: Pick = (r) => (r[2] != null && r[5] != null && Math.abs(r[2]) >= S3_RULE.high && Math.abs(r[5]) >= S3_RULE.high && Math.sign(r[2]) === Math.sign(r[5]) ? 0 : null);

/** Signed by the fresh stance: what the price did before (pre5) or after (r5) the stories; null without fresh stance. */
const signedFresh = (rows: Array<{ r: S3Row; ret: number }>): number | null => {
  const xs = rows.filter((x) => x.r[10] > 0 && x.r[9] !== 0).map((x) => Math.sign(x.r[9]) * x.ret);
  return xs.length >= S3_RULE.minSide ? mean(xs)! : null;
};

function judge(cell: string, xs: number[], lag: number, placebo: (() => number[])[] | null, now: string, known?: number | null, needsPlacebo = false): CellResult {
  const nw = neweyWestT(xs, lag);
  const h = Math.floor(xs.length / 2);
  const halves: [number | null, number | null] = [mean(xs.slice(0, h)), mean(xs.slice(h))];
  const passes = (ys: number[]) => {
    const t = neweyWestT(ys, lag).t;
    const k = Math.floor(ys.length / 2);
    return ys.length >= S3_RULE.minSessions && t != null && t >= S3_RULE.passT && (mean(ys.slice(0, k)) ?? 0) > 0 && (mean(ys.slice(k)) ?? 0) > 0;
  };
  let placeboPass: number | null = known ?? null;
  if (placeboPass == null && placebo && xs.length >= S3_RULE.minSessions) placeboPass = placebo.filter((f) => passes(f())).length / placebo.length;
  const due = now >= S3_RULE.judgeOn;
  // A primary cell is judged only with its placebo share in hand (computed one cell a run on and after the judging day).
  const waiting = needsPlacebo && placeboPass == null && xs.length >= S3_RULE.minSessions;
  const verdict: CellResult["verdict"] = !due || waiting ? "collecting" : xs.length < S3_RULE.minSessions ? "TOO FEW TO TELL" : placeboPass != null && placeboPass > S3_RULE.voidShare ? "VOID" : passes(xs) ? "PASS" : "FAIL";
  return { cell, sessions: xs.length, mean: nw.mean, t: nw.t, halves, placeboPass, verdict };
}

type Cand = { sym: string; ret: number; score: number };
type Compact = Array<{ cands: Cand[]; pool: number[] }>;

/** The rows a stocks-and-funds cell can take, per record (graded, with a return, with a score), and the session's pool of scores. */
function compactOf(days: readonly Graded[], horizon: 5 | 20, pick: Pick): Compact {
  return days.map((d) => {
    if (!d.out || d.rec.skipped) return { cands: [], pool: [] };
    const rets = horizon === 5 ? d.out.r5 : d.out.r20;
    const cands: Cand[] = [];
    const pool: number[] = [];
    for (const r of d.rec.rows) {
      if (r[1] !== "e") continue;
      const v = pick(r);
      if (v == null) continue;
      pool.push(v);
      const ret = rets[r[0]];
      if ((r[11] & FLAG.graded) !== 0 && ret != null && Number.isFinite(ret)) cands.push({ sym: r[0], ret, score: v });
    }
    return { cands, pool };
  });
}

/** Per-session values in record order. */
function runCompact(c: Compact, value: (xs: ReadonlyArray<{ score: number; ret: number }>) => number | null): number[] {
  const out: number[] = [];
  c.forEach((s) => {
    if (!s.cands.length) return;
    const v = value(s.cands);
    if (v != null) out.push(v);
  });
  return out;
}

const spreadC = (cost: number) => (xs: ReadonlyArray<{ score: number; ret: number }>): number | null => {
  let hs = 0, hn = 0, ls = 0, ln = 0;
  for (const x of xs) {
    if (x.score >= S3_RULE.high) {
      hs += x.ret;
      hn++;
    } else if (x.score <= S3_RULE.low) {
      ls += x.ret;
      ln++;
    }
  }
  return hn < S3_RULE.minSide || ln < S3_RULE.minSide ? null : hs / hn - ls / ln - 2 * cost;
};
const sizeC = (xs: ReadonlyArray<{ score: number; ret: number }>): number | null => {
  let es = 0, en = 0, ms = 0, mn = 0;
  for (const x of xs) {
    if (Math.abs(x.score) >= S3_RULE.high) {
      es += Math.abs(x.ret);
      en++;
    } else {
      ms += Math.abs(x.ret);
      mn++;
    }
  }
  return en < S3_RULE.minSide || mn < S3_RULE.minSide ? null : es / en - ms / mn;
};

/** Placebo draws: each session's scores drawn without replacement from its own pool of scored stocks and funds (seeded). */
function placebo(c: Compact, value: Parameters<typeof runCompact>[1]): Array<() => number[]> {
  // Fisher-Yates from any starting order gives a uniform draw, so each session's pool is shuffled in place across draws.
  const pools = c.map((s) => Float64Array.from(s.pool));
  const rows = c.map((s) => s.cands.map((x) => ({ score: x.score, ret: x.ret })));
  return Array.from({ length: S3_RULE.draws }, (_, k) => () => {
    const rnd = mulberry32(S3_RULE.seed + k);
    const out: number[] = [];
    c.forEach((s, si) => {
      const n = s.cands.length;
      if (!n) return;
      const pool = pools[si];
      const take = Math.min(n, pool.length);
      for (let i = 0; i < take; i++) {
        const j = i + Math.floor(rnd() * (pool.length - i));
        const t = pool[i];
        pool[i] = pool[j];
        pool[j] = t;
      }
      const r = rows[si];
      for (let i = 0; i < n; i++) r[i].score = pool[i];
      const v = value(r);
      if (v != null) out.push(v);
    });
    return out;
  });
}

/**
 * Every cell of the five entries from the graded records, in session order. Judged once on S3_RULE.judgeOn on
 * records written by S3_RULE.recordsBy; the placebo runs only once a cell has its minimum sessions.
 */
export function tallyS3(all: readonly Graded[], nowDay: string, opts: { placeboFor?: ReadonlySet<string> | "all"; known?: Readonly<Record<string, number>> } = {}): S3Tally {
  const want = (cell: string) => opts.placeboFor === "all" || (opts.placeboFor instanceof Set && opts.placeboFor.has(cell));
  const known = opts.known ?? {};
  const days = [...all].filter((d) => d.rec.day <= S3_RULE.recordsBy || nowDay < S3_RULE.judgeOn).sort((a, b) => a.rec.day.localeCompare(b.rec.day));
  const cells: Record<string, CellResult> = {};
  for (const [name, pick] of [["M", pickMedia], ["E", pickBlend]] as const) {
    for (const h of S3_RULE.horizons) {
      const c = compactOf(days, h, pick);
      const v = spreadC(S3_RULE.cost.e);
      const id = `${name}${h}`;
      cells[id] = judge(id, runCompact(c, v), h, want(id) ? placebo(c, v) : null, nowDay, known[id], true);
      for (const cls of ["c", "f"] as const) cells[`${name}${h}-${cls}`] = judge(`${name}${h}-${cls}`, cellSeries(days, cls, h, spreadOf(pick), pick), h, null, nowDay);
    }
    const c5 = compactOf(days, 5, pick);
    cells[`${name}S`] = judge(`${name}S`, runCompact(c5, sizeC), 5, want(`${name}S`) ? placebo(c5, sizeC) : null, nowDay, known[`${name}S`], true);
  }
  // Disagreement: does the experts' side win (net of costs), and do disagreeing names move more than agreeing ones.
  cells.D20 = judge("D20", cellSeries(days, "pool-e", 20, (rows, cost) => {
    const xs = rows.filter((x) => pickDisagree(x.r) != null).map((x) => Math.sign(pickDisagree(x.r)!) * x.ret - cost);
    return xs.length >= S3_RULE.minSide ? mean(xs)! : null;
  }, null), 20, null, nowDay);
  cells.DS = judge("DS", cellSeries(days, "pool-e", 5, (rows) => {
    const dis = rows.filter((x) => pickDisagree(x.r) != null).map((x) => Math.abs(x.ret));
    const agr = rows.filter((x) => pickAgree(x.r) != null).map((x) => Math.abs(x.ret));
    return dis.length >= S3_RULE.minSide && agr.length >= S3_RULE.minSide ? mean(dis)! - mean(agr)! : null;
  }, null), 5, null, nowDay);
  cells.A20 = judge("A20", cellSeries(days, "pool-e", 20, spreadOf(pickAnalyst), pickAnalyst), 20, null, nowDay);
  cells["P-before"] = judge("P-before", cellSeries(days, "pool-e", 0, signedFresh, null), 5, null, nowDay);
  cells["P-after"] = judge("P-after", cellSeries(days, "pool-e", 5, signedFresh, null), 5, null, nowDay);
  const placeboOut: Record<string, number> = {};
  for (const id of PRIMARY_CELLS) if (cells[id].placeboPass != null) placeboOut[id] = cells[id].placeboPass!;
  const open = PRIMARY_CELLS.some((id) => cells[id].verdict === "collecting");
  return {
    asOf: nowDay,
    status: nowDay < S3_RULE.judgeOn ? "collecting" : open ? "judging" : "judged",
    cells,
    placebo: placeboOut,
    records: all.length,
    graded: all.filter((d) => d.out).length,
    skipped: all.filter((d) => d.rec.skipped).length,
  };
}

/** The priced-in reading of the two P cells (entry 2026-12-13-sentiment3-priced-in-forward). */
export function pricedInVerdict(t: S3Tally): "collecting" | "TOO FEW TO TELL" | "IN THE PRICE" | "AHEAD OF THE PRICE" | "NEITHER" {
  const b = t.cells["P-before"];
  const a = t.cells["P-after"];
  if (!b || !a || t.status !== "judged") return "collecting";
  if (b.sessions < S3_RULE.minSessions || a.sessions < S3_RULE.minSessions) return "TOO FEW TO TELL";
  if (a.verdict === "PASS") return "AHEAD OF THE PRICE";
  if (b.verdict === "PASS" && !(a.t != null && a.t >= 2)) return "IN THE PRICE";
  return "NEITHER";
}

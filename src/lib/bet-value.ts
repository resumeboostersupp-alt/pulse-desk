// The Kalshi and Polymarket tabs as a decision page, not a database of bets (owner 2026-12-08: "It's only like a
// database of bets. We need to get value. Also suggest who you should pick in each event box across kalshi and
// polymarket"). Pure: no database, no network, so every rule is tested on made-up rows (bet-value.test.ts).
//
// Each event card says, in this order and honestly labelled:
//   1. the market's pick: the outcome the price favours, its chance, what it costs after the fee (the break-even), and
//      the better of the two exchanges' prices where the same question is listed on both. It is the market's own
//      favourite, not an edge: buying the favourite has never beaten the price after costs here (edge ledger 2026-12-08);
//   2. our record at this price: how sides priced in the same band (and subject) on the same exchange have settled in
//      the site's own graded marks, with n, a 95% interval, and whether that beat the price after fees. Descriptive,
//      from settled results only, each bet counted at its last mark from a UTC day before its close's day;
//   3. the site's pick: ONLY where a registered test for that kind of question passed after fees, naming the side and
//      the edge in cents with the test's id. Where none has (today: everywhere) the card says so plainly;
//   4. money on the table: sets that lock in money, cross-exchange gaps after fees, and Yes+No under $1 after fees.
// Never sizing, orders or "buy" wording.
import { longLast } from "./card3/wait.ts";
import { chanceOf } from "./price-words.ts";
import { gameDayOf, nyToday } from "./game-day.ts";
import { sureSide } from "./bets.ts";
import { setProven } from "./mispriced.ts";
import { UNCHECKED, notLockIn, type PairCheck } from "./pair-check.ts";
import { legFee, pairBest, POLY_RATE_CEILING as STRATEGY_POLY_CEILING } from "./bets-strategy.ts";
import { realCost, type RealCost } from "./real-cost.ts";
import { dollarsDay, subjectOf, type BoardBet, type OtherSide, type Subject } from "./bets-board.ts";
import { oldestRead, tooOldToCompare, type QuoteLeg } from "./quote-age.ts";

// ------------------------------------------------------------------ bands, subjects, fees

/**
 * The price bands of the side bought, frozen in 2026-12-08-favourite-longshot-bands-forward: the cheap bands are the
 * long shots, the dear ones the favourites. Prices under 2 or over 98 cents are all but decided and left out.
 */
export const VALUE_BANDS: ReadonlyArray<readonly [number, number]> = [
  [0.02, 0.1],
  [0.1, 0.25],
  [0.25, 0.5],
  [0.5, 0.75],
  [0.75, 0.9],
  [0.9, 0.98],
];
const EPS = 1e-9;

/** The band a side's price falls in: [from, to), the last band closed at 98 cents. -1 outside 2 to 98 cents. */
export function bandOf(price: number | null | undefined): number {
  if (price == null || !Number.isFinite(price)) return -1;
  for (let i = 0; i < VALUE_BANDS.length; i++) {
    const [lo, hi] = VALUE_BANDS[i];
    const last = i === VALUE_BANDS.length - 1;
    if (price >= lo - EPS && (last ? price <= hi + EPS : price < hi - EPS)) return i;
  }
  return -1;
}
export const bandText = (i: number) => (i < 0 ? "–" : `${Math.round(VALUE_BANDS[i][0] * 100)} to ${Math.round(VALUE_BANDS[i][1] * 100)}¢`);

/** Polymarket's highest listed taker rate: charged where a market's own rate was not stored (the same ceiling as favourite-quote.ts). */
export const POLY_RATE_CEILING = STRATEGY_POLY_CEILING;

/**
 * The taker fee on one share bought at `cost`. Kalshi: ceil(rate x 100 x c x (1 - c)) cents (rate: the series' own, else 0.07) on a 100-contract order,
 * per contract (the cheapest a buyer can do; favourite-quote.ts ORDER_CONTRACTS). Polymarket: rate x c x (1 - c) at
 * the market's listed rate, the ceiling where none is known. 0 outside (0, 1).
 */
export function feePerShare(venue: string, cost: number, rate: number | null | undefined): number {
  // dataaudit9 stage B: the shared leg rule (bets-strategy.ts legFee) on a 100-contract order.
  return legFee(venue, cost, rate, 100);
}

// ------------------------------------------------------------------ small statistics

/**
 * A 95% Wilson interval for a share p of n sides whose grouped standard error is se: the effective n is n divided by
 * the design effect se² / (p(1-p)/n), floored at 1 and never above n (math audit 3). With p at 0 or 1 the design effect
 * cannot be read from the data, so the plain n is used (the most generous honest choice: the interval only gets wider
 * with fewer effective sides).
 */
export function wilsonGrouped(p: number, se: number, n: number, z = 1.96): { lo: number; hi: number; nEff: number } {
  if (!(n > 0) || !Number.isFinite(p)) return { lo: 0, hi: 1, nEff: 0 };
  const binVar = (p * (1 - p)) / n;
  const deff = binVar > 0 && se > 0 ? Math.max(1, (se * se) / binVar) : 1;
  const m = Math.max(1, n / deff);
  const z2 = z * z;
  const centre = (p + z2 / (2 * m)) / (1 + z2 / m);
  const half = (z / (1 + z2 / m)) * Math.sqrt((p * (1 - p)) / m + z2 / (4 * m * m));
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half), nEff: m };
}

/**
 * The money a matched pair leaves per $1 after both fees, priced the way this page prices everything else (math audit 3):
 * Kalshi's fee on a 100-contract order and Polymarket's fee at its published ceiling when the market's own rate is
 * unknown. The board's crossGap charges a 1-contract Kalshi fee and no Polymarket fee when the rate is unknown, which
 * overstated gaps here: Kalshi ask 0.48 and Polymarket bid 0.505 (rate unknown) read +0.5¢ there and −0.75¢ here.
 */
export function pairAfterFees(here: { venue: string; bid: number | null; ask: number | null; feeRate: number | null }, there: { venue: string; bid: number | null; ask: number | null; feeRate?: number | null }): number | null {
  // dataaudit9 stage B: one function with the Both board's crossGap (bets-strategy.ts pairBest, 100-contract order).
  return pairBest(here, there, 100)?.pays ?? null;
}

/** One listing of a matched pair, as the gap check reads it. `closesAt` and `volumeDay` are used when present. */
export type PairSide = { venue: string; bid: number | null; ask: number | null; feeRate?: number | null; closesAt?: string | null; volumeDay?: number | null };

/** The widest gap a matched pair can show and still be read as one bet priced twice (in dollars a pair, after fees). */
export const PAIR_GAP_CEILING = 0.25;

/**
 * The pair's gap as the page may show it, or null when it is held back (dataaudit M3). Held back when either listing
 * has no bid (a one-sided book is not a market: nobody is buying there, so its ask is not a price), and when the gap
 * is wider than PAIR_GAP_CEILING: two listings that far apart are different bets or a dead book, not money on the
 * table. The Victoria third-place pair (Kalshi bid 0, ask 15¢; Polymarket 96¢) read "+79.7¢ a pair".
 */
export function pairGapShown(here: PairSide & { feeRate: number | null }, there: PairSide, now: number | null = null): number | null {
  if (!(here.bid != null && here.bid > 0) || !(there.bid != null && there.bid > 0)) return null;
  // Patch B: also held back when either listing's closing time has passed (the event is over and the book is what
  // was left behind), or when either listing is known to have had no trade in the last day.
  const over = (s: PairSide) => now != null && !!s.closesAt && Number.isFinite(Date.parse(s.closesAt)) && Date.parse(s.closesAt) <= now;
  const idle = (s: PairSide) => s.volumeDay != null && Number.isFinite(s.volumeDay) && s.volumeDay <= 0;
  if (over(here) || over(there) || idle(here) || idle(there)) return null;
  const g = pairAfterFees(here, there);
  return g != null && g <= PAIR_GAP_CEILING ? g : null;
}

/**
 * A stored time as an ISO instant. The regular check keeps some times as "2026-12-12 20:32" (UTC with no zone), which
 * Date.parse reads as the reader's own local time: a New York reader saw "checked 8:32 PM ET" at 3:53 PM (dataaudit
 * W3). A string that already names its zone is returned as it is.
 */
export function utcStamp(at: string | null | undefined): string {
  const s = String(at ?? "").trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?$/.exec(s);
  return m ? `${m[1]}T${m[2]}${m[3] ?? ":00"}Z` : s;
}

/**
 * The kept sets the page may call a lock (dataaudit M2). A set that buys "yes" on every listed outcome pays only if
 * one of them happens; a question such as "which will be first to … before 2027" can end with none, so that set
 * locks in nothing and is left out (it read "locks in $1,106 on $777"); mispriced.ts fieldLocked no longer makes such
 * a row, and this drops one kept from before. kpm2: nor is a set made before FIELD_RULE, or one whose list has no
 * outcome for a winner not named (mispriced.ts setProven). Every time is made an ISO instant.
 */
export function provenLocks<T extends { kind: string; title: string; checkedAt: string; labels?: string[]; rule?: number | null }>(locks: readonly T[]): T[] {
  return locks.filter((l) => setProven(l)).map((l) => ({ ...l, checkedAt: utcStamp(l.checkedAt) }));
}

/**
 * The standard error of a mean grouped by cluster (sandwich, with G/(G-1)): one question's outcomes settle together,
 * so they are one draw. Every row its own cluster gives the ordinary standard error. 0 with fewer than two clusters.
 * Same estimate as bets.ts clusteredSe, restated here on (value, cluster) pairs.
 */
export function groupedMean(xs: Array<{ v: number; q: string }>): { n: number; groups: number; mean: number; se: number } {
  const n = xs.length;
  if (!n) return { n: 0, groups: 0, mean: 0, se: 0 };
  const mean = xs.reduce((s, x) => s + x.v, 0) / n;
  const sums = new Map<string, number>();
  for (const x of xs) sums.set(x.q, (sums.get(x.q) ?? 0) + (x.v - mean));
  const g = sums.size;
  if (g < 2) return { n, groups: g, mean, se: 0 };
  let ss = 0;
  for (const v of sums.values()) ss += v * v;
  return { n, groups: g, mean, se: Math.sqrt((ss / (n * n)) * (g / (g - 1))) };
}

/** One-sided p from a t read as normal: P(Z >= t). */
export function pAbove(t: number): number {
  // Abramowitz and Stegun 26.2.17, ample for a multiple-testing rank.
  const z = Math.abs(t);
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const tail = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return t >= 0 ? tail : 1 - tail;
}

/** Benjamini-Hochberg at q: which of the p values are discoveries. */
export function bhPass(ps: number[], q = 0.05): boolean[] {
  const order = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  let k = 0;
  order.forEach((x, r) => {
    if (x.p <= ((r + 1) / ps.length) * q) k = r + 1;
  });
  const out = ps.map(() => false);
  for (let r = 0; r < k; r++) out[order[r].i] = true;
  return out;
}

// ------------------------------------------------------------------ the graded marks and their two sides

/** One settled bet as written down: its last mark from a UTC day before its close's day, and how it settled. */
export type GradedMark = {
  venue: string;
  id: string;
  /** The question (the exchange's event) the bet is an outcome of; the bet's own id when unknown. */
  question: string;
  subject: Subject;
  day: string;
  closesAt: string;
  price: number;
  bid: number;
  ask: number;
  /** The listing's fee rate written beside the mark (Polymarket), null when it was not. */
  feeRate: number | null;
  yes: boolean;
};

export type MarkSide = { side: "yes" | "no"; price: number; cost: number; fee: number; won: boolean; result: number };

/**
 * Both sides of a settled bet as a buyer at the ask would have held them: Yes at the price p, costing the ask; No at
 * 1 - p, costing one dollar less the bid. Each with its taker fee and its result per share after the fee. A side
 * without a usable cost is left out.
 */
export function sidesOf(m: Pick<GradedMark, "venue" | "price" | "bid" | "ask" | "feeRate" | "yes">): MarkSide[] {
  const out: MarkSide[] = [];
  const add = (side: "yes" | "no", price: number, cost: number, won: boolean) => {
    if (!(cost > 0 && cost < 1) || !Number.isFinite(price)) return;
    const fee = feePerShare(m.venue, cost, m.feeRate);
    out.push({ side, price, cost, fee, won, result: (won ? 1 : 0) - cost - fee });
  };
  add("yes", m.price, m.ask, m.yes);
  add("no", 1 - m.price, 1 - m.bid, !m.yes);
  return out;
}

// ------------------------------------------------------------------ our record at this price (descriptive)

export type RecordCell = {
  venue: string;
  /** A subject, or "All" for every subject on the exchange together. */
  subject: Subject | "All";
  band: number;
  /** Sides counted, and the questions they come from. */
  n: number;
  questions: number;
  /** How often a side priced in the band won, with a 95% interval (grouped by question), and the average price it carried. */
  won: number;
  wonLo: number;
  wonHi: number;
  price: number;
  /** The average cost paid with the fee: the break-even win rate. */
  paid: number;
  /** The result per share after the fee, with a 95% interval. */
  result: number;
  resultLo: number;
  resultHi: number;
  /** beat: the interval sits above zero after fees; short: below; even: it covers zero; too few: under MIN_RECORD sides. */
  verdict: "beat" | "short" | "even" | "too few";
  from: string | null;
  to: string | null;
};
/** Fewer sides than this in a cell and its figures are not read as a record. */
export const MIN_RECORD = 30;

export type GridRow = { venue: string; subject: string; n: number; cells: Array<RecordCell | null> };
/**
 * The crowd's record by subject and price band as one grid (betsnext stage D, 2026-12-14): one row per exchange and
 * subject, one column per band (VALUE_BANDS), the exchange's "All" row first, then subjects by sides counted. Reads the
 * record cells the page already works out; adds no test of its own (2026-12-08-favourite-longshot-bands-forward is the
 * registered test of these same cells). Pure.
 */
export function subjectGrid(cells: readonly RecordCell[], venue?: string | null): GridRow[] {
  const rows = new Map<string, GridRow>();
  for (const c of cells) {
    if (venue && venue !== "both" && c.venue !== venue) continue;
    if (c.band < 0 || c.band >= VALUE_BANDS.length) continue;
    const k = `${c.venue}|${c.subject}`;
    const r = rows.get(k) ?? { venue: c.venue, subject: c.subject, n: 0, cells: VALUE_BANDS.map(() => null) };
    r.cells[c.band] = c;
    r.n += c.n;
    rows.set(k, r);
  }
  return [...rows.values()].sort((a, b) => a.venue.localeCompare(b.venue) || (a.subject === "All" ? -1 : b.subject === "All" ? 1 : b.n - a.n || a.subject.localeCompare(b.subject)));
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The descriptive record, per exchange x subject x band and per exchange x band over every subject ("All"). */
export function recordCells(marks: GradedMark[]): RecordCell[] {
  const cells = new Map<string, { venue: string; subject: Subject | "All"; band: number; rows: Array<{ s: MarkSide; q: string; day: string }> }>();
  const put = (venue: string, subject: Subject | "All", band: number, s: MarkSide, q: string, day: string) => {
    const k = `${venue}|${subject}|${band}`;
    const c = cells.get(k) ?? { venue, subject, band, rows: [] };
    c.rows.push({ s, q, day });
    cells.set(k, c);
  };
  for (const m of marks) {
    for (const s of sidesOf(m)) {
      const b = bandOf(s.price);
      if (b < 0) continue;
      put(m.venue, m.subject, b, s, m.question, m.day);
      put(m.venue, "All", b, s, m.question, m.day);
    }
  }
  const out: RecordCell[] = [];
  for (const c of cells.values()) {
    const won = groupedMean(c.rows.map((r) => ({ v: r.s.won ? 1 : 0, q: r.q })));
    const res = groupedMean(c.rows.map((r) => ({ v: r.s.result, q: r.q })));
    const n = c.rows.length;
    const days = c.rows.map((r) => r.day).sort();
    // Math audit 3: a normal interval with the grouped SE collapses to a point when every side in a cell won (or every
    // one lost): 30 long shots at 5¢ all lost read "won 0.0% (95%: 0.0% to 0.0%)… fell short", though 0 wins in 30 at a
    // 5% chance happens 21% of the time. The win share gets a Wilson interval on the effective number of sides (n over
    // the grouping's design effect, never more than n), and since each side's result is won minus what it paid, the
    // result interval is at least that interval less the mean paid. Never narrower than the grouped normal interval.
    const paid = c.rows.reduce((s, r) => s + r.s.cost + r.s.fee, 0) / n;
    const w = wilsonGrouped(won.mean, won.se, n);
    const lo = Math.min(res.mean - 1.96 * res.se, w.lo - paid);
    const hi = Math.max(res.mean + 1.96 * res.se, w.hi - paid);
    out.push({
      venue: c.venue,
      subject: c.subject,
      band: c.band,
      n,
      questions: won.groups,
      won: won.mean,
      wonLo: clamp01(Math.min(won.mean - 1.96 * won.se, w.lo)),
      wonHi: clamp01(Math.max(won.mean + 1.96 * won.se, w.hi)),
      price: c.rows.reduce((s, r) => s + r.s.price, 0) / n,
      paid,
      result: res.mean,
      resultLo: lo,
      resultHi: hi,
      verdict: n < MIN_RECORD || res.groups < 2 ? "too few" : lo > 0 ? "beat" : hi < 0 ? "short" : "even",
      from: days[0] ?? null,
      to: days[days.length - 1] ?? null,
    });
  }
  return out.sort((a, b) => a.venue.localeCompare(b.venue) || a.subject.localeCompare(b.subject) || a.band - b.band);
}

/**
 * How many record cells would read "beat" by luck alone (models8 audit H4). A cell reads "beat" when its 95% interval
 * sits above zero: with no edge anywhere that happens about 2.5% of the time per cell, so among `read` cells (those with
 * enough sides to be read) about read x 0.025 would beat by chance. Cells are not independent (both sides of one
 * question land in mirrored bands), so this is a guide, not a correction. "All" rows are counted with the subjects.
 */
export function luckyBeats(cells: readonly RecordCell[], venue?: string | null): { read: number; beat: number; byLuck: number } {
  const own = cells.filter((c) => (!venue || venue === "both" || c.venue === venue) && c.verdict !== "too few");
  return { read: own.length, beat: own.filter((c) => c.verdict === "beat").length, byLuck: Math.round(own.length * 0.025 * 10) / 10 };
}

/** The record cell for a side: its own subject when that cell has enough sides, else every subject on the exchange. */
export function recordFor(cells: RecordCell[], venue: string, subject: Subject, price: number): { cell: RecordCell; pooled: boolean } | null {
  const band = bandOf(price);
  if (band < 0) return null;
  const own = cells.find((c) => c.venue === venue && c.subject === subject && c.band === band);
  if (own && own.verdict !== "too few") return { cell: own, pooled: false };
  const all = cells.find((c) => c.venue === venue && c.subject === "All" && c.band === band);
  return all ? { cell: all, pooled: true } : own ? { cell: own, pooled: false } : null;
}

// ------------------------------------------------------------------ test (a): favourite-longshot bands, forward

/** algo12: tests (a) and (c) name Kalshi's fee as 0.07 x c x (1 - c); a series' own rate, stored later, is not theirs. */
const entryRate = (venue: string, rate: number | null): number | null => (venue === "kalshi" ? null : rate);

export const TEST_A = {
  id: "2026-12-08-favourite-longshot-bands-forward",
  /** Marks written on or after this day count. */
  from: "2026-12-09",
  /** Bets closing after this are left for later; judged once on judgeOn. */
  closesBy: "2027-06-15T23:59:59Z",
  judgeOn: "2027-06-30",
  minPerHalf: 60,
  q: 0.05,
} as const;

export type TestState = "collecting" | "passed" | "did not pass" | "too few to tell";
export type ACell = { venue: string; subject: Subject; band: number; n: number; questions: number; mean: number; t: number; early: { mean: number; t: number; questions: number }; late: { mean: number; t: number; questions: number }; eligible: boolean; bh: boolean; pass: boolean };
export type AStatus = { id: string; state: TestState; judgeOn: string; questions: number; sides: number; cells: ACell[]; passed: ACell[]; line: string };

const tOf = (g: { mean: number; se: number }) => (g.se > 0 ? g.mean / g.se : 0);

/** Splits rows at the median of `key` into an earlier and a later half (ties go to the earlier). */
export function halvesBy<T>(rows: T[], key: (r: T) => string): [T[], T[]] {
  const sorted = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  if (!sorted.length) return [[], []];
  // Math audit 3: slicing at ceil(n/2) split rows with the same key (both sides of one question, same close) across the
  // halves; the median key goes wholly to the earlier half, as this function's description says.
  const m = key(sorted[Math.ceil(sorted.length / 2) - 1]);
  return [sorted.filter((r) => key(r) <= m), sorted.filter((r) => key(r) > m)];
}

/**
 * Test (a) as registered: marks from 2026-12-09, bets closing by 2027-06-15, 84 cells (exchange x subject x band of the
 * side bought), return after the taker fee, grouped by question, halves at the cell's median close. Judged once on
 * 2027-06-30 at the entry's own fee (Kalshi 0.07, algo12): a cell passes with t >= 2 overall and in each half, 60+ questions a half, and Benjamini-Hochberg at 0.05
 * over the cells that reached 60 a half. Before the judge date the state is "collecting" and no cell is a pick.
 */
export function testA(marks: GradedMark[], now: number): AStatus {
  const scored = marks.filter((m) => m.day >= TEST_A.from && m.closesAt <= TEST_A.closesBy).map((m) => ({ ...m, feeRate: entryRate(m.venue, m.feeRate) }));
  const by = new Map<string, { venue: string; subject: Subject; band: number; rows: Array<{ v: number; q: string; close: string }> }>();
  let sides = 0;
  for (const m of scored) {
    for (const s of sidesOf(m)) {
      const b = bandOf(s.price);
      if (b < 0) continue;
      sides += 1;
      const k = `${m.venue}|${m.subject}|${b}`;
      const c = by.get(k) ?? { venue: m.venue, subject: m.subject, band: b, rows: [] };
      c.rows.push({ v: s.result, q: m.question, close: m.closesAt });
      by.set(k, c);
    }
  }
  const cells: ACell[] = [...by.values()].map((c) => {
    const all = groupedMean(c.rows);
    const [e, l] = halvesBy(c.rows, (r) => r.close);
    const ge = groupedMean(e);
    const gl = groupedMean(l);
    const eligible = ge.groups >= TEST_A.minPerHalf && gl.groups >= TEST_A.minPerHalf;
    return { venue: c.venue, subject: c.subject, band: c.band, n: all.n, questions: all.groups, mean: all.mean, t: tOf(all), early: { mean: ge.mean, t: tOf(ge), questions: ge.groups }, late: { mean: gl.mean, t: tOf(gl), questions: gl.groups }, eligible, bh: false, pass: false };
  });
  const due = now >= Date.parse(`${TEST_A.judgeOn}T00:00:00Z`);
  const eligible = cells.filter((c) => c.eligible);
  const bh = bhPass(eligible.map((c) => pAbove(c.t)), TEST_A.q);
  eligible.forEach((c, i) => {
    c.bh = bh[i];
    c.pass = due && c.bh && c.mean > 0 && c.t >= 2 && c.early.t >= 2 && c.late.t >= 2;
  });
  const passed = cells.filter((c) => c.pass);
  const questions = new Set(scored.map((m) => `${m.venue}|${m.question}`)).size;
  const state: TestState = !due ? "collecting" : passed.length ? "passed" : eligible.length ? "did not pass" : "too few to tell";
  const line =
    state === "collecting"
      ? `Collecting: ${questions.toLocaleString("en-US")} settled questions (${sides.toLocaleString("en-US")} sides) from marks written since ${TEST_A.from}; judged once on ${TEST_A.judgeOn}, never earlier.`
      : state === "passed"
        ? `Passed in ${passed.length} of ${cells.length} cells after fees: ${passed.map((c) => `${c.venue} ${c.subject} ${bandText(c.band)} (${fmtCents(c.mean)} a share)`).join("; ")}.`
        : state === "did not pass"
          ? `Did not pass: no cell beat the price after fees by 2 standard errors in both halves and the multiple-testing check (${eligible.length} cells had enough questions).`
          : `Too few to tell: no cell reached ${TEST_A.minPerHalf} questions in each half by the judge date.`;
  return { id: TEST_A.id, state, judgeOn: TEST_A.judgeOn, questions, sides, cells, passed, line };
}

// ------------------------------------------------------------------ test (c): late-favourite drift, forward

export const TEST_C = { id: "2026-12-08-late-favourite-drift-forward", judgeOn: "2027-06-30", minPerHalf: 300, lo: 0.55, hi: 0.95, q: 0.05 } as const;

/** One bet's entry (20-28 hours before its close) and exit (1-4 hours before) quotes, as bet_late keeps them. */
export type LateRow = {
  venue: string;
  id: string;
  question: string;
  subject: Subject;
  entryAt: string;
  entryPrice: number;
  entryBid: number;
  entryAsk: number;
  entryRate: number | null;
  exitAt: string | null;
  exitBid: number | null;
  exitAsk: number | null;
  exitRate: number | null;
};
/** Whether the exit read is a two-sided quote: a bid above 0 and an ask under 1, not crossed. */
export const exitQuoted = (r: Pick<LateRow, "exitBid" | "exitAsk">): boolean => r.exitBid != null && r.exitAsk != null && r.exitBid > 0 && r.exitAsk < 1 && r.exitAsk >= r.exitBid;
export type DriftScore = { favourite: "yes" | "no"; chance: number; buy: number; sell: number; result: number; drift: number };

/**
 * One bet scored as registered: the favourite side at entry (Yes at 0.5 or more), scored only from 0.55 to 0.95;
 * bought at the entry ask of that side and sold at the exit bid of that side, each leg paying its taker fee. The No
 * side's ask is 1 - Yes bid and its bid 1 - Yes ask. null when out of range or without both quotes.
 * An exit with a side missing (no bid, or a bid of 0; no ask, or an ask of 1) is no exit price: the row is not scored
 * (it was scored as a sale at 0 before 2026-12-09). Such rows are counted in testC's line.
 */
export function driftScore(r: LateRow): DriftScore | null {
  const yesFav = r.entryPrice >= 0.5;
  const chance = yesFav ? r.entryPrice : 1 - r.entryPrice;
  if (chance < TEST_C.lo - EPS || chance > TEST_C.hi + EPS) return null;
  if (!exitQuoted(r)) return null;
  const exitBid = r.exitBid as number;
  const exitAsk = r.exitAsk as number;
  const buy = yesFav ? r.entryAsk : 1 - r.entryBid;
  const sell = yesFav ? exitBid : 1 - exitAsk;
  if (!(buy > 0 && buy < 1) || !(sell > 0 && sell < 1)) return null;
  const fees = feePerShare(r.venue, buy, entryRate(r.venue, r.entryRate)) + feePerShare(r.venue, sell, entryRate(r.venue, r.exitRate));
  const midNow = yesFav ? (exitBid + exitAsk) / 2 : 1 - (exitBid + exitAsk) / 2;
  return { favourite: yesFav ? "yes" : "no", chance, buy, sell, result: sell - buy - fees, drift: midNow - chance };
}

export type CVenue = { venue: string; n: number; questions: number; mean: number; t: number; drift: number; early: { mean: number; t: number; questions: number }; late: { mean: number; t: number; questions: number }; eligible: boolean; bh: boolean; pass: boolean };
export type CStatus = { id: string; state: TestState; judgeOn: string; entered: number; withExit: number; venues: CVenue[]; passed: CVenue[]; line: string };

/** Test (c) as registered: per exchange, the drift return after both fees, grouped by question, halves at the median entry time; judged once on 2027-06-30. */
export function testC(rows: LateRow[], now: number): CStatus {
  const venues: CVenue[] = [];
  for (const venue of ["kalshi", "polymarket"]) {
    const scored = rows.filter((r) => r.venue === venue).map((r) => ({ r, s: driftScore(r) })).filter((x): x is { r: LateRow; s: DriftScore } => x.s != null);
    const all = groupedMean(scored.map((x) => ({ v: x.s.result, q: x.r.question })));
    const [e, l] = halvesBy(scored, (x) => x.r.entryAt);
    const ge = groupedMean(e.map((x) => ({ v: x.s.result, q: x.r.question })));
    const gl = groupedMean(l.map((x) => ({ v: x.s.result, q: x.r.question })));
    const drift = scored.length ? scored.reduce((s, x) => s + x.s.drift, 0) / scored.length : 0;
    venues.push({ venue, n: all.n, questions: all.groups, mean: all.mean, t: tOf(all), drift, early: { mean: ge.mean, t: tOf(ge), questions: ge.groups }, late: { mean: gl.mean, t: tOf(gl), questions: gl.groups }, eligible: ge.groups >= TEST_C.minPerHalf && gl.groups >= TEST_C.minPerHalf, bh: false, pass: false });
  }
  const due = now >= Date.parse(`${TEST_C.judgeOn}T00:00:00Z`);
  const eligible = venues.filter((v) => v.eligible);
  const bh = bhPass(eligible.map((v) => pAbove(v.t)), TEST_C.q);
  eligible.forEach((v, i) => {
    v.bh = bh[i];
    v.pass = due && v.bh && v.mean > 0 && v.t >= 2 && v.early.t >= 2 && v.late.t >= 2;
  });
  const passed = venues.filter((v) => v.pass);
  const entered = rows.length;
  const withExit = rows.filter(exitQuoted).length;
  // Rows whose exit read exists but has a side missing: no exit price, not scored, and said so.
  const oneSided = rows.filter((r) => r.exitAt != null && !exitQuoted(r)).length;
  const state: TestState = !due ? "collecting" : passed.length ? "passed" : eligible.length ? "did not pass" : "too few to tell";
  const line =
    state === "collecting"
      ? `Collecting: ${entered.toLocaleString("en-US")} bets entered a day before their close, ${withExit.toLocaleString("en-US")} with a two-sided quote 1 to 4 hours before it${oneSided ? ` (${oneSided.toLocaleString("en-US")} more had a read with no bid or no ask then: no exit price, not scored)` : ""}; judged once on ${TEST_C.judgeOn}.`
      : state === "passed"
        ? `Passed on ${passed.map((v) => `${v.venue} (${fmtCents(v.mean)} a share after both fees)`).join(" and ")}.`
        : state === "did not pass"
          ? "Did not pass: the favourite's rise over the last day did not beat the spread and both fees by 2 standard errors in both halves."
          : `Too few to tell: fewer than ${TEST_C.minPerHalf} questions in a half by the judge date.`;
  return { id: TEST_C.id, state, judgeOn: TEST_C.judgeOn, entered, withExit, venues, passed, line };
}

/** Cents with a sign; a figure that rounds to 0.0¢ has none (no "−0.0¢"; math audit 3). */
export const fmtCents = (x: number) => {
  const t = Math.abs(x * 100).toFixed(1);
  return Number(t) === 0 ? `${t}¢` : `${x > 0 ? "+" : "−"}${t}¢`;
};

// ------------------------------------------------------------------ the event cards

/** A stored market as the cards read it: the board's row with the second named side, when the listing has one. */
export type CardBet = BoardBet & { otherName?: string };

export type CardOutcome = {
  id: string;
  label: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  volumeDay: number;
  changeDay: number | null;
  changeHour: number | null;
  /** The same outcome on the other exchange, by the strict match key, with the gap after fees. */
  other: (OtherSide & { afterFees: number | null; /** kpm5: the rule check of the two listings. */ check?: PairCheck }) | null;
  /** When this outcome's own price was read (kpm1). Absent from a board kept before it. */
  seenAt?: string | null;
};

export type MarketPick = {
  /** What the price favours, in words: an outcome's name, a named side, or "Yes"/"No" on a line. */
  label: string;
  /** The line it was read from, for a question of several separate lines; null for a field or a single bet. */
  line: string | null;
  side: "yes" | "no";
  marketId: string;
  /** The price's own chance for it (the stored price, Yes or 1 - Yes). */
  chance: number;
  /** What one share costs at the ask, the taker fee on it, and the two together: the break-even chance. null without an ask. */
  ask: number | null;
  fee: number | null;
  breakEven: number | null;
  /** When this very price was read: an event's other outcomes can be read an hour apart (kpm1). */
  seenAt?: string | null;
  /** The same side on the other exchange, where the same question is on both: its price, fee, the two together, and when it was read. */
  there?: { venue: string; ask: number; fee: number; cost: number; seenAt: string | null; real?: RealCost; /** kpm5: the rule check of the two listings. */ check?: PairCheck } | null;
  /** What the side really costs, with the shares it is worked out for (kpm3-c). Absent from a board kept before it. */
  real?: RealCost | null;
};

/** What the page may say of the two exchanges' costs for one pick (kpm1): decided when it is shown, by each quote's age then. */
export type VenueCompare =
  /** Only one exchange has a price to compare. */
  | { state: "one" }
  /** A quote is older than the verdicts' limit, or its time is not known: neither is called cheaper. */
  | { state: "old"; legs: QuoteLeg[] }
  /** The two rules pay on different things (kpm5): neither is the cheaper way to buy the same bet. */
  | { state: "apart"; words: string }
  | { state: "same"; legs: QuoteLeg[] }
  | { state: "cheaper"; venue: string; cost: number; legs: QuoteLeg[] };

export function compareVenues(p: Pick<MarketPick, "breakEven" | "seenAt" | "there"> | null, venue: string, now: number): VenueCompare {
  if (!p || p.breakEven == null || !p.there) return { state: "one" };
  if (p.there.check?.apart) return { state: "apart", words: p.there.check.words };
  const legs: QuoteLeg[] = [{ venue, at: p.seenAt }, { venue: p.there.venue, at: p.there.seenAt }];
  if (tooOldToCompare(legs, now)) return { state: "old", legs };
  if (Math.abs(p.there.cost - p.breakEven) <= EPS) return { state: "same", legs };
  return p.there.cost < p.breakEven ? { state: "cheaper", venue: p.there.venue, cost: p.there.cost, legs } : { state: "cheaper", venue, cost: p.breakEven, legs };
}

export type MoneyItem = { kind: "lock-in set" | "cross gap" | "yes+no under $1"; text: string; profit: number; checkedAt: string | null; url: string | null; /** cross gap: when each exchange's price was read (kpm1). */ legs?: QuoteLeg[]; /** lock-in set: whether it earns more than Treasury bills over the wait; null when not known (kpm1). */ beatsBills?: boolean | null; /** cross gap: what differs or cannot be confirmed about the two listings (kpm5); absent when the rule check accepts them as one bet. */ unsure?: string };

/** A set that earns less than Treasury bills over the wait is not money on the table: the same dollars earn more doing nothing. Nor is a pair not confirmed as one bet (kpm5). */
export const worthMore = (x: { beatsBills?: boolean | null; unsure?: string }): boolean => x.beatsBills !== false && !x.unsure;

/**
 * Whether a mark may be shown now. A cross-exchange gap only while both quotes are within the verdicts' age limit;
 * asked again when it is drawn, since a kept board ages. Everything else carries its own time and is left alone.
 */
export const gapCurrent = (x: { kind: string; legs?: QuoteLeg[] }, now: number): boolean => x.kind !== "cross gap" || (!!x.legs?.length && !tooOldToCompare(x.legs, now));

/** A card as it may be shown at `now`: its cross-exchange gaps on old quotes set aside, with how many and the oldest pair of times. */
export function currentCard(card: EventCard, now: number): EventCard & { aged: MoneyItem[] } {
  const aged = card.money.filter((m) => !gapCurrent(m, now));
  return { ...card, money: aged.length ? card.money.filter((m) => gapCurrent(m, now)) : card.money, aged };
}

export type SitePick =
  | { state: "none" }
  | { state: "pick"; label: string; side: "yes" | "no"; edge: number; testId: string; note: string }
  | { state: "model"; testId: string; note: string };

export type EventCard = {
  key: string;
  venue: "kalshi" | "polymarket";
  eventId: string;
  title: string;
  subject: Subject;
  url: string;
  closesAt: string | null;
  /** One of the outcomes must win (a field), or each line is its own yes-or-no question. */
  exclusive: boolean;
  dollarsDay: number;
  openInterest: number | null;
  outcomes: CardOutcome[];
  /** How many outcomes the event has in the stored list (the card shows the top few). */
  outcomeCount: number;
  /** The other exchange lists at least one outcome word for word. */
  onBoth: boolean;
  /** When the pick's own price was read; with no pick, the OLDEST read among the outcomes the card lists (kpm1: it was the newest of every outcome, so an 82-minute-old price read "1 min ago"). */
  seenAt: string | null;
  pick: MarketPick | null;
  /** Set when the event is a one-winner question whose stored outcomes are not the whole of it (audit M4): no pick is named. */
  partial?: FieldCoverage | null;
  record: { cell: RecordCell; pooled: boolean } | null;
  site: SitePick;
  money: MoneyItem[];
};

/** Kept to the top of the card: how many outcomes it lists. */
export const CARD_OUTCOMES = 6;

const sideCost = (side: "yes" | "no", q: { bid: number | null; ask: number | null }): number | null => {
  const c = side === "yes" ? q.ask : q.bid != null ? 1 - q.bid : null;
  return c != null && c > 0 && c < 1 ? c : null;
};

/** Stored outcomes of a one-winner question whose Yes prices total under this are not the whole question (audit M4). */
export const FIELD_WHOLE = 0.85;
export type FieldCoverage = { total: number; n: number; whole: boolean; line: string };

/**
 * Whether the stored outcomes of a one-winner question are the whole question: their Yes prices should total about
 * 100%. Under FIELD_WHOLE the list is partial and no outcome may be called the favourite or the field complete (audit
 * M4: "Market's pick: Nationals 3.0%" from outcomes totalling 5%). null when no outcome is part of a one-winner
 * question or nothing is priced. Pure.
 */
export function fieldCoverage(outcomes: ReadonlyArray<{ price: number | null; exclusive: boolean }>): FieldCoverage | null {
  if (!outcomes.some((o) => o.exclusive)) return null;
  const priced = outcomes.filter((o) => o.price != null && Number.isFinite(o.price));
  if (!priced.length) return null;
  const total = priced.reduce((s, o) => s + (o.price as number), 0);
  const whole = total >= FIELD_WHOLE;
  return { total, n: priced.length, whole, line: whole ? "" : `Only ${priced.length} of this question's outcomes ${priced.length === 1 ? "is" : "are"} stored, totalling ${Math.round(total * 100)}%: not the whole question, so no favourite is named from them.` };
}

/**
 * The market's pick for an event. A field (one outcome must win, two or more priced): the highest-priced outcome, Yes
 * on it (ties by name). A single bet: the likelier side, named when the listing names both sides. Several separate
 * lines (a ladder or a list of yes-or-no questions): the most traded line's likelier side, named with its line. The
 * chance is the stored price's; the break-even is the ask plus the taker fee (Kalshi on a 100-contract order).
 */
/**
 * A field (one outcome must win) of which only a part is stored: its stored outcomes' prices add to less than
 * FIELD_WHOLE (85%), the same rule as fieldCoverage on the cards (dataaudit2 M1: a second, 50% rule here never decided
 * anything the cards had not, and let a 70% field name a pick). Returns that total, or null when the stored list can
 * stand for the whole question. The top-priced outcome of a part is not the market's favourite ("Market's pick:
 * Nationals 3.0%" when the stored outcomes added to 5%).
 */
export function partialField(rows: Pick<CardBet, "price" | "exclusive">[]): number | null {
  const cover = fieldCoverage(rows);
  return cover && !cover.whole ? cover.total : null;
}

export function marketPick(rows: CardBet[], exclusive: boolean, otherFor: (r: CardBet) => (OtherSide & { check?: PairCheck }) | null): MarketPick | null {
  const priced = rows.filter((r) => r.price != null);
  if (!priced.length) return null;
  if (partialField(rows) != null) return null;
  let from: CardBet;
  let side: "yes" | "no";
  let label: string;
  let line: string | null = null;
  if (exclusive && priced.length > 1) {
    from = [...priced].sort((a, b) => (b.price as number) - (a.price as number) || a.outcome.localeCompare(b.outcome, "en") || (a.id < b.id ? -1 : 1))[0];
    side = "yes";
    label = from.outcome;
  } else {
    from = priced.length === 1 ? priced[0] : [...priced].sort((a, b) => dollarsDay(b) - dollarsDay(a) || (a.id < b.id ? -1 : 1))[0];
    const s = sureSide(from.price, from.bid, from.ask);
    if (!s) return null;
    side = s.side === "Yes" ? "yes" : "no";
    if (from.otherName) label = side === "yes" ? from.outcome : from.otherName;
    else {
      label = side === "yes" ? "Yes" : "No";
      if (priced.length > 1 || (from.outcome && from.outcome !== from.event && !/^(yes|no)$/i.test(from.outcome.trim()))) line = from.outcome;
    }
  }
  const chance = side === "yes" ? (from.price as number) : 1 - (from.price as number);
  const ask = sideCost(side, from);
  // kpm3-c: the fee for the shares that can be had, as every other surface shows it (real-cost.ts).
  const real = realCost(from.venue, ask, side === "yes" ? from.askSize : from.bidSize, from.feeRate);
  const fee = real?.fee ?? null;
  const breakEven = real?.cost ?? null;
  let there: MarketPick["there"] = null;
  const other = otherFor(from);
  const c = other ? sideCost(side, other) : null;
  if (other && c != null) {
    const far = realCost(other.venue, c, side === "yes" ? other.askSize : other.bidSize, other.feeRate);
    if (far) there = { venue: other.venue, ask: c, fee: far.fee, cost: far.cost, seenAt: other.seenAt, real: far, ...(other.check ? { check: other.check } : {}) };
  }
  return { label, line, side, marketId: from.id, chance, ask, fee, breakEven, seenAt: from.seenAt, there, real };
}

/** A registered test that, once it has passed, may name a site pick on cards of its kind. */
export type PickRule =
  | { kind: "band"; testId: string; venue: string; subject: Subject; band: number; edge: number }
  | { kind: "drift"; testId: string; venue: string; edge: number }
  | { kind: "model"; testId: string; matches: (c: Pick<EventCard, "venue" | "subject" | "title">) => boolean; note: string };

/**
 * The site's pick for a card: only from a rule whose test has PASSED (the caller passes nothing else). A band cell:
 * the card's line whose side is priced in the cell's band (the market's pick when it is; else the most traded line
 * that has one). Drift: the market's pick when the card closes in 20 to 28 hours. A model test: named, with where
 * its figure is. Nothing passed: { state: "none" }.
 */
export function sitePick(card: Pick<EventCard, "venue" | "subject" | "title" | "closesAt" | "pick" | "outcomes" | "exclusive">, rules: PickRule[], now: number): SitePick {
  for (const r of rules) {
    if (r.kind === "band") {
      if (r.venue !== card.venue || r.subject !== card.subject) continue;
      const p = card.pick;
      if (p && bandOf(p.chance) === r.band) return { state: "pick", label: p.line ? `${p.label} on "${p.line}"` : p.label, side: p.side, edge: r.edge, testId: r.testId, note: `sides priced ${bandText(r.band)} in ${r.subject} on this exchange` };
      for (const o of card.outcomes) {
        if (o.price == null) continue;
        const yesIn = bandOf(o.price) === r.band;
        const noIn = !card.exclusive && bandOf(1 - o.price) === r.band;
        if (yesIn || noIn) return { state: "pick", label: yesIn ? (card.exclusive ? o.label : `Yes on "${o.label}"`) : `No on "${o.label}"`, side: yesIn ? "yes" : "no", edge: r.edge, testId: r.testId, note: `sides priced ${bandText(r.band)} in ${r.subject} on this exchange` };
      }
    } else if (r.kind === "drift") {
      if (r.venue !== card.venue || !card.pick || !card.closesAt) continue;
      const h = (Date.parse(card.closesAt) - now) / 3600000;
      const c = card.pick.chance;
      if (h >= 20 && h <= 28 && c >= TEST_C.lo && c <= TEST_C.hi) return { state: "pick", label: card.pick.line ? `${card.pick.label} on "${card.pick.line}"` : card.pick.label, side: card.pick.side, edge: r.edge, testId: r.testId, note: "the favourite a day before the close, held to 1 to 4 hours before it" };
    } else if (r.matches(card)) {
      return { state: "model", testId: r.testId, note: r.note };
    }
  }
  return { state: "none" };
}

/** The rule check of a matched pair, the Kalshi listing first (kpm5). */
export type CheckOf = (kalshi: PairFacts, polymarket: Omit<PairFacts, "id" | "eventId">) => PairCheck;
export type PairFacts = { id: string; eventId?: string; settles?: string | null; closesAt?: string | null };

/** A set that locks in money, as the regular check keeps it (mispriced.ts LockedRow, the fields the cards read). */
export type KeptLock = { /** kpm182: the listing of each leg, in the legs' order, of a set on one exchange; absent where it was not kept. */ ids?: string[]; /** kpm164: the exchange its Yes was bought on, for a pair across the two; absent where the check did not say. */ yesOn?: "kalshi" | "polymarket"; /** kpm5: a pair across the exchanges: its listings, and the rule check of them (pair-check.ts). */ pair?: { kalshi: string; polymarket: string }; check?: PairCheck | null; kind: string; venue: string; title: string; legs: Array<{ event: string; url: string }>; profit: number; outlay: number; checkedAt: string; url: string; /** The outcomes' names, for a one-winner field. */ labels?: string[];
  /** tabs21: days until the last bet closes (the money is tied up until then), and what the same outlay would earn in Treasury bills over them, as the regular check kept them; null or absent when not known. */
  days?: number | null; cash?: number | null; /** kpm195: the side to buy of each leg, in the legs' order; absent where the check did not keep it. */ sides?: Array<"yes" | "no">; /** kpm2: the rule a field set was made by (mispriced.ts FIELD_RULE). */ rule?: number | null };

/**
 * tabs21 ("what's missing" on Bets): what a lock-in set is worth for the time the money is tied up. "$452 on $87,638"
 * read as free money; it is 0.5% over two years, about a quarter of a percent a year, and Treasury bills would earn
 * more on the same money. Uses only the regular check's own kept figures (days to the last close, its bill estimate).
 */
export function lockWorth(l: Pick<KeptLock, "profit" | "outlay" | "days" | "cash">): { text: string; beatsBills: boolean | null } {
  const head = `locks in ${usd(l.profit)} on ${usd(l.outlay)} after fees`;
  if (!(l.outlay > 0) || !(l.profit > 0)) return { text: head, beatsBills: null };
  const pctTxt = (x: number) => `${x >= 0.1 ? (x * 100).toFixed(0) : (x * 100).toFixed(x >= 0.01 ? 1 : 2)}%`;
  const share = l.profit / l.outlay;
  const days = l.days != null && Number.isFinite(l.days) && l.days >= 0 ? Math.max(1, Math.round(l.days)) : null;
  if (days == null) return { text: `${head} (${pctTxt(share)}; when it pays is not known)`, beatsBills: null };
  const yearly = days >= 30 ? Math.pow(1 + share, 365 / days) - 1 : null;
  const when = days >= 60 ? `${Math.round(days / 30.4)} months` : `${days} day${days === 1 ? "" : "s"}`;
  let text = `${head}: ${pctTxt(share)} paid in about ${when}${yearly != null ? `, about ${pctTxt(yearly)} a year` : ""}`;
  let beatsBills: boolean | null = null;
  if (l.cash != null && Number.isFinite(l.cash) && l.cash >= 0) {
    beatsBills = l.profit > l.cash;
    text += `; Treasury bills would earn about ${usd(l.cash)} on the same money, ${beatsBills ? "less than this" : "more than this"}`;
  }
  return { text, beatsBills };
}

/**
 * Money on the table for one card: kept lock-in sets whose legs name this event on this exchange; cross-exchange gaps
 * after fees from the stored quotes (the two listings' rules may differ); and a stored Yes ask plus No ask under $1
 * after fees (a crossed quote: the Yes bid above the Yes ask by more than the fees). Most money first.
 */
export function moneyFor(card: Pick<EventCard, "venue" | "title" | "url" | "seenAt">, rows: CardBet[], outcomes: CardOutcome[], locks: KeptLock[]): MoneyItem[] {
  const out: MoneyItem[] = [];
  for (const l of locks) {
    const venueOk = l.venue === card.venue || l.venue === "both";
    // kpm5: a pair the rule check does not accept is no lock-in; its gap at the stored quotes is a line below, with the reason.
    if (!venueOk || notLockIn(l) || !l.legs.some((g) => g.event === card.title)) continue;
    // Nothing standing at the quote: a lock-in that rounds to $0.00 is not money on the table.
    if (!(l.profit >= 0.005) || !(l.outlay >= 0.005)) continue;
    out.push({ kind: "lock-in set", text: `${l.kind === "cross" ? "A pair across the two exchanges" : "A set of this question's outcomes"} ${lockWorth(l).text}`, profit: l.profit, checkedAt: l.checkedAt, url: l.url || null, beatsBills: lockWorth(l).beatsBills });
  }
  for (const o of outcomes) {
    if (o.other?.afterFees == null || !(o.other.afterFees > EPS)) continue;
    const check = o.other.check ?? UNCHECKED;
    out.push({ kind: "cross gap", ...(check.same ? {} : { unsure: check.words }), text: check.same ? `"${o.label}": holding both sides across the exchanges pays ${fmtCents(o.other.afterFees)} a pair after fees, at the stored quotes` : `"${o.label}": both sides across the exchanges add to ${(o.other.afterFees * 100).toFixed(1)}¢ under $1 after fees, at the stored quotes. Not a lock-in. ${check.words.replace(/\.$/, "")}`, profit: o.other.afterFees, ...crossTimes(card.venue, o.seenAt, o.other), url: o.other.url || null });
  }
  for (const r of rows) {
    if (r.bid == null || r.ask == null) continue;
    const noAsk = 1 - r.bid;
    if (!(r.ask > 0 && r.ask < 1 && noAsk > 0 && noAsk < 1)) continue;
    const cost = r.ask + feePerShare(r.venue, r.ask, r.feeRate) + noAsk + feePerShare(r.venue, noAsk, r.feeRate);
    if (cost < 1 - EPS) out.push({ kind: "yes+no under $1", text: `"${r.outcome}": Yes at ${cents(r.ask)} and No at ${cents(noAsk)} cost ${cents(cost)} after fees for a $1 payout, at the stored quote`, profit: 1 - cost, checkedAt: r.seenAt, url: r.url || null });
  }
  return out.sort((a, b) => b.profit - a.profit);
}

/** A cross gap's times: each exchange's own read, and the older of the two as the gap's (null when either is not known). */
const crossTimes = (venue: string, at: string | null | undefined, other: { venue: string; seenAt: string | null }) => ({ checkedAt: at && other.seenAt ? oldestRead([at, other.seenAt]) : null, legs: [{ venue, at }, { venue: other.venue, at: other.seenAt }] as QuoteLeg[] });

const usd = (x: number) => `$${x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(2)}`;
const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;

/** The strict cross-exchange match index: a key held by exactly one market on each exchange. */
export function otherIndex(rows: CardBet[], matched: Set<string>, checkOf?: CheckOf): (r: CardBet) => (OtherSide & { closesAt?: string | null; volumeDay?: number | null; check?: PairCheck }) | null {
  const byKey = new Map<string, CardBet>();
  for (const x of rows) if (x.matchKey && matched.has(x.matchKey)) byKey.set(`${x.venue}|${x.matchKey}`, x);
  return (r) => {
    if (!r.matchKey || !matched.has(r.matchKey)) return null;
    const t = byKey.get(`${r.venue === "kalshi" ? "polymarket" : "kalshi"}|${r.matchKey}`);
    return t ? { venue: t.venue, id: t.id, bid: t.bid, ask: t.ask, price: t.price, feeRate: t.feeRate, url: t.url, seenAt: t.seenAt, closesAt: t.closesAt, volumeDay: t.volumeDay, ...(checkOf ? { check: r.venue === "kalshi" ? checkOf(r, t) : checkOf(t, r) } : {}) } : null;
  };
}

/**
 * Every open event on the stored list as a card, most traded first: its outcomes (top few, best first), the market's
 * pick, the record at its price, the site's pick (from passed rules only) and the money on the table. `venue` keeps
 * one exchange's events (the other's prices still shown beside matched outcomes); "both" keeps every event, a Kalshi
 * event standing for the pair where the two are matched.
 */
export function buildCards(rows: CardBet[], opts: { venue: "kalshi" | "polymarket" | "both"; matched: Set<string>; cells: RecordCell[]; rules: PickRule[]; locks: KeptLock[]; now: number; checkOf?: CheckOf }): EventCard[] {
  const otherFor = otherIndex(rows, opts.matched, opts.checkOf);
  const groups = new Map<string, CardBet[]>();
  for (const r of rows) {
    if (opts.venue !== "both" && r.venue !== opts.venue) continue;
    if (r.price == null) continue;
    if (r.closesAt && Date.parse(r.closesAt) <= opts.now) continue;
    const k = `${r.venue}|${r.eventId || r.id}`;
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  const cards: EventCard[] = [];
  const pairedPoly = new Set<string>();
  const polyEvent = new Map(rows.filter((r) => r.venue === "polymarket").map((r) => [r.id, r.eventId]));
  for (const [key, list] of groups) {
    const head = list[0];
    const exclusive = list.some((r) => r.exclusive) && list.length > 1;
    const sorted = [...list].sort((a, b) => (exclusive ? (b.price ?? -1) - (a.price ?? -1) : dollarsDay(b) - dollarsDay(a)) || a.outcome.localeCompare(b.outcome, "en"));
    // A Polymarket game's side markets (spread, totals) are stored as "<game>: <market>" with the team or "Over" as
    // the outcome; on one card they read "Pelicans, Pelicans, Over" (betsread). The card takes the game's own title
    // and each side market keeps its kind beside the outcome.
    const base = list.map((r) => r.event).reduce((a, b) => (b.length < a.length ? b : a), head.event);
    const sideOf = (r: CardBet) => (r.event !== base && r.event.startsWith(`${base}: `) ? r.event.slice(base.length + 2) : "");
    const outcomes: CardOutcome[] = sorted.slice(0, CARD_OUTCOMES).map((r) => {
      const there = otherFor(r);
      const side = r.outcome ? sideOf(r) : "";
      return { id: r.id, label: side ? `${r.outcome} (${side})` : r.outcome || r.event, price: r.price, bid: r.bid, ask: r.ask, volumeDay: r.volumeDay, changeDay: r.changeDay, changeHour: r.changeHour, seenAt: r.seenAt, other: there ? { ...there, afterFees: pairGapShown(r, there, opts.now) } : null };
    });
    const onBoth = list.some((r) => otherFor(r) != null);
    if (opts.venue === "both" && head.venue === "kalshi" && onBoth) {
      for (const r of list) {
        const t = otherFor(r);
        if (t) pairedPoly.add(`polymarket|${polyEvent.get(t.id) || t.id}`);
      }
    }
    const closes = list.map((r) => r.closesAt).filter((x): x is string => !!x).sort()[0] ?? null;
    const subject = subjectOf(head.category, head.event);
    // A one-winner question whose stored outcomes are only part of it names no pick (audit M4).
    const cover = fieldCoverage(list);
    const partial = cover && !cover.whole ? cover : null;
    const pick = partial ? null : marketPick(list, exclusive, otherFor);
    const oi = list.map((r) => r.openInterest).filter((x): x is number => x != null && Number.isFinite(x));
    const card: EventCard = {
      key,
      venue: head.venue,
      eventId: head.eventId || head.id,
      title: list.some((r) => sideOf(r)) ? base : head.event,
      subject,
      url: head.url,
      closesAt: closes,
      exclusive,
      dollarsDay: list.reduce((s, r) => s + dollarsDay(r), 0),
      openInterest: oi.length ? oi.reduce((s, x) => s + x, 0) : null,
      outcomes,
      outcomeCount: list.length,
      onBoth,
      seenAt: pick ? (pick.seenAt ?? null) : oldestRead(outcomes.map((o) => o.seenAt)),
      pick,
      partial,
      record: pick ? recordFor(opts.cells, head.venue, subject, pick.chance) : null,
      site: { state: "none" },
      money: [],
    };
    card.site = sitePick(card, opts.rules, opts.now);
    card.money = moneyFor(card, list, outcomes, opts.locks);
    cards.push(card);
  }
  const kept = opts.venue === "both" ? cards.filter((c) => !pairedPoly.has(c.key)) : cards;
  // A Kalshi game played on an earlier day (New York) waits about three days for its result: after every event still
  // to be decided (betsread; debug2 B3). Then money on the table first, then the most traded.
  // bets9: each card's played flag is worked out once, with New York's date read once (gameState's date formatter ran
  // inside the sort comparator, twice per comparison: 4.8 s of the Kalshi board's 7.5 s read on 2026-12-20). Same order.
  const today = nyToday(opts.now);
  const played = new Map<EventCard, number>();
  // kpm1: a cross gap on an old quote is not money on the table, nor is a set that earns less than Treasury bills, so
  // neither moves its event up.
  const shownMoney = new Map(kept.map((c) => [c, c.money.some((m) => gapCurrent(m, opts.now) && worthMore(m)) ? 1 : 0]));
  for (const c of kept) {
    const d = gameDayOf(c.venue, c.eventId, c.closesAt, c.title);
    played.set(c, d != null && d < today ? 1 : 0);
  }
  return kept.sort((a, b) => (played.get(a) as number) - (played.get(b) as number) || (shownMoney.get(b) as number) - (shownMoney.get(a) as number) || b.dollarsDay - a.dollarsDay || a.key.localeCompare(b.key));
}

// ------------------------------------------------------------------ today's opportunities

export type Opportunity = { kind: "lock-in set" | "cross gap" | "beat the price" | "moved in the hour" | "closing near even"; title: string; detail: string; venue: string; url: string | null; /** When the row's own price was read, where `at` is another time (its close). */ readAt?: string | null; at: string | null; value: number; /** cross gap: when each exchange's price was read (kpm1). */ legs?: QuoteLeg[]; /** lock-in set: as MoneyItem's. */ beatsBills?: boolean | null };

/**
 * The top board: lock-in sets (kept by the regular check), cross-exchange gaps after fees at the stored quotes, price
 * bands where our record beat the price after fees (descriptive, with n), the biggest moves in the last hour, and
 * questions closing within a day with the market split near 50/50. At most `per` of each, most first.
 */
export function opportunities(input: {
  rows: CardBet[];
  matched: Set<string>;
  cells: RecordCell[];
  locks: KeptLock[];
  /** The price about an hour ago, by venue|id, where the site kept one (Kalshi gives no hour move of its own). */
  hourAgo: Map<string, number>;
  venue: "kalshi" | "polymarket" | "both";
  now: number;
  per?: number;
  /** kpm1: filled with the gaps left out because a quote is too old, widest first, so the page can say so. */
  agedGaps?: Opportunity[];
  /** kpm5: the rule check of a matched pair, the Kalshi listing first. A pair without one is said to be unchecked. */
  checkOf?: CheckOf;
}): Opportunity[] {
  const per = input.per ?? 5;
  const venueOk = (v: string) => input.venue === "both" || v === input.venue || v === "both";
  const open = input.rows.filter((r) => venueOk(r.venue) && r.price != null && (!r.closesAt || Date.parse(r.closesAt) > input.now));
  const out: Opportunity[] = [];
  // kpm1: the sets that earn more than Treasury bills over the wait first, then the ones not known, most dollars first.
  const rank = (l: KeptLock) => (({ true: 0, null: 1, false: 2 }) as Record<string, number>)[String(lockWorth(l).beatsBills)];
  const locks = input.locks.filter((l) => venueOk(l.venue) && l.profit > 0 && !notLockIn(l)).sort((a, b) => rank(a) - rank(b) || b.profit - a.profit).slice(0, per);
  // card3: the same sets, those that tie money up for over 90 days last.
  for (const l of longLast(locks, (l) => ({ until: l.days == null ? null : new Date(input.now + l.days * 86400_000).toISOString() }), input.now)) out.push({ kind: "lock-in set", title: l.title, detail: lockWorth(l).text, venue: l.venue, url: l.url || null, at: l.checkedAt, value: l.profit, beatsBills: lockWorth(l).beatsBills });
  const otherFor = otherIndex(input.rows, input.matched, input.checkOf);
  const gaps: Opportunity[] = [];
  for (const r of open) {
    if (r.venue !== "kalshi") continue;
    const t = otherFor(r);
    if (!t) continue;
    const g = pairGapShown(r, t, input.now);
    const check = t.check ?? UNCHECKED;
    if (g != null && g > EPS) gaps.push({ kind: "cross gap", title: r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event, detail: `${check.same ? `${fmtCents(g)} a pair after fees at the stored quotes` : `the two sides add to ${(g * 100).toFixed(1)}¢ under $1 after fees at the stored quotes`}. ${check.words}`, venue: "both", url: r.url || null, at: r.seenAt && t.seenAt ? oldestRead([r.seenAt, t.seenAt]) : null, value: g, legs: [{ venue: r.venue, at: r.seenAt }, { venue: t.venue, at: t.seenAt }] });
  }
  // kpm1: gaps whose two quotes are both within the verdicts' age limit; the rest are kept apart (agedGaps) and said, not listed.
  out.push(...gaps.filter((g) => gapCurrent(g, input.now)).sort((a, b) => b.value - a.value).slice(0, per));
  input.agedGaps?.push(...gaps.filter((g) => !gapCurrent(g, input.now)).sort((a, b) => b.value - a.value));
  const beat = input.cells.filter((c) => c.subject !== "All" && venueOk(c.venue) && c.verdict === "beat").sort((a, b) => b.result - a.result).slice(0, per);
  for (const c of beat) out.push({ kind: "beat the price", title: `${c.venue === "kalshi" ? "Kalshi" : "Polymarket"} ${c.subject}, sides priced ${bandText(c.band)}`, detail: `won ${(c.won * 100).toFixed(0)}% against ${(c.paid * 100).toFixed(0)}¢ paid with the fee: ${fmtCents(c.result)} a share over ${c.n.toLocaleString("en-US")} settled (${c.questions.toLocaleString("en-US")} questions). Our own record, not a tested edge, and one of many price bands checked with no correction for that, so some will look this good by chance`, venue: c.venue, url: null, at: c.to, value: c.result });
  const moves: Opportunity[] = [];
  for (const r of open) {
    if (dollarsDay(r) < 1000 || r.bid == null || r.ask == null || r.ask - r.bid > 0.1) continue;
    const then = input.hourAgo.get(`${r.venue}|${r.id}`);
    const move = r.changeHour != null && Number.isFinite(r.changeHour) ? r.changeHour : then != null && r.price != null ? r.price - then : null;
    if (move == null || Math.abs(move) < 0.05) continue;
    moves.push({ kind: "moved in the hour", title: r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event, detail: `${move > 0 ? "+" : "−"}${Math.abs(move * 100).toFixed(0)} points in the last hour, now ${chanceOf(r.price)}. A move says the crowd changed its mind; nothing tested here says it carries on`, venue: r.venue, url: r.url || null, at: r.seenAt, value: Math.abs(move) });
  }
  out.push(...moves.sort((a, b) => b.value - a.value).slice(0, per));
  const even: Opportunity[] = [];
  const seenEvent = new Set<string>();
  for (const r of [...open].sort((a, b) => dollarsDay(b) - dollarsDay(a))) {
    if (!r.closesAt || Date.parse(r.closesAt) - input.now > 24 * 3600000) continue;
    if (r.exclusive || dollarsDay(r) < 1000) continue;
    const p = r.price as number;
    if (p < 0.4 || p > 0.6 || seenEvent.has(`${r.venue}|${r.eventId}`)) continue;
    seenEvent.add(`${r.venue}|${r.eventId}`);
    even.push({ kind: "closing near even", title: r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event, detail: `${chanceOf(p)} Yes, closing within a day, ${usd(dollarsDay(r))} traded today. The market cannot call it`, venue: r.venue, url: r.url || null, at: r.closesAt, readAt: r.seenAt, value: dollarsDay(r) });
    if (even.length >= per) break;
  }
  out.push(...even);
  return out;
}

/** Cents as the tabs show a price: a decimal near the ends (under 10¢, over 90¢), whole cents between. */
const shownCents = (x: number): string => (x * 100).toFixed(x > 0 && (x < 0.1 || x > 0.9) ? 1 : 0);

/**
 * Which way a price path went, judged on the figures the reader sees (betsnext 2026-12-14): a path whose ends read the
 * same in cents is flat and drawn grey, so "6.7¢ to 6.7¢" can no longer be drawn green from a sub-cent difference.
 */
export function pathTone(first: number, last: number): "up" | "down" | "flat" {
  if (shownCents(first) === shownCents(last)) return "flat";
  return last > first ? "up" : "down";
}

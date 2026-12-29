// bets8 (owner 2026-12-20: "keep upgrading kalshi and polymarket to give us the best edges on bets"; "be thoughtful on
// each upgrade providing value"). Pure: no database, no network.
//
//   2026-12-20-bets8-history-v2-forward   the history BUYs the boards show from the bets7 v2 rule (only in an hours band
//           its backtest passed) are written to bet_verdicts as kind "history-v2" and graded forward (forwardRecord);
//           their record line quotes this record instead of "no forward record yet" (forwardWords).
//   2026-12-20-bets8-time-decay-forward   in the cells the bets7 time-decay grid passed (if any), the side is written as
//           kind "decay" and graded forward (decayPicks). Shown on no page.
//   Two-book fill (brief item 4): what $25 and $100 across both legs of a cross or ladder pair really lock in, walking
//           both order books (pairFill). Display only; bets6's registered $25 rule is unchanged.
//   Poll averages (brief item 3): the day's plain average of the newest VoteHub poll per pollster, per question and
//           answer (pollAverages), kept append-only so a politics calibration can be registered later.
import { bandOf, feePerShare, halvesBy, pAbove, sidesOf, VALUE_BANDS } from "./bet-value.ts";
import { centsWord, clustered, countWords, hitSummary, hitWords, JUDGE, marketFlags, restingContracts, VERDICT_RULE, type GradedVerdict, type HitSummary, type VerdictMarket } from "./bet-verdict.ts";
import { HISTORY_V2, HOURS_BANDS, hoursBandOf, hoursBandText, hoursToClose, type Obs } from "./bets7.ts";
import { legFee } from "./bets-strategy.ts";

export const V2_FORWARD_ID = "2026-12-20-bets8-history-v2-forward";
export const DECAY_FORWARD_ID = "2026-12-20-bets8-time-decay-forward";
/** The two forward kinds in bet_verdicts. Neither is a bets5 kind, so the bets5 and ladder records leave them out. */
export const FORWARD_KINDS = ["history-v2", "decay"] as const;
export type ForwardKind = (typeof FORWARD_KINDS)[number];
export const FORWARD_IDS: Record<ForwardKind, string> = { "history-v2": V2_FORWARD_ID, decay: DECAY_FORWARD_ID };
/** Both entries' bar (the bets5 bar): judged once on 2027-06-30 on markets closed by 06-15. */
export const FORWARD_JUDGE = { on: JUDGE.on, closesBy: JUDGE.closesBy, minRows: 100, minDays: 20, t: 2, halfT: 1 } as const;
/** kv key of both records (written by the bets5-verdicts job). */
export const FORWARD_RECORD_KEY = "bets8-forward-record";

// ------------------------------------------------------------------ the forward records

export type ForwardState = "collecting" | "passed" | "did not pass" | "too few to tell" | "void" | "never collected";
export type ForwardCell = { registerId: string; kind: ForwardKind; judged: boolean; written: number; graded: number; voided: number; days: number; mean: number | null; t: number | null; edge: number | null; early: { mean: number | null; t: number | null }; late: { mean: number | null; t: number | null }; placebo: { mean: number | null; t: number | null }; hits: HitSummary; byVenue: Record<string, HitSummary>; state: ForwardState; words: string; line: string };

type Row = Omit<GradedVerdict, "kind"> & { kind: string };

/** One forward kind's record as registered: described before 2027-06-30, judged once on or after it. */
export function forwardRecord(rows: readonly Row[], kind: ForwardKind, written: number, now: number): ForwardCell {
  const due = now >= Date.parse(`${FORWARD_JUDGE.on}T00:00:00Z`);
  const own = rows.filter((r) => r.kind === kind && (!due || r.closesAt <= FORWARD_JUDGE.closesBy));
  const graded = own.filter((r) => r.result != null);
  const all = clustered(graded.map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  const sorted = [...graded].sort((a, b) => (a.closesAt < b.closesAt ? -1 : a.closesAt > b.closesAt ? 1 : 0));
  const mid = sorted.length ? sorted[Math.ceil(sorted.length / 2) - 1].closesAt : "";
  const early = clustered(sorted.filter((r) => r.closesAt <= mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  const late = clustered(sorted.filter((r) => r.closesAt > mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  const pl = clustered(graded.filter((r) => r.placebo != null).map((r) => ({ cluster: r.closeDay, x: r.placebo as number })));
  // hitSummary reads the edge kinds it knows; a forward kind is read the same way as a single side.
  const asSingle = (xs: readonly Row[]) => hitSummary(xs.map((r) => ({ ...r, kind: "history" as const })), "history");
  const venues = [...new Set(own.map((r) => r.venue).filter((x): x is string => !!x))].sort();
  let state: ForwardState = "collecting";
  if (due) {
    if (!written) state = "never collected";
    else if (graded.length < FORWARD_JUDGE.minRows || all.clusters < FORWARD_JUDGE.minDays) state = "too few to tell";
    else if (pl.mean != null && pl.mean > 0 && (pl.t ?? 0) >= FORWARD_JUDGE.t) state = "void";
    else state = (all.mean ?? 0) > 0 && (all.t ?? 0) >= FORWARD_JUDGE.t && (early.t ?? 0) >= FORWARD_JUDGE.halfT && (late.t ?? 0) >= FORWARD_JUDGE.halfT ? "passed" : "did not pass";
  }
  const hits = asSingle(own);
  const words = written ? (state === "collecting" ? countWords(hits) : hitWords(hits)) : "none written yet";
  const line = state === "collecting" ? `forward record: ${words}, judged ${FORWARD_JUDGE.on}` : `forward record tested: ${state}${graded.length ? ` (${words})` : ""}`;
  return {
    registerId: FORWARD_IDS[kind],
    kind,
    judged: due,
    written,
    graded: graded.length,
    voided: own.length - graded.length,
    days: all.clusters,
    mean: all.mean,
    t: all.t,
    edge: graded.length ? graded.reduce((a, r) => a + r.edge, 0) / graded.length : null,
    early: { mean: early.mean, t: early.t },
    late: { mean: late.mean, t: late.t },
    placebo: { mean: pl.mean, t: pl.t },
    hits,
    byVenue: Object.fromEntries(venues.map((v) => [v, asSingle(own.filter((r) => r.venue === v))])),
    state,
    words,
    line,
  };
}

// ------------------------------------------------------------------ the time-decay picks (register 2026-12-20-bets8-time-decay-forward)

export type DecayCell = { venue: string; pb: number; hb: number; mean: number | null };
export type DecayPick = { side: "yes" | "no"; price: number; fee: number; cost: number; edge: number; placeboCost: number | null; hb: number; pb: number; reason: string };

/**
 * The side of one live market that falls in a passed grid cell (venue x price band of the side x hours band), with the
 * bets5 market vetoes, a spread of at most 10 cents and $10 resting at the price bought. Both sides in passed cells:
 * none (they disagree). Null when nothing is picked.
 */
export function decayPick(m: VerdictMarket, cells: readonly DecayCell[], now: number): DecayPick | null {
  if (!cells.length || m.price == null || m.bid == null || m.ask == null) return null;
  if (marketFlags(m, now).veto) return null;
  if (m.ask - m.bid > VERDICT_RULE.maxSpread + 1e-9) return null;
  const hb = hoursBandOf(hoursToClose(m, now));
  if (hb < 0) return null;
  const picks: DecayPick[] = [];
  for (const side of ["yes", "no"] as const) {
    const price = side === "yes" ? m.price : 1 - m.price;
    const pb = bandOf(price);
    const cell = pb < 0 ? undefined : cells.find((c) => c.venue === m.venue && c.pb === pb && c.hb === hb);
    if (!cell) continue;
    const buy = side === "yes" ? m.ask : 1 - m.bid;
    if (!(buy > 0 && buy < 1)) continue;
    const n = restingContracts(m, side);
    if (n != null && n * buy < VERDICT_RULE.minRestingDollars) continue;
    const fee = feePerShare(m.venue, buy, m.feeRate);
    const opp = side === "yes" ? 1 - m.bid : m.ask;
    const band = `${Math.round(VALUE_BANDS[pb][0] * 100)}-${Math.round(VALUE_BANDS[pb][1] * 100)}¢`;
    picks.push({ side, price: buy, fee, cost: buy + fee, edge: cell.mean ?? 0, placeboCost: opp > 0 && opp < 1 ? opp + feePerShare(m.venue, opp, m.feeRate) : null, hb, pb, reason: `time decay: ${side === "yes" ? "Yes" : "No"} at ${band}, ${hoursBandText(hb)} before the close, a cell the backtest passed (${cell.mean != null ? `${centsWord(cell.mean)} a share` : "–"})` });
  }
  return picks.length === 1 ? picks[0] : null;
}

/** The passed cells as the kept judgement lists them (kv bets7-history-v2-judged grid.passed), checked field by field. */
export function decayCellsOf(judged: unknown): DecayCell[] {
  const passed = (judged as { grid?: { registerId?: unknown; passed?: unknown } } | null)?.grid;
  if (!passed || passed.registerId !== "2026-12-20-bets7-time-decay-backtest" || !Array.isArray(passed.passed)) return [];
  const out: DecayCell[] = [];
  for (const c of passed.passed as Array<Record<string, unknown>>) {
    if (!c || typeof c.venue !== "string" || !Number.isInteger(c.pb) || !Number.isInteger(c.hb)) continue;
    out.push({ venue: c.venue, pb: c.pb as number, hb: c.hb as number, mean: typeof c.mean === "number" && Number.isFinite(c.mean) ? c.mean : null });
  }
  return out;
}

// ------------------------------------------------------------------ the two-book fill of a pair (brief item 4)

type Level = { price: number; size: number };
type Book = { bids: readonly Level[]; asks: readonly Level[] };
export type PairLeg = { book: Book | null | undefined; side: "yes" | "no"; venue: string; feeRate: number | null };
export type PairFill = { dollars: number; pairs: number; avgPair: number; avgPairCost: number; slip: number; lockedAfter: number; edgeAfter: number | null; short: boolean };

/** The levels a side buys from, best first, in the price of that side (No: one less each Yes bid). */
function levelsOf(book: Book, side: "yes" | "no"): Level[] {
  const ls = side === "yes" ? [...book.asks].sort((a, b) => a.price - b.price) : [...book.bids].sort((a, b) => b.price - a.price).map((l) => ({ price: Math.round((1 - l.price) * 1e4) / 1e4, size: l.size }));
  return ls.filter((l) => l.price > 0 && l.price < 1 && l.size > 0);
}

/**
 * What `dollars` spent across BOTH legs of a pair buys, walking both order books at once: equal contracts on each leg
 * (whole contracts when either leg is on Kalshi), each step at the two legs' current levels until the money or a book
 * runs out. The taker fee is charged per leg and level (bets-strategy.ts legFee, Kalshi rounded up per fill).
 * `lockedAfter`: one dollar less the average pair cost with fees (a cross pair pays exactly a dollar; a ladder pair at
 * least one). `edgeAfter`: the BUY's edge after fees less what walking the books adds to the pair's cost. `short`: the
 * levels read ran out first (the figures are for what they hold).
 */
export function pairFill(a: PairLeg, b: PairLeg, dollars: number, edge: { edge: number; cost: number; otherCost: number } | null = null): PairFill | null {
  if (!a.book || !b.book) return null;
  const la = levelsOf(a.book, a.side);
  const lb = levelsOf(b.book, b.side);
  if (!la.length || !lb.length) return null;
  const whole = a.venue === "kalshi" || b.venue === "kalshi";
  let i = 0, j = 0, leftA = la[0].size, leftB = lb[0].size;
  let money = dollars, pairs = 0, paid = 0, fees = 0, filled = false;
  while (i < la.length && j < lb.length) {
    const pa = la[i].price, pb = lb[j].price;
    let q = Math.min(leftA, leftB, money / (pa + pb));
    if (whole) q = Math.floor(q + 1e-9);
    if (q > 0) {
      pairs += q;
      paid += q * (pa + pb);
      fees += legFee(a.venue, pa, a.feeRate, q) * q + legFee(b.venue, pb, b.feeRate, q) * q;
      money -= q * (pa + pb);
      leftA -= q;
      leftB -= q;
    }
    // Done when the money cannot buy one more pair at these levels; else step past the level that ran out.
    if (money <= 1e-6 || money < pa + pb - 1e-9) {
      filled = true;
      break;
    }
    if (leftA <= 1e-9 || (whole && leftA < 1)) {
      i += 1;
      if (i < la.length) leftA = la[i].size;
    }
    if (leftB <= 1e-9 || (whole && leftB < 1)) {
      j += 1;
      if (j < lb.length) leftB = lb[j].size;
    }
  }
  if (!(pairs > 0)) return null;
  const avgPair = paid / pairs;
  const avgPairCost = (paid + fees) / pairs;
  const best = la[0].price + lb[0].price;
  return { dollars, pairs, avgPair, avgPairCost, slip: avgPair - best, lockedAfter: 1 - avgPairCost, edgeAfter: edge ? edge.edge - (avgPairCost - (edge.cost + edge.otherCost)) : null, short: !filled };
}

/** The fill line under a pair BUY: what $25 and $100 across both legs lock in after fees, from both books just read. */
export function pairFillSentence(fills: ReadonlyArray<PairFill | null>, ladder: boolean): string | null {
  const ok = fills.filter((f): f is PairFill => !!f);
  if (!ok.length) return null;
  const c = (x: number) => centsWord(Math.abs(x));
  const parts = ok.map((f) => {
    const got = f.short ? `only ${Math.floor(f.pairs).toLocaleString("en-US")} pairs ($${Math.round(f.pairs * f.avgPair)}) in the levels read` : `${Math.floor(f.pairs).toLocaleString("en-US")} pairs`;
    const slip = f.slip > 1e-6 ? `${c(f.slip)} above the best` : "the best prices";
    const kept = f.lockedAfter > 0 ? `locks in ${c(f.lockedAfter)} a pair after fees` : `locks in nothing (${c(f.lockedAfter)} a pair short after fees)`;
    return `$${f.dollars} buys ${got} at ${centsWord(f.avgPair)} a pair on average (${slip}): ${kept}`;
  });
  return `Buying both legs from the two order books just read${ladder ? " (a ladder pair pays at least $1)" : ""}: ${parts.join("; ")}.`;
}

// ------------------------------------------------------------------ the day's poll average (brief item 3)

export type PollIn = { type: string; subject: string; pollster: string; end: string; answers: ReadonlyArray<{ choice: string; pct: number }> };
export type PollAverage = { type: string; subject: string; choice: string; pct: number; polls: number; newest: string; oldest: string };
/** The kept poll list's own window and size (politics-extra.server.ts loadPolls: newest per pollster, 30 days, 8 a type). */
export const POLL_AVERAGE_METHOD = "plain mean of the newest poll per pollster in the last 30 days, at most 8 a poll type (VoteHub, partisan and internal polls left out)";

/** Per poll type, subject and answer: the plain mean of the kept polls' percentages, with how many polls and their dates. */
export function pollAverages(polls: readonly PollIn[]): PollAverage[] {
  const by = new Map<string, { type: string; subject: string; choice: string; sum: number; n: number; newest: string; oldest: string }>();
  for (const p of polls) {
    if (!p || typeof p.type !== "string" || typeof p.end !== "string" || !Array.isArray(p.answers)) continue;
    for (const a of p.answers) {
      if (!a || typeof a.choice !== "string" || !Number.isFinite(a.pct)) continue;
      const k = `${p.type}|${p.subject}|${a.choice}`;
      const g = by.get(k) ?? { type: p.type, subject: p.subject ?? "", choice: a.choice, sum: 0, n: 0, newest: p.end, oldest: p.end };
      g.sum += a.pct;
      g.n += 1;
      if (p.end > g.newest) g.newest = p.end;
      if (p.end < g.oldest) g.oldest = p.end;
      by.set(k, g);
    }
  }
  return [...by.values()].map((g) => ({ type: g.type, subject: g.subject, choice: g.choice, pct: Math.round((g.sum / g.n) * 100) / 100, polls: g.n, newest: g.newest, oldest: g.oldest })).sort((a, b) => a.type.localeCompare(b.type) || a.subject.localeCompare(b.subject) || b.polls - a.polls || a.choice.localeCompare(b.choice));
}

// ------------------------------------------------------------------ history v3: the calibration gap (register 2026-12-20-bets8-history-v3-backtest)

export const HISTORY_V3_ID = "2026-12-20-bets8-history-v3-backtest";
/** kv key of its one judgement (written by the bets7 job). */
export const V3_JUDGED_KEY = "bets8-history-v3-judged";
/** The frozen v3 rule and bar: v2's, with the edge measured against each side's own price. */
export const HISTORY_V3 = { ...HISTORY_V2, z: 1.96 } as const;

type GapAcc = { n: number; sx: number; perQ: Map<string, { n: number; sx: number }> };
export type GapCell = { n: number; questions: number; gap: number; gapLo: number };

/** A cell's mean of (won - price) with its low end, the standard error clustered by question. */
export function gapCellOf(a: GapAcc): GapCell | null {
  const g = a.perQ.size;
  if (a.n < HISTORY_V3.minSides || g < HISTORY_V3.minQuestions) return null;
  const gap = a.sx / a.n;
  let ss = 0;
  for (const q of a.perQ.values()) ss += (q.sx - q.n * gap) ** 2;
  const se = Math.sqrt((g / (g - 1)) * ss) / a.n;
  return { n: a.n, questions: g, gap, gapLo: gap - HISTORY_V3.z * se };
}

/** Gap cells fed in the order results were written; read as of any later time. */
export class GapCells {
  private acc = new Map<string, GapAcc>();
  private memo = new Map<string, GapCell | null>();
  add(key: string, q: string, won: boolean, price: number) {
    const a = this.acc.get(key) ?? { n: 0, sx: 0, perQ: new Map() };
    const x = (won ? 1 : 0) - price;
    a.n += 1;
    a.sx += x;
    const pq = a.perQ.get(q) ?? { n: 0, sx: 0 };
    pq.n += 1;
    pq.sx += x;
    a.perQ.set(q, pq);
    this.acc.set(key, a);
    this.memo.delete(key);
  }
  get(key: string): GapCell | null {
    if (this.memo.has(key)) return this.memo.get(key) ?? null;
    const a = this.acc.get(key);
    const c = a ? gapCellOf(a) : null;
    this.memo.set(key, c);
    return c;
  }
}

export type V3Pick = { side: "yes" | "no"; price: number; buy: number; fee: number; cost: number; edge: number; fair: number; cell: GapCell; pooled: boolean };

/** The v3 rule on one quote: each side's own price plus its cell's gap against its cost with the fee. */
export function historyV3Pick(q: { venue: string; price: number; bid: number; ask: number; feeRate: number | null }, cellFor: (price: number) => { cell: GapCell; pooled: boolean } | null): V3Pick | null {
  const ok = (x: number) => Number.isFinite(x) && x > 0 && x < 1;
  if (!ok(q.price) || !ok(q.bid) || !ok(q.ask) || q.ask < q.bid) return null;
  if (q.ask - q.bid > HISTORY_V3.maxSpread + 1e-9) return null;
  let best: V3Pick | null = null;
  for (const side of ["yes", "no"] as const) {
    const price = side === "yes" ? q.price : 1 - q.price;
    const buy = side === "yes" ? q.ask : 1 - q.bid;
    const got = cellFor(price);
    if (!got) continue;
    const fee = feePerShare(q.venue, buy, q.feeRate);
    const cost = buy + fee;
    const fair = price + got.cell.gap;
    const edge = fair - cost;
    if (price + got.cell.gapLo - cost <= 0 || edge < HISTORY_V3.historyMin - 1e-9) continue;
    if (best && edge <= best.edge) continue;
    best = { side, price, buy, fee, cost, edge, fair, cell: got.cell, pooled: got.pooled };
  }
  return best;
}

/** Where a price sits in its VALUE_BANDS band: 0 its bottom, 1 its top; null outside the bands. */
export function bandPosition(price: number): number | null {
  const pb = bandOf(price);
  if (pb < 0) return null;
  const [lo, hi] = VALUE_BANDS[pb];
  return Math.max(0, Math.min(1, (price - lo) / (hi - lo)));
}

export type V3Row = { hb: number; venue: string; question: string; closeDay: string; markedAt: number; side: "yes" | "no"; price: number; buy: number; cost: number; edge: number; won: boolean; result: number; placebo: number | null };

function placeboFor(o: Obs, side: "yes" | "no"): number | null {
  const buy = side === "yes" ? 1 - o.bid : o.ask;
  if (!(buy > 0 && buy < 1)) return null;
  const won = side === "yes" ? !o.yes : o.yes;
  return (won ? 1 : 0) - buy - feePerShare(o.venue, buy, o.feeRate);
}

const DAY_MS = 86_400_000;
const v3Key = (venue: string, subject: string, pb: number, hb: number) => `${venue}|${subject}|${pb}|${hb}`;

/** The walk-forward replay of v3 on the v2 observations (same burn-in, same as-of rule: results written before the mark's UTC day). */
export function replayV3(obs: readonly Obs[]): { rows: V3Row[]; testFrom: string | null } {
  if (!obs.length) return { rows: [], testFrom: null };
  let first = Infinity;
  for (const o of obs) first = Math.min(first, Math.floor(o.markedAt / DAY_MS) * DAY_MS);
  const testFrom = first + HISTORY_V3.burnInDays * DAY_MS;
  const feed: Array<{ at: number; keys: [string, string]; q: string; won: boolean; price: number }> = [];
  for (const o of obs)
    for (const s of sidesOf(o)) {
      const pb = bandOf(s.price);
      if (pb < 0) continue;
      feed.push({ at: o.checkedAt, keys: [v3Key(o.venue, o.subject, pb, o.hb), v3Key(o.venue, "All", pb, o.hb)], q: `${o.venue}|${o.question}`, won: s.won, price: s.price });
    }
  feed.sort((a, b) => a.at - b.at);
  const cells = new GapCells();
  let i = 0;
  const out: V3Row[] = [];
  for (const o of obs.filter((x) => Math.floor(x.markedAt / DAY_MS) * DAY_MS >= testFrom).sort((a, b) => a.markedAt - b.markedAt)) {
    const asOf = Math.floor(o.markedAt / DAY_MS) * DAY_MS;
    while (i < feed.length && feed[i].at < asOf) {
      for (const k of feed[i].keys) cells.add(k, feed[i].q, feed[i].won, feed[i].price);
      i++;
    }
    const p = historyV3Pick(o, (price) => {
      const pb = bandOf(price);
      if (pb < 0) return null;
      const own = cells.get(v3Key(o.venue, o.subject, pb, o.hb));
      if (own) return { cell: own, pooled: false };
      const all = cells.get(v3Key(o.venue, "All", pb, o.hb));
      return all ? { cell: all, pooled: true } : null;
    });
    if (!p) continue;
    const won = p.side === "yes" ? o.yes : !o.yes;
    out.push({ hb: o.hb, venue: o.venue, question: `${o.venue}|${o.question}`, closeDay: new Date(o.closesAt).toISOString().slice(0, 10), markedAt: o.markedAt, side: p.side, price: p.price, buy: p.buy, cost: p.cost, edge: p.edge, won, result: (won ? 1 : 0) - p.cost, placebo: placeboFor(o, p.side) });
  }
  return { rows: out, testFrom: new Date(testFrom).toISOString().slice(0, 10) };
}

export type V3Band = { hb: number; buys: number; days: number; questions: number; mean: number | null; t: number | null; edge: number | null; hitRate: number | null; implied: number | null; position: number | null; early: { mean: number | null; t: number | null }; late: { mean: number | null; t: number | null }; placebo: { mean: number | null; t: number | null }; byVenue: Record<string, { buys: number; mean: number | null }>; holm: boolean; state: "passed" | "did not pass" | "too few to tell" | "void" };
export type V3Judgement = { registerId: string; testFrom: string | null; observations: number; bands: V3Band[]; passed: number[]; v2Position: number | null; v2Buys: number; line: string };

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The once-only judgement of v3 by hours band, with the v2 replay's band positions beside it (the artefact it removes). */
export function judgeV3(obs: readonly Obs[], v2Replayed: ReadonlyArray<{ price: number }> = []): V3Judgement {
  const r = replayV3(obs);
  const bands: V3Band[] = HOURS_BANDS.map((_, hb) => {
    const rows = r.rows.filter((x) => x.hb === hb);
    const s = clustered(rows.map((x) => ({ cluster: x.closeDay, x: x.result })));
    const [e, l] = halvesBy(rows, (x) => String(x.markedAt).padStart(15, "0"));
    const se = clustered(e.map((x) => ({ cluster: x.closeDay, x: x.result })));
    const sl = clustered(l.map((x) => ({ cluster: x.closeDay, x: x.result })));
    const pl = clustered(rows.filter((x) => x.placebo != null).map((x) => ({ cluster: x.closeDay, x: x.placebo as number })));
    const venues = [...new Set(rows.map((x) => x.venue))].sort();
    return {
      hb,
      buys: rows.length,
      days: s.clusters,
      questions: new Set(rows.map((x) => x.question)).size,
      mean: s.mean,
      t: s.t,
      edge: mean(rows.map((x) => x.edge)),
      hitRate: rows.length ? rows.filter((x) => x.won).length / rows.length : null,
      implied: mean(rows.map((x) => x.buy)),
      position: mean(rows.map((x) => bandPosition(x.buy)).filter((x): x is number => x != null)),
      early: { mean: se.mean, t: se.t },
      late: { mean: sl.mean, t: sl.t },
      placebo: { mean: pl.mean, t: pl.t },
      byVenue: Object.fromEntries(venues.map((v) => [v, { buys: rows.filter((x) => x.venue === v).length, mean: mean(rows.filter((x) => x.venue === v).map((x) => x.result)) }])),
      holm: false,
      state: "too few to tell" as V3Band["state"],
    };
  });
  const enough = bands.filter((b) => b.buys >= HISTORY_V3.minBuys && b.days >= HISTORY_V3.minDays && b.questions >= HISTORY_V3.minBandQuestions);
  const ps = bands.map((b) => ({ b, p: enough.includes(b) && b.t != null ? pAbove(b.t) : 1 })).sort((a, b) => a.p - b.p);
  for (let i = 0; i < ps.length; i++) {
    if (ps[i].p <= HISTORY_V3.alpha / (ps.length - i)) ps[i].b.holm = true;
    else break;
  }
  for (const b of bands) {
    if (!enough.includes(b)) b.state = "too few to tell";
    else if (b.placebo.mean != null && b.placebo.mean > 0 && (b.placebo.t ?? 0) >= HISTORY_V3.t) b.state = "void";
    else b.state = (b.mean ?? 0) > 0 && (b.t ?? 0) >= HISTORY_V3.t && (b.early.mean ?? 0) > 0 && (b.early.t ?? 0) >= HISTORY_V3.halfT && (b.late.mean ?? 0) > 0 && (b.late.t ?? 0) >= HISTORY_V3.halfT && b.holm ? "passed" : "did not pass";
  }
  const passed = bands.filter((b) => b.state === "passed").map((b) => b.hb);
  const v2Position = mean(v2Replayed.map((x) => bandPosition(x.price)).filter((x): x is number => x != null));
  const cents = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${centsWord(x)}`);
  const pos = (x: number | null) => (x == null ? "–" : x.toFixed(2));
  const line = `${passed.length ? `Passed at ${passed.map((hb) => `${hoursBandText(hb)} (${cents(bands[hb].mean)} a share on ${bands[hb].buys})`).join(", ")}; shown nowhere until a forward entry is registered.` : `No hours band passed after fees (${bands.map((b) => `${hoursBandText(b.hb)}: ${b.buys ? `${cents(b.mean)} on ${b.buys}` : "none"}`).join("; ")}).`} Position in the price band: v3 BUYs ${pos(mean(r.rows.map((x) => bandPosition(x.buy)).filter((x): x is number => x != null)))}, v2 BUYs ${pos(v2Position)} (0 = the band's bottom).`;
  return { registerId: HISTORY_V3_ID, testFrom: r.testFrom, observations: obs.length, bands, passed, v2Position, v2Buys: v2Replayed.length, line };
}

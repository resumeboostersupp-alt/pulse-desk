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
import { bandOf, feePerShare, VALUE_BANDS } from "./bet-value.ts";
import { centsWord, clustered, hitSummary, hitWords, JUDGE, marketFlags, restingContracts, VERDICT_RULE, type GradedVerdict, type HitSummary, type VerdictMarket } from "./bet-verdict.ts";
import { hoursBandOf, hoursBandText, hoursToClose } from "./bets7.ts";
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
  const words = written ? hitWords(hits) : "none written yet";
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

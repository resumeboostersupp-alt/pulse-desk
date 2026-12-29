// bets7 (owner 2026-12-19: "Do another kalshi and polymarket round"; "keep upgrading kalshi and polymarket to give us
// the best edges on bets"; "be thoughtful on each upgrade providing value"). Pure: no database, no network.
//
// The bets5 forward record graded 872 "history at this price" BUYs at -3.6 cents a share after fees (run note,
// 2026-12-20T00:36Z). Its record cells come from each settled bet's last mark a day before its close, but the boards
// apply them to markets days to weeks from their close. Two backtests on the stored daily marks, registered before this
// file existed:
//
//   2026-12-20-bets7-history-v2-backtest   the history edge with its cells split by hours to close, each verdict
//           replayed against cells built only from bets the site had graded before that day (walk-forward), with the
//           bets5 rule replayed beside it as the positive control. It decides whether the boards may call a history
//           BUY at all, per hours-to-close band (gateHistory).
//   2026-12-20-bets7-time-decay-backtest   every exchange x price band x hours-to-close cell after the taker fee,
//           with Benjamini-Hochberg over the cells. Shown nowhere: a passed cell needs a forward entry first.
//
// The bets5 rule and its forward record are not changed: the bets5 job keeps writing its BUYs as registered.
import { bandOf, bhPass, feePerShare, halvesBy, pAbove, sidesOf, VALUE_BANDS, wilsonGrouped } from "./bet-value.ts";
import { centsWord, clustered, EDGE_NAMES, restingContracts, VERDICT_RULE, type Edge, type Verdict, type VerdictMarket, JUDGE, openState } from "./bet-verdict.ts";
import { subjectOf, type Subject } from "./bets-board.ts";
import { legFee } from "./bets-strategy.ts";

export const HISTORY_V2_ID = "2026-12-20-bets7-history-v2-backtest";
export const TIME_DECAY_ID = "2026-12-20-bets7-time-decay-backtest";

/** Hours from a quote's read time to its market's close: [lo, hi), the last band closed. Marks exist for 6 h to 45 days. */
export const HOURS_BANDS: ReadonlyArray<readonly [number, number]> = [
  [6, 24],
  [24, 72],
  [72, 168],
  [168, 336],
  [336, 1080],
];
export const hoursBandText = (i: number) => (["6 to 24 hours", "1 to 3 days", "3 to 7 days", "7 to 14 days", "14 to 45 days"][i] ?? "–");

export function hoursBandOf(hours: number | null | undefined): number {
  if (hours == null || !Number.isFinite(hours)) return -1;
  for (let i = 0; i < HOURS_BANDS.length; i++) {
    const [lo, hi] = HOURS_BANDS[i];
    if (hours >= lo && (i === HOURS_BANDS.length - 1 ? hours <= hi : hours < hi)) return i;
  }
  return -1;
}

/** The frozen v2 rule and pass bar (register 2026-12-20-bets7-history-v2-backtest). */
export const HISTORY_V2 = {
  cutoff: "2026-12-21T00:00:00Z",
  judgeFrom: "2026-12-21T00:00:00Z",
  minSides: 30,
  minQuestions: 2,
  maxSpread: 0.1,
  historyMin: 0.02,
  burnInDays: 7,
  minBuys: 100,
  minDays: 15,
  minBandQuestions: 30,
  t: 2,
  halfT: 1,
  alpha: 0.05,
} as const;
/** The frozen grid's bar (register 2026-12-20-bets7-time-decay-backtest). */
export const TIME_DECAY = { minPerHalf: 60, t: 2, halfT: 1, q: 0.05 } as const;

const DAY = 86_400_000;
const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;
const dayText = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** One stored mark of a settled bet: the first in its hours band (the job's query picks it). Times in ms. */
export type Obs = {
  venue: string;
  id: string;
  question: string;
  subject: Subject;
  hb: number;
  markedAt: number;
  closesAt: number;
  checkedAt: number;
  price: number;
  bid: number;
  ask: number;
  feeRate: number | null;
  yes: boolean;
};
/** One settled bet at its last mark a UTC day before its close day (bet-value.server.ts RECORD_SQL), for the v1 control. */
export type V1Mark = { venue: string; question: string; subject: Subject; checkedAt: number; price: number; bid: number; ask: number; feeRate: number | null; yes: boolean };

// ------------------------------------------------------------------ cells that grow day by day

type Acc = { n: number; wins: number; perQ: Map<string, { n: number; w: number }> };
export type LiveCell = { n: number; questions: number; won: number; wonLo: number };

/** The win share of a cell with its 95% low end, as bet-value.ts recordCells works it out (grouped by question, widened to Wilson). */
export function cellOf(a: Acc): LiveCell {
  const mean = a.wins / a.n;
  const g = a.perQ.size;
  let se = 0;
  if (g >= 2) {
    let ss = 0;
    for (const q of a.perQ.values()) ss += (q.w - q.n * mean) ** 2;
    se = Math.sqrt((ss / (a.n * a.n)) * (g / (g - 1)));
  }
  const w = wilsonGrouped(mean, se, a.n);
  return { n: a.n, questions: g, won: mean, wonLo: Math.max(0, Math.min(mean - 1.96 * se, w.lo)) };
}

/** Cells fed in order of the time each bet's result was written; read as of any later time. */
export class GrowingCells {
  private acc = new Map<string, Acc>();
  private memo = new Map<string, LiveCell | null>();
  add(key: string, q: string, won: boolean) {
    const a = this.acc.get(key) ?? { n: 0, wins: 0, perQ: new Map() };
    a.n += 1;
    if (won) a.wins += 1;
    const pq = a.perQ.get(q) ?? { n: 0, w: 0 };
    pq.n += 1;
    if (won) pq.w += 1;
    a.perQ.set(q, pq);
    this.acc.set(key, a);
    this.memo.delete(key);
  }
  /** A cell with enough sides and questions to be read, else null. */
  get(key: string): LiveCell | null {
    if (this.memo.has(key)) return this.memo.get(key) ?? null;
    const a = this.acc.get(key);
    const c = a && a.n >= HISTORY_V2.minSides && a.perQ.size >= HISTORY_V2.minQuestions ? cellOf(a) : null;
    this.memo.set(key, c);
    return c;
  }
  keys() {
    return [...this.acc.keys()];
  }
}

const v2Key = (venue: string, subject: string, pb: number, hb: number) => `${venue}|${subject}|${pb}|${hb}`;
const v1Key = (venue: string, subject: string, pb: number) => `${venue}|${subject}|${pb}`;

/** The subject's cell when read, else every subject's. */
function lookup(get: (subject: string) => LiveCell | null, subject: string): { cell: LiveCell; pooled: boolean } | null {
  const own = get(subject);
  if (own) return { cell: own, pooled: false };
  const all = get("All");
  return all ? { cell: all, pooled: true } : null;
}

export type SidePick = { side: "yes" | "no"; price: number; buy: number; fee: number; cost: number; edge: number; cell: LiveCell; pooled: boolean };

/**
 * The history rule on one quote: Yes at the ask and No at one less the bid, each against its cell; a BUY when the
 * spread is at most 10 cents, the cell's low end beats the cost with the fee and its centre beats it by 2 cents. The
 * larger edge when both sides qualify (bet-verdict.ts historyEdge, with the cell lookup given).
 */
export function pickSide(q: { venue: string; price: number; bid: number; ask: number; feeRate: number | null }, cellFor: (price: number) => { cell: LiveCell; pooled: boolean } | null): SidePick | null {
  const ok = (x: number) => Number.isFinite(x) && x > 0 && x < 1;
  if (!ok(q.price) || !ok(q.bid) || !ok(q.ask) || q.ask < q.bid) return null;
  if (q.ask - q.bid > HISTORY_V2.maxSpread + 1e-9) return null;
  let best: SidePick | null = null;
  for (const side of ["yes", "no"] as const) {
    const price = side === "yes" ? q.price : 1 - q.price;
    const buy = side === "yes" ? q.ask : 1 - q.bid;
    const got = cellFor(price);
    if (!got) continue;
    const fee = feePerShare(q.venue, buy, q.feeRate);
    const cost = buy + fee;
    const edge = got.cell.won - cost;
    if (got.cell.wonLo - cost <= 0 || edge < HISTORY_V2.historyMin - 1e-9) continue;
    if (best && edge <= best.edge) continue;
    best = { side, price, buy, fee, cost, edge, cell: got.cell, pooled: got.pooled };
  }
  return best;
}

// ------------------------------------------------------------------ the walk-forward replay

export type Replayed = { hb: number; venue: string; subject: Subject; question: string; closeDay: string; markedAt: number; side: "yes" | "no"; price: number; cost: number; edge: number; won: boolean; result: number; placebo: number | null };

/** The opposite side of a quote bought at the same moment with its fee, and its result. */
function placeboOf(o: Obs, side: "yes" | "no"): number | null {
  const buy = side === "yes" ? 1 - o.bid : o.ask;
  if (!(buy > 0 && buy < 1)) return null;
  const cost = buy + feePerShare(o.venue, buy, o.feeRate);
  const wonOpp = side === "yes" ? !o.yes : o.yes;
  return (wonOpp ? 1 : 0) - cost;
}

/**
 * Replays the v2 rule (cells by hours band) and the bets5 rule (v1 cells, no hours band) on every observation from the
 * burn-in on, each against cells built only from bets whose result was written before 00:00 UTC of its mark day.
 */
export function replay(obs: readonly Obs[], v1: readonly V1Mark[]): { v2: Replayed[]; v1: Replayed[]; firstDay: string | null; lastDay: string | null; testFrom: string | null } {
  if (!obs.length) return { v2: [], v1: [], firstDay: null, lastDay: null, testFrom: null };
  // A loop, not Math.min(...): a spread of 100k arguments overflows the stack.
  let first = Infinity;
  let last = -Infinity;
  for (const o of obs) {
    const d = dayStart(o.markedAt);
    if (d < first) first = d;
    if (d > last) last = d;
  }
  const testFrom = first + HISTORY_V2.burnInDays * DAY;
  // Feeds, in the order their results were written.
  const feed2: Array<{ at: number; keys: [string, string]; q: string; won: boolean }> = [];
  for (const o of obs)
    for (const s of sidesOf(o)) {
      const pb = bandOf(s.price);
      if (pb < 0) continue;
      feed2.push({ at: o.checkedAt, keys: [v2Key(o.venue, o.subject, pb, o.hb), v2Key(o.venue, "All", pb, o.hb)], q: `${o.venue}|${o.question}`, won: s.won });
    }
  const feed1: typeof feed2 = [];
  for (const m of v1)
    for (const s of sidesOf(m)) {
      const pb = bandOf(s.price);
      if (pb < 0) continue;
      feed1.push({ at: m.checkedAt, keys: [v1Key(m.venue, m.subject, pb), v1Key(m.venue, "All", pb)], q: `${m.venue}|${m.question}`, won: s.won });
    }
  feed2.sort((a, b) => a.at - b.at);
  feed1.sort((a, b) => a.at - b.at);
  const c2 = new GrowingCells();
  const c1 = new GrowingCells();
  let i2 = 0;
  let i1 = 0;
  const tests = obs.filter((o) => dayStart(o.markedAt) >= testFrom).sort((a, b) => a.markedAt - b.markedAt);
  const out2: Replayed[] = [];
  const out1: Replayed[] = [];
  const row = (o: Obs, p: SidePick): Replayed => {
    const won = p.side === "yes" ? o.yes : !o.yes;
    return { hb: o.hb, venue: o.venue, subject: o.subject, question: `${o.venue}|${o.question}`, closeDay: dayText(o.closesAt), markedAt: o.markedAt, side: p.side, price: p.buy, cost: p.cost, edge: p.edge, won, result: (won ? 1 : 0) - p.cost, placebo: placeboOf(o, p.side) };
  };
  for (const o of tests) {
    const asOf = dayStart(o.markedAt);
    while (i2 < feed2.length && feed2[i2].at < asOf) {
      for (const k of feed2[i2].keys) c2.add(k, feed2[i2].q, feed2[i2].won);
      i2++;
    }
    while (i1 < feed1.length && feed1[i1].at < asOf) {
      for (const k of feed1[i1].keys) c1.add(k, feed1[i1].q, feed1[i1].won);
      i1++;
    }
    const p2 = pickSide(o, (price) => {
      const pb = bandOf(price);
      return pb < 0 ? null : lookup((s) => c2.get(v2Key(o.venue, s, pb, o.hb)), o.subject);
    });
    if (p2) out2.push(row(o, p2));
    const p1 = pickSide(o, (price) => {
      const pb = bandOf(price);
      return pb < 0 ? null : lookup((s) => c1.get(v1Key(o.venue, s, pb)), o.subject);
    });
    if (p1) out1.push(row(o, p1));
  }
  return { v2: out2, v1: out1, firstDay: dayText(first), lastDay: dayText(last), testFrom: dayText(testFrom) };
}

// ------------------------------------------------------------------ the judgement of the replay

export type BandState = "passed" | "did not pass" | "too few to tell" | "void";
export type BandResult = { hb: number; buys: number; days: number; questions: number; mean: number | null; t: number | null; edge: number | null; hitRate: number | null; implied: number | null; early: { mean: number | null; t: number | null }; late: { mean: number | null; t: number | null }; placebo: { mean: number | null; t: number | null }; v1: { buys: number; mean: number | null; t: number | null }; byVenue: Record<string, { buys: number; mean: number | null }>; holm: boolean; state: BandState };
export type V2Judgement = { registerId: string; testFrom: string | null; firstDay: string | null; lastDay: string | null; observations: number; control: { buys: number; mean: number | null; t: number | null; reproduces: boolean }; void: boolean; bands: BandResult[]; passed: number[]; line: string };

function summary(rows: readonly Replayed[]) {
  const all = clustered(rows.map((r) => ({ cluster: r.closeDay, x: r.result })));
  return { n: rows.length, mean: all.mean, t: all.t, days: all.clusters };
}

export function judgeV2(obs: readonly Obs[], v1: readonly V1Mark[]): V2Judgement {
  const r = replay(obs, v1);
  const ctl = summary(r.v1);
  const voided = ctl.mean != null && ctl.mean > 0 && ctl.t != null && ctl.t >= HISTORY_V2.t;
  const bands: BandResult[] = HOURS_BANDS.map((_, hb) => {
    const rows = r.v2.filter((x) => x.hb === hb);
    const s = summary(rows);
    const [e, l] = halvesBy(rows, (x) => String(x.markedAt).padStart(15, "0"));
    const se = summary(e);
    const sl = summary(l);
    const pl = clustered(rows.filter((x) => x.placebo != null).map((x) => ({ cluster: x.closeDay, x: x.placebo as number })));
    const c1 = summary(r.v1.filter((x) => x.hb === hb));
    const venues = [...new Set(rows.map((x) => x.venue))].sort();
    const questions = new Set(rows.map((x) => x.question)).size;
    return {
      hb,
      buys: rows.length,
      days: s.days,
      questions,
      mean: s.mean,
      t: s.t,
      edge: rows.length ? rows.reduce((a, x) => a + x.edge, 0) / rows.length : null,
      hitRate: rows.length ? rows.filter((x) => x.won).length / rows.length : null,
      implied: rows.length ? rows.reduce((a, x) => a + x.price, 0) / rows.length : null,
      early: { mean: se.mean, t: se.t },
      late: { mean: sl.mean, t: sl.t },
      placebo: { mean: pl.mean, t: pl.t },
      v1: { buys: c1.n, mean: c1.mean, t: c1.t },
      byVenue: Object.fromEntries(venues.map((v) => {
        const vs = rows.filter((x) => x.venue === v);
        return [v, { buys: vs.length, mean: vs.reduce((a, x) => a + x.result, 0) / vs.length }];
      })),
      holm: false,
      state: "too few to tell" as BandState,
    };
  });
  const enough = bands.filter((b) => b.buys >= HISTORY_V2.minBuys && b.days >= HISTORY_V2.minDays && b.questions >= HISTORY_V2.minBandQuestions);
  const ps = bands.map((b) => ({ b, p: enough.includes(b) && b.t != null ? pAbove(b.t) : 1 })).sort((a, b) => a.p - b.p);
  for (let i = 0; i < ps.length; i++) {
    if (ps[i].p <= HISTORY_V2.alpha / (ps.length - i)) ps[i].b.holm = true;
    else break;
  }
  for (const b of bands) {
    if (voided) b.state = "void";
    else if (!enough.includes(b)) b.state = "too few to tell";
    else if (b.placebo.mean != null && b.placebo.mean > 0 && (b.placebo.t ?? 0) >= HISTORY_V2.t) b.state = "void";
    else b.state = (b.mean ?? 0) > 0 && (b.t ?? 0) >= HISTORY_V2.t && (b.early.mean ?? 0) > 0 && (b.early.t ?? 0) >= HISTORY_V2.halfT && (b.late.mean ?? 0) > 0 && (b.late.t ?? 0) >= HISTORY_V2.halfT && b.holm ? "passed" : "did not pass";
  }
  const passed = bands.filter((b) => b.state === "passed").map((b) => b.hb);
  const cents = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${centsWord(x)}`);
  const line = voided
    ? `Void: the bets5 rule replayed on the same marks made ${cents(ctl.mean)} a share (t ${ctl.t?.toFixed(1)}), so the replay does not reproduce the forward record's losses; no history BUY is shown.`
    : passed.length
      ? `Passed at ${passed.map((hb) => `${hoursBandText(hb)} (${cents(bands[hb].mean)} a share on ${bands[hb].buys})`).join(", ")}; history BUYs are shown only there.`
      : `No hours band passed after fees (${bands.map((b) => `${hoursBandText(b.hb)}: ${b.buys ? `${cents(b.mean)} on ${b.buys}` : "none"}`).join("; ")}); the bets5 rule replayed made ${cents(ctl.mean)} on ${ctl.n}. No history BUY is shown.`;
  return { registerId: HISTORY_V2_ID, testFrom: r.testFrom, firstDay: r.firstDay, lastDay: r.lastDay, observations: obs.length, control: { buys: ctl.n, mean: ctl.mean, t: ctl.t, reproduces: !voided }, void: voided, bands, passed, line };
}

// ------------------------------------------------------------------ the time-decay grid (register 2026-12-20-bets7-time-decay-backtest)

export type GridCell = { venue: string; pb: number; hb: number; sides: number; questions: number; price: number; won: number; gap: number | null; gapT: number | null; mean: number | null; t: number | null; early: { mean: number | null; t: number | null; questions: number }; late: { mean: number | null; t: number | null; questions: number }; eligible: boolean; bh: boolean; pass: boolean };
export type GridJudgement = { registerId: string; cells: GridCell[]; eligible: number; passed: GridCell[]; mirroredBoth: number; line: string };

export function timeDecayGrid(obs: readonly Obs[]): GridJudgement {
  const by = new Map<string, { venue: string; pb: number; hb: number; rows: Array<{ result: number; won: boolean; price: number; q: string; closeDay: string; close: number }> }>();
  for (const o of obs)
    for (const s of sidesOf(o)) {
      const pb = bandOf(s.price);
      if (pb < 0) continue;
      const k = `${o.venue}|${pb}|${o.hb}`;
      const c = by.get(k) ?? { venue: o.venue, pb, hb: o.hb, rows: [] };
      c.rows.push({ result: s.result, won: s.won, price: s.price, q: `${o.venue}|${o.question}`, closeDay: dayText(o.closesAt), close: o.closesAt });
      by.set(k, c);
    }
  const cells: GridCell[] = [...by.values()].map((c) => {
    const all = clustered(c.rows.map((r) => ({ cluster: r.closeDay, x: r.result })));
    const gap = clustered(c.rows.map((r) => ({ cluster: r.closeDay, x: (r.won ? 1 : 0) - r.price })));
    const [e, l] = halvesBy(c.rows, (r) => String(r.close).padStart(15, "0"));
    const ge = clustered(e.map((r) => ({ cluster: r.closeDay, x: r.result })));
    const gl = clustered(l.map((r) => ({ cluster: r.closeDay, x: r.result })));
    const eq = new Set(e.map((r) => r.q)).size;
    const lq = new Set(l.map((r) => r.q)).size;
    const n = c.rows.length;
    return {
      venue: c.venue,
      pb: c.pb,
      hb: c.hb,
      sides: n,
      questions: new Set(c.rows.map((r) => r.q)).size,
      price: c.rows.reduce((a, r) => a + r.price, 0) / n,
      won: c.rows.filter((r) => r.won).length / n,
      gap: gap.mean,
      gapT: gap.t,
      mean: all.mean,
      t: all.t,
      early: { mean: ge.mean, t: ge.t, questions: eq },
      late: { mean: gl.mean, t: gl.t, questions: lq },
      eligible: eq >= TIME_DECAY.minPerHalf && lq >= TIME_DECAY.minPerHalf,
      bh: false,
      pass: false,
    };
  });
  cells.sort((a, b) => a.venue.localeCompare(b.venue) || a.pb - b.pb || a.hb - b.hb);
  const eligible = cells.filter((c) => c.eligible);
  const bh = bhPass(eligible.map((c) => pAbove(c.t ?? 0)), TIME_DECAY.q);
  eligible.forEach((c, i) => {
    c.bh = bh[i];
    c.pass = c.bh && (c.mean ?? 0) > 0 && (c.t ?? 0) >= TIME_DECAY.t && (c.early.t ?? 0) >= TIME_DECAY.halfT && (c.late.t ?? 0) >= TIME_DECAY.halfT;
  });
  const passed = cells.filter((c) => c.pass);
  const mirroredBoth = passed.filter((c) => c.pb < VALUE_BANDS.length / 2 && passed.some((d) => d.venue === c.venue && d.hb === c.hb && d.pb === VALUE_BANDS.length - 1 - c.pb)).length;
  const band = (pb: number) => `${Math.round(VALUE_BANDS[pb][0] * 100)}-${Math.round(VALUE_BANDS[pb][1] * 100)}¢`;
  const line = passed.length
    ? `${passed.length} of ${eligible.length} readable cells paid after fees: ${passed.map((c) => `${c.venue} ${band(c.pb)} at ${hoursBandText(c.hb)} (${centsWord(c.mean ?? 0)} a share)`).join("; ")}. Shown nowhere until a forward entry registers them.`
    : `No cell paid after fees (${eligible.length} of ${cells.length} cells had 60 questions in each half).`;
  return { registerId: TIME_DECAY_ID, cells, eligible: eligible.length, passed, mirroredBoth, line };
}

// ------------------------------------------------------------------ live cells for the boards

/** The v2 cells as of now, from every observation whose bet has a result (only read cells are kept). */
export function liveCells(obs: readonly Obs[]): Record<string, LiveCell> {
  const c = new GrowingCells();
  for (const o of obs)
    for (const s of sidesOf(o)) {
      const pb = bandOf(s.price);
      if (pb < 0) continue;
      for (const k of [v2Key(o.venue, o.subject, pb, o.hb), v2Key(o.venue, "All", pb, o.hb)]) c.add(k, `${o.venue}|${o.question}`, s.won);
    }
  const out: Record<string, LiveCell> = {};
  for (const k of c.keys()) {
    const cell = c.get(k);
    if (cell) out[k] = { n: cell.n, questions: cell.questions, won: Math.round(cell.won * 1e5) / 1e5, wonLo: Math.round(cell.wonLo * 1e5) / 1e5 };
  }
  return out;
}

// ------------------------------------------------------------------ what the boards show (register display rule)

/** What the boards read from kv bets7-history-v2: the judgement (absent until judged) and the live cells. */
export type HistoryGate = { judged: boolean; void: boolean; passed: number[]; cells: Record<string, LiveCell>; line: string | null };

/** Hours from a quote's read time (else now) to the market's close. */
export function hoursToClose(m: Pick<VerdictMarket, "closesAt" | "seenAt">, now: number): number | null {
  const c = Date.parse(String(m.closesAt ?? ""));
  if (!Number.isFinite(c)) return null;
  const s = Date.parse(String(m.seenAt ?? ""));
  return (c - (Number.isFinite(s) ? s : now)) / 3_600_000;
}

/** The v2 history edge on a live quote, from the kept cells of its hours band; null when none clears the rule. */
export function historyV2Edge(m: VerdictMarket, gate: HistoryGate, now: number): Edge | null {
  const hb = hoursBandOf(hoursToClose(m, now));
  if (hb < 0 || m.price == null || m.bid == null || m.ask == null) return null;
  const subject = subjectOf(m.category, m.event);
  const p = pickSide({ venue: m.venue, price: m.price, bid: m.bid, ask: m.ask, feeRate: m.feeRate }, (price) => {
    const pb = bandOf(price);
    return pb < 0 ? null : lookup((s) => gate.cells[v2Key(m.venue, s, pb, hb)] ?? null, subject);
  });
  if (!p) return null;
  const n = restingContracts(m, p.side);
  if (n != null && n * p.buy < VERDICT_RULE.minRestingDollars) return null;
  const opp = p.side === "yes" ? 1 - m.bid : m.ask;
  const pct = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
  return {
    kind: "history",
    side: p.side,
    edge: p.edge,
    price: p.buy,
    fee: p.fee,
    cost: p.cost,
    oppositeCost: opp > 0 && opp < 1 ? opp + feePerShare(m.venue, opp, m.feeRate) : null,
    reason: `history ${hoursBandText(hb)} before the close: ${p.pooled ? "sides (all subjects)" : `${subject} sides`} priced like this won ${pct(p.cell.won)} (95%: from ${pct(p.cell.wonLo)}, ${p.cell.n.toLocaleString("en-US")} sides); ${p.side === "yes" ? "Yes" : "No"} costs ${centsWord(p.cost)} with the fee`,
  };
}

/** The forward record's words for the history edge, for the held-back reason. */
export type HistoryForward = { graded: number; mean: number | null; state?: string } | null | undefined;

/**
 * The register's display rule: a BUY resting only on "history at this price" is shown as NO BET, unless the v2
 * backtest passed the market's hours band, where the v2 edge (from the kept cells) takes the bets5 history edge's
 * place. Other edges stay; the call is worked out again from what is left (one side: BUY; both: NO BET). A veto or a
 * thin-book NO BET is left as it was. `recordOf` gives the record line of an edge kind that ends up making the call.
 */
export function gateHistory(v: Verdict, m: VerdictMarket, gate: HistoryGate | null | undefined, now: number, forward: HistoryForward, recordOf: (kind: Edge["kind"]) => string, /** bets8: the v2 BUYs' own forward record line (2026-12-20-bets8-history-v2-forward), when its job has run. */ v2Line: string | null = null): Verdict & { heldBack?: string } {
  const had = v.edges.some((e) => e.kind === "history");
  const decided = v.call !== "NO BET" || v.reason.startsWith("edges disagree");
  if (!had || !decided) return v;
  const hb = hoursBandOf(hoursToClose(m, now));
  const open = !!gate && gate.judged && !gate.void && gate.passed.includes(hb);
  const v2 = open && gate ? historyV2Edge(m, gate, now) : null;
  const edges = [...v.edges.filter((e) => e.kind !== "history"), ...(v2 ? [v2] : [])].sort((a, b) => b.edge - a.edge);
  const status = !gate || !gate.judged ? "its backtest by hours to close is not judged yet" : gate.void ? "its backtest by hours to close is void" : open ? `no side clears the rule at ${hoursBandText(hb)}` : hb < 0 ? "this close is outside the tested hours" : `its backtest did not pass at ${hoursBandText(hb)} before the close`;
  const fw = forward && forward.graded
    ? !openState(forward.state) && forward.mean != null
      ? `its BUYs made ${forward.mean >= 0 ? "+" : ""}${centsWord(forward.mean)} a share after fees on ${forward.graded.toLocaleString("en-US")}`
      : `${forward.graded.toLocaleString("en-US")} of its BUYs graded so far, judged ${JUDGE.on}`
    : null;
  const heldBack = `history at this price is not called a BUY: ${[fw, status].filter(Boolean).join("; ")}`;
  if (!edges.length) return { ...v, call: "NO BET", kind: null, edge: null, record: "", reason: heldBack, edges: [], heldBack };
  const sides = new Set(edges.map((e) => e.side));
  if (sides.size > 1) return { ...v, call: "NO BET", kind: null, edge: null, record: "", reason: `edges disagree: ${edges.map((e) => `${EDGE_NAMES[e.kind].toLowerCase()} says ${e.side === "yes" ? "Yes" : "No"}`).join(", ")}`, edges };
  const top = edges[0];
  const record = top.kind === "history" ? `backtest passed (${HISTORY_V2_ID}); ${v2Line ?? "no forward record yet"}` : recordOf(top.kind);
  return { ...v, call: top.side === "yes" ? "BUY YES" : "BUY NO", kind: top.kind, edge: top.edge, reason: top.reason, record, edges, ...(v2 ? {} : { heldBack }) };
}

// ------------------------------------------------------------------ the price a BUY really fills at (brief item 3)

/** The order sizes a BUY's fill is worked out for: bets6's $25 check and a larger order. Never a stake. */
export const FILL_DOLLARS = [25, 100] as const;
type Level = { price: number; size: number };
export type BookFill = { dollars: number; contracts: number; avg: number; avgCost: number; slip: number; edgeAfter: number | null; short: boolean };

/**
 * What `dollars` buys walking the order book the market opened with (the twelve best levels the question view already
 * reads; no extra request): Yes up the offers, No down the bids (one less each Yes bid). The taker fee is charged level
 * by level on that level's contracts (bets-strategy.ts legFee, Kalshi rounded up per fill). `slip`: the average price
 * less the best; `edgeAfter`: the BUY's edge after fees less what the fill adds to its cost. `short`: the levels read
 * ran out first (the figures are for what they hold).
 */
export function bookFill(book: { bids: readonly Level[]; asks: readonly Level[] } | null | undefined, side: "yes" | "no", venue: string, feeRate: number | null, dollars: number, edge: Pick<Edge, "edge" | "cost"> | null = null): BookFill | null {
  if (!book) return null;
  const levels: Level[] = side === "yes" ? [...book.asks].sort((a, b) => a.price - b.price) : [...book.bids].sort((a, b) => b.price - a.price).map((l) => ({ price: Math.round((1 - l.price) * 1e4) / 1e4, size: l.size }));
  const usable = levels.filter((l) => l.price > 0 && l.price < 1 && l.size > 0);
  if (!usable.length) return null;
  const whole = venue === "kalshi";
  let left = dollars, contracts = 0, paid = 0, fees = 0, filled = false;
  for (const l of usable) {
    let c = Math.min(l.size, left / l.price);
    if (whole) c = Math.floor(c + 1e-9);
    if (c > 0) {
      contracts += c;
      paid += c * l.price;
      fees += legFee(venue, l.price, feeRate, c) * c;
      left -= c * l.price;
    }
    // Done when the money is spent, or (whole contracts) what is left cannot buy one more at this level.
    if (left <= 1e-6 || c < l.size - 1e-9) {
      filled = true;
      break;
    }
  }
  if (!(contracts > 0)) return null;
  const avg = paid / contracts;
  const avgCost = (paid + fees) / contracts;
  const short = !filled;
  return { dollars, contracts, avg, avgCost, slip: avg - usable[0].price, edgeAfter: edge ? edge.edge - (avgCost - edge.cost) : null, short };
}

/** The fill line under a single-side BUY (history or fair value): its edge after fees at $25 and $100, from the book. */
export function fillSentence(fills: ReadonlyArray<BookFill | null>, side: "yes" | "no"): string | null {
  const ok = fills.filter((f): f is BookFill => !!f);
  if (!ok.length) return null;
  const c = (x: number) => centsWord(x);
  const parts = ok.map((f) => `$${f.dollars} fills ${f.short ? `only $${Math.round(f.contracts * f.avg)} in the levels read, ` : ""}at ${c(f.avg)} on average (${f.slip > 1e-6 ? `${c(f.slip)} above the best` : "the best price"})${f.edgeAfter != null ? `: edge after fees ${f.edgeAfter >= 0 ? "" : "-"}${c(Math.abs(f.edgeAfter))}${f.edgeAfter <= 0 ? ", gone" : ""}` : ""}`);
  return `Buying ${side === "yes" ? "Yes" : "No"} from the order book just read: ${parts.join("; ")}.`;
}

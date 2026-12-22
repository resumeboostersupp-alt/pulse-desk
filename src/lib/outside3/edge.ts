// outside3 (register 2026-12-22-outside3-edge-check): does taking the side a history-based outside view points to, at the
// stored quote and only where its gap is larger than the taker fee and the spread, make money after fees? Pure.
// Units are outside2's (classes.ts classUnits, walk-forward), the later half only, each carrying its own mark's stored
// Yes bid and ask. No order is placed or sized anywhere: these are paper trades on settled bets.
import { FAMILIES, LADDER_RULE, bhAdjust, clustered, upperTail, type Family } from "../outside1/ladder.ts";
import { CLASS_RULE, type ClassUnit } from "../outside2/classes.ts";
import { feePerShare } from "../bet-value.ts";

export const EDGE_ID = "2026-12-22-outside3-edge-check";
export const EDGE_RUNGS = ["coarse", "lean", "extreme", "pooled"] as const;
export type EdgeRung = (typeof EDGE_RUNGS)[number];
export const RUNG_WORDS: Record<EdgeRung, string> = { coarse: "the base rate (version 1)", lean: "the price corrected by its class's lean", extreme: "the base rate of nearly decided bets", pooled: "the pooled base rate" };

export type Quote = { venue: string; bid: number | null; ask: number | null };
export type EdgeUnit = Pick<ClassUnit, "family" | "question" | "day" | "market" | "y" | "base" | "adj" | "extreme" | "pooled"> & { ref?: unknown };

export const figureOf = (u: EdgeUnit, r: EdgeRung): number | null => (r === "coarse" ? (u.base?.coarse ?? null) : r === "lean" ? (u.adj?.coarse ?? null) : r === "extreme" ? u.extreme : u.pooled);

export type Trade = { side: "yes" | "no"; paid: number; ret: number; gap: number; question: string; day: string; family: Family };

const isQuote = (x: unknown): x is Quote => x != null && typeof x === "object" && typeof (x as Quote).venue === "string";

/** The registered trade rule on one unit and figure: a trade, "no quote", or null (the gap is not larger than the cost). */
export function tradeOf(u: EdgeUnit, f: number): Trade | "no quote" | null {
  const q = isQuote(u.ref) ? u.ref : null;
  if (!q || q.bid == null || q.ask == null || !(q.bid > 0 && q.ask > q.bid && q.ask < 1)) return "no quote";
  const feeYes = feePerShare(q.venue, q.ask, null);
  if (f > q.ask + feeYes) return { side: "yes", paid: q.ask + feeYes, ret: u.y - q.ask - feeYes, gap: f - u.market, question: u.question, day: u.day, family: u.family };
  const no = 1 - q.bid;
  const feeNo = feePerShare(q.venue, no, null);
  if (f < q.bid - feeNo) return { side: "no", paid: no + feeNo, ret: 1 - u.y - no - feeNo, gap: f - u.market, question: u.question, day: u.day, family: u.family };
  return null;
}

export type EdgeCell = {
  rung: EdgeRung;
  family: Family | "all";
  units: number;
  noQuote: number;
  trades: number;
  yes: number;
  no: number;
  questions: number;
  meanGap: number | null;
  meanReturn: number | null;
  perDollar: number | null;
  se: number | null;
  p: number | null;
  bh: number | null;
  halves: [number | null, number | null];
  verdict: "edge found" | "no edge" | "too few to tell";
};

const r6 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

function cell(units: readonly EdgeUnit[], rung: EdgeRung, family: Family | "all"): EdgeCell {
  let noQuote = 0;
  let n = 0;
  const trades: Trade[] = [];
  for (const u of units) {
    if (family !== "all" && u.family !== family) continue;
    const f = figureOf(u, rung);
    if (f == null) continue;
    n++;
    const t = tradeOf(u, f);
    if (t === "no quote") noQuote++;
    else if (t) trades.push(t);
  }
  const d = clustered(trades.map((t) => ({ v: t.ret, q: t.question })));
  const days = trades.map((t) => t.day).sort();
  const median = days.length ? days[Math.floor((days.length - 1) / 2)] : "";
  const mean = (xs: readonly Trade[]) => (xs.length ? xs.reduce((s, t) => s + t.ret, 0) / xs.length : null);
  const paid = trades.reduce((s, t) => s + t.paid, 0);
  return {
    rung,
    family,
    units: n,
    noQuote,
    trades: trades.length,
    yes: trades.filter((t) => t.side === "yes").length,
    no: trades.filter((t) => t.side === "no").length,
    questions: d.groups,
    meanGap: r6(trades.length ? trades.reduce((s, t) => s + Math.abs(t.gap), 0) / trades.length : null),
    meanReturn: r6(d.mean),
    perDollar: r6(paid > 0 ? trades.reduce((s, t) => s + t.ret, 0) / paid : null),
    se: r6(d.se),
    p: d.mean != null && d.se != null && d.se > 0 ? upperTail(d.mean / d.se) : null,
    bh: null,
    halves: [r6(mean(trades.filter((t) => t.day <= median))), r6(mean(trades.filter((t) => t.day > median)))],
    verdict: "too few to tell",
  };
}

/** The registered scoring, once: twelve cells, Benjamini-Hochberg with the rest of the register's p values (`others`). */
export function scoreEdge(units: readonly EdgeUnit[], others: readonly number[]): { laterUnits: number; cells: EdgeCell[]; m: number } {
  const later = units.filter((u) => u.day > CLASS_RULE.splitDay);
  const cells: EdgeCell[] = [...EDGE_RUNGS.map((r) => cell(later, r, "all")), ...FAMILIES.map((f) => cell(later, "coarse", f))];
  const adj = bhAdjust([...others, ...cells.map((c) => c.p ?? 1)]).slice(others.length);
  cells.forEach((c, i) => {
    c.bh = r6(adj[i]);
    const big = c.trades >= LADDER_RULE.minBets && c.questions >= LADDER_RULE.minCellQuestions;
    c.verdict = !big || c.meanReturn == null ? "too few to tell" : c.bh != null && c.bh <= LADDER_RULE.q && (c.halves[0] ?? -1) > 0 && (c.halves[1] ?? -1) > 0 ? "edge found" : "no edge";
  });
  return { laterUnits: later.length, cells, m: others.length + cells.length };
}

// algo15: which kinds of contract does the price get wrong, on our own stored rows? Register
// 2026-12-28-algo15-which-contracts-mispriced-history. Pure: no database, no network. research/algo15/study.mjs reads the
// rows in Actions and calls this; nothing on the site does.
import { feePerShare } from "../bet-value.ts";
import { clustered } from "../bet-verdict.ts";
import { subjectOf } from "../bets-board.ts";
import { studentCdf } from "../bp7/sequential.ts";

export const REGISTER_ID = "2026-12-28-algo15-which-contracts-mispriced-history";
export const BARS = { minSize: 100, contracts: 300, days: 30, findShare: 0.6, checkContracts: 100, checkDays: 10, alpha: 0.05 } as const;

const H = 3_600_000;
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type Mark = { day: string; markedAt: number | null; closesAt: number; category: string };
export type Tick = { at: number; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null };
export const FENCES = ["price bands", "wide quotes", "late drift", "trade tape"] as const;
export type Fence = (typeof FENCES)[number];

const FROM = { bands: "2026-12-09", wide: Date.parse("2026-12-02T00:00:00Z"), late: Date.parse("2026-12-08T00:00:00Z") };

/** The open forward tests a contract belongs to: any one of them keeps it out whole. */
export function fencesOf(marks: readonly Mark[], ticks: readonly Tick[], close: number, hasTape: boolean): Fence[] {
  const out: Fence[] = [];
  if (marks.some((m) => m.day >= FROM.bands && m.day <= utcDay(m.closesAt - 24 * H))) out.push("price bands");
  if (marks.some((m) => m.markedAt != null && m.markedAt >= FROM.wide && m.closesAt - m.markedAt >= 24 * H)) out.push("wide quotes");
  const late = (at: number | null, closes: number) => at != null && at >= FROM.late && closes - at >= 20 * H && closes - at <= 28 * H;
  if (marks.some((m) => late(m.markedAt, m.closesAt)) || ticks.some((t) => late(t.at, close))) out.push("late drift");
  if (hasTape) out.push("trade tape");
  return out;
}

export type Unit = { id: string; question: string; closeDay: string; family: string; hours: number; dearYes: boolean; dearPrice: number; size: number; bid: number; ask: number };

/** The contract's first stored quote with at least 100 contracts on offer on both sides, before its close. */
export function unitOf(id: string, question: string, category: string, close: number, ticks: readonly Tick[]): Unit | null {
  for (const t of [...ticks].sort((a, b) => a.at - b.at)) {
    const { bid, ask, bidSize, askSize } = t;
    if (t.at >= close || bid == null || ask == null || !(bid > 0 && ask < 1 && ask >= bid)) continue;
    if (bidSize == null || askSize == null || bidSize < BARS.minSize || askSize < BARS.minSize) continue;
    const mid = (bid + ask) / 2;
    const dearYes = mid >= 0.5;
    return { id, question, closeDay: utcDay(close), family: subjectOf(category), hours: (close - t.at) / H, dearYes, dearPrice: dearYes ? mid : 1 - mid, size: Math.min(bidSize, askSize), bid, ask };
  }
  return null;
}

export const CELLS: ReadonlyArray<{ name: string; has: (u: Unit) => boolean }> = [
  ...["Sports", "Economy", "Weather", "Crypto", "Politics"].map((f) => ({ name: `family ${f}`, has: (u: Unit) => u.family === f })),
  { name: "under 24 hours to the close", has: (u) => u.hours < 24 },
  { name: "24 to 72 hours", has: (u) => u.hours >= 24 && u.hours < 72 },
  { name: "72 hours or more", has: (u) => u.hours >= 72 },
  { name: "dearer side priced 50 to 75 cents", has: (u) => u.dearPrice < 0.75 },
  { name: "dearer side priced 75 to 98 cents", has: (u) => u.dearPrice >= 0.75 && u.dearPrice <= 0.98 },
  { name: "under 1,000 contracts on offer on the thinner side", has: (u) => u.size < 1000 },
  { name: "1,000 or more on the thinner side", has: (u) => u.size >= 1000 },
];

export type Count = { cell: string; contracts: number; questions: number; days: number; open: boolean };

/** Counts only: no outcome is asked for. A cell opens at 300 contracts on 30 close days. */
export function countCells(units: readonly Unit[]): Count[] {
  return CELLS.map((c) => {
    const rows = units.filter(c.has);
    const days = new Set(rows.map((u) => u.closeDay)).size;
    return { cell: c.name, contracts: rows.length, questions: new Set(rows.map((u) => u.question)).size, days, open: rows.length >= BARS.contracts && days >= BARS.days };
  });
}

export type Side = "dearer" | "cheaper";
/** Bought at the asking price, held to settlement, after the taker fee of a 100-contract order. */
export function resultOf(u: Unit, side: Side, yes: boolean): number {
  const buyYes = side === "dearer" ? u.dearYes : !u.dearYes;
  const paid = buyYes ? u.ask : 1 - u.bid;
  return (buyYes === yes ? 1 : 0) - paid - feePerShare("kalshi", paid, null);
}

const mean = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
export type CellRead = Count & { word: "TOO FEW TO TELL" | "NOT CARRIED" | "SURVIVES" | "DID NOT SURVIVE"; side: Side | null; find: number | null; check: number | null; t: number | null; p: number };

/** The one reading. `yesOf` is called only for contracts of a cell that opened. */
export function readCells(units: readonly Unit[], yesOf: (id: string) => boolean): CellRead[] {
  const reads = countCells(units).map((c, i): CellRead => {
    const none: CellRead = { ...c, word: "TOO FEW TO TELL", side: null, find: null, check: null, t: null, p: 1 };
    if (!c.open) return none;
    const rows = units.filter(CELLS[i].has);
    const days = [...new Set(rows.map((u) => u.closeDay))].sort();
    const early = new Set(days.slice(0, Math.floor(days.length * BARS.findShare)));
    const find = rows.filter((u) => early.has(u.closeDay));
    const check = rows.filter((u) => !early.has(u.closeDay));
    if (!find.length || check.length < BARS.checkContracts || days.length - early.size < BARS.checkDays) return none;
    const on = (rs: readonly Unit[], side: Side) => rs.map((u) => resultOf(u, side, yesOf(u.id)));
    const dear = mean(on(find, "dearer"));
    const cheap = mean(on(find, "cheaper"));
    const side: Side = dear >= cheap ? "dearer" : "cheaper";
    const found = Math.max(dear, cheap);
    if (found <= 0) return { ...none, word: "NOT CARRIED", side, find: found };
    const x = on(check, side);
    const byDay = clustered(check.map((u, j) => ({ cluster: u.closeDay, x: x[j] })));
    const byQuestion = clustered(check.map((u, j) => ({ cluster: `${u.closeDay}|${u.question}`, x: x[j] })));
    const se = Math.max(byDay.se ?? 0, byQuestion.se ?? 0);
    const t = se > 0 ? mean(x) / se : null;
    // The day clusters are the fewer, so their count gives the Student tail its degrees of freedom.
    const p = t == null ? 1 : 1 - studentCdf(t, byDay.clusters - 1);
    return { ...none, word: "DID NOT SURVIVE", side, find: found, check: mean(x), t, p };
  });
  const order = [...reads].sort((a, b) => a.p - b.p);
  for (let k = 0; k < order.length; k++) {
    if (order[k].word !== "DID NOT SURVIVE" || !((order[k].check ?? 0) > 0) || order[k].p > BARS.alpha / (CELLS.length - k)) break;
    order[k].word = "SURVIVES";
  }
  return reads;
}

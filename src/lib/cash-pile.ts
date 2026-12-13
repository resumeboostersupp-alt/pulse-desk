// Is a company's cash pile growing? (owner 2026-12-06: "please indicate if a company's cash pile is growing"). Pure:
// it reads the quarter rows the company-figures readers store (cheap-growth.server.ts for the Under $10 group,
// growth-any.server.ts for every other price; both keep `flows` on the stored figures), so the Explosive board, the
// Under $10 page and the stock page say the same thing from the same numbers.
//
// What is shown, and what each figure is:
// - cash pile: cash and cash equivalents plus short-term investments at the quarter's end (Nasdaq's quarterly balance
//   sheet, in thousands, turned into dollars by the reader);
// - against the quarter before, and against the same quarter a year earlier, as an arrow and a percent change. Nasdaq's
//   page carries four quarters, so the year-ago figure is only there once the reader has kept an older read of the
//   company (mergeFlows keeps up to eight quarters across reads); until then it is "–";
// - net cash: the cash pile less short-term and long-term debt, and whether it rose or fell on the quarter;
// - quarters of runway: only when operating cash flow is negative over the quarters on file (up to four), the cash pile
//   divided by the average quarterly burn.
// Missing figures stay missing ("–"); nothing is guessed. Display only: no list or registered test reads this.

export type FlowQuarter = { end: string; cash: number | null; shortTerm: number | null; ocf: number | null; debt?: number | null; grossProfit?: number | null };

export type PileStep = { end: string; value: number; pct: number | null };
export type CashPile = {
  /** The newest quarter on file at or before the day asked about. */
  end: string;
  /** Cash plus short-term investments, dollars. */
  now: number;
  prior: PileStep | null;
  yearAgo: PileStep | null;
  /** Cash pile less debt now and a quarter earlier; null when the source gave no debt figure. */
  net: { now: number; prior: number | null; change: number | null } | null;
  /** Average quarterly operating cash flow over the quarters on file (negative = burning). */
  avgOcf: number | null;
  /** How many quarters the average burn is taken over (up to four). */
  ocfQuarters?: number;
  burning: boolean | null;
  runwayQtrs: number | null;
};

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
/** Quarter ends this many days apart or fewer are the same quarter (52-53 week years, 28 vs 29 February). */
const SAME_DAYS = 10;
/** How many quarters mergeFlows keeps. */
export const KEEP_QUARTERS = 8;

const pileOf = (q: FlowQuarter): number | null => (finite(q.cash) ? q.cash + (finite(q.shortTerm) ? q.shortTerm : 0) : null);

/**
 * The stored quarters merged with a fresh read: the fresh read wins for any quarter it carries (a restated figure
 * replaces the old one); older quarters the fresh read no longer shows are kept, up to KEEP_QUARTERS, oldest first.
 */
export function mergeFlows(old: readonly FlowQuarter[] | null | undefined, fresh: readonly FlowQuarter[] | null | undefined): FlowQuarter[] {
  const out: FlowQuarter[] = [...(fresh ?? [])].filter((q) => q && typeof q.end === "string");
  for (const q of old ?? []) {
    if (!q || typeof q.end !== "string") continue;
    if (out.some((f) => Math.abs(daysBetween(f.end, q.end)) <= SAME_DAYS)) continue;
    out.push(q);
  }
  return out.sort((a, b) => (a.end < b.end ? -1 : 1)).slice(-KEEP_QUARTERS);
}

const pct = (now: number, then: number): number | null => (then > 0 ? now / then - 1 : null);

/** The cash pile at the newest quarter on or before `day`, with its trend. Null when there is no cash figure. */
export function cashPile(flows: readonly FlowQuarter[] | null | undefined, day: string): CashPile | null {
  const rows = [...(flows ?? [])].filter((q) => q && typeof q.end === "string" && q.end <= day).sort((a, b) => (a.end < b.end ? -1 : 1));
  const last = rows[rows.length - 1];
  const now = last ? pileOf(last) : null;
  if (!last || now == null) return null;
  const before = rows.slice(0, -1).reverse();
  const priorQ = before.find((q) => { const d = daysBetween(q.end, last.end); return d >= 60 && d <= 120; });
  const yearQ = before.find((q) => { const d = daysBetween(q.end, last.end); return d >= 365 - 35 && d <= 365 + 35; });
  const step = (q: FlowQuarter | undefined): PileStep | null => {
    const v = q ? pileOf(q) : null;
    return q && v != null ? { end: q.end, value: v, pct: pct(now, v) } : null;
  };
  const prior = step(priorQ);
  const netNow = finite(last.debt) ? now - last.debt : null;
  const priorPile = priorQ ? pileOf(priorQ) : null;
  const netPrior = priorQ && finite(priorQ.debt) && priorPile != null ? priorPile - priorQ.debt : null;
  // Runway on the average of up to four quarters' operating cash flow, so one lumpy quarter does not set it (the Under
  // $10 rule's runway, frozen in its register entry, uses the latest quarter alone; the page names which is which).
  const ocfs = rows.slice(-4).map((q) => q.ocf).filter(finite);
  const avgOcf = ocfs.length ? ocfs.reduce((a, b) => a + b, 0) / ocfs.length : null;
  const burning = avgOcf == null ? null : avgOcf < 0;
  return {
    end: last.end,
    now,
    prior,
    yearAgo: step(yearQ),
    net: netNow == null ? null : { now: netNow, prior: netPrior, change: netPrior == null ? null : netNow - netPrior },
    avgOcf,
    ocfQuarters: ocfs.length,
    burning,
    runwayQtrs: burning && avgOcf != null && avgOcf < 0 ? now / -avgOcf : null,
  };
}

/** Dollars, short: $1.2B, $207.6M, $950K. "–" when missing. */
export function shortMoney(x: number | null | undefined): string {
  if (!finite(x)) return "–";
  const a = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
}

/** An arrow and a signed percent: "▲ 12.3%", "▼ 4.0%", "– " when unknown. Moves under 0.5% read as flat ("▶ 0.2%"). */
export function arrowPct(p: number | null | undefined): string {
  if (!finite(p)) return "–";
  const v = p * 100;
  const arrow = Math.abs(v) < 0.5 ? "▶" : v > 0 ? "▲" : "▼";
  const text = Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1);
  // No sign on a change that rounds to zero ("▶ +0.0%" was showing on Under $10 cards, bug sweep 3).
  return `${arrow} ${Number(text) === 0 ? "" : v > 0 ? "+" : "−"}${text}%`;
}

/** Whether the pile grew on the quarter: "growing", "shrinking", "flat" or null. */
export function pileDirection(cp: CashPile | null): "growing" | "shrinking" | "flat" | null {
  const p = cp?.prior?.pct;
  if (!finite(p)) return null;
  return Math.abs(p) < 0.005 ? "flat" : p > 0 ? "growing" : "shrinking";
}

/** The plain lines every page shows for a cash pile. Every missing part is "–". */
export function cashPileLines(cp: CashPile | null): { pile: string; net: string; runway: string; source: string } {
  if (!cp) return { pile: "Cash pile –", net: "Net cash –", runway: "", source: "" };
  const pile = `Cash pile ${shortMoney(cp.now)} · ${arrowPct(cp.prior?.pct)} vs prior qtr · ${arrowPct(cp.yearAgo?.pct)} vs a year ago`;
  const netDir = cp.net?.change == null ? "" : cp.net.change > 0 ? " ▲ on the quarter" : cp.net.change < 0 ? " ▼ on the quarter" : " ▶ flat";
  const net = cp.net ? `Net cash ${shortMoney(cp.net.now)}${netDir}` : "Net cash –";
  // The basis is named: this runway is on the average burn, the growth card's on the latest quarter's alone, and one
  // card showed both ("about 7 quarters" and "about 7.5 quarters of runway", dataaudit M14).
  const over = cp.ocfQuarters && cp.ocfQuarters > 1 ? ` (average of the last ${cp.ocfQuarters} quarters)` : cp.ocfQuarters === 1 ? " (one quarter on file)" : "";
  const runway = cp.burning ? `burning ${shortMoney(-(cp.avgOcf ?? 0))}/qtr${over}, about ${cp.runwayQtrs == null ? "–" : cp.runwayQtrs > 40 ? "40+" : cp.runwayQtrs.toFixed(1)} quarters of runway at that average` : cp.burning === false ? "not burning cash" : "";
  return { pile, net, runway, source: `Nasdaq quarterly balance sheet, quarter to ${cp.end}` };
}

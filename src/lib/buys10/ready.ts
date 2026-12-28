// buys10: when the quality and value test (register 2026-12-27-buys2-quality-value-buy) may score, and what its figures can
// and cannot show. Pure. The registered trigger asks for both scores on half of the liquid companies in every year
// 2013 to 2025; a history still loading can reach that with the companies that happened to be read first, so
// 2026-12-28-buys10-quality-value-readiness-addendum also waits for the loading to finish. No rule, cell or bar changes.
import { breakEvenMultiple, gapBound, levelBound } from "../buys3/study.ts";
import { B2, studentUpper, type BlockStat } from "../learn/buys2.ts";

export const READY_ID = "2026-12-28-buys10-quality-value-readiness-addendum";
/** At most this share of the companies with filed figures may still wait for their history. */
export const MAX_WAITING = 0.01;

/** /api/jobs?filings=history-dry at the export. */
export type HistoryDry = { requestsLeft?: number; companiesHeld?: number; companiesWithNone?: number; bytes?: number; capBytes?: number } | null;
export function readyToScore(x: { source: string; exported: number; dry: HistoryDry; trigger: boolean }): { go: boolean; why: string[] } {
  const why: string[] = [];
  if (x.source !== "filing_history") why.push("the figures back to 2009 are not in the export");
  const left = Number(x.dry?.requestsLeft ?? NaN), held = Number(x.dry?.companiesHeld ?? NaN), none = Number(x.dry?.companiesWithNone ?? 0), all = left + held + none;
  if (!Number.isFinite(all) || !(held > 0)) why.push("the history reader's own count is missing");
  else {
    if (left / all > MAX_WAITING) why.push(`still loading: ${left.toLocaleString("en-US")} of ${all.toLocaleString("en-US")} companies wait for their history`);
    // read while rows were being added, or cut short: every held company must be in the file
    if (x.exported < (held + none) * (1 - MAX_WAITING)) why.push(`the export holds ${x.exported.toLocaleString("en-US")} of ${(held + none).toLocaleString("en-US")} kept companies`);
  }
  if (Number(x.dry?.bytes ?? 0) > Number(x.dry?.capBytes ?? Infinity)) why.push("the history table is past its size cap, so loading has stopped");
  if (!x.trigger) why.push("under half of the liquid companies have both scores in at least one year from 2013 to 2025");
  return { go: !why.length, why };
}

const inverse = (p: number, df: number): number => {
  let lo = 0, hi = 200;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (studentUpper(m, df) > p) lo = m; else hi = m; }
  return (lo + hi) / 2;
};
/** The register-wide bar one lone pass must clear with about 720 ideas counted (buys2's and buys3's stored family sizes). */
export const LONE_BAR = B2.alpha / 720;
/**
 * The smallest true gain a cell with this spread would find four times in five: once at the entry's own t of 2, and once at
 * the register-wide bar. The spread is the cell's own standard error; no gain is read.
 */
export function smallestGain(s: Pick<BlockStat, "blocks" | "mean" | "t">, lone: number = LONE_BAR): { se: number; atT2: number; atRegisterBar: number } | null {
  if (s.blocks < 3 || s.mean == null || !s.t) return null;
  const se = Math.abs(s.mean / s.t), df = s.blocks - 1, extra = inverse(0.2, df);
  return { se, atT2: se * (B2.tMin + extra), atRegisterBar: se * (Math.max(B2.tMin, inverse(lone, df)) + extra) };
}

/** buys3's failed-companies bound for one cell, with the all-filer rates it stored. */
export function boundOf(h: number, net: number | null, gap: number | null, spy: number | null, cost: number, g: { gone: number; goneOrNext250: number }) {
  if (net == null || gap == null || spy == null) return null;
  const at = (loss: number) => levelBound({ net, spy, cost, h, gone: g.gone, goneLater: g.goneOrNext250 }, loss).a, base = net - gap;
  return { gone: g.gone, vsSpyIfAllLost: at(1), vsSpyIfLost30: at(0.3), vsSpyIfBoughtUp25: at(-0.25), vsOthersWorst: gapBound(gap, 2 * g.gone, g.gone, base, spy, cost), vsOthersBest: gapBound(gap, 0, g.gone, base, spy, cost), gapGoneAtTimesOthersRate: breakEvenMultiple(gap, g.gone, base, spy, cost) };
}

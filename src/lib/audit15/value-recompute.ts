// audit15 (formulas, the bet panel numbers): the Kalshi and Polymarket cards' "our record at this price" figures and
// their break-even (what one share costs with its fee) recomputed two ways, on the header and rates routes' pattern
// (audit13/header-recompute.ts, audit14/rates-recompute.ts):
//   - by the site's own functions: recordCells (bet-value.ts) on the value board's record rows (RECORD_SQL), and
//     feePerShare (the shared legFee) on the stored quotes;
//   - by plain SQL written apart from them (value-recompute.server.ts): both sides of each settled bet with Kalshi's
//     published fee (round the order's fee up to the cent, 100 contracts) or Polymarket's rate x c x (1 - c), banded
//     as the cards band (2 to 98 cents), counted per exchange and band over every subject ("All").
// A cell or a quote the two work out differently is a formula fault, named with both values. The kept record the page
// reads (kv bet-value-record, rebuilt at most every six hours) is compared with the fresh one apart: a difference there
// is age, not a fault, reported as drift with its time. Pure; the store reads are in the server half.
import { recordCells, VALUE_BANDS, type GradedMark, type RecordCell } from "../bet-value.ts";

/** One "All" cell as the SQL half counts it: sides, sides won, questions, mean paid (cost + fee), mean result after the fee. */
export type SqlValueCell = { venue: string; band: number; n: number; won: number; q: number; paid: number; result: number };
export type ValueCellCheck = { key: string; page: SqlValueCell | null; recomputed: SqlValueCell | null };
/** One stored quote's break-even both ways: the site's (ask + feePerShare) and plain SQL's. */
export type QuoteCheck = { venue: string; id: string; side: "yes" | "no"; cost: number; page: number; recomputed: number };
export type ValueCheck = {
  rows: number;
  cells: number;
  mismatches: ValueCellCheck[];
  quotes: { checked: number; mismatches: QuoteCheck[] };
  drift: { keptAt: string | null; keptSettled: number | null; freshSettled: number; cellsMoved: number; largest: { key: string; kept: number; fresh: number } | null } | null;
};

/** Money figures agree when within this (a hundred-thousandth of a cent a share; float sums differ below it). */
export const MONEY_TOL = 1e-7;

const keyOf = (venue: string, band: number) => `${venue}|All|${band}`;

/** The site's "All" cells as the SQL half shapes them. */
export function pageCells(marks: readonly GradedMark[]): Map<string, SqlValueCell> {
  const out = new Map<string, SqlValueCell>();
  for (const c of recordCells([...marks])) {
    if (c.subject !== "All" || c.band < 0 || c.band >= VALUE_BANDS.length) continue;
    out.set(keyOf(c.venue, c.band), { venue: c.venue, band: c.band, n: c.n, won: Math.round(c.won * c.n), q: c.questions, paid: c.paid, result: c.result });
  }
  return out;
}

const sameCell = (a: SqlValueCell | null | undefined, b: SqlValueCell | null | undefined) =>
  (!a && !b) || (!!a && !!b && a.n === b.n && a.won === b.won && a.q === b.q && Math.abs(a.paid - b.paid) <= MONEY_TOL && Math.abs(a.result - b.result) <= MONEY_TOL);

/**
 * Compares the site's record cells built from `marks` with the SQL cells, the site's break-even on `quotes` with the
 * SQL's, and (when given) the kept record's "All" cells with the fresh ones for drift. Pure.
 */
export function compareValue(
  marks: readonly GradedMark[],
  sqlCells: readonly SqlValueCell[],
  quotes: readonly QuoteCheck[],
  kept: { at?: string | null; settled?: number | null; cells?: readonly RecordCell[] } | null,
): ValueCheck {
  const mine = pageCells(marks);
  const theirs = new Map(sqlCells.map((c) => [keyOf(c.venue, c.band), c]));
  const keys = [...new Set([...mine.keys(), ...theirs.keys()])].sort();
  const mismatches: ValueCellCheck[] = [];
  for (const key of keys) {
    const page = mine.get(key) ?? null;
    const recomputed = theirs.get(key) ?? null;
    if (!sameCell(page, recomputed)) mismatches.push({ key, page, recomputed });
  }
  let drift: ValueCheck["drift"] = null;
  if (kept && Array.isArray(kept.cells)) {
    let cellsMoved = 0;
    let largest: { key: string; kept: number; fresh: number } | null = null;
    for (const k of kept.cells) {
      if (k.subject !== "All") continue;
      const key = keyOf(k.venue, k.band);
      const f = mine.get(key);
      if (!f || !(k.n > 0) || !(f.n > 0)) continue;
      // Drift in the figure the card judges by: the result a share after the fee.
      const d = Math.abs(k.result - f.result);
      if (d > 0.005) cellsMoved++;
      if (!largest || d > Math.abs(largest.kept - largest.fresh)) largest = { key, kept: k.result, fresh: f.result };
    }
    drift = { keptAt: kept.at ?? null, keptSettled: kept.settled ?? null, freshSettled: marks.length, cellsMoved, largest };
  }
  const badQuotes = quotes.filter((q) => !(Math.abs(q.page - q.recomputed) <= MONEY_TOL));
  return { rows: marks.length, cells: keys.length, mismatches, quotes: { checked: quotes.length, mismatches: badQuotes.slice(0, 50) }, drift };
}

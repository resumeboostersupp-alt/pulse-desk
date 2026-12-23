// audit14 item 2 (formulas, section B, the outside-view rungs): the bet cards' base-rate rung (outside1 ladder rung
// c, "of the settled sides priced in this ten-cent band in this Kalshi series, the share that won") recomputed two
// ways from the same stored rows, on the header route's pattern (audit13/header-recompute.ts):
//   - by the site's own function: buildBaseRates (outside1/ladder.ts) on the value board's record rows (RECORD_SQL);
//   - by plain SQL written apart from it (rates-recompute.server.ts RATES_SQL): both sides of each settled bet, banded
//     floor(10 p) from 2 to 98 cents, counted per exchange and band and per Kalshi series and band.
// Any cell the two count differently is a formula mismatch, named with both values. The kept table the cards read
// (kv bet-base-rates:v1, rebuilt at most every six hours) is compared with the fresh recompute apart: a difference
// there is age, not a formula fault, and is reported as drift with the table's age. Pure; store reads in the server half.
import { buildBaseRates, type BaseRates, type LadderMark, type RateCell } from "../outside1/ladder.ts";

export type SqlCell = { key: string; n: number; won: number; q: number };
export type CellCheck = { key: string; page: RateCell | null; recomputed: RateCell | null; same: boolean };
export type RatesCheck = {
  rows: number;
  cells: number;
  mismatches: CellCheck[];
  /** The kept table against the fresh recompute: cells whose share won moved by more than a point, and the largest move. */
  drift: { keptAt: string | null; keptSettled: number | null; freshSettled: number; cellsMoved: number; largest: { key: string; kept: number; fresh: number } | null } | null;
};

/** The keys the SQL half counts: "venue|a|band" and Kalshi "kalshi|s|SERIES|band" (family cells need the category rules, so they are left to the TS half). */
export const COMPARED = (key: string) => /^[^|]+\|a\|\d$/.test(key) || /^kalshi\|s\|[^|]+\|\d$/.test(key);

const same = (a: RateCell | null | undefined, b: RateCell | null | undefined) => (!a && !b) || (!!a && !!b && a.n === b.n && a.won === b.won && a.q === b.q);

/** Compares the site's own table built from `marks` with the SQL cells; the kept table, when given, for drift. Pure. */
export function compareRates(marks: readonly LadderMark[], sqlCells: readonly SqlCell[], kept: BaseRates | null, at = new Date().toISOString()): RatesCheck {
  const t = buildBaseRates(marks, at);
  const mine = new Map(Object.entries(t.cells).filter(([k]) => COMPARED(k)));
  const theirs = new Map(sqlCells.map((c) => [c.key, { n: c.n, won: c.won, q: c.q } satisfies RateCell]));
  const keys = [...new Set([...mine.keys(), ...theirs.keys()])].sort();
  const mismatches: CellCheck[] = [];
  for (const key of keys) {
    const page = mine.get(key) ?? null;
    const recomputed = theirs.get(key) ?? null;
    if (!same(page, recomputed)) mismatches.push({ key, page, recomputed, same: false });
  }
  let drift: RatesCheck["drift"] = null;
  if (kept) {
    let cellsMoved = 0;
    let largest: { key: string; kept: number; fresh: number } | null = null;
    for (const [key, c] of Object.entries(t.cells)) {
      const k = kept.cells[key];
      if (!k || !(k.n > 0) || !(c.n > 0)) continue;
      const a = k.won / k.n;
      const b = c.won / c.n;
      if (Math.abs(a - b) > 0.01) cellsMoved++;
      if (!largest || Math.abs(a - b) > Math.abs(largest.kept - largest.fresh)) largest = { key, kept: a, fresh: b };
    }
    drift = { keptAt: kept.at ?? null, keptSettled: kept.settled ?? null, freshSettled: t.settled, cellsMoved, largest };
  }
  return { rows: marks.length, cells: keys.length, mismatches, drift };
}

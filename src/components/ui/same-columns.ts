// Which columns of a table say the same thing on every row (UI/UX round 2, 2026-12-07). Such a column is said once
// above the table and dropped from the rows (WideTable), so "Untested" is not repeated forty times. Pure, so it is
// tested without a browser (same-columns.test.ts).

export type SameColumn = { index: number; head: string; value: string };

const BLANK = /^(|–|—|-|n\/a)$/i;

/**
 * Columns (never the first, which names the row) where at least `minRows` rows all carry the same text. A column with
 * no figure in any row counts, with the value "none yet". A column that says a test failed is never folded: a failed
 * test stays on its row. Rows whose cell count differs from the header (a note spanning the table) are skipped.
 */
export function sameColumns(heads: readonly string[], rows: ReadonlyArray<readonly string[]>, minRows = 4): SameColumn[] {
  const full = rows.filter((cells) => cells.length === heads.length);
  if (full.length < minRows || heads.length < 3) return [];
  const out: SameColumn[] = [];
  for (let i = 1; i < heads.length; i++) {
    if (!heads[i]) continue;
    const first = full[0][i].replace(/\s+/g, " ").trim();
    if (!full.every((cells) => cells[i].replace(/\s+/g, " ").trim() === first)) continue;
    if (/fail/i.test(first) || first.length > 60) continue;
    out.push({ index: i, head: heads[i], value: BLANK.test(first) ? "none yet" : first });
  }
  // Never fold every figure away: at least one column besides the first stays on the rows.
  return out.length >= heads.length - 1 ? out.slice(0, heads.length - 2) : out;
}

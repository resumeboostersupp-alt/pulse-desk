// Which table columns have nothing to show (display round, 2026-12-08). A column that is a dash on every row says
// nothing and pushes the figures that do exist off a phone's screen, so tables hide it and say in a line why it is
// hidden. Pure, so it is tested in node (table-columns.test.ts).

/** A value that shows as a dash: missing, not a finite number, or an empty string. */
export const isBlank = (v: unknown): boolean => v == null || (typeof v === "number" && !Number.isFinite(v)) || (typeof v === "string" && v.trim() === "");

/** True when the table has rows and every row's value for this column is blank (an empty table hides nothing). */
export function allBlank<T>(rows: readonly T[] | null | undefined, pick: (row: T) => unknown): boolean {
  return !!rows && rows.length > 0 && rows.every((row) => isBlank(pick(row)));
}

/** tabs44: how many rows have a value for this column. */
export const filledCount = <T>(rows: readonly T[] | null | undefined, pick: (row: T) => unknown): number => (rows ?? []).filter((row) => !isBlank(pick(row))).length;

/**
 * tabs44: a column that has a value on only a few rows (under a tenth, and at least one): a whole column of dashes for
 * one figure (the scoreboard's hit rate: 1 of 225 tests, live check 51689189383). The table folds the few values into a
 * neighbouring cell and drops the column. A column blank on every row is allBlank's, so this is false for it.
 */
export function sparseColumn<T>(rows: readonly T[] | null | undefined, pick: (row: T) => unknown, share = 0.1): boolean {
  const n = rows?.length ?? 0;
  const filled = filledCount(rows, pick);
  return n > 0 && filled > 0 && filled < n * share;
}

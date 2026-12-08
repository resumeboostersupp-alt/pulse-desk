// Which table columns have nothing to show (display round, 2026-12-08). A column that is a dash on every row says
// nothing and pushes the figures that do exist off a phone's screen, so tables hide it and say in a line why it is
// hidden. Pure, so it is tested in node (table-columns.test.ts).

/** A value that shows as a dash: missing, not a finite number, or an empty string. */
export const isBlank = (v: unknown): boolean => v == null || (typeof v === "number" && !Number.isFinite(v)) || (typeof v === "string" && v.trim() === "");

/** True when the table has rows and every row's value for this column is blank (an empty table hides nothing). */
export function allBlank<T>(rows: readonly T[] | null | undefined, pick: (row: T) => unknown): boolean {
  return !!rows && rows.length > 0 && rows.every((row) => isBlank(pick(row)));
}

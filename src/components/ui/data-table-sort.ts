// Sorting for DataTable (UI/UX round 3). Pure, so it is tested without a browser (data-table-sort.test.ts).

export type SortDir = "asc" | "desc";
export type SortValue = number | string | null | undefined;

/**
 * Rows in the order of one column. Missing values (null, undefined, NaN, "") always sink to the bottom whichever way
 * the column is sorted, so a blank never heads a list. Ties keep their original order (the sort is stable).
 */
export function sortRows<R>(rows: readonly R[], value: (row: R) => SortValue, dir: SortDir): R[] {
  const missing = (v: SortValue) => v == null || v === "" || (typeof v === "number" && !Number.isFinite(v));
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      const ma = missing(a.v);
      const mb = missing(b.v);
      if (ma || mb) return ma === mb ? a.i - b.i : ma ? 1 : -1;
      const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), "en", { numeric: true, sensitivity: "base" });
      return c === 0 ? a.i - b.i : sign * c;
    })
    .map((x) => x.row);
}

/** The next sort after a header is pressed: a new column starts at its natural way (numbers high first), the same column flips. */
export function nextSort(current: { key: string; dir: SortDir } | null, key: string, numeric: boolean): { key: string; dir: SortDir } {
  if (current?.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: numeric ? "desc" : "asc" };
}

/** Tables longer than this draw only the rows in view (plus a margin), so a 1,400-row list scrolls smoothly. */
export const VIRTUAL_FROM = 300;

/**
 * Which rows to draw for a scrolled box: [first, last) with `overscan` rows either side, given a fixed row height.
 * Every row stays in the table's data (sort, CSV, keyboard): only the drawing is windowed.
 */
export function windowRange(scrollTop: number, viewport: number, rowHeight: number, count: number, overscan = 12): { start: number; end: number } {
  if (count <= 0 || !(rowHeight > 0)) return { start: 0, end: Math.max(0, count) };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const shown = Math.ceil(Math.max(0, viewport) / rowHeight) + 1;
  const start = Math.max(0, Math.min(count, first - overscan));
  const end = Math.max(start, Math.min(count, first + shown + overscan));
  return { start, end };
}

/** The row a key moves to: j / ArrowDown one down, k / ArrowUp one up, Home / End the ends; null for other keys. */
export function rowAfterKey(key: string, at: number, count: number): number | null {
  if (count <= 0) return null;
  const here = Math.min(Math.max(at, -1), count - 1);
  switch (key) {
    case "j":
    case "ArrowDown":
      return Math.min(count - 1, here + 1);
    case "k":
    case "ArrowUp":
      return Math.max(0, here - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** A cell with nothing in it: null, empty text or a lone dash. A column of only these is hidden. */
export function blankCell(v: unknown): boolean {
  if (v == null || v === false || v === "") return true;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "string") return /^\s*(|–|—|-|n\/a)\s*$/i.test(v);
  return false;
}

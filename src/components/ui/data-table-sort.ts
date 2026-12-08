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

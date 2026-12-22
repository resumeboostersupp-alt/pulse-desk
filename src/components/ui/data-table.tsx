import { useMemo, useState, type ReactNode } from "react";
import { nextSort, sortRows, type SortDir, type SortValue } from "@/components/ui/data-table-sort";
import { WideTable } from "@/components/ui/wide-table";

export type Column<R> = {
  key: string;
  header: ReactNode;
  /** The cell. Defaults to the sort value written as text. */
  cell?: (row: R) => ReactNode;
  /** The value to sort by; a column without one is not sortable. */
  sort?: (row: R) => SortValue;
  /** Right-aligned tabular figures (prices, percents, counts). */
  numeric?: boolean;
  /** The full text for a cell that may be cut short (shown on hover). */
  title?: (row: R) => string | undefined;
  /** A fixed width, e.g. "8rem"; text past it is cut with an ellipsis. */
  width?: string;
  /** Hide on a phone card (the column stays on a computer). */
  phoneHidden?: boolean;
};

/**
 * The one data table (UI/UX round 3): a sticky header (and a sticky first column on a computer), compact rows,
 * right-aligned tabular figures, sortable headers where a sort is given, hover rows, and cut-short cells that show
 * their full text on hover. On a phone it becomes cards (through WideTable). Columns with no value on any row are
 * hidden (owner: "hide empty columns").
 *   <DataTable rows={rows} rowKey={(r) => r.id} columns={[{ key: "sym", header: "Symbol", cell: (r) => r.sym, sort: (r) => r.sym }, …]} />
 */
export function DataTable<R>({
  rows,
  columns,
  rowKey,
  initialSort,
  onRowClick,
  caption,
  empty = "Nothing to show.",
  maxHeight,
  full = true,
  className = "",
}: {
  rows: readonly R[];
  columns: ReadonlyArray<Column<R>>;
  rowKey: (row: R) => string;
  initialSort?: { key: string; dir: SortDir };
  onRowClick?: (row: R) => void;
  /** Read out to screen readers as the table's name. */
  caption?: string;
  empty?: ReactNode;
  /** Scroll inside the card past this height, header pinned. */
  maxHeight?: string;
  /** Show every column on a computer (WideTable otherwise caps at six). */
  full?: boolean;
  className?: string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(initialSort ?? null);
  const shownCols = useMemo(
    () => columns.filter((c) => !c.sort || rows.length === 0 || rows.some((r) => { const v = c.sort!(r); return !(v == null || v === "" || (typeof v === "number" && !Number.isFinite(v))); })),
    [columns, rows],
  );
  const sorted = useMemo(() => {
    if (!sort) return [...rows];
    const col = shownCols.find((c) => c.key === sort.key);
    return col?.sort ? sortRows(rows, col.sort, sort.dir) : [...rows];
  }, [rows, shownCols, sort]);
  if (!rows.length) return <p className="px-4 py-6 text-sm text-muted">{empty}</p>;
  return (
    <WideTable full={full} keepSame className={className}>
      <div className="dt-scroll" style={maxHeight ? { maxHeight, overflow: "auto" } : undefined}>
        <table className="dt">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {shownCols.map((c) => {
                const on = sort?.key === c.key;
                const aria = on ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined;
                return (
                  <th key={c.key} scope="col" aria-sort={aria} className={c.numeric ? "text-right" : ""} style={c.width ? { width: c.width } : undefined}>
                    {c.sort ? (
                      <button type="button" className={`dt-sort ${on ? "text-fg" : ""}`} onClick={() => setSort((cur) => nextSort(cur, c.key, !!c.numeric))}>
                        {c.header}
                        <span aria-hidden="true" className={`dt-caret ${on ? "opacity-100" : "opacity-0"}`}>
                          {on && sort!.dir === "asc" ? "▲" : "▼"}
                        </span>
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, ri) => (
              <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} tabIndex={onRowClick ? (ri === 0 ? 0 : -1) : undefined} data-row-click={onRowClick ? "" : undefined} className={onRowClick ? "cursor-pointer" : ""}>
                {shownCols.map((c) => {
                  const v = c.cell ? c.cell(row) : c.sort ? String(c.sort(row) ?? "–") : null;
                  return (
                    <td key={c.key} title={c.title?.(row)} className={`${c.numeric ? "num text-right" : ""} ${c.width ? "truncate" : ""} ${c.phoneHidden ? "max-sm:!hidden" : ""}`} style={c.width ? { maxWidth: c.width } : undefined}>
                      {v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </WideTable>
  );
}

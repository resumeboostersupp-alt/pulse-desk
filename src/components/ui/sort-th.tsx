import type { ReactNode } from "react";
import { nextSort, type SortDir } from "@/components/ui/data-table-sort";

export type SortState = { key: string; dir: SortDir } | null;

/**
 * A table header that sorts its column when pressed (backlog, from the tabs1 review: hand-made tables had no sort).
 * The button carries aria-sort on its cell; numbers start high first, words A to Z, and a second press flips.
 */
export function SortTh({ k, sort, setSort, numeric = false, align, className = "", title, children }: { k: string; sort: SortState; setSort: (s: SortState) => void; numeric?: boolean; align?: "left" | "right"; className?: string; title?: string; children: ReactNode }) {
  const on = sort?.key === k;
  return (
    <th className={`py-1 pr-2 font-normal ${(align ?? (numeric ? "right" : "left")) === "right" ? "text-right" : ""} ${className}`} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"} title={title}>
      <button type="button" className={`inline-flex min-h-8 items-center gap-1 hover:text-fg ${on ? "text-fg" : ""}`} onClick={() => setSort(nextSort(sort, k, numeric))}>
        {children}
        <span aria-hidden="true" className="text-[10px]">{on ? (sort!.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );
}

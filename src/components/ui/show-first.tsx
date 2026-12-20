// tabs15: the first rows of a long list and one "Show all N" button (src/lib/show-first.ts).
import { useState, type ReactNode } from "react";
import { FIRST_ROWS, firstRows } from "@/lib/show-first";

export function useShowFirst<T>(rows: readonly T[], first: number = FIRST_ROWS, noun = "rows"): { shown: readonly T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const n = firstRows(rows.length, all, first);
  const shown = n >= rows.length ? rows : rows.slice(0, n);
  const more =
    rows.length > firstRows(rows.length, false, first) ? (
      <button type="button" className="mt-1 min-h-11 px-1 text-xs text-primary hover:underline sm:min-h-8" onClick={() => setAll((a) => !a)} data-show-first>
        {all ? "Show fewer" : `Show all ${rows.length.toLocaleString("en-US")} ${noun}`}
      </button>
    ) : null;
  return { shown, more };
}

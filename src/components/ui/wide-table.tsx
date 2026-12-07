import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Columns shown by default: six on a computer; on a phone card, a table of five columns or fewer shows them all, a
 * wider one the first four (name, answer, two key figures).
 */
export const KEEP_DESKTOP = 6;
export const KEEP_PHONE = 4;
const PHONE_ALL_UP_TO = 5;

/**
 * A wrapper for a wide table (owner 2026-12-07: "as easy to read as possible"). On a phone each row becomes a card:
 * the first cell as the card's title, then the next few cells each under its column name, so nothing scrolls
 * sideways. On a computer at most six columns show until "More columns" is pressed. The table inside keeps its own
 * markup and figures: this only labels its cells with their column names (data-label) and folds the extra columns.
 * Wrap only a plain table: one header row, no column spans in the header. A cell marked data-card="wide" takes the
 * card's full width (a name with a sentence under it).
 */
/** `full`: a computer shows every column (a table whose columns the reader asked for); a phone still shows cards. */
export function WideTable({ children, className = "", ariaLabel, full = false }: { children: ReactNode; className?: string; ariaLabel?: string; full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const name = () => {
      const table = box.querySelector("table");
      if (!table) return;
      const heads = [...table.querySelectorAll("thead tr:last-child > th")].map((th) => (th.textContent ?? "").replace(/[↑↓▲▼]/g, "").trim());
      setCols(heads.length);
      for (const tr of table.querySelectorAll("tbody > tr")) {
        [...tr.children].forEach((cell, i) => {
          if (heads[i] && cell.getAttribute("data-label") !== heads[i]) cell.setAttribute("data-label", heads[i]);
        });
      }
    };
    name();
    // Rows come and go (filters, paging, loading), so new rows are labelled as they arrive.
    const watch = new MutationObserver(name);
    watch.observe(box, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  const extraDesktop = full ? 0 : Math.max(0, cols - KEEP_DESKTOP);
  const extraPhone = cols > PHONE_ALL_UP_TO ? cols - KEEP_PHONE : 0;
  return (
    <div ref={ref} aria-label={ariaLabel} className={`wt-cards ${full ? "wt-full" : ""} ${all ? "" : "wt-capped"} ${extraPhone ? "wt-many" : ""} ${className}`}>
      {children}
      {extraPhone > 0 && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((on) => !on)}
          className={`mt-2 min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg ${extraDesktop > 0 ? "" : "sm:hidden"}`}
        >
          {all ? "Fewer columns" : `More columns (${cols} in all)`}
        </button>
      )}
    </div>
  );
}

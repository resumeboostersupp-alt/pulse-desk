import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { sameColumns, type SameColumn } from "@/components/ui/same-columns";
import { useReadingMode } from "@/components/plain/reading";
import { SIMPLE_MAX_COLUMNS } from "@/lib/plain/reading-mode";
import { labelLines } from "@/lib/tabs35/card-label";

/**
 * Columns shown by default: six on a computer; on a phone card, a table of five columns or fewer shows them all, a
 * wider one the first four (name, answer, two key figures).
 */
export const KEEP_DESKTOP = 6;
export const KEEP_PHONE = 4;
const PHONE_ALL_UP_TO = 5;

/**
 * ux2 C: the table is measured before the browser paints it. Measured after (useEffect), a table was first drawn with
 * every column and then lost its folded ones a frame later, so everything under it jumped (the live check put the
 * Track record pages' scorecard among the biggest layout shifts). The server has no layout, so it keeps useEffect.
 */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A wrapper for a wide table (owner 2026-12-07: "as easy to read as possible"). On a phone each row becomes a card:
 * the first cell as the card's title, then the next few cells each under its column name, so nothing scrolls
 * sideways. On a computer at most six columns show until "More columns" is pressed. The table inside keeps its own
 * markup and figures: this only labels its cells with their column names (data-label) and folds the extra columns.
 * Wrap only a plain table: one header row, no column spans in the header. A cell marked data-card="wide" takes the
 * card's full width (a name with a sentence under it).
 */
/** `full`: a computer shows every column (a table whose columns the reader asked for); a phone still shows cards. */
/** `keepSame`: keep a column on its rows even when every row says the same thing (a table that is read row by row). */
export function WideTable({ children, className = "", ariaLabel, full = false, keepSame = false }: { children: ReactNode; className?: string; ariaLabel?: string; full?: boolean; keepSame?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(0);
  const [all, setAll] = useState(false);
  // Columns that say one thing on every row (round 2, 2026-12-07): said once above the table, dropped from rows.
  const [same, setSame] = useState<SameColumn[]>([]);
  const [tall, setTall] = useState(false);
  useBeforePaint(() => {
    const box = ref.current;
    if (!box) return;
    const name = () => {
      const table = box.querySelector("table");
      if (!table) return;
      // A column's name is its header's words, without sort arrows or the ⓘ button's letter.
      const textOf = (el: Element) => {
        const copy = el.cloneNode(true) as Element;
        copy.querySelectorAll("[data-info-pop]").forEach((pop) => pop.remove());
        return (copy.textContent ?? "").replace(/[↑↓▲▼]/g, "").trim();
      };
      const heads = [...table.querySelectorAll("thead tr:last-child > th")].map(textOf);
      setCols(heads.length);
      const bodyRows = [...table.querySelectorAll("tbody > tr")];
      for (const tr of bodyRows) {
        [...tr.children].forEach((cell, i) => {
          if (heads[i] && cell.getAttribute("data-label") !== heads[i]) cell.setAttribute("data-label", heads[i]);
          // tabs35: a long column name takes the lines it needs above its figure on a phone card (styles.css), instead
          // of one line cut short ("Against the figure it h…", Track record's scorecard in the live check's key shot).
          const lines = heads[i] ? labelLines(heads[i]) : 1;
          if (lines > 1) cell.setAttribute("data-label-lines", String(lines));
          else cell.removeAttribute("data-label-lines");
        });
      }
      setTall(bodyRows.length > 25);
      // UI round 5: a table whose rows hold no link or button can still be entered from the keyboard (then j/k move,
      // see table-keys.ts): its first row takes one tab stop.
      const first = bodyRows[0];
      if (first && !first.hasAttribute("tabindex") && !table.querySelector("tbody a[href], tbody button, tbody input, tbody select")) first.setAttribute("tabindex", "0");
      const found = keepSame ? [] : sameColumns(heads, bodyRows.map((tr) => [...tr.children].map((cell) => cell.textContent ?? "")));
      const folded = new Set(found.map((c) => c.index));
      for (const tr of table.querySelectorAll("tr")) {
        // A row that spans the table keeps every cell; only rows laid out column by column lose the folded ones.
        const plain = tr.children.length === heads.length;
        [...tr.children].forEach((cell, i) => {
          const hide = plain && folded.has(i);
          if (hide && !cell.hasAttribute("data-wt-same")) cell.setAttribute("data-wt-same", "");
          else if (!hide && cell.hasAttribute("data-wt-same")) cell.removeAttribute("data-wt-same");
        });
      }
      setSame((was) => (JSON.stringify(was) === JSON.stringify(found) ? was : found));
    };
    name();
    // Rows come and go (filters, paging, loading), so new rows are labelled as they arrive.
    const watch = new MutationObserver(name);
    watch.observe(box, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [keepSame]);
  const shownCols = cols - same.length;
  // Plain reading (stage B): Simple keeps five columns, Detailed six as before (styles.css hides the sixth in Simple).
  const keepDesktop = useReadingMode() === "simple" ? SIMPLE_MAX_COLUMNS : KEEP_DESKTOP;
  const extraDesktop = full ? 0 : Math.max(0, shownCols - keepDesktop);
  const extraPhone = shownCols > PHONE_ALL_UP_TO ? shownCols - KEEP_PHONE : 0;
  return (
    <div ref={ref} aria-label={ariaLabel} className={`wt-cards ${full || extraDesktop === 0 ? "wt-full" : ""} ${all ? "" : "wt-capped"} ${extraPhone ? "wt-many" : ""} ${tall ? "wt-tall" : ""} ${className}`}>
      {same.length > 0 && (
        <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted" data-wt-note="">
          {same.map((c) => (
            <span key={c.index}>
              Every row · {c.head}: <span className="font-medium text-fg">{c.value}</span>
            </span>
          ))}
        </p>
      )}
      {children}
      {extraPhone > 0 && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((on) => !on)}
          className={`mt-2 min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg ${extraDesktop > 0 ? "" : "sm:hidden"}`}
        >
          {all ? "Fewer columns" : `More columns (${shownCols} in all)`}
        </button>
      )}
    </div>
  );
}

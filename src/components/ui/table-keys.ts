import { useEffect, type RefObject } from "react";
import { rowAfterKey } from "@/components/ui/data-table-sort";

/**
 * Keyboard rows for every table on the page (UI round 5, 2026-12-08), one listener on <main>, so the site's 260
 * hand-made tables get it without each being rewritten: with focus in a table row, j / ↓ moves to the next row,
 * k / ↑ the one before, Home / End the ends (when the row itself has focus), and Enter on a row opens it (the row's
 * first link or button: the market page, where the row has one). Typing in a box, a menu or a control that uses the
 * arrows itself is never taken over.
 */
const TYPING = "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='tablist'], [role='radiogroup'], [role='listbox'], [role='menu'], [role='slider'], .seg";

function rowsOf(tbody: Element): HTMLTableRowElement[] {
  return Array.from(tbody.children).filter((r): r is HTMLTableRowElement => r instanceof HTMLTableRowElement && !r.hasAttribute("data-spacer") && r.offsetParent !== null);
}

export function onTableKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target as HTMLElement | null;
  if (!target || target.closest(TYPING)) return;
  const row = target.closest("tbody > tr") as HTMLTableRowElement | null;
  if (!row || !row.parentElement) return;
  const onRow = target === row;
  if (event.key === "Enter") {
    if (!onRow) return; // a focused link or button inside the row opens by itself
    // uiux3: a row whose own click is its action (it folds open, or opens a card: aria-expanded or data-row-click) is
    // pressed itself; Enter used to press its first link instead (the ticker), so the row's own action had no key.
    const own = row.hasAttribute("aria-expanded") || row.hasAttribute("data-row-click");
    const go = own ? null : row.querySelector<HTMLElement>("a[href], button:not([disabled])");
    event.preventDefault();
    (go ?? row).click();
    return;
  }
  if ((event.key === "Home" || event.key === "End") && !onRow) return;
  const rows = rowsOf(row.parentElement);
  const next = rowAfterKey(event.key, rows.indexOf(row), rows.length);
  if (next == null) return;
  event.preventDefault();
  const to = rows[next];
  if (!to.hasAttribute("tabindex")) to.setAttribute("tabindex", "-1");
  to.focus({ preventScroll: true });
  to.scrollIntoView({ block: "nearest" });
}

export function useTableKeys(main: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    el.addEventListener("keydown", onTableKey);
    return () => el.removeEventListener("keydown", onTableKey);
  }, [main]);
}

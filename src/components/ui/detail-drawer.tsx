import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, ChevronUp, X } from "lucide-react";
import { stepRow } from "@/lib/row-step";

/**
 * Summary first, detail on demand (nav2, 2026-12-08; owner: "have to scroll too much"). A list whose every item was a
 * card a screen tall becomes one compact line per item; pressing a line opens that item's whole card in a panel on
 * the right (the whole screen on a phone). Esc closes it, the up and down arrows (or j / k) move to the next and
 * previous item without closing, and focus returns to the line it was opened from. Nothing is dropped: the panel
 * draws the same card the long view draws.
 *
 *   <RowList label="Events" rows={cards} rowKey={(c) => c.key} title={(c) => c.title}
 *            summary={(c) => <EventLine card={c} />} detail={(c) => <Card card={c} />} />
 */
export function DetailDrawer({ title, eyebrow, position, onClose, onStep, children }: { title: ReactNode; eyebrow?: ReactNode; /** "3 of 24" */ position?: string; onClose: () => void; /** Move to the next (+1) or previous (-1) item. */ onStep?: (by: 1 | -1) => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      back?.focus({ preventScroll: true });
    };
  }, []);
  // A new item starts at its top.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [position]);
  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const typing = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    } else if (onStep && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "ArrowDown" || e.key === "j")) {
      e.preventDefault();
      onStep(1);
    } else if (onStep && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "ArrowUp" || e.key === "k")) {
      e.preventDefault();
      onStep(-1);
    } else if (e.key === "Tab") {
      // Keep the keyboard inside the panel while it is open.
      const stops = [...(panel.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input, select, textarea, summary, [tabindex]:not([tabindex='-1'])") ?? [])].filter((el) => el.offsetParent !== null);
      if (!stops.length) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="drawer-veil" onClick={onClose} aria-hidden="true" />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Detail"} tabIndex={-1} className="drawer outline-none" onKeyDown={onKey}>
        <div className="flex items-start gap-2 border-b border-border px-3 py-2 sm:px-4">
          <div className="min-w-0 flex-1">
            {eyebrow && <p className="truncate text-xs text-muted">{eyebrow}</p>}
            <p className="text-sm font-semibold leading-snug">{title}</p>
          </div>
          {onStep && (
            <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Move between items">
              {position && <span className="hidden whitespace-nowrap px-1 font-mono text-xs text-muted sm:inline" aria-live="polite">{position}</span>}
              <button type="button" onClick={() => onStep(-1)} aria-label="Previous item (up arrow)" title="Previous (↑)" className="grid h-9 w-9 place-items-center rounded-md border border-border text-muted hover:border-border-strong hover:text-fg">
                <ChevronUp size={16} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => onStep(1)} aria-label="Next item (down arrow)" title="Next (↓)" className="grid h-9 w-9 place-items-center rounded-md border border-border text-muted hover:border-border-strong hover:text-fg">
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="Close (Esc)" title="Close (Esc)" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-border text-muted hover:border-border-strong hover:text-fg">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div ref={body} className="drawer-body">
          {children}
        </div>
      </div>
    </>,
    document.body,
  );
}

/**
 * Compact rows over a detail drawer. `summary` draws one line (keep it to the item's answer: name, pick, price, move,
 * chips); `detail` draws the whole card. `columns` lays the lines out in two columns on a wide screen.
 */
export function RowList<T>({
  rows,
  rowKey,
  title,
  eyebrow,
  summary,
  detail,
  label,
  columns = 1,
  className = "",
  head,
}: {
  rows: readonly T[];
  rowKey: (row: T) => string;
  title: (row: T) => string;
  eyebrow?: (row: T) => ReactNode;
  summary: (row: T) => ReactNode;
  detail: (row: T) => ReactNode;
  label: string;
  columns?: 1 | 2;
  className?: string;
  /** uiux7: a header row drawn inside the list's frame, above the first line (column names, sort buttons). */
  head?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const at = open == null ? -1 : rows.findIndex((r) => rowKey(r) === open);
  const row = at >= 0 ? rows[at] : null;
  const step = useCallback(
    (by: 1 | -1) => {
      const next = stepRow(at, rows.length, by);
      if (next != null) setOpen(rowKey(rows[next]));
    },
    [at, rows, rowKey],
  );
  // The open line stays in view behind the panel, so closing lands where the reader got to.
  useEffect(() => {
    if (open == null) return;
    list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(open)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <>
      {head ? <div className="row-list-head">{head}</div> : null}
      <ul ref={list} aria-label={label} className={`row-list ${head ? "row-list--headed" : ""} ${columns === 2 ? "xl:grid xl:grid-cols-2 xl:[&>li]:border-t xl:[&>li:nth-child(-n+2)]:border-t-0 xl:[&>li:nth-child(odd)]:border-r xl:[&>li]:border-border" : ""} ${className}`}>
        {rows.map((r) => {
          const key = rowKey(r);
          return (
            <li key={key} className="min-w-0">
              <button type="button" data-row={key} className="row-item" aria-haspopup="dialog" aria-expanded={open === key} onClick={() => setOpen(key)}>
                <span className="min-w-0 flex-1">{summary(r)}</span>
                <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-muted" />
              </button>
            </li>
          );
        })}
      </ul>
      {row && (
        <DetailDrawer title={title(row)} eyebrow={eyebrow?.(row)} position={`${at + 1} of ${rows.length}`} onClose={() => setOpen(null)} onStep={rows.length > 1 ? step : undefined}>
          {detail(row)}
        </DetailDrawer>
      )}
    </>
  );
}

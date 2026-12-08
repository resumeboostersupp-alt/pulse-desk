import { useEffect, useId, useRef, useState } from "react";
import { Pin, Search, X } from "lucide-react";
import { findHits, type FinderItem } from "@/components/ui/tab-finder-logic";

/**
 * The page finder (UI/UX round 2, 2026-12-07): Cmd/Ctrl-K or "/" from anywhere, type a few letters, Enter opens the
 * page. Up/Down move, Escape closes. Pinned and recent pages lead the list when nothing is typed.
 */
export function TabFinder({
  open,
  onClose,
  items,
  current,
  pinned,
  recent,
  onGo,
  onTogglePin,
  sections = {},
}: {
  open: boolean;
  onClose: () => void;
  items: readonly FinderItem[];
  current: string;
  pinned: readonly string[];
  recent: readonly string[];
  /** Open a page; with a section, also scroll to that heading inside it. */
  onGo: (id: string, section?: string) => void;
  onTogglePin: (id: string) => void;
  /** Headings inside each page, so a typed word finds a section as well as a page. */
  sections?: Readonly<Record<string, readonly string[]>>;
}) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const shown = findHits(items, query, pinned, recent.filter((id) => id !== current), sections);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setAt(0);
    const before = document.activeElement as HTMLElement | null;
    // Typing goes straight into the finder (round 3: a report had Ctrl-K open it with the caret elsewhere). Focus at
    // once, again on the next frame, and once more shortly after, in case anything else took focus while it opened.
    const grab = () => {
      if (input.current && document.activeElement !== input.current) input.current.focus({ preventScroll: true });
    };
    grab();
    const frame = requestAnimationFrame(grab);
    const late = window.setTimeout(grab, 60);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(late);
      before?.focus?.();
    };
  }, [open]);
  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, listId]);
  if (!open) return null;
  const pick = (hit: (typeof shown)[number] | undefined) => {
    if (!hit) return;
    onGo(hit.item.id, hit.section);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[10vh]" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <button type="button" aria-label="Close the page finder" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-bg/75 backdrop-blur-sm" />
      <div role="dialog" aria-modal="true" aria-label="Find a page" className="relative flex max-h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search size={16} aria-hidden="true" className="shrink-0 text-muted" />
          <input
            ref={input}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((i) => Math.min(shown.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(shown[at]);
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={shown.length ? `${listId}-${at}` : undefined}
            aria-label="Page or section name"
            placeholder="Find a page or section: bitcoin, developer, changelog…"
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
          />
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:text-fg">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <ul id={listId} role="listbox" aria-label="Pages" className="flex-1 overflow-y-auto p-1.5">
          {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No page or section matches “{query}”.</li>}
          {shown.map((hit, i) => {
            const item = hit.item;
            const pin = pinned.includes(item.id);
            const first = hit.section && !shown[i - 1]?.section;
            return (
              <li key={`${item.id}|${hit.section ?? ""}`} id={`${listId}-${i}`} role="option" aria-selected={i === at} className={`flex items-center gap-1 rounded-lg ${i === at ? "bg-primary/15" : ""} ${first ? "mt-1.5 border-t border-border pt-1.5" : ""}`}>
                <button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => pick(hit)} className="flex min-h-11 min-w-0 flex-1 flex-col items-start px-3 py-1.5 text-left">
                  {hit.section ? (
                    <>
                      <span className="w-full truncate text-sm font-medium">{hit.section}</span>
                      <span className="w-full truncate text-xs text-muted">Section on {item.label} · {item.group}</span>
                    </>
                  ) : (
                    <>
                      <span className="flex w-full items-baseline gap-2">
                        <span className={`truncate text-sm ${item.id === current ? "font-semibold text-primary" : "font-medium"}`}>{item.label}</span>
                        <span className="shrink-0 text-xs text-muted">{item.group}</span>
                        {item.id === current && <span className="shrink-0 text-xs text-primary">· you are here</span>}
                      </span>
                      <span className="w-full truncate text-xs text-muted">{item.hint}</span>
                    </>
                  )}
                </button>
                {!hit.section && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => onTogglePin(item.id)}
                    aria-pressed={pin}
                    aria-label={pin ? `Unpin ${item.label}` : `Pin ${item.label}`}
                    title={pin ? "Unpin" : "Pin to the top of the menu"}
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${pin ? "text-primary" : "text-muted/70 hover:text-fg"}`}
                  >
                    <Pin size={14} aria-hidden="true" className={pin ? "fill-current" : ""} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <p className="hidden border-t border-border px-3 py-2 text-xs text-muted sm:block">
          <kbd className="font-mono">↑</kbd> <kbd className="font-mono">↓</kbd> to move · <kbd className="font-mono">Enter</kbd> to open · <kbd className="font-mono">Esc</kbd> to close
        </p>
      </div>
    </div>
  );
}

import { useState, type ReactNode, type SyntheticEvent } from "react";

/**
 * Method and caveats live here: folded away, one tap from view, never deleted. The summary row is a full
 * 44-pixel touch target with a chevron that turns when open.
 *
 * `lazy` (u10explode2; tabs1 review item 5, "row drawers built on open"): the contents are built the first time the
 * fold opens and kept after, so a list with a fold per row does not build every row's drawer up front. Off by
 * default: a fold whose text the page search must find while closed stays eager.
 */
export function Fold({ summary, hint, children, id, open, onToggle, className = "", inset = false, lazy = false, hintLine = false }: { summary: ReactNode; hint?: ReactNode; children: ReactNode; id?: string; open?: boolean; onToggle?: (open: boolean) => void; className?: string; inset?: boolean; lazy?: boolean; /** ux2 C: the hint on its own one line (cut with an ellipsis), so a hint that changes after a read never changes the height. */ hintLine?: boolean }) {
  const [seen, setSeen] = useState(!!open);
  const built = !lazy || seen || !!open;
  const toggled = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const isOpen = event.currentTarget.open;
    if (isOpen && !seen) setSeen(true);
    onToggle?.(isOpen);
  };
  return (
    <details
      id={id}
      open={open}
      onToggle={onToggle || lazy ? toggled : undefined}
      className={`${inset ? "rounded-xl border border-border bg-bg" : ""} ${className}`}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-[min(1rem,5vw)] py-2 text-sm [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="fold-chev text-muted">›</span>
        <span className="min-w-0 flex-1">
          <span className="font-medium">{summary}</span>
          {hint && (hintLine ? <span className="block truncate text-muted">{hint}</span> : <span className="text-muted"> · {hint}</span>)}
        </span>
      </summary>
      <div className="border-t border-border px-[min(1rem,5vw)] py-3 text-sm">{built ? children : null}</div>
    </details>
  );
}

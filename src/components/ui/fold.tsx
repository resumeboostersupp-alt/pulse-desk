import type { ReactNode, SyntheticEvent } from "react";

/**
 * Method and caveats live here: folded away, one tap from view, never deleted. The summary row is a full
 * 44-pixel touch target with a chevron that turns when open.
 */
export function Fold({ summary, hint, children, id, open, onToggle, className = "", inset = false }: { summary: ReactNode; hint?: ReactNode; children: ReactNode; id?: string; open?: boolean; onToggle?: (open: boolean) => void; className?: string; inset?: boolean }) {
  return (
    <details
      id={id}
      open={open}
      onToggle={onToggle ? (event: SyntheticEvent<HTMLDetailsElement>) => onToggle(event.currentTarget.open) : undefined}
      className={`${inset ? "rounded-xl border border-border bg-bg" : ""} ${className}`}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="fold-chev text-muted">›</span>
        <span className="min-w-0 flex-1">
          <span className="font-medium">{summary}</span>
          {hint && <span className="text-muted"> · {hint}</span>}
        </span>
      </summary>
      <div className="border-t border-border px-4 py-3 text-sm">{children}</div>
    </details>
  );
}

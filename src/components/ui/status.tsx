import type { ReactNode } from "react";

/**
 * The one way to say a list is loading, empty or failed. Loading keeps a fixed height so the page does not jump, and
 * shows a grey bar where the first row will land. A failure can offer "Try again" (round 2, 2026-12-07). For a whole
 * section use Skeleton / EmptyState / ErrorState from states.tsx.
 */
export function Status({ kind, children, onRetry }: { kind: "loading" | "empty" | "error"; children: ReactNode; onRetry?: () => void }) {
  return (
    <div role={kind === "error" ? "alert" : kind === "loading" ? "status" : undefined} className={`flex min-h-14 flex-wrap items-center gap-2 px-4 py-4 text-sm sm:px-5 ${kind === "error" ? "text-down" : "text-muted"}`}>
      {kind === "loading" && <span className="h-2 w-2 shrink-0 rounded-full bg-muted motion-safe:animate-pulse" aria-hidden="true" />}
      {kind === "error" && <span aria-hidden="true">!</span>}
      <span className="min-w-0 flex-1">{children}</span>
      {kind === "error" && onRetry && (
        <button type="button" onClick={onRetry} className="min-h-11 rounded-lg border border-border px-3 text-sm font-medium text-fg hover:border-primary hover:text-primary">
          Try again
        </button>
      )}
    </div>
  );
}

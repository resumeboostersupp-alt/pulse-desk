import type { ReactNode } from "react";
import { readFailedText } from "@/lib/tabs34/read-failed";

/**
 * Loading, empty and failed, said the same way on every tab (UI/UX round 2, 2026-12-07).
 *
 * Skeleton: grey bars the size of the content that is coming, so nothing jumps when it lands. It pulses only for
 * readers who allow motion.
 */
export function Skeleton({ rows = 4, label = "Loading", className = "", variant = "rows" }: { rows?: number; label?: string; className?: string; variant?: "rows" | "cards" | "chart" }) {
  return (
    <div role="status" aria-live="polite" data-loading="" className={`min-w-0 ${className}`}>
      <span className="sr-only">{label}…</span>
      {variant === "chart" ? (
        <div aria-hidden="true" className="h-56 w-full rounded-xl bg-surface-2 motion-safe:animate-pulse" />
      ) : variant === "cards" ? (
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="h-32 rounded-xl border border-border bg-surface p-4">
              <div className="h-4 w-1/2 rounded bg-surface-2 motion-safe:animate-pulse" />
              <div className="mt-3 h-3 w-5/6 rounded bg-surface-2 motion-safe:animate-pulse" />
              <div className="mt-2 h-3 w-2/3 rounded bg-surface-2 motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <div aria-hidden="true" className="space-y-2 px-4 py-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-4 w-24 shrink-0 rounded bg-surface-2 motion-safe:animate-pulse" />
              <div className="h-4 flex-1 rounded bg-surface-2 motion-safe:animate-pulse" style={{ maxWidth: `${60 + ((i * 17) % 35)}%` }} />
              <div className="h-4 w-14 shrink-0 rounded bg-surface-2 motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Nothing to show, and why: "Nothing read yet" with the reason and, when known, when the next read is due.
 *   <EmptyState title="No games today" reason="The exchanges list none before 6 AM" next="next read at 14:30 UTC" />
 */
export function EmptyState({ title, reason, next, action, className = "" }: { title: ReactNode; reason?: ReactNode; next?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex min-h-24 flex-col items-start justify-center gap-1 rounded-xl border border-dashed border-border px-4 py-4 sm:px-5 ${className}`}>
      <p className="text-sm font-medium">{title}</p>
      {(reason || next) && (
        <p className="prose-width text-sm text-muted">
          {reason}
          {reason && next ? " — " : ""}
          {next}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * tabs34: the one line every list shows when its read failed, instead of an empty state that says nothing is built yet
 * ("Today's 10 is not built yet: The database did not answer."). The server's own words, often a raw error, go in the
 * hover title, not the text. Words: readFailedText (src/lib/tabs34/read-failed.ts).
 */
export function ReadFailed({ what, detail, className = "" }: { what: string; detail?: string | null; className?: string }) {
  return (
    <p role="status" data-read-failed="" title={detail ?? undefined} className={`text-sm text-muted ${className}`}>
      <span aria-hidden="true" className="mr-1 text-down">!</span>
      {readFailedText(what)}
    </p>
  );
}

/** A feed failed: what failed, in plain words, and a Try again button when the page can re-read it. */
export function ErrorState({ title = "This could not be read", detail, onRetry, className = "" }: { title?: ReactNode; detail?: ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={`flex min-h-24 flex-wrap items-center justify-between gap-3 rounded-xl border border-down/40 bg-down/5 px-4 py-4 sm:px-5 ${className}`}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium text-down">
          <span aria-hidden="true">! </span>
          {title}
        </p>
        {detail && <p className="prose-width mt-1 text-sm text-muted">{detail}</p>}
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="min-h-11 shrink-0 rounded-lg border border-border bg-surface px-4 text-sm font-medium text-fg hover:border-primary hover:text-primary">
          Try again
        </button>
      )}
    </div>
  );
}

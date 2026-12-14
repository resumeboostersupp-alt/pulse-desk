import { useState, type ReactNode } from "react";

/**
 * A native details/summary whose contents are built the first time it opens and kept after (nextlevel bet 6,
 * performance budget: a list with a drawer per row does not build every row's drawer up front). `summary` is the
 * <summary> element itself, so each list keeps its own row layout. Fold (ui/fold.tsx) does the same for the method
 * folds with its own summary row.
 */
export function LazyDetails({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  const [seen, setSeen] = useState(false);
  return (
    <details className={className} onToggle={(e) => e.currentTarget.open && !seen && setSeen(true)}>
      {summary}
      {seen ? children : null}
    </details>
  );
}

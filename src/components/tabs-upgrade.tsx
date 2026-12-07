import { useEffect, useState } from "react";
import { failedFeedLine, readSavedView, type FeedFailures, type SortDir } from "@/lib/tabs-upgrade";

// Shared pieces of the tabs upgrade (2026-12-07): the "this did not load" note, saved list views and sort chips.

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** A note above a page whose feed failed, with a button that reads it again. Nothing when every feed answered. */
export function FeedFailedNote({ failures, feeds, onRetry }: { failures: FeedFailures; feeds: ReadonlyArray<readonly [string, string]>; onRetry: (key: string) => void }) {
  const lines = feeds.map(([key, label]) => [key, failedFeedLine(label, failures[key], clock)] as const).filter(([, line]) => line);
  if (!lines.length) return null;
  return (
    <div role="status" className="mb-4 space-y-2">
      {lines.map(([key, line]) => (
        <p key={key} className="flex flex-wrap items-center gap-2 rounded-xl border border-down/40 bg-down/5 px-4 py-2 text-sm">
          <span className="min-w-0 flex-1">{line}</span>
          <button type="button" onClick={() => onRetry(key)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-2">
            Try again
          </button>
        </p>
      ))}
    </div>
  );
}

/** A list's sort (and optional filter) kept in this browser under `name`, so the page opens the way it was left. */
export function useSavedView<K extends string>(name: string, keys: readonly K[], fallback: { key: K; dir: SortDir; query?: string }) {
  const storeKey = `pulse-desk-view:${name}`;
  const [view, setView] = useState(() => readSavedView<K>(null, keys, fallback));
  useEffect(() => {
    try {
      setView(readSavedView<K>(window.localStorage.getItem(storeKey), keys, fallback));
    } catch {
      /* a private window: the default view */
    }
    // Read once per list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey]);
  const save = (next: { key: K; dir: SortDir; query: string }) => {
    setView(next);
    try {
      window.localStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      /* not kept; the view still applies until the page closes */
    }
  };
  /** Picks a sort key; picking the one in use flips its direction. */
  const sortOn = (key: K, firstDir: SortDir = "desc") => save({ ...view, key, dir: view.key === key ? (view.dir === "asc" ? "desc" : "asc") : firstDir });
  const setQuery = (query: string) => save({ ...view, query });
  return { view, sortOn, setQuery };
}

/** A row of sort buttons; the one in use shows its direction. */
export function SortChips<K extends string>({ options, view, onSort, label = "Sort" }: { options: ReadonlyArray<{ key: K; label: string; first?: SortDir }>; view: { key: K; dir: SortDir }; onSort: (key: K, first?: SortDir) => void; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label={label}>
      <span className="text-muted">{label}:</span>
      {options.map((o) => {
        const on = view.key === o.key;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={() => onSort(o.key, o.first)}
            className={`min-h-8 rounded-full border px-2.5 ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:text-fg"}`}
          >
            {o.label}
            {on ? (view.dir === "asc" ? " ↑" : " ↓") : ""}
          </button>
        );
      })}
    </div>
  );
}

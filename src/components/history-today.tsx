// "History says" on Today: shown only on days a passed market-history reading is true (src/lib/history-today.ts).
import { useMemo } from "react";
import { HISTORY_FORWARD_ID, historyToday } from "@/lib/history-today";
import { TestLink } from "@/components/ui/site-link";

export function HistoryTodayLines({ spyBars }: { spyBars: ReadonlyArray<{ t: number; c: number }> | null }) {
  const view = useMemo(() => historyToday(Date.now(), spyBars), [spyBars]);
  if (!view.lines.length) return null;
  return (
    <section className="mb-3 rounded-xl border border-border bg-surface px-4 py-3" data-history-today aria-label="What market history says about today">
      <p className="t-label text-muted">History says · context, not a call</p>
      <ul className="mt-1 space-y-2">
        {view.lines.map((l) => (
          <li key={l.id} className="text-sm">
            <p className="font-medium">{l.title}</p>
            <p className="mt-0.5">{l.text}</p>
            <p className="mt-0.5 text-xs text-muted">{l.caveat} <TestLink id={l.registerId}>The test</TestLink> · <TestLink id={HISTORY_FORWARD_ID}>the forward record</TestLink></p>
          </li>
        ))}
      </ul>
      {!view.priceRead && <p className="mt-2 text-xs text-muted">The two price readings (worst week, best month in ten years) need over five years of SPY closes, which this page does not hold, so they are not worked out here.</p>}
    </section>
  );
}

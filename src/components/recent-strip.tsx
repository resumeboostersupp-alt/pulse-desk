// tabs8 (2026-12-19): "Recently viewed and starred" on Today and every list of markets: each market you opened or
// starred, one tap away, with its move today and the stored BUY / NOT A BUY. Browser-only lists, no read of its own
// beyond the shared stored readings (signals-today.tsx, read once per page load). Rules in src/lib/recent-strip.ts.
import type { ReactNode } from "react";
import { SignalCellView, useSignalCells } from "@/components/signals-today";
import { stripItems, type StripMarket } from "@/lib/recent-strip";

export function RecentStrip({ recent, starred, change, onOpen }: { recent: readonly StripMarket[]; starred: readonly StripMarket[]; change: (id: string) => ReactNode; onOpen: (m: StripMarket) => void }) {
  const cells = useSignalCells().cells;
  const items = stripItems(recent, starred);
  if (!items.length) return null;
  return (
    <nav aria-label="Recently viewed and starred" className="card mb-4 px-3 py-2" data-recent-strip>
      <p className="t-label text-muted">Recently viewed and starred</p>
      <ul className="mt-1 flex gap-2 overflow-x-auto pb-1">
        {items.map((m) => (
          <li key={m.id} className="shrink-0">
            <button type="button" onClick={() => onOpen(m)} title={`${m.name}${m.starred ? " · starred" : ""}${m.recent ? " · viewed recently" : ""}`} className="flex min-h-11 items-center gap-2 rounded-md border border-border px-2.5 py-1 text-left text-sm hover:bg-surface-2">
              <span className="font-medium">
                {m.starred ? <span aria-label="starred" className="mr-0.5 text-warn">★</span> : null}
                {m.symbol}
              </span>
              <span className="text-xs">{change(m.id)}</span>
              <SignalCellView cell={cells.get(m.symbol) ?? cells.get(m.id)} />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

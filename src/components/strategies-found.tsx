// strat1: "What people try here, and what we found" on coin, commodity, currency, Treasury yield, Treasury future and bond fund pages. Words from src/lib/strat1/words.ts.
import { useState } from "react";
import { InterestGap } from "@/components/interest-gap";
import { foundBlock, foundPageOf } from "@/lib/strat1/words";
import type { MarketKind } from "@/lib/signals/asset-signal";

export function StrategiesFound({ kind, id, feed }: { kind: MarketKind; id: string; feed?: string }) {
  const [open, setOpen] = useState(false);
  const page = foundPageOf(kind, id);
  if (!page) return null;
  const b = foundBlock(page);
  return (
    <details className="mt-3 rounded-xl border border-border bg-surface" data-strategies-found={page} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="fold-chev text-muted">›</span>
        <span className="min-w-0 flex-1">
          <span className="font-medium">{b.title}</span>
          <span className="block text-muted">{b.summary}</span>
        </span>
      </summary>
      {b.more ? <p className="border-t border-border px-4 py-3 text-sm" data-yield-rise="">{b.more}</p> : null}
      {page === "currencies" && open ? <InterestGap key={id} id={id} feed={feed} /> : null}
      <ul className="space-y-2 border-t border-border px-4 py-3 text-sm">
        {b.rows.map((r) => (
          <li key={r.name}>
            <span className="block">{r.name}</span>
            <span className="block text-muted">{r.said}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

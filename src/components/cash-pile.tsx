// The cash-pile line and the "newer quarter reported" label, shared by the Explosive board, the Under $10 notes and
// any other card that shows a company's financial health. Pure display of cash-pile.ts / financials-fresh.ts.
import { cashPileLines, pileDirection, type CashPile } from "@/lib/cash-pile";
import { staleNote } from "@/lib/financials-fresh";

/** Amber when a newer quarter has been reported than the figures shown. Renders nothing otherwise. */
export function NewerQuarterLabel({ date, className = "" }: { date: string | null | undefined; className?: string }) {
  if (!date) return null;
  return (
    <span className={`block text-[11px] font-medium text-primary ${className}`} title="The company has reported a later quarter than the one these figures are for. The figures reader asks the source again once a day until the new quarter appears.">
      {staleNote(date)}
    </span>
  );
}

/** Cash pile now vs the prior quarter and a year ago, net cash trend, runway when burning, and the source line. */
export function CashPileLine({ pile, compact = false, className = "" }: { pile: CashPile | null | undefined; compact?: boolean; className?: string }) {
  const l = cashPileLines(pile ?? null);
  const dir = pileDirection(pile ?? null);
  const tone = dir === "growing" ? "text-up" : dir === "shrinking" ? "text-down" : "";
  return (
    <span className={`block text-xs tabular-nums ${className}`} title="Cash and cash equivalents plus short-term investments at the quarter's end, against the quarter before and the same quarter a year earlier. Net cash is that less short-term and long-term debt. A year-ago figure needs an older read of the company kept on file, so it can be '–' at first.">
      <span className={tone}>{l.pile}</span>
      {!compact && (
        <>
          <span className="block text-muted">
            {l.net}
            {l.runway ? ` · ${l.runway}` : ""}
          </span>
          {l.source && <span className="block text-[10px] text-muted">{l.source}</span>}
        </>
      )}
    </span>
  );
}

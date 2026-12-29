// tabs12: the first line of a list tab (Crypto, Commodities, Small deals): which of its markets read BUY today under
// the shared reading, how many read NOT A BUY or are not read, from which close, and the rule's record. The same cell
// as the Screener, the market pages and every list (useSignalCells), so a market never reads two ways.
import { useMemo } from "react";
import { useSignalCells } from "@/components/signals-today";
import { marketHref } from "@/lib/market-address";
import { buyRecordWords, buySentence, buySummary, type BuyItem } from "@/lib/tab-buy-line";
import { verdictWord, type Board } from "@/lib/rating-words";

export function TabBuyLine({ items, what, onOpen, className = "", board = "stocks-indicator", stocks = false, hold = "min-h-[4.5rem]" }: { /** buys6: the listed markets are stocks, so the line carries the stricter rule's note. */ stocks?: boolean; /** tabs25: the card's smallest height, so its buttons landing do not move the page. */ hold?: string; items: readonly BuyItem[]; what: string; onOpen?: (symbol: string) => void; className?: string; board?: Board }) {
  // Listed stocks outside the stored view are asked once (the Screener's reading); coins and futures are in the view.
  const asked = useMemo(() => items.map((i) => (typeof i === "string" ? i : i.keys[0])), [items]);
  const { cells, day, note, strictNote } = useSignalCells(asked);
  const s = useMemo(() => buySummary(items, cells), [items, cells]);
  const keyOf = useMemo(() => new Map(items.map((i): [string, string] => (typeof i === "string" ? [i, i] : [i.show, i.keys[0]]))), [items]);
  const ready = cells.size > 0 || !!note;
  // The same two lines while the readings are read, so nothing under it moves when they land.
  return (
    <div className={`mb-4 ${hold} rounded-xl border border-border bg-bg px-4 py-2 ${className}`} data-buy-line="">
      {!ready ? (
        <p className="text-sm text-muted">Reading today&apos;s {verdictWord(board, true)} and NOT A BUY…</p>
      ) : !cells.size ? (
        <p className="text-sm text-muted">{note}</p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          <span className="font-semibold">Today:</span>
          <span>{buySentence(s, what, 0, board)}</span>
          {s.buys.slice(0, 5).map((sym) => (
            <a
              key={sym}
              href={marketHref(keyOf.get(sym) ?? sym)}
              onClick={(e) => {
                if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                onOpen(sym);
              }}
              className="inline-flex min-h-11 items-center rounded-full border border-up/50 px-2.5 font-mono text-xs text-up hover:bg-surface-2 sm:min-h-7"
              title={`Open ${sym}: its reading, its rule and its record`}
            >
              {sym}
            </a>
          ))}
          {s.buys.length > 5 ? <span className="text-xs text-muted">and {s.buys.length - 5} more (sort the Signal column)</span> : null}
        </p>
      )}
      <p className="mt-1 text-xs text-muted">{ready && (s.day ?? day) ? `From the ${s.day ?? day} close. ` : ""}{stocks ? `${strictNote ?? ""} A reading, not an order.` : buyRecordWords(board)}</p>
    </div>
  );
}

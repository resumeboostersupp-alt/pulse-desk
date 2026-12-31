// sent3: on the Sentiment tab, the subjects most people outside had a view on in the last seven days (src/lib/views). The
// row is worked out twice a day; nothing is computed on a page view. No score, no advice.
import { ReadAt } from "@/components/ui/read-at";
import type { ViewsBoard, ViewsRow } from "@/lib/views/views.functions";
import { NOT_SHOWN_TO_PREDICT } from "@/lib/views/part";

const KINDS: Record<string, readonly ViewsRow["kind"][]> = { stocks: ["stock"], under10: ["stock"], crypto: ["coin"], futures: ["commodity", "index", "rates"], fx: ["currency"] };
const OPEN_AS: Record<ViewsRow["kind"], string> = { stock: "equity", coin: "crypto", commodity: "futures", index: "futures", rates: "futures", currency: "fx" };

export function MostViews({ board, list, onOpen, known }: { board: Pick<ViewsBoard, "at" | "rows"> | null; list: string; onOpen?: (symbol: string, kind: string, name: string) => void; /** Symbols of this tab's own list, where it is narrower than its kind. */ known?: ReadonlySet<string> }) {
  const rows = (board?.rows ?? []).filter((r) => (KINDS[list] ?? []).includes(r.kind) && (!known || known.has(r.symbol))).slice(0, 8);
  if (!board || !rows.length) return null;
  return (
    <div className="mt-3 rounded-lg border border-border px-3 py-2" data-most-views>
      <h4 className="text-sm font-medium">Most talked about by outsiders in the last 7 days</h4>
      <ul className="mt-1 divide-y divide-border text-sm">
        {rows.map((r) => {
          const symbol = r.kind === "coin" ? `${r.symbol}-USD` : r.symbol;
          return (
            <li key={`${r.kind}:${r.symbol}`} className="py-1.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                {onOpen ? <button type="button" className="min-h-8 font-medium underline-offset-2 hover:underline" onClick={() => onOpen(symbol, OPEN_AS[r.kind], r.name)}>{r.name}</button> : <span className="font-medium">{r.name}</span>}
                <span className="text-xs text-muted">{r.total} views: <span className="text-up">{r.up} good</span>, <span className="text-down">{r.down} bad</span></span>
              </span>
              <a href={r.newest.url} target="_blank" rel="noreferrer noopener" className="block text-xs text-muted underline-offset-2 hover:underline">{r.newest.title} ({r.newest.outlet})</a>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs text-muted">Counted from headlines, the same view once, <ReadAt at={board.at} />. {NOT_SHOWN_TO_PREDICT}</p>
    </div>
  );
}

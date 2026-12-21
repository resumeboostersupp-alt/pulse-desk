import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFuturesExtraView, type FuturesExtra as Extra } from "@/lib/tab-extras.functions";
import { FUTURES_GROUP_ORDER, levelText, pctText, ptsText, withBoardBasis } from "@/lib/tab-extras";
import { ExtraTable, SourcesLine, useBoardItems } from "@/components/market-extra";
import { MorePages, usePagedExtra } from "@/components/extra-pages";
import { ReadAt } from "@/components/ui/read-at";

// Colour follows the figure as written (two places of a percent): a +0.001% move is "0.00%" and uncoloured (math audit 3).
const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || Math.round(Math.abs(x) * 10000) === 0 ? "" : x > 0 ? "text-up" : "text-down");

/** Under the futures price list: Treasury yields and the VIX, then each future's changes and 52-week place, by kind (positioning: FuturesMacro). */
export function FuturesExtra({ board, onOpen }: { board: Quote[] | null | undefined; onOpen?: (id: string) => void }) {
  const ask = useServerFn(loadFuturesExtraView);
  const { items, key } = useBoardItems(board, "futures");
  // Every future on the list reaches the table, a page of 60 at a time in group order (src/lib/extra-pages.ts); it used to stop at 80.
  const paged = usePagedExtra<Extra>(items, key, "futures", 5 * 60_000, (page) => ask({ data: { items: page } }));
  const data = paged.data;
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Futures in context</h2>
      {/* tabs23: the table below is many screens long; while it is read the line holds a screen (futures/context 0.39). */}
      {!key && <p className="mt-2 min-h-[100dvh] text-sm text-muted" data-futures-extra-loading="">Waiting for the futures price list.</p>}
      {key && data === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted" data-futures-extra-loading="">Reading a year of closes, Treasury yields and the VIX…</p>}
      {key && data === null && <p className="mt-2 text-sm text-muted">These figures did not load just now; the price list above is unaffected.</p>}
      {data && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {data.yields ? (
              data.yields.value.map((y) => (
                <div key={y.tenor} className="rounded-lg border border-border px-3 py-2">
                  <p className="text-xs text-muted">{y.tenor}-year Treasury</p>
                  <p className="font-mono text-base">{y.value.toFixed(2)}%</p>
                  <p className="text-xs text-muted">
                    week <span className={`font-mono ${tone(y.week)}`}>{ptsText(y.week)}</span>, month <span className={`font-mono ${tone(y.month)}`}>{ptsText(y.month)}</span>
                  </p>
                </div>
              ))
            ) : (
              <div className="col-span-2 rounded-lg border border-border px-3 py-2 text-sm text-muted sm:col-span-4">Treasury yields: – (the Treasury&apos;s table did not answer, or is more than ten days old)</div>
            )}
            <div className="rounded-lg border border-border px-3 py-2">
              <p className="text-xs text-muted">VIX (S&amp;P 500 options&apos; expected swing)</p>
              <p className="font-mono text-base">{data.vix ? levelText(data.vix.value.changes.price) : "–"}</p>
              {data.vix && (
                <p className="text-xs text-muted">
                  day <span className={`font-mono ${tone(data.vix.value.changes.d1)}`}>{pctText(data.vix.value.changes.d1, 1)}</span>, 52-week {levelText(data.vix.value.changes.lo52)} to {levelText(data.vix.value.changes.hi52)}
                </p>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs text-muted">
            Yields: US Treasury par yield curve{data.yields ? `, ${data.yields.value[0]?.date ?? "–"}` : ""}; changes in percentage points over five and twenty-one published days <ReadAt at={data.yields?.at} every="1 hour" />. VIX: its daily close on Yahoo Finance (^VIX){data.vix ? ` of ${data.vix.value.date}` : ""} <ReadAt at={data.vix?.at} every="1 hour" />.
          </p>
          {/* Positioning for every group is in the section below (CFTC TFF and Disaggregated), so the legacy column is not repeated here. */}
          <ExtraTable rows={withBoardBasis(data.rows, board)} groups={FUTURES_GROUP_ORDER} hideCot name="futures" onOpen={onOpen ? (r) => onOpen(r.id) : undefined} />
          <MorePages shown={paged.shown} total={paged.total} noun="futures" loading={paged.loading} more={paged.more} all={paged.all} />
          <SourcesLine pricesAt={data.pricesAt} cotAt={data.cotAt} missing={data.missing} hideCot />
        </>
      )}
    </section>
  );
}

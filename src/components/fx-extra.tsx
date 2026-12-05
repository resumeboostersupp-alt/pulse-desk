import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFxExtraView, type FxExtra as Extra } from "@/lib/tab-extras.functions";
import { RATE_GAP_NOTE, ptsText } from "@/lib/tab-extras";
import { ExtraTable, SourcesLine, useBoardItems, useEvery } from "@/components/market-extra";
import { ReadAt } from "@/components/ui/read-at";

const day = (d: string) => {
  const t = Date.parse(`${d}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};

/** Under the currency price list: policy rates, then each pair's changes, 52-week place, CFTC positioning where it maps and the rate gap. */
export function FxExtra({ board }: { board: Quote[] | null | undefined }) {
  const ask = useServerFn(loadFxExtraView);
  const { items, key } = useBoardItems(board, "fx");
  const data = useEvery<Extra>(key, 5 * 60_000, () => ask({ data: { items } }));
  const rates = data?.rates?.value ?? {};
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Currencies in context</h2>
      {!key && <p className="mt-2 text-sm text-muted">Waiting for the currency price list.</p>}
      {key && data === undefined && <p className="mt-2 text-sm text-muted">Reading a year of closes, central-bank rates and futures positioning…</p>}
      {key && data === null && <p className="mt-2 text-sm text-muted">These figures did not load just now; the price list above is unaffected.</p>}
      {data && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["USD", "EUR", "GBP", "CAD"] as const).map((c) => {
              const r = rates[c];
              return (
                <div key={c} className="rounded-lg border border-border px-3 py-2" title={r ? `${r.bank}, ${r.label}; source ${r.source}` : undefined}>
                  <p className="text-xs text-muted">{c} policy rate</p>
                  <p className="font-mono text-base">{r ? `${r.rate.toFixed(2)}%` : "–"}</p>
                  <p className="text-xs text-muted">{r ? `${r.bank}, as of ${day(r.date)}` : "not read just now"}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-muted">
            Rates: the Bank of Canada (Valet), the ECB (Data Portal, deposit facility rate), the Bank of England (Bank Rate) and the Fed&apos;s target range from FRED, its middle used <ReadAt at={data.rates?.at} every="1 day" />. The site reads no policy rate for the yen, the Australian or New Zealand dollar or the Swiss franc, so their gaps show “–”. {RATE_GAP_NOTE}
          </p>
          <ExtraTable
            rows={data.rows}
            groups={["Currencies"]}
            extra={{
              head: "Rate gap",
              cell: (r) =>
                r.gap?.gap != null ? (
                  <span className="font-mono" title={`${r.gap.base} ${r.gap.baseRate?.toFixed(2)}% less ${r.gap.quote} ${r.gap.quoteRate?.toFixed(2)}%`}>
                    {ptsText(r.gap.gap)} <span className="text-xs text-muted">{r.gap.base} over {r.gap.quote}</span>
                  </span>
                ) : (
                  <span className="text-muted" title={r.gap?.missing.length ? `No policy rate read for ${r.gap.missing.join(" or ")}` : undefined}>–</span>
                ),
            }}
          />
          <SourcesLine pricesAt={data.pricesAt} cotAt={data.cotAt} missing={data.missing}>
            {" "}A pair&apos;s price is the second currency per one of the first (USD/JPY is yen per dollar), so a rise is the first currency gaining. Positioning is shown for the euro and the yen, the two currency futures the site maps to the CFTC report; it is the positioning in that currency&apos;s future against the dollar.
          </SourcesLine>
        </>
      )}
    </section>
  );
}

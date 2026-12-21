import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFxExtraView, type FxExtra as Extra } from "@/lib/tab-extras.functions";
import { RATE_GAP_NOTE, withBoardBasis, overtaken, ptsText, rateDateWords } from "@/lib/tab-extras";
import { ExtraTable, SourcesLine, useBoardItems } from "@/components/market-extra";
import { MorePages, usePagedExtra } from "@/components/extra-pages";
import { ReadAt } from "@/components/ui/read-at";
import { FxMacro } from "@/components/macro-markets";
import { lastMeeting, nextMeeting } from "@/lib/macro-markets";

const day = (d: string) => {
  const t = Date.parse(`${d}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};

/** tabs26: the bank's next announcement day, from the dates copied off each bank's own calendar (macro-markets.ts CB_MEETINGS). */
function NextDecision({ ccy, now }: { ccy: string; now: number }) {
  const m = nextMeeting(ccy, now);
  if (!m) return null;
  return (
    <p className="text-xs text-muted" data-next-decision={ccy} title={m.date ? `${m.bank}: the next policy announcement on the bank's own calendar (${m.source})` : `${m.bank}: ${m.note ?? "no date"}`}>
      {m.date ? <>next decision <span className="text-fg">{day(m.date)}</span></> : "next decision – (no date read)"}
    </p>
  );
}

/** Under the currency price list: policy rates, then each pair's changes, 52-week place, CFTC positioning where it maps and the rate gap. */
export function FxExtra({ board, onOpen }: { board: Quote[] | null | undefined; onOpen?: (id: string) => void }) {
  const ask = useServerFn(loadFxExtraView);
  const { items, key } = useBoardItems(board, "fx");
  // Every pair on the list reaches the table, a page of 60 at a time (src/lib/extra-pages.ts); it used to stop at 80.
  const paged = usePagedExtra<Extra>(items, key, "fx", 5 * 60_000, (page) => ask({ data: { items: page } }));
  const data = paged.data;
  const [now] = useState(() => Date.now());
  const rates = data?.rates?.value ?? {};
  // tabs7: the server answers without the central-bank rates when they are slow to come in (a cold server); the page
  // asks again in 20 s, and until then the cards say so instead of a bare dash.
  const ratesLate = !data?.rates && !!data?.late?.includes("rates");
  // One basis for the day move on this tab (feeds round 2, 2026-12-08): the list above moves each pair against Yahoo's
  // previous close, and this table used Yahoo's last two daily bars, so AUD showed -0.20% above and -0.28% here. The
  // table's 1-day column then took the list's figure.
  const tableRows = useMemo(() => {
    // dataaudit W6 (2026-12-12): that mixed two bases on one row (a bar's close beside the list's change). Each row is
    // now the bars' own close and the bars' own changes; a pair whose bar is over 2% from the live price says so.
    // dataaudit4 M14: the board's own day change where the bars jump at their last step (withBoardBasis).
    return withBoardBasis(data?.rows ?? [], (board ?? []).filter((q) => q.kind === "fx"));
  }, [board, data?.rows]);
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Currencies in context</h2>
      {!key && <p className="mt-2 min-h-[100dvh] text-sm text-muted" data-fx-extra-loading="">Waiting for the currency price list.</p>}
      {key && data === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted" data-fx-extra-loading="">Reading a year of closes, central-bank rates and futures positioning…</p>}
      {key && data === null && <p className="mt-2 text-sm text-muted">These figures did not load just now; the price list above is unaffected.</p>}
      {data && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "NOK", "SEK"] as const).map((c) => {
              const r = rates[c];
              return (
                <div key={c} className="rounded-lg border border-border px-3 py-2" title={r ? `${r.bank}, ${r.label}; source ${r.source}` : undefined}>
                  <p className="text-xs text-muted">{c} policy rate</p>
                  <p className="font-mono text-base">{r ? `${r.rate.toFixed(2)}%` : "–"}</p>
                  <p className="text-xs text-muted">{r ? rateDateWords(r, day) : ratesLate ? "still being read" : "not read just now"}</p>
                  {overtaken(r, lastMeeting(c, now)) && <p className="text-xs text-down">dated before the {day(lastMeeting(c, now)!)} announcement, so no gap is worked out from it</p>}
                  <NextDecision ccy={c} now={now} />
                </div>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-muted">
            Rates: the Bank of Canada (Valet), the ECB (Data Portal, deposit facility rate), the Bank of England (Bank Rate), the Fed&apos;s target range from the New York Fed (its middle used), the Swiss National Bank, Norges Bank, the Riksbank and the Reserve Bank of Australia, each from its own data service; the yen and the New Zealand dollar from the Bank for International Settlements&apos; table, which is updated weekly <ReadAt at={data.rates?.at} every="1 day" />. {RATE_GAP_NOTE}
          </p>
          <ExtraTable
            rows={tableRows}
            groups={["Currencies"]}
            name="fx"
            onOpen={onOpen ? (r) => onOpen(r.id) : undefined}
            extra={[{
              head: "Rate gap",
              cell: (r) =>
                r.gap?.gap != null ? (
                  <span className="font-mono" title={`${r.gap.base} ${r.gap.baseRate?.toFixed(2)}% less ${r.gap.quote} ${r.gap.quoteRate?.toFixed(2)}%`}>
                    {ptsText(r.gap.gap)} <span className="text-xs text-muted">{r.gap.base} over {r.gap.quote}</span>
                  </span>
                ) : (
                  <span className="text-xs text-muted" title={r.gap?.missing.length ? `No current policy rate for ${r.gap.missing.join(" or ")}` : undefined}>{r.gap?.missing.length ? `no current ${r.gap.missing.join(" or ")} rate` : "no policy rate read"}</span>
                ),
            }, {
              head: "Realized vol 20d / 60d",
              cell: (r) => (
                <span className="font-mono text-xs" title={`Annualised spread of the last 20 and 60 daily changes in the close${r.closed && r.closedVol20 != null ? "; both figures on full days (today's bar is unfinished)" : ""}; how much it has moved, not how much it will`}>
                  {(() => { const v20 = r.closed && r.closedVol20 != null ? r.closedVol20 : r.vol20; return v20 != null ? `${(v20 * 100).toFixed(1)}%` : "–"; })()} / {(() => { const v60 = r.closed && r.closedVol60 != null ? r.closedVol60 : r.vol60; return v60 != null ? `${(v60 * 100).toFixed(1)}%` : "–"; })()}
                </span>
              ),
            }]}
          />
          <MorePages shown={paged.shown} total={paged.total} noun="pairs" loading={paged.loading} more={paged.more} all={paged.all} />
          <SourcesLine pricesAt={data.pricesAt} cotAt={data.cotAt} missing={data.missing}>
            {" "}Every figure on a row is from Yahoo&apos;s daily closes: the last close, and the day, week, month and year changes measured from it, so the 1-day figure here can differ a little from the list above, which measures the price now. A pair whose newest daily close is more than 2% from the live price is marked and shows no change. A pair&apos;s price is the second currency per one of the first (USD/JPY is yen per dollar), so a rise is the first currency gaining. Positioning in this table is the legacy report&apos;s large speculators for the euro and the yen; the section below has leveraged funds for eight currency futures and the dollar index.
          </SourcesLine>
          <FxMacro rates={data.rates} />
        </>
      )}
    </section>
  );
}

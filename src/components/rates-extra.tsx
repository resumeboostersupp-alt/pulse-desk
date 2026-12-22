import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Block, Empty, FeedCard, SourceLine, bn, day, fixed, ok, pctOf, signed, tone, useFeed } from "@/components/feed-bits";
import { loadRatesExtraView, type RatesExtraView } from "@/lib/rates-extra.functions";
import { FISCAL_PAGE, NYFED_DTCC_NOTE, NYFED_PAGE, NYFED_TERMS, TD_PAGE, type DatedValue, type TdAuction, type Trail } from "@/lib/outside/rates-feeds";
import { expectedCadenceMs } from "@/lib/feed-classes";

const RATE_NAMES = { sofr: "SOFR (all overnight Treasury repo)", bgcr: "BGCR (general collateral repo)", tgcr: "TGCR (tri-party repo)" } as const;
const bp = (a: number | null | undefined, b: number | null | undefined) => (ok(a) && ok(b) ? `${signed((a - b) * 100, 0)} bp` : "–");
const change = (t: Trail, back: DatedValue | null) => (back ? <span className={tone(t.latest.value - back.value)}>{bn(t.latest.value - back.value)}</span> : "–");

function MoneyMarket({ v }: { v: RatesExtraView }) {
  const rrp = v.rrp ?? [];
  const soma = v.soma;
  return (
    <Block title="Overnight money market and the Fed's balance sheet (New York Fed)">
      <table className="w-full text-left text-sm">
        <tbody>
          {(Object.keys(RATE_NAMES) as Array<keyof typeof RATE_NAMES>).map((k) => {
            const rows = v.secured?.[k] ?? [];
            const a = rows[0];
            return (
              <tr key={k} className="border-t border-border">
                <th scope="row" className="text-left font-normal py-1 pr-2">{RATE_NAMES[k]}</th>
                <td className="py-1 pr-2 text-right font-mono">{a ? `${fixed(a.rate, 2)}%` : "–"}</td>
                <td className="py-1 pr-2 text-right text-xs text-muted">{a ? day(a.date) : "–"}</td>
                <td className="py-1 text-right text-xs text-muted">{bp(a?.rate, rows[1]?.rate)} on the day before</td>
              </tr>
            );
          })}
          <tr className="border-t border-border">
            <td className="py-1 pr-2">Overnight reverse repo take-up</td>
            <td className="py-1 pr-2 text-right font-mono">{rrp[0] ? bn(rrp[0].acceptedBn) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted">{rrp[0] ? day(rrp[0].date) : "–"}</td>
            <td className="py-1 text-right text-xs text-muted">{rrp.length > 5 ? `${bn(rrp[5].acceptedBn)} five operations earlier` : "–"}</td>
          </tr>
          <tr className="border-t border-border">
            <td className="py-1 pr-2">Fed securities holdings (SOMA)</td>
            <td className="py-1 pr-2 text-right font-mono">{soma ? bn(soma.latest.totalBn) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted">{soma ? day(soma.latest.date) : "–"}</td>
            <td className="py-1 text-right text-xs text-muted">
              {soma?.fourWeeksAgo ? `${bn(soma.latest.totalBn - soma.fourWeeksAgo.totalBn)} in four weeks` : "–"}
              {soma?.yearAgo ? `; ${bn(soma.latest.totalBn - soma.yearAgo.totalBn)} in a year` : ""}
            </td>
          </tr>
        </tbody>
      </table>
      {soma && (
        <p className="mt-1 text-xs text-muted">
          Holdings on {day(soma.latest.date)}: bills {bn(soma.latest.billsBn)}, notes and bonds {bn(soma.latest.notesBondsBn)}, inflation-protected {bn(soma.latest.tipsBn)}, mortgage-backed {bn(soma.latest.mbsBn)}.
        </p>
      )}
      <SourceLine source="Federal Reserve Bank of New York, Markets Data" href={NYFED_PAGE} readAt={v.meta.secured.readAt} every={expectedCadenceMs("rates-extra:nyfed-secured")} note={v.meta.secured.note ?? v.meta.rrp.note ?? v.meta.soma.note} extra={`${NYFED_TERMS} ${NYFED_DTCC_NOTE}`} />
    </Block>
  );
}

function Cash({ v }: { v: RatesExtraView }) {
  const { tga, debt, mts } = v;
  return (
    <Block title="Treasury cash, debt and deficit (Treasury Fiscal Data)">
      <table className="w-full text-left text-sm">
        <tbody>
          <tr className="border-t border-border">
            <th scope="row" className="text-left font-normal py-1 pr-2">Treasury's cash account at the Fed (TGA)</th>
            <td className="py-1 pr-2 text-right font-mono">{tga ? bn(tga.latest.value) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted">{tga ? day(tga.latest.date) : "–"}</td>
            <td className="py-1 text-right text-xs text-muted">{tga ? <>{change(tga, tga.weekAgo)} in a week, {change(tga, tga.monthAgo)} in a month</> : "–"}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="text-left font-normal py-1 pr-2">Total public debt</th>
            <td className="py-1 pr-2 text-right font-mono">{debt ? bn(debt.latest.value) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted">{debt ? day(debt.latest.date) : "–"}</td>
            <td className="py-1 text-right text-xs text-muted">{debt ? <>{change(debt, debt.monthAgo)} in a month; held by the public {bn(debt.heldByPublicBn)}</> : "–"}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="text-left font-normal py-1 pr-2">Federal deficit, {mts?.month ? `${mts.month.month} (latest month)` : "latest month"}</th>
            <td className="py-1 pr-2 text-right font-mono">{mts?.month ? bn(mts.month.deficitBn) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted">{mts ? day(mts.asOf) : "–"}</td>
            <td className="py-1 text-right text-xs text-muted">{mts?.sameMonthLastYear ? `${bn(mts.sameMonthLastYear.deficitBn)} a year earlier` : "–"}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="text-left font-normal py-1 pr-2">Deficit, {mts?.fiscalYear ?? "this fiscal year"} to date</th>
            <td className="py-1 pr-2 text-right font-mono">{mts?.yearToDate ? bn(mts.yearToDate.deficitBn) : "–"}</td>
            <td className="py-1 pr-2 text-right text-xs text-muted" />
            <td className="py-1 text-right text-xs text-muted">{mts?.priorFiscalYear ? `${bn(mts.priorFiscalYear.deficitBn)} in the whole of the year before` : "–"}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">Deficit is spending minus receipts; a negative figure is a surplus. The Treasury's fiscal year starts on 1 October.</p>
      <SourceLine source="US Treasury, Fiscal Data (Daily Treasury Statement, Debt to the Penny, Monthly Treasury Statement)" href={FISCAL_PAGE} readAt={v.meta.tga.readAt} every={expectedCadenceMs("rates-extra:fiscal-tga")} note={v.meta.tga.note ?? v.meta.debt.note ?? v.meta.mts.note} />
    </Block>
  );
}

const highText = (a: TdAuction) => (ok(a.high) ? `${a.high.toFixed(3)}%${a.highLabel === "margin" ? " margin" : ""}` : "–");

function Auctions({ v }: { v: RatesExtraView }) {
  const done = v.auctioned ?? [];
  const next = v.upcoming ?? [];
  return (
    <Block title="Treasury auctions (TreasuryDirect)">
      {done.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Auctioned</th>
                <th className="py-1 pr-2 font-normal">Security</th>
                <th className="py-1 pr-2 text-right font-normal">Size</th>
                <th className="py-1 pr-2 text-right font-normal">High rate or yield</th>
                <th className="py-1 pr-2 text-right font-normal">Bid-to-cover</th>
                <th className="py-1 text-right font-normal">To indirect bidders</th>
              </tr>
            </thead>
            <tbody>
              {done.slice(0, 12).map((a) => (
                <tr key={`${a.cusip}-${a.auctionDate}`} className="border-t border-border">
                  <td className="py-1 pr-2">{day(a.auctionDate, false)}</td>
                  <td className="py-1 pr-2">{a.security}{a.reopening ? <span className="text-muted"> (reopening)</span> : null}</td>
                  <td className="py-1 pr-2 text-right font-mono">{bn(a.offeringBn)}</td>
                  <td className="py-1 pr-2 text-right font-mono">{highText(a)}</td>
                  <td className="py-1 pr-2 text-right font-mono">{fixed(a.bidToCover, 2)}</td>
                  <td className="py-1 text-right font-mono">{pctOf(a.indirectShare, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted">No recent results read.</p>
      )}
      {next.length > 0 && (
        <Fold summary="Announced auctions coming up" hint={`${next.length}, soonest first`} className="mt-2" inset>
          <ul className="space-y-1 px-3 pb-3 text-xs">
            {next.map((a) => (
              <li key={`${a.cusip}-${a.auctionDate}`}>
                {day(a.auctionDate, false)}: {a.security}, {bn(a.offeringBn)}, issued {day(a.issueDate, false)}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <p className="mt-1 text-xs text-muted">Bid-to-cover is bids received over the amount sold; higher means more demand. Indirect bidders are mostly foreign central banks and funds bidding through dealers.</p>
      <SourceLine source="TreasuryDirect" href={TD_PAGE} readAt={v.meta.auctioned.readAt} every={expectedCadenceMs("rates-extra:td-auctioned")} note={v.meta.auctioned.note ?? v.meta.upcoming.note} />
    </Block>
  );
}

/** Overnight repo rates, the Fed's holdings, Treasury cash, debt and deficit, and auction results. Context only. */
export function RatesExtra() {
  const read = useServerFn(loadRatesExtraView);
  const view = useFeed<RatesExtraView>(read, 15 * 60_000);
  return (
    <FeedCard title="Money markets, Treasury cash and auctions" blurb="Published figures from the New York Fed, the Treasury and TreasuryDirect: where overnight borrowing costs sit, how much cash the Treasury holds, how much it owes and borrows, and how its latest auctions went.">
      {!view ? (
        // tabs26: three blocks land here, about 1,000 px wide and 2,000 on a phone; the card below was pushed off the screen.
        <div className={view === undefined ? "min-h-[100dvh]" : undefined}><Empty view={view} what="the rates and Treasury figures" /></div>
      ) : (
        <>
          <MoneyMarket v={view} />
          <Cash v={view} />
          <Auctions v={view} />
        </>
      )}
    </FeedCard>
  );
}

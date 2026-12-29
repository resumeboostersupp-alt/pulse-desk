import { useEffect, useState } from "react";
import { CashPileLine, NewerQuarterLabel } from "@/components/cash-pile";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { loadCompanyFundamentals, type CashView, type FundamentalsView } from "@/lib/company-fundamentals.functions";
type View = FundamentalsView & { cash?: CashView | null };
import { sharedPageRead } from "@/lib/shared-read";
import { otherTwelveMonths, WHY_WORDS } from "@/lib/sig19/revenue";
import { FIGURE_WORDS, notKnown, REASON_WORDS, type Figure as WorkedOut, type Reason } from "@/lib/sig20/figures";
import { valuation, type FundPeriod, type Ratio } from "@/lib/outside/sec-facts";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
/** 1234567890 -> "1.23B": big figures in thousands (K), millions (M), billions (B) or trillions (T). */
const short = (x: number): string => {
  const a = Math.abs(x);
  const sign = x < 0 ? "-" : "";
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${a.toFixed(0)}`;
};
const money = (x: number | null | undefined) => (ok(x) ? short(x).replace(/^(-?)/, "$1$") : DASH);
const count = (x: number | null | undefined) => (ok(x) ? short(x) : DASH);
const perShare = (x: number | null | undefined) => (ok(x) ? `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}` : DASH);
const pct = (x: number | null | undefined) => (ok(x) ? `${(x * 100).toFixed(1)}%` : DASH);
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH);
const monthYear = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const ratioText = (r: Ratio, show: (v: number) => string) => (ok(r.value) ? show(r.value) : r.why === "not meaningful" ? "not meaningful" : DASH);

type RowDef = { label: string; gloss?: string; key: keyof FundPeriod; show: (x: number | null | undefined) => string };
const ROWS: RowDef[] = [
  { label: "Revenue", key: "revenue", show: money },
  { label: "Gross profit", gloss: "revenue minus the direct cost of what was sold", key: "grossProfit", show: money },
  { label: "Gross margin", gloss: "gross profit as a share of revenue", key: "grossMargin", show: pct },
  { label: "Operating income", gloss: "profit from running the business, before interest and tax", key: "operatingIncome", show: money },
  { label: "Operating margin", key: "operatingMargin", show: pct },
  { label: "Net income", gloss: "profit after everything", key: "netIncome", show: money },
  { label: "Net margin", key: "netMargin", show: pct },
  { label: "Profit a share, diluted", gloss: "counting shares that options and similar rights could add", key: "epsDiluted", show: perShare },
  { label: "Cash from operations", key: "operatingCashFlow", show: money },
  { label: "Capital spending", gloss: "spending on property and equipment", key: "capex", show: money },
  { label: "Free cash flow", gloss: "cash from operations minus capital spending", key: "freeCashFlow", show: money },
  { label: "Cash", gloss: "cash and near-cash at the period's end", key: "cash", show: money },
  { label: "Total debt", gloss: "long-term debt plus debt due within a year, as tagged", key: "totalDebt", show: money },
  { label: "Net debt", gloss: "debt minus cash; negative means more cash than debt", key: "netDebt", show: money },
  { label: "Total assets", key: "totalAssets", show: money },
  { label: "Stockholders' equity", gloss: "assets minus everything owed, also called book value", key: "equity", show: money },
  { label: "Shares outstanding", gloss: "from the filing's cover page or balance sheet", key: "sharesOutstanding", show: count },
  { label: "Diluted shares, average", key: "dilutedShares", show: count },
];

function PeriodTable({ periods, head }: { periods: FundPeriod[]; head: string }) {
  // Newest first, so the latest period sits beside the labels on a narrow screen.
  const cols = [...periods].reverse();
  const anyDerived = cols.some((p) => p.derived.length > 0);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" style={{ minWidth: `${200 + cols.length * 92}px` }}>
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">{head}</th>
              {cols.map((p) => (
                <th key={p.end} className="whitespace-nowrap py-1 pl-2 text-right font-normal">{monthYear(p.end)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.key} className="border-t border-border">
                <td className="py-1 pr-2">
                  {row.label}
                  {row.gloss && <span className="block text-xs text-muted">{row.gloss}</span>}
                </td>
                {cols.map((p) => {
                  const v = p[row.key] as number | null;
                  return (
                    <td key={p.end} className="whitespace-nowrap py-1 pl-2 text-right align-top font-mono">
                      {row.show(v)}
                      {ok(v) && p.derived.includes(row.key) ? "*" : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        K is thousands, M millions, B billions, T trillions. {DASH} means the filings hold no such figure under the tags the site reads, that the figure is not known for a reason given above, or that the base of a percentage was zero or negative.
        {anyDerived ? " * worked out by subtraction, because the company files this figure only for the year so far: the year so far minus the year so far one quarter earlier. For profit a share that is the usual approximation, not an exact figure." : ""}
      </p>
    </>
  );
}

function Figure({ label, value, gloss }: { label: string; value: string; gloss: string }) {
  return (
    <div className="rounded-lg border border-border bg-bg p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-0.5 font-mono font-semibold ${value === "not meaningful" ? "text-sm" : "text-lg"}`}>{value}</p>
      <p className="mt-0.5 text-xs text-muted">{gloss}</p>
    </div>
  );
}

/** One company's figures as it filed them with the SEC, and a few ratios from them and the share price. Facts only. */
export function CompanyFundamentals({ symbol, price }: { symbol: string; price: number | null }) {
  const fetchView = useServerFn(loadCompanyFundamentals);
  const [state, setState] = useState<{ symbol: string; view: View | null } | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // A read that fails keeps the figures already on screen for the same company.
    const keep = (prev: { symbol: string; view: View | null } | undefined) => (prev && prev.symbol === symbol && prev.view ? prev : { symbol, view: null });
    sharedPageRead(`fundamentals:${symbol}`, () => fetchView({ data: { symbol, price: null } }))
      .then((v) => alive && setState((prev) => (v ? { symbol, view: v } : keep(prev))))
      .catch(() => alive && setState(keep));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol]);
  const view = state && state.symbol === symbol ? state.view : undefined;
  const d = view?.data ?? null;
  const usePrice = ok(price) && price > 0 ? price : null;
  const v = valuation(d, usePrice, view?.splits ?? [], undefined, view?.listed ?? null);
  const ttm = d?.ttm ?? null;
  const second = otherTwelveMonths(d?.held);
  // sig20: a figure its own filings speak against reads "not known"; the reasons are said once, above the figures.
  const gone = (k: WorkedOut) => notKnown(d, k) != null;
  const reasons = (Object.entries(d?.wrong?.why ?? {}) as Array<[WorkedOut, Reason]>).reduce<Partial<Record<Reason, string[]>>>((a, [k, r]) => (gone(k) ? { ...a, [r]: [...(a[r] ?? []), FIGURE_WORDS[k]] } : a), {});
  const mended = (d?.wrong?.mended ?? []).map((k) => FIGURE_WORDS[k].toLowerCase());
  const older = d?.wrong != null && d.wrong.cells.some(([, k, was]) => was != null && !["ttm", "fromYear"].includes(k)) && !Object.keys(reasons).length && !mended.length;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Company figures from its filings</h2>
        <Pill tone="muted">Facts, not a forecast</Pill>
      </div>
      {view && (
        <div className="mt-2 rounded-lg border border-border px-3 py-2">
          <p className="text-xs font-medium">Is the cash pile growing?</p>
          {view.cash?.pile ? <CashPileLine pile={view.cash.pile} className="mt-0.5" /> : <p className="mt-0.5 text-xs text-muted">Cash pile – (this company's quarterly figures from Nasdaq have not been read yet).</p>}
          <NewerQuarterLabel date={view.cash?.newerReported} className="mt-0.5" />
        </div>
      )}
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the company's filed figures…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The company's filed figures did not load.</p>}
      {view && view.note && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {view && !d && <p className="mt-2 text-sm">The site holds no filed figures for this company, so none have been checked. A LEANS UP or LEANS DOWN reading here rests on its price and trading, not on the company's figures.</p>}
      {view && !view.note && !d && <p className="mt-2 text-sm text-muted">The SEC holds no figures for this symbol that the site can read.</p>}
      {view && d && (
        <>
          <p className="mt-2 text-sm">
            {d.entity ? `${d.entity}: ` : ""}what the company reported to the SEC in its quarterly and yearly reports (forms 10-Q and 10-K)
            {d.filed ? `, newest report filed ${day(d.filed)}` : ""}.
          </p>
          {d.held && (
            <p className="mt-2 text-sm">
              Revenue not known: {WHY_WORDS[d.held.why]}.
              {second ? ` ${second.source} shows ${second.lo === second.hi ? money(second.lo) : `${money(second.lo)} to ${money(second.hi)}`} for the twelve months to ${day(second.end)}.` : ""}
            </p>
          )}
          {d.off && (
            <p className="mt-2 text-sm">
              Quarterly revenue is not shown for the year to {day(d.off.years[d.off.years.length - 1])}: its four quarters do not add up to the sales the company filed for that year.{d.ttm.revenue !== d.off.ttm ? " The twelve months' revenue is the year as filed." : ""}
            </p>
          )}
          {(Object.entries(reasons) as Array<[Reason, string[]]>).map(([r, names]) => (
            <p key={r} className="mt-2 text-sm">{names.join(", ")} not known: {REASON_WORDS[r]}.</p>
          ))}
          {mended.length > 0 && <p className="mt-2 text-sm">Worked out again from the figures the company filed, because its quarters as read did not fit them: {mended.join(", ")}.</p>}
          {older && <p className="mt-2 text-sm">Some figures of earlier periods are not shown, because the company's own filings do not agree on them.</p>}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Figure label="Market value" value={v.unclear ? "not clear" : money(v.marketValue)} gloss={v.unclear ? "the share count on file does not fit what is priced; the reason is under these figures" : (v.shares ?? d.shares) ? ((c) => `price times ${count(c.value)} shares (${c.basis === "cover page" ? "filing cover page" : c.basis === "balance sheet" ? "balance sheet" : "diluted average, an estimate"}, ${day(c.asOf)})${v.shares?.note ? `; ${v.shares.note}` : ""}`)(v.shares ?? d.shares!) : "no share count on file"} />
            <Figure label="Price to earnings" value={gone("eps") ? "not known" : ratioText(v.priceToEarnings, (x) => x.toFixed(1))} gloss="price over the last twelve months' profit a share; not meaningful when there was a loss" />
            <Figure label="Price to sales" value={d.held || gone("revenue") ? "not known" : v.unclear ? "not clear" : ratioText(v.priceToSales, (x) => x.toFixed(2))} gloss="market value over the last twelve months' revenue" />
            <Figure label="Price to book" value={gone("equity") ? "not known" : v.unclear ? "not clear" : ratioText(v.priceToBook, (x) => x.toFixed(2))} gloss="market value over stockholders' equity; not meaningful when equity is zero or negative" />
            <Figure label="Free cash flow yield" value={gone("freeCashFlow") ? "not known" : v.unclear ? "not clear" : ratioText(v.fcfYield, pct)} gloss="the last twelve months' free cash flow as a share of market value" />
            <Figure label="Net debt" value={gone("debt") ? "not known" : money(d.latest?.netDebt)} gloss={`debt minus cash${d.latest ? ` at ${day(d.latest.end)}` : ""}; negative means more cash than debt`} />
          </div>
          {usePrice == null && <p className="mt-2 text-xs text-muted">No share price is to hand, so the figures that need one show {DASH}.</p>}
          {(usePrice != null || v.unclear) && v.basisNote && <p className="mt-2 text-xs text-muted">{v.basisNote}</p>}
          {ttm && ttm.basis ? (
            <p className="mt-3 text-sm">
              Last twelve months to {day(ttm.end)} ({ttm.basis === "four quarters" ? "the last four quarters added up" : "the last fiscal year, because four quarters in a row are not on file"}): revenue <span className="font-mono">{d.held || gone("revenue") ? "not known" : money(ttm.revenue)}</span>, net income <span className="font-mono">{gone("netIncome") ? "not known" : money(ttm.netIncome)}</span>, profit a share <span className="font-mono">{gone("eps") ? "not known" : perShare(ttm.eps)}</span>, free cash flow <span className="font-mono">{gone("freeCashFlow") ? "not known" : money(ttm.freeCashFlow)}</span>.
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">Twelve months of figures could not be put together from what is on file, so the ratios that need them show {DASH}.</p>
          )}
          {d.quarters.length > 0 && (
            <Fold summary={`Last ${d.quarters.length} ${d.quarters.length === 1 ? "quarter" : "quarters"}`} hint="every figure, three months at a time" className="mt-3" inset>
              <PeriodTable periods={d.quarters} head="Quarter ending" />
            </Fold>
          )}
          {d.years.length > 0 && (
            <Fold summary={`Last ${d.years.length} fiscal ${d.years.length === 1 ? "year" : "years"}`} hint="every figure, a year at a time" className="mt-3" inset>
              <PeriodTable periods={d.years} head="Year ending" />
            </Fold>
          )}
          <p className="mt-2 text-xs text-muted">
            Read from the SEC {view.readAt ? new Date(view.readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "today"}; the site reads a company's file at most once a day. Source: SEC EDGAR, the company's own tagged figures.
          </p>
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>Figures are as the company filed them and may be restated later; where a later filing restates a period, the later figure is shown.</p>
        <p>The ratios are arithmetic on those figures and the price, not a verdict that the stock is cheap or dear.</p>
        <p>No test on this site has shown that these figures predict the price. They are not used in any pick or ranking here.</p>
        <p>Per-share figures are not adjusted for a share split, so figures from before a split do not compare with those after it. Total debt counts only what the company tags as debt; leases and some notes can be missing.</p>
        <p>Not advice.</p>
      </div>
    </section>
  );
}

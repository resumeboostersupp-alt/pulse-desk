import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Name, StockTrendLine, dayWords, paper, pick as button, useRead } from "@/components/company-documents";
import { Fold } from "@/components/ui/fold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { SIDE } from "@/lib/trends/numbers";
import { EXPLAIN, HEADS, MOST, SHOWN, figuresOf, headOf, pick, type Line, type NumbersMeta, type NumbersRow, type Shown, type StockNumbers as Stock } from "@/lib/trends/numbers-page";
import { numbersResults } from "@/lib/trends/numbers-results";
import { loadNumbersFn, loadStockNumbersFn } from "@/lib/trends/trends.functions";
import { turnsPay } from "@/lib/trends/turns-pay-results";

const n = (x: number) => x.toLocaleString("en-US"), FEW = 10;
/** Said wherever the lines stand: what they are not. */
const NOT_A_CALL = "We have found no proof that trends like these move a stock up or down.";

function Lines({ lines }: { lines: readonly Line[] }) {
  return (
    <ul className="mt-1 space-y-2 text-sm">
      {lines.map((l) => {
        const [now, then] = figuresOf(l);
        return (
          <li key={l.kind}>
            <p><span className="font-medium">{headOf(l)}</span> <span className="text-xs text-muted">({SIDE[l.kind] === "good" ? "better than a year ago" : "worse than a year ago"})</span></p>
            <p>{now} <span className="text-xs text-muted">({paper(l.to.url, `report of ${dayWords(l.to.day)}`)})</span></p>
            <p className="text-muted">{then} <span className="text-xs">({paper(l.from.url, `report of ${dayWords(l.from.day)}`)})</span></p>
          </li>
        );
      })}
    </ul>
  );
}

/** On a stock page: at most three trends its own reports show. While this is off, the one line of earn6 stands in its place. */
export function StockNumbers({ symbol }: { symbol: string }) {
  const load = useServerFn(loadStockNumbersFn), got = useRead(() => load({ data: { symbol } }), symbol);
  if (got === undefined) return null;
  return got?.known ? <StockNumbersView stock={got.stock} /> : <StockTrendLine symbol={symbol} />;
}
export function StockNumbersView({ stock }: { stock: Stock | null }) {
  return (
    <div className="mt-3" data-testid="stock-numbers" data-lineage="sec-filing">
      <h3 className="text-sm font-semibold">What the numbers show</h3>
      {!stock ? <p className="mt-1 text-sm text-muted">We cannot say. We do not hold enough of its reports in a row, the newest is over four months old, or it is a bank, insurer or fund, whose reports work differently.</p> : stock.lines.length ? <Lines lines={pick(stock.lines, MOST)} /> : <p className="mt-1 text-sm">None of the {n(SHOWN.length)} trends we look for shows in its report of {dayWords(stock.filed)}.</p>}
      {stock?.unread.length ? <p className="mt-1 text-xs text-muted">Its reports do not give us enough to check: {stock.unread.map((k) => HEADS[k].toLowerCase()).join("; ")}.</p> : null}
      {stock ? <p className="mt-1 text-xs text-muted">We look for {n(SHOWN.length)} trends only and miss some of them, so no line here does not mean all is well.</p> : null}
      <p className="mt-2 text-xs text-muted">{NOT_A_CALL} <a className="underline" href="/?tab=catalysts&ct=search">See which companies show each trend</a></p>
    </div>
  );
}

/** In "Company documents", above the search: companies by the trend their numbers show. Nothing while it is off. */
export function CompanyNumbers({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const load = useServerFn(loadNumbersFn), [kind, setKind] = useState<Shown>(SHOWN[0]), got = useRead(() => load({ data: { kind } }), kind), [meta, setMeta] = useState<NumbersMeta | null>(null);
  if (got?.meta && got.meta !== meta && got.meta.builtAt !== meta?.builtAt) setMeta(got.meta);
  return meta ? <CompanyNumbersView meta={meta} kind={kind} rows={got === undefined ? undefined : got ? got.rows : null} onKind={setKind} onOpen={onOpen} /> : null;
}
/** `rows` is undefined while they load and null when the read failed. */
export function CompanyNumbersView({ meta, kind, rows, onKind, onOpen }: { meta: NumbersMeta; kind: Shown; rows: readonly NumbersRow[] | null | undefined; onKind: (k: Shown) => void; onOpen?: (symbol: string) => void }) {
  const [all, setAll] = useState<Shown | null>(null), shown = all === kind ? rows : rows?.slice(0, FEW), k = numbersResults.kinds, total = meta.byKind[kind];
  return (
    <Panel label="What the numbers show">
      <PanelHeader eyebrow="Company documents" title="What the numbers show" aside={<Pill tone="muted">Facts, not a forecast</Pill>}>
        Companies by what their own reports show over the last year, good and bad. {NOT_A_CALL} <TestLink id={turnsPay.registerId}>The test we ran on similar trends</TestLink>
      </PanelHeader>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 sm:px-5" role="group" aria-label="Which trend">{SHOWN.map((x) => <button key={x} type="button" aria-pressed={x === kind} className={button(x === kind)} onClick={() => onKind(x)}>{HEADS[x]} ({n(meta.byKind[x])})</button>)}</div>
      <p className="border-b border-border px-4 pb-2 text-xs text-muted sm:px-5">{EXPLAIN[kind]}. Newest report first.</p>
      {rows === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : rows === null ? <p className="px-4 py-3 text-sm text-muted sm:px-5">The list could not be read. Try again in a moment.</p> : !shown?.length ? <p className="px-4 py-3 text-sm text-muted sm:px-5">None now.</p> : (
        <ul className="divide-y divide-border">{shown.map((r) => <li key={r.s} className="px-4 py-2 sm:px-5"><div className="flex flex-wrap items-baseline gap-x-2 text-sm"><Name s={r.s} onOpen={onOpen} />{r.name ? <span className="truncate text-xs text-muted">{r.name}</span> : null}</div><Lines lines={r.lines.filter((l) => l.kind === kind)} />{r.lines.length > 1 ? <p className="mt-1 text-xs text-muted">Its numbers also show: {r.lines.filter((l) => l.kind !== kind).map((l) => headOf(l).toLowerCase()).join("; ")}.</p> : null}</li>)}</ul>
      )}
      {rows && rows.length > FEW ? <button type="button" className="min-h-11 w-full border-t border-border text-sm underline" onClick={() => setAll(all === kind ? null : kind)}>{all === kind ? "Show fewer" : rows.length < total ? `Show the newest ${n(rows.length)} of ${n(total)}` : `Show all ${n(rows.length)}`}</button> : null}
      <Fold className="border-t border-border" summary="How we decide, and how often we read the reports right">
        <p>We compare the last 12 months with the 12 months a year earlier, so a strong season is never set against a weak one. The change must build up over several quarters. If one quarter made nearly all of it, we leave it out: buying another company, a one-time item or one big order can do that. A company that changed the end of its year, or later corrected its figures, is left out too. Banks, insurers and funds are left out, because their reports work differently.</p>
        <p className="mt-2">AI readers looked at the figures of {n(numbersResults.judged)} real company reports without knowing our rules. This is how our lines and theirs compared:</p>
        <ul className="mt-1 list-disc pl-5">{SHOWN.map((x) => <li key={x}>{HEADS[x]}: when we said so, they agreed {k[x].right} of {k[x].taken} times. Of the {k[x].there} they saw, we found {k[x].found}.</li>)}</ul>
        <p className="mt-2">We also tried five other trends: sales growing faster, keeping less of each $100 of sales, a first profit, a first loss, and starting to take in more cash than it spends. We were wrong or missed them too often, or had too few cases to tell. So we do not show them, even when a company may have one.</p>
        <p className="mt-2 text-muted" data-lineage="sec-filing">Worked out on {dayWords(meta.asOf)} for {n(meta.read)} companies with a report in the last 120 days and enough history.</p>
      </Fold>
    </Panel>
  );
}

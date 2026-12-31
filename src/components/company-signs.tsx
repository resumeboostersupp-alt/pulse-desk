import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Name, dayWords, paper, pick as button, useRead } from "@/components/company-documents";
import { Fold } from "@/components/ui/fold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { HEADS, SHOWN } from "@/lib/trends/numbers-page";
import { SIDE } from "@/lib/trends/numbers";
import { ws3Results, ws4Results } from "@/lib/trends/said-results";
import { DOUBTED, LISTED_SIGNS, ORDINARY_WORDS, SIGN_EXPLAIN, SIGN_HEADS, goodWords, signWords, isSaid, type ListedSign, type SignsMeta, type SignsRow, type StockSigns as Stock } from "@/lib/trends/signs";
import { loadSignsFn, loadStockSignsFn } from "@/lib/trends/trends.functions";

const n = (x: number) => x.toLocaleString("en-US"), FEW = 10, GOOD = SHOWN.filter((k) => SIDE[k] === "good");
const NOT_A_VERDICT = "These are facts from papers. We do not judge if a company is in danger, and many companies with such papers go on as before. We have not tested if they move a stock.";

function Body({ stock, asOf }: { stock: Stock; asOf: string }) {
  const checked = stock.unread ? GOOD.filter((k) => !stock.unread!.includes(k)) : [];
  return (
    <>
      <ul className="mt-1 space-y-2 text-sm">
        {stock.signs.map((s) => {
          const w = signWords(s, dayWords, asOf);
          return (
            <li key={s.kind}>
              <p className="font-medium">{w.head}</p>
              <p>{w.what} <span className="text-xs text-muted">({paper(w.paper.url, w.paper.label)})</span></p>
              <p className="text-muted">{w.then}{w.after ? <span className="text-xs"> ({paper(w.after.url, w.after.label)})</span> : null}</p>
            </li>
          );
        })}
      </ul>
      {stock.signs.some((s) => s.kind === "withdrawn") && (stock.good.length || stock.signs.some((s) => s.kind === "cash-low")) ? <p className="mt-2 text-sm">{DOUBTED}</p> : null}
      <h4 className="mt-3 text-xs font-semibold">Good in its numbers</h4>
      {stock.good.length ? <ul className="mt-1 space-y-1 text-sm">{stock.good.map((l) => <li key={l.kind}>{goodWords(l)} <span className="text-xs text-muted">({paper(l.to.url, `report of ${dayWords(l.to.day)}`)})</span></li>)}</ul>
        : <p className="mt-1 text-sm text-muted">{checked.length ? `We looked for this and did not see it: ${checked.map((k) => HEADS[k].toLowerCase()).join("; ")}.${checked.length < GOOD.length ? " Its reports do not let us check the rest." : ""}` : "We do not hold enough of its reports to look for good trends."}</p>}
      {stock.ordinary.length ? <><h4 className="mt-3 text-xs font-semibold">Also handed in. Ordinary for many companies, and nothing unusual on its own</h4><ul className="mt-1 space-y-1 text-sm">{stock.ordinary.map((o) => <li key={o.kind}>{ORDINARY_WORDS[o.kind]} <span className="text-xs text-muted">({paper(o.paper.url, `${o.paper.form}, ${dayWords(o.paper.day)}`)})</span></li>)}</ul></> : null}
    </>
  );
}

/** On a stock page, only when a sign stands. Nothing while it is off. */
export function StockSigns({ symbol }: { symbol: string }) {
  const load = useServerFn(loadStockSignsFn), got = useRead(() => load({ data: { symbol } }), symbol);
  return got ? <StockSignsView stock={got.stock} asOf={got.asOf} /> : null;
}
export function StockSignsView({ stock, asOf }: { stock: Stock; asOf: string }) {
  return (
    <div className="mt-3" data-testid="stock-signs" data-lineage="sec-filing">
      <h3 className="text-sm font-semibold">Worth checking in its papers <span className="text-xs font-normal text-muted">last 12 months, looked at on {dayWords(asOf)}</span></h3>
      <Body stock={stock} asOf={asOf} />
      <p className="mt-2 text-xs text-muted">{NOT_A_VERDICT} {stock.signs.some((s) => isSaid(s.kind)) ? "A program picks the sentences and is sometimes wrong, so read the paper. " : ""}We look for only a few kinds of signs, so there may be more in its papers. <a className="underline" href="/?tab=catalysts&ct=search">See other companies</a></p>
    </div>
  );
}

/** In "Company documents": companies by sign. Nothing while it is off. */
export function CompanySigns({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const load = useServerFn(loadSignsFn), [kind, setKind] = useState<ListedSign>(LISTED_SIGNS[0]), got = useRead(() => load({ data: { kind } }), kind), [meta, setMeta] = useState<SignsMeta | null>(null);
  if (got?.meta && got.meta !== meta && got.meta.builtAt !== meta?.builtAt) setMeta(got.meta);
  return meta ? <CompanySignsView meta={meta} kind={kind} rows={got === undefined ? undefined : got ? got.rows : null} onKind={setKind} onOpen={onOpen} /> : null;
}
/** `rows` is undefined while they load and null when the read failed. */
export function CompanySignsView({ meta, kind, rows, onKind, onOpen }: { meta: SignsMeta; kind: ListedSign; rows: readonly SignsRow[] | null | undefined; onKind: (k: ListedSign) => void; onOpen?: (symbol: string) => void }) {
  const [all, setAll] = useState<ListedSign | null>(null), shown = all === kind ? rows : rows?.slice(0, FEW), total = meta.bySign[kind], kinds = LISTED_SIGNS.filter((k) => !isSaid(k) || meta.bySign[k] > 0), said = kinds.some(isSaid);
  return (
    <Panel label="Worth checking in company papers">
      <PanelHeader eyebrow="Company documents" title="Worth checking in company papers" aside={<Pill tone="muted">Facts, not a forecast</Pill>}>
        Companies that told the SEC, the US office that oversees listed companies, in the last 12 months that a report would be late, or that old figures can no longer be relied on{said ? ", or that wrote of doubt that they can stay in business, or of weak checks on their own bookkeeping" : ""}. With what came afterwards, and what is good. {NOT_A_VERDICT}
      </PanelHeader>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 sm:px-5" role="group" aria-label="Which sign">{kinds.map((x) => <button key={x} type="button" aria-pressed={x === kind} className={button(x === kind)} onClick={() => onKind(x)}>{SIGN_HEADS[x]} ({n(meta.bySign[x])})</button>)}</div>
      <p className="border-b border-border px-4 pb-2 text-xs text-muted sm:px-5">{SIGN_EXPLAIN[kind]}. Newest paper first.</p>
      {rows === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : rows === null ? <p className="px-4 py-3 text-sm text-muted sm:px-5">The list could not be read. Try again in a moment.</p> : !shown?.length ? <p className="px-4 py-3 text-sm text-muted sm:px-5">None now.</p> : (
        <ul className="divide-y divide-border">{shown.map((r) => <li key={r.s} className="px-4 py-3 sm:px-5"><div className="flex flex-wrap items-baseline gap-x-2 text-sm"><Name s={r.s} onOpen={onOpen} />{r.name ? <span className="truncate text-xs text-muted">{r.name}</span> : null}</div><Body stock={r} asOf={meta.asOf} /></li>)}</ul>
      )}
      {rows && rows.length > FEW ? <button type="button" className="min-h-11 w-full border-t border-border text-sm underline" onClick={() => setAll(all === kind ? null : kind)}>{all === kind ? "Show fewer" : rows.length < total ? `Show the newest ${n(rows.length)} of ${n(total)}` : `Show all ${n(rows.length)}`}</button> : null}
      <Fold className="border-t border-border" summary="What we look for, and what we leave out">
        <p>We look for {said ? "five" : "three"} things: a notice that a report will be late, a notice that old figures can no longer be relied on, {said ? "a sentence about doubt that the company can stay in business, a sentence about weak checks, " : ""}and cash running low. The first two are the company's own papers to the SEC, so the date and the kind are facts.</p>
        <p className="mt-2">That a company is not in this list does not mean all is well: we follow only some companies, and trouble can stand in a paper we do not look for.</p>
        <p className="mt-2">We leave out what a date alone cannot tell. A paper about a stock exchange notice can also mean that a company moved to another exchange. A paper about debt due sooner can also be about something ordinary.</p>
        {said ? <p className="mt-2">A program picks the two kinds of sentences. We tried it on sentences it had not seen, against AI readers who did not know its answers. On doubt it was right {n(ws3Results.right)} of {n(ws3Results.taken)} times, on weak checks {n(ws4Results.right)} of {n(ws4Results.taken)} times. So some lines here are wrong: read the paper. We only see a sentence when the report before had no such words, so older doubt is missing. <TestLink id={ws3Results.registerId}>See the test on doubt</TestLink> · <TestLink id={ws4Results.registerId}>on weak checks</TestLink></p>
          : <p className="mt-2">We also leave out what companies write about doubt that they can stay in business, and about weak checks on their own bookkeeping.</p>}
        <p className="mt-2 text-muted" data-lineage="sec-filing">Worked out on {dayWords(meta.asOf)}: {n(meta.companies)} companies with at least one of these. Those whose only sign is cash running low are under What the numbers show, not in this list.</p>
      </Fold>
    </Panel>
  );
}

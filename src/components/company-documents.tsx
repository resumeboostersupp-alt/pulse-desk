import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { UntestedChip } from "@/components/ui/untested-chip";
import { EXPLAIN, INDUSTRY_WORDS, LISTED, NAMES, TURN_WORDS, figure, monthOf, quarterWords, stockLine, type Listed, type PageIndustry, type PageTurn, type TrendsPage } from "@/lib/trends/page";
import { quarterEnd } from "@/lib/trends/across";
import { turnResults } from "@/lib/trends/turn-results";
import { loadStockTrendFn, loadTrendsFn } from "@/lib/trends/trends.functions";

/** One read when shown, and again when `key` changes; undefined while it runs, null when it failed. */
function useRead<T>(read: () => Promise<T>, key: string): T | null | undefined {
  const [got, setGot] = useState<{ key: string; value: T | null }>();
  useEffect(() => {
    let alive = true;
    read().then((value) => alive && setGot({ key, value }), () => alive && setGot({ key, value: null }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return got?.key === key ? got.value : undefined;
}
const n = (x: number) => x.toLocaleString("en-US"), FEW = 15;
const dayWords = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const paper = (url: string | null, text: string) => (url ? <a className="underline" href={url} target="_blank" rel="noreferrer noopener">{text}</a> : <>{text}</>);
const pick = (on: boolean) => `min-h-9 rounded-md border px-2 text-xs ${on ? "border-primary text-primary" : "border-border text-muted"}`;
const NOT_TESTED = "This does not tell you if a stock will rise or fall. No trend here has been tested against prices yet.";
const Name = ({ s, onOpen }: { s: string; onOpen?: (symbol: string) => void }) => (onOpen ? <button type="button" className="cell-tap font-mono font-semibold hover:underline" onClick={() => onOpen(s)}>{s}</button> : <span className="font-mono font-semibold">{s}</span>);

function Industry({ r, onOpen }: { r: PageIndustry; onOpen?: (symbol: string) => void }) {
  const same = r.way === "up" ? r.up : r.down, other = r.way === "up" ? r.down : r.up;
  return (
    <li className="px-4 py-3 text-sm sm:px-5">
      <p><span className="font-semibold">{r.industry}</span>: {INDUSTRY_WORDS[r.key][r.way]} at <span className="font-mono">{same}</span> of <span className="font-mono">{r.filed}</span> companies, and going the other way at <span className="font-mono">{other}</span>.</p>
      <p className="mt-1 text-xs text-muted">Reports for {quarterWords(r.quarter)}. {r.since === r.quarter ? "New this quarter." : `So since the quarter that ended in ${monthOf(quarterEnd(r.since))}.`} {n(r.filed)} of about {n(Math.max(r.expected, r.filed))} that we read have reported.</p>
      <Fold lazy className="mt-1" summary={<span className="text-xs">The {n(r.names.length)} companies</span>}><p className="flex flex-wrap gap-x-3 gap-y-1">{r.names.map((s) => <Name key={s} s={s} onOpen={onOpen} />)}</p></Fold>
    </li>
  );
}
function Turn({ t, onOpen }: { t: PageTurn; onOpen?: (symbol: string) => void }) {
  return (
    <li className="px-4 py-2 text-sm sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2"><Name s={t.s} onOpen={onOpen} />{t.name ? <span className="truncate text-xs text-muted">{t.name}</span> : null}</div>
      <p>{TURN_WORDS[t.key][t.way]}: <span className="font-mono">{figure(t.key, t.from)}</span> in {monthOf(t.low)}, <span className="font-mono">{figure(t.key, t.to)}</span> in {monthOf(t.end)}.</p>
      <p className="text-xs text-muted">Reports: {paper(t.lowUrl, dayWords(t.lowFiled))} and {paper(t.url, dayWords(t.filed))}.</p>
    </li>
  );
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => <><h3 className="border-y border-border px-4 py-2 text-sm font-semibold sm:px-5">{title}</h3>{children}</>;

/** "Company documents", first version (earn6): what the reported figures show now, with the papers behind each line. Facts; no call. */
export function CompanyDocuments({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const load = useServerFn(loadTrendsFn);
  return <CompanyDocumentsView got={useRead(() => load(), "page")} onOpen={onOpen} />;
}
/** The same from what was read: undefined while it loads, null when the read failed. */
export function CompanyDocumentsView({ got, onOpen }: { got: { page: TrendsPage | null; unavailable: string | null } | null | undefined; onOpen?: (symbol: string) => void }) {
  const [key, setKey] = useState<Listed>("sales"), [all, setAll] = useState(false);
  const page = got?.page, turns = (page?.turns ?? []).filter((t) => t.key === key), shown = all ? turns : turns.slice(0, FEW);
  return (
    <Panel label="Company documents">
      <PanelHeader eyebrow="Catalysts · company documents" title="What company reports show now" aside={<UntestedChip note={NOT_TESTED} />}>
        Companies whose figures have just turned, from their own yearly and quarterly reports. {NOT_TESTED}
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : !page ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got?.unavailable ?? "The list could not be read. Try again in a moment."}</p> : (
        <>
          <Part title="Industries where most companies turn the same way">
            {page.industries.length ? <ul className="divide-y divide-border">{page.industries.map((r) => <Industry key={`${r.key}:${r.industry}`} r={r} onOpen={onOpen} />)}</ul> : <p className="px-4 py-3 text-sm text-muted sm:px-5">None now. An industry is listed only when far more of its companies turn one way than luck would give.</p>}
          </Part>
          <Part title="Companies with a fresh turn">
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 sm:px-5" role="group" aria-label="Which figure">{LISTED.map((k) => <button key={k} type="button" aria-pressed={k === key} className={pick(k === key)} onClick={() => { setKey(k); setAll(false); }}>{NAMES[k]} ({page.turns.filter((t) => t.key === k).length})</button>)}</div>
            <p className="px-4 pb-2 text-xs text-muted sm:px-5">{NAMES[key]}: {EXPLAIN[key]}. Newest report first.</p>
            {shown.length ? <ul className="divide-y divide-border border-t border-border">{shown.map((t) => <Turn key={`${t.s}:${t.key}`} t={t} onOpen={onOpen} />)}</ul> : <p className="px-4 py-3 text-sm text-muted sm:px-5">None now.</p>}
            {turns.length > FEW ? <button type="button" className="min-h-11 w-full border-t border-border text-sm underline" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${n(turns.length)}`}</button> : null}
          </Part>
          <Fold className="border-t border-border" summary="How a turn is counted, and how often it does not last">
            <p>A turn: the figure was the lowest in more than a year, and has now risen for two quarters in a row by a clear amount. A turn down is the mirror image. Each figure is the one the company first reported. A missing figure is never guessed.</p>
            <p className="mt-2">Of past turns, this many in 100 had lost half of the move or more two quarters later: {LISTED.map((k) => `${NAMES[k].toLowerCase()} ${Math.round(turnResults.readings[k].backIn100)}`).join(", ")}. With the same changes in a random order: {LISTED.map((k) => Math.round(turnResults.readings[k].chanceBackIn100)).join(", ")}. Turns in cash and in debt lasted no better than chance, so they are not listed.</p>
            <p className="mt-2 text-muted" data-lineage="sec-filing">Read on {dayWords(page.asOf)}: {LISTED.map((k) => `${NAMES[k].toLowerCase()} of ${n(page.reported[k])} companies`).join(", ")} with a report in the last 120 days and enough history. Other companies are missing, not quiet. Turns of 2023 and 2024 are kept aside for later tests and left out of the counts.</p>
          </Fold>
        </>
      )}
    </Panel>
  );
}

/** One short line on a stock page: whether its reported figures have just turned. Nothing until the list is first worked out. */
export function StockTrendLine({ symbol }: { symbol: string }) {
  const load = useServerFn(loadStockTrendFn), got = useRead(() => load({ data: { symbol } }), symbol);
  if (!got?.known) return null;
  return (
    <p className="mt-2 text-sm" data-testid="stock-trend-line">
      <span className="font-medium">Reported figures: </span>{stockLine(got.trend)}{got.trend ? ` Newest report: ${dayWords(got.trend.filed)}.` : ""} <span className="text-muted">Not tested against prices. </span><a className="underline" href="/?tab=catalysts&ct=search">All company documents</a>
    </p>
  );
}

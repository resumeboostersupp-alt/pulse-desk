import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { EXPLAIN, INDUSTRY_WORDS, LISTED, NAMES, monthOf, quarterWords, shortWords, spanWords, stockLine, turnHead, type Listed, type PageIndustry, type PageTurn, type TrendsPage } from "@/lib/trends/page";
import { quarterEnd } from "@/lib/trends/across";
import { turnResults } from "@/lib/trends/turn-results";
import { turnsPay } from "@/lib/trends/turns-pay-results";
import { loadStockTrendFn, loadTrendsFn } from "@/lib/trends/trends.functions";

/** One read when shown, and again when `key` changes; undefined while it runs, null when it failed. */
export function useRead<T>(read: () => Promise<T>, key: string): T | null | undefined {
  const [got, setGot] = useState<{ key: string; value: T | null }>();
  useEffect(() => {
    let alive = true;
    read().then((value) => alive && setGot({ key, value }), () => alive && setGot({ key, value: null }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return got?.key === key ? got.value : undefined;
}
const n = (x: number) => x.toLocaleString("en-US"), FEW = 10;
export const dayWords = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const paper = (url: string | null, text: string) => (url ? <a className="underline" href={url} target="_blank" rel="noreferrer noopener">{text}</a> : <>{text}</>);
export const pick = (on: boolean) => `min-h-9 rounded-md border px-2 text-xs ${on ? "border-primary text-primary" : "border-border text-muted"}`;
const WHY_NOT = "It does not say why: a one-time gain or a purchase can do it.";
/** card3: the answer of 2026-12-31-earn7-do-turns-pay, scored once. */
const TESTED = "We tested this against past prices: nothing clear. Such a change did not tell where the stock went next.";
const pts = (x: number) => Math.abs(100 * x).toFixed(1);
export const Name = ({ s, onOpen }: { s: string; onOpen?: (symbol: string) => void }) => (onOpen ? <button type="button" className="cell-tap font-mono font-semibold hover:underline" onClick={() => onOpen(s)}>{s}</button> : <span className="font-mono font-semibold">{s}</span>);

function Industry({ r, onOpen }: { r: PageIndustry; onOpen?: (symbol: string) => void }) {
  const same = r.way === "up" ? r.up : r.down, other = r.way === "up" ? r.down : r.up;
  return (
    <li className="px-4 py-3 text-sm sm:px-5">
      <p><span className="font-semibold">{r.industry}</span>: {INDUSTRY_WORDS[r.key][r.way]} at <span className="font-mono">{same}</span> of <span className="font-mono">{r.filed}</span> companies; the other way round at <span className="font-mono">{other}</span>.</p>
      <p className="mt-1 text-xs text-muted">From reports for {quarterWords(r.quarter)}, against half a year earlier. {r.since === r.quarter ? "One quarter earlier, most were not going the same way." : `So since the quarter that ended in ${monthOf(quarterEnd(r.since))}.`} {n(r.filed)} of the {n(Math.max(r.expected, r.filed))} companies we follow in this industry have reported.</p>
      <Fold lazy className="mt-1" summary={<span className="text-xs">The {n(r.names.length)} companies</span>}><p className="flex flex-wrap gap-x-3 gap-y-1">{r.names.map((s) => <Name key={s} s={s} onOpen={onOpen} />)}</p></Fold>
    </li>
  );
}
const Was = ({ label, words, when, url, filed }: { label: string; words: string; when: string; url: string | null; filed: string }) => <p>{label}: {words} <span className="text-xs text-muted">{when} ({paper(url, `report of ${dayWords(filed)}`)})</span></p>;
function Turn({ t, onOpen }: { t: PageTurn; onOpen?: (symbol: string) => void }) {
  return (
    <li className="px-4 py-2 text-sm sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2"><Name s={t.s} onOpen={onOpen} />{t.name ? <span className="truncate text-xs text-muted">{t.name}</span> : null}</div>
      <p><span className="font-medium">{turnHead(t.key, t.way, t.from, t.to)}</span> <span className="text-xs text-muted">(turned after {monthOf(t.low)})</span></p>
      <Was label="Before" words={shortWords(t.key, t.from)} when={spanWords(t.key, t.low)} url={t.lowUrl} filed={t.lowFiled} />
      <Was label="Now" words={shortWords(t.key, t.to)} when={spanWords(t.key, t.end)} url={t.url} filed={t.filed} />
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
      <PanelHeader eyebrow="Catalysts · company documents" title="What company reports show now" aside={<Pill tone="muted">Tested: nothing clear</Pill>}>
        Companies whose own reports show that a trend just turned. {WHY_NOT} {TESTED} <TestLink id={turnsPay.registerId}>The test</TestLink>
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : !page ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got?.unavailable ?? "The list could not be read. Try again in a moment."}</p> : (
        <>
          <Part title="Industries where most companies turn the same way">
            {page.industries.length ? <ul className="divide-y divide-border">{page.industries.map((r) => <Industry key={`${r.key}:${r.industry}`} r={r} onOpen={onOpen} />)}</ul> : <p className="px-4 py-3 text-sm text-muted sm:px-5">None now. An industry is listed only when far more of its companies change one way than luck would give.</p>}
            {page.industries.length ? <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">Listed only when far more companies go one way than luck would give. We have not counted how long this lasts for an industry, and have not tested what its stocks do next.</p> : null}
          </Part>
          <Part title="Companies whose trend just turned">
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 sm:px-5" role="group" aria-label="Which figure">{LISTED.map((k) => <button key={k} type="button" aria-pressed={k === key} className={pick(k === key)} onClick={() => { setKey(k); setAll(false); }}>{NAMES[k]} ({page.turns.filter((t) => t.key === k).length})</button>)}</div>
            <p className="px-4 pb-2 text-xs text-muted sm:px-5">{EXPLAIN[key]}. In {100 - Math.round(turnResults.readings[key].backIn100)} of 100 past cases, more than half of the change was still there through the next half year. Newest report first.</p>
            {shown.length ? <ul className="divide-y divide-border border-t border-border">{shown.map((t) => <Turn key={`${t.s}:${t.key}`} t={t} onOpen={onOpen} />)}</ul> : <p className="px-4 py-3 text-sm text-muted sm:px-5">None now.</p>}
            {turns.length > FEW ? <button type="button" className="min-h-11 w-full border-t border-border text-sm underline" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${n(turns.length)}`}</button> : null}
          </Part>
          <Fold className="border-t border-border" summary="How we decide that a trend turned">
            <p>A turn up: the figure was the lowest in more than a year, and then rose two quarters in a row. Together the two rises must reach a set amount: 5 percentage points for sales (from 10% to 15%, say), 2 for profit and for shares. A turn down works the other way: the highest in more than a year, then two quarters of falling. We use the number a company first reported, not later corrections. We never guess a missing number.</p>
            <p className="mt-2">We tested how long turns last. More than half of the change was still there through the next half year in this many of 100 cases: {LISTED.map((k) => `${NAMES[k].toLowerCase()} ${100 - Math.round(turnResults.readings[k].backIn100)}`).join(", ")}. Pure chance would give {LISTED.map((k) => 100 - Math.round(turnResults.readings[k].chanceBackIn100)).join(", ").replace(/, (\d+)$/, " and $1")}, so these turns last longer than chance. Turns in cash and in debt did not last longer than random ones, so we do not list them.</p>
            <p className="mt-2">We also tested what the stock does next, once, on {n(turnsPay.main.n)} past turns. Over the next {turnsPay.main.sessions} trading days the stocks went the way the turn pointed by {pts(turnsPay.main.mean)} percentage points more than similar stocks. That is small enough to be luck. Before 2021 it was {pts(turnsPay.main.before2021.mean)} points the wrong way, from 2021 {pts(turnsPay.main.from2021.mean)} points the right way.</p>
            <p className="mt-2 text-muted" data-lineage="sec-filing">Read on {dayWords(page.asOf)}: {LISTED.map((k) => `${NAMES[k].toLowerCase()} of ${n(page.reported[k])} companies`).join(", ")} with a report in the last 120 days and enough history. If a company is not here, we may just not have read enough of its reports. The counts leave out 2023 and 2024, which we keep for later tests.</p>
          </Fold>
        </>
      )}
    </Panel>
  );
}

/** One short line on a stock page: whether its reported figures have just changed direction. Nothing until the list is first worked out. */
export function StockTrendLine({ symbol }: { symbol: string }) {
  const load = useServerFn(loadStockTrendFn), got = useRead(() => load({ data: { symbol } }), symbol);
  if (!got?.known) return null;
  return (
    <p className="mt-2 text-sm" data-testid="stock-trend-line">
      <span className="font-medium">Its own reports: </span>{stockLine(got.trend)}{got.trend ? ` Newest report: ${dayWords(got.trend.filed)}.` : ""} <span className="text-muted">Tested against past prices: nothing clear. Such a change did not tell where the stock went next. </span><a className="underline" href="/?tab=catalysts&ct=search">All company documents</a>
    </p>
  );
}

// rise7 (2026-12-30): a stock's big one-day rises and what was found beside each, or plainly that nothing was. Reads only
// when opened. The past, described: no score, no arrow, no advice.
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useEffect, useState } from "react";
import { MovedWithIt } from "@/components/moved-with";
import { ResultsDays } from "@/components/results-days";
import { loadBesideRises, type BesideLoad } from "@/lib/rise-beside.functions";
import { allCases } from "@/lib/cause/drug-words";
import { leftWords } from "@/lib/cause/left-words";
import { allBefore, bothWays, ownBefore } from "@/lib/rise/before-words";
import { ALIKE, foundSoFar, howOften, newerSaid, notYet, saidOf } from "@/lib/rise/beside-words";

const FIRST = 8;
const dayWords = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });

export function BesideRisesTable({ symbol }: { symbol: string }) {
  const read = useServerFn(loadBesideRises);
  const [got, setGot] = useState<BesideLoad | null>(null);
  const [all, setAll] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    setAll(false);
    setShown(null);
    read({ data: { symbol } }).then((r) => live && setGot(r)).catch(() => live && setGot({ rises: null, unavailable: "This part could not be read just now." }));
    return () => { live = false; };
  }, [symbol, read]);
  if (!got) return <p className="text-muted">Loading…</p>;
  if (!got.rises) return <p className="text-muted">{got.unavailable ?? `No long price history of ${symbol} is stored.`}</p>;
  const { rows, to, before, maker, studyTo, doubted, apart } = got.rises, own = ownBefore(symbol, before);
  const newer = to > studyTo || apart ? <p className="mt-2 text-xs text-muted" data-testid="newer-rises">{newerSaid(symbol, { to, studyTo, doubted, apart }, dayWords)}</p> : null;
  if (!rows.length) return <><p className="text-muted">{symbol} has not risen 15% or more over SPY in one day since 2019, in the years and prices we can use (to {dayWords(to)}; 2023 and 2024 are left out).</p>{newer}<ResultsDays symbol={symbol} last={got.rises.results} said={got.rises.said} /></>;
  return (
    <div data-testid="beside-rises">
      <p>{saidOf(symbol, rows)}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr><th className="py-1 pr-3 font-normal">Day</th><th className="py-1 pr-3 font-normal">Rise</th><th className="py-1 font-normal">Found that day or the trading day before</th></tr>
          </thead>
          <tbody>
            {(all ? rows : rows.slice(0, FIRST)).map((r) => (
              <Fragment key={r.day}>
              <tr className="border-t border-border align-top">
                <td className="whitespace-nowrap py-1.5 pr-3">{dayWords(r.day)}</td>
                <td className="py-1.5 pr-3">{(100 * r.gain).toFixed(0)}%</td>
                <td className={`py-1.5${r.found === "" || r.found === "Q" ? " text-muted" : ""}`}>
                  {r.drug?.map((d) => <span key={d.url + d.day} className="block">{d.text}, <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{d.source}, {dayWords(d.day)}</a>.</span>)}
                  {r.drug?.length && (r.found === "" || r.found === "Q") ? null : foundSoFar(r)}
                  {r.found.includes(ALIKE) && <button type="button" aria-expanded={shown === r.day} onClick={() => setShown(shown === r.day ? null : r.day)} className="ml-2 text-xs text-primary hover:underline">{shown === r.day ? "Hide them" : "Which stocks?"}</button>}
                  {notYet(r.not) && <span className="block text-xs text-muted">{notYet(r.not)}</span>}
                </td>
              </tr>
              {shown === r.day && <tr><td colSpan={3} className="pb-2"><MovedWithIt symbol={symbol} day={r.day} /></td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST && !all ? <button type="button" onClick={() => setAll(true)} className="mt-2 text-xs text-primary hover:underline">Show all {rows.length}</button> : null}
      <p className="mt-2 text-xs text-muted">{howOften}</p>
      <p className="mt-2 text-xs text-muted" data-testid="what-was-left">{leftWords}</p>
      {newer}
      {maker && <p className="mt-2 text-xs text-muted" data-testid="drug-news">{allCases}</p>}
      <div className="mt-3" data-testid="before-rises">
        <p className="font-medium">What was there the day before</p>
        <p className="mt-1">{own ? `${own} ` : ""}{allBefore}</p>
        <p className="mt-1 text-xs text-muted">{bothWays} Checked: rises of stocks at $5 or more since 2019, without 2023 and 2024.</p>
      </div>
      <ResultsDays symbol={symbol} last={got.rises.results} said={got.rises.said} />
      <p className="mt-1 text-xs text-muted">
        Days on which {symbol} closed 15% or more above the day before, over and above SPY, since 2019 and to {dayWords(to)}. 2023 and 2024 are left out: those years are kept closed for later tests. We look at filings, results, the stock&apos;s industry, its raw material, SPY, how many stocks jumped, and whether the 20 stocks that usually move like it rose too (not for most of January to July 2025, when too few open days came before). For drug and device companies we also look at the FDA&apos;s decisions and at trial results on ClinicalTrials.gov (both as read on Dec 30, 2026, for rises to Dec 1, 2026). We do not hold past headlines, a company&apos;s first word of a trial result, a halted trial or takeover papers, and we do not read what a foreign company filed, so &quot;found nothing&quot; does not mean there was no reason. Something found beside a rise happened at the same time; we do not say it caused it.
      </p>
    </div>
  );
}

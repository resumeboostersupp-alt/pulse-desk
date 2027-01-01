// "What moves stocks most" (catalysts4 stage B): the event study's cells, ranked by the chance of a 25% move, beside
// an ordinary two sessions of stocks the same size. Every figure comes from src/lib/catalyst-study-results.ts (a stored,
// reproducible run of scripts/catalyst-study.mjs). A size record, not a direction call.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadFilingHistoryCounts } from "@/lib/catalyst-id.functions";
import { SUBTYPE_WORD, TYPE_WORD, type CatalystType } from "@/lib/catalyst-id/types";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { AFTER_HEADLINE, AFTER_ID, NO_HISTORY, STUDY_ID, STUDY_NOTES, studyRows, type StudyRow } from "@/lib/catalyst-study";
import { AFTER_TRADED, CATALYST_TRADED } from "@/lib/tests3/round3f";

const pc = (x: number | null, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
type SortKey = "share25" | "median" | "ratio" | "n" | "held20" | "runup";
// tabs7: two more orders from figures the table already shows: how often a big move held after 20 sessions, and how
// often the stock had run up before the news.
const SORTS: Array<[SortKey, string]> = [["share25", "Chance of a 25% move"], ["median", "Typical move"], ["ratio", "Times an ordinary day"], ["n", "Events"], ["held20", "Held after 20 sessions"], ["runup", "Moved before the news"]];
const FILTERS = ["all", "traded a day", "price"] as const;

function verdictWord(r: StudyRow): { word: string; tone: string; note: string } {
  if (r.tooFew) return { word: "too few", tone: "text-muted", note: "Fewer than 30 events: no figure is leaned on." };
  if (r.verdict === "passed") return { word: "tested: bigger", tone: "text-up", note: `Moved 25%+ at least 1.5 times as often as an ordinary two sessions of stocks this size, in both halves of the period, after correcting for testing many groups (${STUDY_ID}).` };
  return { word: r.verdict, tone: "text-muted", note: `Registered test: ${r.verdict} (${STUDY_ID}).` };
}

/** "History being filled": what the SEC filing history step has kept so far, by identified type. */
function FillingLine() {
  const fetchCounts = useServerFn(loadFilingHistoryCounts);
  const [c, setC] = useState<Awaited<ReturnType<typeof loadFilingHistoryCounts>>["counts"] | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    void fetchCounts().then((r) => !cancel && setC(r.counts)).catch(() => !cancel && setC(null));
    return () => { cancel = true; };
  }, [fetchCounts]);
  if (c === undefined) return null;
  if (c === null) return <p>The filing history store could not be read.</p>;
  if (!c.total) return <p><span className="font-medium text-fg">SEC filing history:</span> {c.on ? "switched on; nothing kept yet." : "not being kept yet (a switch the site's operator turns on). Once on, the filing list already read each day for Under $10 companies is kept, giving dated 8-K, offering, 13D and delisting history to measure."}</p>;
  const word = (k: string) => { const [t, sub] = k.split(":"); return t === "other" ? "8-K, other items" : `${TYPE_WORD[t as CatalystType] ?? t}${SUBTYPE_WORD[sub] ? `: ${SUBTYPE_WORD[sub]}` : ""}`; };
  const top = Object.entries(c.byType).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return <p><span className="font-medium text-fg">History being filled (SEC filings, {c.companies.toLocaleString("en-US")} companies, {c.first} to {c.last}):</span> {top.map(([k, n]) => `${word(k)} ${n.toLocaleString("en-US")}`).join("; ")}. Not yet measured: the study runs on them once each type has enough events.</p>;
}

export function WhatMovesStocks() {
  const [sort, setSort] = useState<SortKey>("share25");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const rows = useMemo(() => {
    const all = studyRows().filter((r) => filter === "all" || r.bucket.startsWith(filter));
    return [...all].sort((a, b) => Number(a.tooFew) - Number(b.tooFew) || ((b[sort] ?? -1) as number) - ((a[sort] ?? -1) as number));
  }, [sort, filter]);
  return (
    <Panel label="What moves stocks most">
      <PanelHeader eyebrow="Catalysts · event study" title="What moves stocks most">
        How often each kind of event moved a stock 25% or more over two sessions (the close before to the close after), against an ordinary two sessions of stocks the same size. Size, not direction. Only earnings reports have stored dated history; every other kind of catalyst is listed below as not measured yet.
      </PanelHeader>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs sm:px-5">
        <label className="flex items-center gap-1">Sort
          <select className="rounded border border-border bg-surface px-1 py-0.5" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1">Size by
          <select className="rounded border border-border bg-surface px-1 py-0.5" value={filter} onChange={(e) => setFilter(e.target.value as (typeof FILTERS)[number])}>
            <option value="all">both</option><option value="traded a day">dollars traded a day</option><option value="price">share price</option>
          </select>
        </label>
      </div>
      {/* tabs40: 18 events, 967 px at 1440 (local): its own box, header kept in view. */}
      <div className="my-3 max-h-[70vh] overflow-auto px-4 sm:px-5" tabIndex={0} aria-label="Events and their moves, scrolls">
        <table className="w-full min-w-[46rem] text-xs">
          <thead className="sticky top-0 z-10 bg-surface text-left text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Event</th>
              <th className="py-1 pr-2 font-medium">Stocks that</th>
              <th className="py-1 pr-2 text-right font-medium">Events</th>
              <th className="py-1 pr-2 text-right font-medium" title="Share of events with a two-session move of 25% or more, either way">25%+ move</th>
              <th className="py-1 pr-2 text-right font-medium" title="The same share for every ordinary two sessions (no report within 5 sessions) of stocks in the same size group">Ordinary days</th>
              <th className="py-1 pr-2 text-right font-medium">10%+ move</th>
              <th className="py-1 pr-2 text-right font-medium">Median move</th>
              <th className="py-1 pr-2 text-right font-medium" title="Of the 25%+ moves, the share that went up">Up, of 25%+</th>
              <th className="py-1 pr-2 text-right font-medium" title="Median share of the move that came in the 5 sessions before the event">Before the news</th>
              <th className="py-1 pr-2 text-right font-medium" title="Of the moves of 10% or more, the share still holding at least half of the move 5 and 20 sessions later">Held 5 / 20</th>
              <th className="py-1 pr-2 text-right font-medium" title="Median volume on the two days against the 20 sessions before">Volume</th>
              <th className="py-1 font-medium">Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {rows.map((r) => {
              const v = verdictWord(r);
              return (
                <tr key={r.key} className={r.tooFew ? "text-muted" : undefined}>
                  <td className="py-1 pr-2">{r.event}<span className="block text-[11px] text-muted">{r.years}</span></td>
                  <td className="py-1 pr-2">{r.bucket}</td>
                  <td className="py-1 pr-2 text-right">{r.n.toLocaleString("en-US")}</td>
                  <td className="py-1 pr-2 text-right font-semibold">{r.tooFew ? "too few" : pc(r.share25)}</td>
                  <td className="py-1 pr-2 text-right">{pc(r.base, 2)}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew ? "–" : pc(r.share10, 0)}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew ? "–" : pc(r.median)}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew ? "–" : r.share25 === 0 ? "none moved 25%" : pc(r.up25, 0)}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew ? "–" : pc(r.runup, 0)}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew ? "–" : `${pc(r.held5, 0)} / ${pc(r.held20, 0)}`}</td>
                  <td className="py-1 pr-2 text-right">{r.tooFew || r.volRatio == null ? "–" : `${r.volRatio.toFixed(1)}x`}</td>
                  <td className={`py-1 ${v.tone}`} title={v.note}>{v.word}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
        <p><span className="font-medium text-fg">Not measured yet (no dated history stored):</span> {NO_HISTORY.join(", ")}. These are identified on screen as they happen; their record starts once their history is filled.</p>
        <FillingLine />
        <p><span className="font-medium text-fg">After the news:</span> {AFTER_HEADLINE} ({AFTER_ID}) {AFTER_TRADED}</p>
        <p><span className="font-medium text-fg">The share-price rows:</span> {CATALYST_TRADED}</p>
        {STUDY_NOTES.map((n) => <p key={n}>{n}</p>)}
      </div>
    </Panel>
  );
}

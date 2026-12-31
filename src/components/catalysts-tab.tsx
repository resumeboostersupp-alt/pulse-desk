// The Catalysts tab (catalysts5, owner 2026-12-14: "Boil this into the catalyst identifier. Make that a very robust tab
// on our platform"). Upcoming company events with what history says about each kind and the stock's readings, events of
// the last 72 hours, the history explorer (past explosions and what came before them), the forward record and the data
// status of every calendar source. Size records only: no direction call, no orders or sizes. catboll (owner 2026-12-14:
// "You need To clearly indicate if something is a buy or not"): each row reads BUY or NOT A BUY through signals1's
// verdictOf, from rules with a record only; no catalyst rule has a passing direction record, so every row reads NOT A BUY
// and says why.
import { SecHoldNote } from "@/components/source-hold";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { PageTabs } from "@/components/ui/page-tabs";
import { UntestedChip } from "@/components/ui/untested-chip";
import { CsvButton } from "@/components/ui/csv-button";
import { WhatMovesStocks } from "@/components/catalyst-study";
import { CourtDockets } from "@/components/sources5-readings";
import { CompanyDocuments } from "@/components/company-documents";
import { CompanyNumbers } from "@/components/company-numbers";
import { CompanySigns } from "@/components/company-signs";
import { FilingsSearch } from "@/components/filings-search";
import { loadCatalysts5CalendarFn, loadCatalysts5JustFn, loadCatalysts5TallyFn, loadCatalysts5TimelineFn, type CalendarView, type ForwardTally, type JustRow, type TimelineItem } from "@/lib/catalysts5.functions";
import { CSV_HEADER, DEFAULT_FILTERS, KIND_LABEL, calendarGrid, catalystCall, csvRows, filterRows, sortRows, type CapBand, type Filters, type PriceBand, type SortKey, type UpcomingRow } from "@/lib/catalysts5/calendar";
import type { CompanyKind } from "@/lib/catalysts5/study-view";
import { catalysts5Study } from "@/lib/catalysts5/study-results";
import { RULE } from "@/lib/catalysts5/study";
import { weekView } from "@/lib/catalysts6/calendar6";
import { VerdictLines } from "@/components/verdict-line";
import { CALENDAR_FORWARD_ID, RUNUP_SESSIONS, SETUP_LIFT_ID, SIZE_ID } from "@/lib/catboll/catalyst-extras";

type Open = (symbol: string) => void;
const WATCH_KEY = "catalysts5-watch";
const pc = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const pc1 = (x: number | null | undefined) => (x == null ? "–" : Math.abs(x) < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);
const KINDS: CompanyKind[] = ["earnings", "fda-decision", "trial", "index-change", "lockup", "ipo", "split", "ex-dividend"];

/** What a failed read leaves (tabs32): the views' data fields are absent and `unavailable` says so, instead of "Loading…" for good. */
export const CATALYSTS_READ_FAILED = "The catalysts read did not answer just now; reloading the page asks again.";
function useLoad<T extends { unavailable?: string | null }>(fn: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [got, setGot] = useState<T | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    // tabs32: a failed request left every panel of the tab on "Loading…" (local walk with no data); it now says it failed.
    void fn().then((v) => !cancel && setGot(v)).catch(() => !cancel && setGot({ unavailable: CATALYSTS_READ_FAILED } as T));
    return () => { cancel = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return got;
}

function useWatch(): [Set<string>, (s: string) => void] {
  const [set, setSet] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      setSet(new Set(JSON.parse(localStorage.getItem(WATCH_KEY) ?? "[]") as string[]));
    } catch {
      setSet(new Set());
    }
  }, []);
  const toggle = (s: string) => setSet((prev) => {
    const next = new Set(prev);
    if (next.has(s)) next.delete(s); else next.add(s);
    try { localStorage.setItem(WATCH_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
    return next;
  });
  return [set, toggle];
}

function Sym({ s, onOpen }: { s: string; onOpen?: Open }) {
  return onOpen ? <button type="button" className="cell-tap font-mono text-sm font-semibold hover:underline" onClick={() => onOpen(s)}>{s}</button> : <span className="font-mono text-sm font-semibold">{s}</span>;
}

function TestedBadge({ t }: { t: UpcomingRow["history"]["tested"] }) {
  if (t === "passed") return <span className="rounded border border-up/50 px-1 text-[10px] uppercase text-up">tested</span>;
  if (t === "did not pass") return <span className="rounded border border-border px-1 text-[10px] uppercase text-muted">did not pass</span>;
  return <span className="rounded border border-border px-1 text-[10px] uppercase text-muted">{t}</span>;
}

function RowLine({ r, watched, toggle, onOpen }: { r: UpcomingRow; watched: boolean; toggle: (s: string) => void; onOpen?: Open }) {
  return (
    <li className="px-4 py-2 text-xs sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <button type="button" aria-pressed={watched} title={watched ? "Remove from your catalyst watch list (kept in this browser)" : "Add to your catalyst watch list (kept in this browser)"} onClick={() => toggle(r.symbol)} className={watched ? "text-primary" : "text-muted hover:text-fg"}>{watched ? "★" : "☆"}</button>
        <span className="w-20 font-mono tabular-nums text-muted">{r.date}</span>
        <Sym s={r.symbol} onOpen={onOpen} />
        <span className="truncate text-muted" title={r.name}>{r.name}</span>
        <span className="rounded border border-border px-1.5 py-0.5">{KIND_LABEL[r.kind]}</span>
        <span className="text-muted">{r.confidence}</span>
        <span className="ml-auto font-mono tabular-nums">{r.price != null ? `$${r.price < 1 ? r.price.toFixed(3) : r.price.toFixed(2)}` : "–"}</span>
      </div>
      {r.title ? <p className="mt-0.5 truncate text-muted" title={r.title}>{r.title}</p> : null}
      <EventFacts r={r} />
      <p className="mt-1 flex flex-wrap items-center gap-1.5" title={r.history.long}>
        <span className="text-muted">History:</span><span className="font-mono">{r.history.short}</span><TestedBadge t={r.history.tested} />
        {r.history.interval ? <span className="text-muted">(95%: {pc1(r.history.interval[0])}-{pc1(r.history.interval[1])})</span> : null}
        {r.setup != null ? <span className="ml-2 rounded border border-primary/50 px-1.5 py-0.5 font-mono" title={r.setupNote}>expected size ±{pc1(r.setup)} · tested</span> : <span className="ml-2 text-muted" title={r.setupNote}>no tested set-up figure</span>}
      </p>
      {r.readings.length ? (
        <ul className="mt-1 flex flex-wrap gap-1">
          {r.readings.map((x) => (
            <li key={x.key} tabIndex={0} title={`${x.note}${x.tested ? " Passed its registered test." : " Not tested yet: moves no rank."}`} className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${x.key === "dilution" ? "border-down/50 text-down" : x.on ? "border-primary/50 text-fg" : "border-border text-muted"}`}>
              {x.label} {x.value}{x.tested ? " ✓" : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {r.kind === "earnings" ? <PastLine r={r} /> : null}
      <p className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-muted">
        <span>{r.url ? <a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.source}</a> : r.source}{r.asOf ? <span title="When the source said it: the read of its calendar, or the story's publication time"> · as of {r.asOf.slice(0, 10)}</span> : null}</span>
        {(r.links ?? []).map((l) => <a key={l.url} className="underline" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}
      </p>
    </li>
  );
}

/**
 * catboll: the verdict, the days until, the options market's priced move next to the stock's own past results moves,
 * and the run-up so far. Rows stored before catboll show none of these.
 */
function EventFacts({ r }: { r: UpcomingRow }) {
  if (r.v == null && r.daysUntil == null) return null;
  const ru = r.runUp;
  return (
    <div className="mt-1 flex flex-wrap items-start gap-x-3 gap-y-1">
      {/* buys6: a catalyst rule is not the stock's BUY word (its market page and every list show that one). */}
      {r.v != null ? <span className="text-muted" title={r.why ?? undefined} data-catalyst-rule="">{catalystCall(r.v)}</span> : null}
      {r.daysUntil != null ? <span className="font-mono tabular-nums" title={`${r.sessionsAway} trading session${r.sessionsAway === 1 ? "" : "s"} after the last close`}>{r.daysUntil === 0 ? "today" : r.daysUntil === 1 ? "in 1 day" : `in ${r.daysUntil} days`} <span className="text-muted">({r.sessionsAway} session{r.sessionsAway === 1 ? "" : "s"})</span></span> : null}
      {r.opt ? (
        <span className="rounded border border-border px-1.5 py-0.5 font-mono" title={`At-the-money straddle over the price, to the first expiry after the event (${r.opt.expiry}): it covers every day to that expiry, so it is at most what options price for the event itself. Source: ${r.opt.source === "alpaca" ? "Alpaca's indicative option feed (the stock page's hourly copy)" : "the options collector's stored monthly summary"}, read ${r.opt.readAt.slice(0, 16).replace("T", " ")} UTC. A size, not a direction.`}>
          options price ±{pc1(r.opt.move)} <span className="text-muted">to {r.opt.expiry.slice(5)}</span>
          {r.kind === "earnings" && r.past?.median != null ? <span className="text-muted"> · its past reports ±{pc1(r.past.median)} median</span> : null}
        </span>
      ) : null}
      {ru ? (
        ru.started ? (
          <span className="font-mono tabular-nums" title={`Close change since ${ru.from}, ${RUNUP_SESSIONS} sessions before the event, to the last stored close.`}>
            run-up {ru.change == null ? "–" : <span className={ru.change > 0 ? "text-up" : ru.change < 0 ? "text-down" : ""}>{ru.change > 0 ? "+" : ""}{pc1(ru.change)}</span>} <span className="text-muted">since {ru.from.slice(5)}</span>
          </span>
        ) : <span className="text-[11px] text-muted">run-up window starts {ru.from}</span>
      ) : null}
    </div>
  );
}

/** This stock's own past results days with the two-session move size around each (catalysts6). Size, not direction. */
function PastLine({ r }: { r: UpcomingRow }) {
  const p = r.past;
  if (!p || !p.n) return <p className="mt-0.5 text-[11px] text-muted">Past reports: no stored results filing with closes around it for {r.symbol}.</p>;
  return (
    <p className="mt-0.5 text-[11px]" title="Close before each results filing to the close after it, from the stored SEC filing list (8-K item 2.02) and stored closes. A size either way, not a direction.">
      <span className="text-muted">Its last {p.n} report{p.n === 1 ? "" : "s"}: </span>
      <span className="font-mono">median ±{pc1(p.median)}, largest ±{pc1(p.max)} ({p.maxDay})</span>
      <span className="text-muted"> · {p.moves.map((m) => `${m.day.slice(2)} ±${pc1(m.size)}`).join(", ")}</span>
    </p>
  );
}

const KIND_LETTER: Partial<Record<CompanyKind, string>> = { earnings: "E", "fda-decision": "F", trial: "T", "index-change": "X", lockup: "L", ipo: "I", split: "S", "ex-dividend": "D" };

/** The next five sessions, day by day (catalysts6): company dates with the watch list first, and market dates. */
function ThisWeek({ view, onOpen }: { view: CalendarView; onOpen?: Open }) {
  const [watch, toggle] = useWatch();
  const earn = view.sources.find((x) => x.id === "earnings");
  const days = useMemo(() => weekView({ rows: view.rows, market: view.market.filter((m) => !["claims", "auction"].includes(m.kind)), from: view.day, sessions: 5, watch, earningsThrough: earn?.through ?? null }), [view, watch, earn?.through]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel label="This week">
      <PanelHeader eyebrow="Catalysts · next 5 sessions" title="This week" aside={<UntestedChip note="Dated events only. History lines are size records; nothing here says which way a stock moves." />}>
        Every company date and market-wide date in the next five sessions, day by day. Starred stocks (your catalyst watch list, kept in this browser) come first. Open a day for the full rows.{" "}
        {/* fresh1: the calendar's session as a chip, amber when a newer close is due and the calendar was not rebuilt. */}
        <SessionAsOf day={view.day} />
      </PanelHeader>
      <ol className="divide-y divide-border">
        {days.map((d) => {
          const isOpen = open === d.day;
          const counts = KINDS.map((k) => [k, d.rows.filter((r) => r.kind === k).length] as const).filter(([, n]) => n);
          return (
            <li key={d.day} className="px-4 py-2 text-xs sm:px-5">
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : d.day)} className="flex w-full flex-wrap items-baseline gap-x-2 text-left">
                <span className="w-24 font-mono font-semibold">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} {d.day.slice(5)}</span>
                <span>{d.rows.length ? `${d.rows.length} company date${d.rows.length === 1 ? "" : "s"}` : "no company date"}</span>
                <span className="text-muted">{counts.map(([k, n]) => `${n} ${KIND_LABEL[k].replace(" (estimated)", "").toLowerCase()}`).join(" · ")}</span>
                <span className="ml-auto text-primary">{isOpen ? "hide" : d.rows.length ? "show" : ""}</span>
              </button>
              {d.market.length ? <p className="mt-0.5 text-muted">Market: {d.market.map((m) => m.title).join(" · ")}</p> : null}
              {d.empty ? <p className="mt-0.5 text-muted">{d.empty}</p> : (
                <p className="mt-1 flex flex-wrap gap-1">
                  {d.rows.slice(0, isOpen ? d.rows.length : 12).map((r) => (
                    <span key={`${r.symbol}:${r.kind}`} className={`rounded border px-1 font-mono ${watch.has(r.symbol) ? "border-primary/60" : "border-border"}`} title={`${r.name || r.symbol}: ${KIND_LABEL[r.kind]}${r.title ? `, ${r.title}` : ""} (${r.confidence})`}>
                      {onOpen && !r.symbol.startsWith("CIK") ? <button type="button" className="cell-tap hover:underline" onClick={() => onOpen(r.symbol)}>{r.symbol}</button> : r.symbol} <span className="text-muted">{KIND_LETTER[r.kind] ?? "?"}</span>
                    </span>
                  ))}
                  {!isOpen && d.rows.length > 12 ? <span className="text-muted">+{d.rows.length - 12} more</span> : null}
                </p>
              )}
              {isOpen && d.rows.length ? <ol className="mt-2 divide-y divide-border rounded border border-border">{d.rows.map((r) => <RowLine key={`${r.symbol}:${r.kind}:${r.title}`} r={r} watched={watch.has(r.symbol)} toggle={toggle} onOpen={onOpen} />)}</ol> : null}
            </li>
          );
        })}
      </ol>
      <p className="border-t border-border px-4 py-2 text-[11px] text-muted sm:px-5">E earnings · T trial completion · L lock-up end (estimated) · I IPO may price · S split · D ex-dividend. Built {view.builtAt.slice(0, 16).replace("T", " ")} UTC.</p>
    </Panel>
  );
}

function CalendarGrid({ rows, from, onOpen }: { rows: UpcomingRow[]; from: string; onOpen?: Open }) {
  const weeks = calendarGrid(rows, from, 6);
  return (
    <div className="overflow-x-auto px-4 py-3 sm:px-5">
      <table className="w-full min-w-[720px] table-fixed border-collapse text-[11px]">
        <thead><tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <th key={d} className="border-b border-border p-1 text-left font-medium text-muted">{d}</th>)}</tr></thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w[0].day} className="align-top">
              {w.map((c) => (
                <td key={c.day} className={`h-20 border border-border p-1 ${c.day < from ? "text-muted grayscale" : ""}`}>
                  <div className="font-mono text-muted">{c.day.slice(5)}</div>
                  {c.rows.slice(0, 6).map((r) => (
                    <div key={r.symbol + r.kind} className="truncate" title={`${r.symbol}: ${KIND_LABEL[r.kind]}. ${r.history.long}`}>
                      {onOpen ? <button type="button" className="cell-tap font-mono hover:underline" onClick={() => onOpen(r.symbol)}>{r.symbol}</button> : <span className="font-mono">{r.symbol}</span>} <span className="text-muted">{KIND_LETTER[r.kind] ?? "?"}</span>
                    </div>
                  ))}
                  {c.rows.length > 6 ? <div className="text-muted">+{c.rows.length - 6} more</div> : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-muted">E earnings · T trial completion · L lock-up end (estimated) · I IPO may price · S split · D ex-dividend. Filters apply.</p>
    </div>
  );
}

function Upcoming({ view, onOpen }: { view: CalendarView; onOpen?: Open }) {
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortKey>("date");
  const [desc, setDesc] = useState(false);
  const [mode, setMode] = useState<"list" | "calendar">("list");
  const [watchOnly, setWatchOnly] = useState(false);
  const [optOnly, setOptOnly] = useState(false);
  const [watch, toggle] = useWatch();
  const rows = useMemo(() => sortRows(filterRows(view.rows, { ...f, watch: watchOnly ? watch : null }, view.day).filter((r) => !optOnly || !!r.opt), sort, desc), [view, f, sort, desc, watch, watchOnly, optOnly]);
  const [limit, setLimit] = useState(100);
  const kindsOn = f.kinds ?? new Set(KINDS);
  const setKind = (k: CompanyKind) => {
    const next = new Set(kindsOn);
    if (next.has(k)) next.delete(k); else next.add(k);
    setF({ ...f, kinds: next.size === KINDS.length ? null : next });
  };
  const sel = "min-h-9 rounded-md border border-border bg-bg px-2 text-xs";
  return (
    <Panel label="Upcoming catalysts">
      <PanelHeader eyebrow={`Catalysts · next ${f.maxDays} days`} title="Upcoming catalysts" aside={<UntestedChip note="Each row says what history records for its kind of event and which readings passed a test. Untested readings move nothing. Size either way, not a direction." />}>
        Every dated company event the site stores: earnings, trial completions matched to listed sponsors, IPOs about to price and estimated lock-up ends, splits and ex-dividend days. History shows how often events of that kind came with a big move; a size record, never a call on which way.{" "}
        <SessionAsOf day={view.day} />
      </PanelHeader>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 sm:px-5">
        {KINDS.map((k) => (
          <label key={k} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={kindsOn.has(k)} onChange={() => setKind(k)} />{KIND_LABEL[k].replace(" (estimated)", "")}</label>
        ))}
        <select aria-label="Days ahead" className={sel} value={f.maxDays} onChange={(e) => setF({ ...f, maxDays: Number(e.target.value) })}>
          {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>next {d} days</option>)}
        </select>
        <select aria-label="Price band" className={sel} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value as PriceBand })}>
          <option value="all">any price</option><option value="u1">under $1</option><option value="1to5">$1-$5</option><option value="5to10">$5-$10</option><option value="10plus">$10+</option>
        </select>
        <select aria-label="Market cap" className={sel} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value as CapBand })}>
          <option value="all">any size</option><option value="micro">under $300M</option><option value="small">$300M-$2B</option><option value="mid">$2B-$10B</option><option value="large">$10B+</option>
        </select>
        <select aria-label="Sector" className={sel} value={f.sector ?? ""} onChange={(e) => setF({ ...f, sector: e.target.value || null })}>
          <option value="">every sector</option>
          {view.sectors.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input aria-label="Ticker or name" placeholder="ticker or name" className={`${sel} w-32`} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={watchOnly} onChange={(e) => setWatchOnly(e.target.checked)} />starred only ({watch.size})</label>
        <label className="flex items-center gap-1 text-xs" title="Rows with a stored options move to an expiry after the event"><input type="checkbox" checked={optOnly} onChange={(e) => setOptOnly(e.target.checked)} />has options expected move ({view.extras?.withOptions ?? view.rows.filter((r) => r.opt).length})</label>
        <select aria-label="Sort" className={sel} value={`${sort}:${desc ? "d" : "a"}`} onChange={(e) => { const [k, d] = e.target.value.split(":"); setSort(k as SortKey); setDesc(d === "d"); }}>
          <option value="date:a">soonest first</option><option value="history:d">largest history share</option><option value="setup:d">largest expected size (tested)</option><option value="symbol:a">ticker A-Z</option><option value="price:a">price low-high</option>
        </select>
        <div className="ml-auto flex gap-1">
          <button type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")} className={`${sel} ${mode === "list" ? "border-primary text-primary" : ""}`}>List</button>
          <button type="button" aria-pressed={mode === "calendar"} onClick={() => setMode("calendar")} className={`${sel} ${mode === "calendar" ? "border-primary text-primary" : ""}`}>Calendar</button>
          <CsvButton name={`catalysts-${view.day}`} header={CSV_HEADER} rows={csvRows(rows)} />
        </div>
      </div>
      <p className="px-4 pt-2 text-xs text-muted sm:px-5">{rows.length.toLocaleString("en-US")} of {view.rows.length.toLocaleString("en-US")} company dates. Built {view.builtAt.slice(0, 16).replace("T", " ")} UTC from the site&apos;s stores.</p>
      <VerdictNote view={view} />
      {mode === "calendar" ? <CalendarGrid rows={rows} from={view.day} onOpen={onOpen} /> : rows.length ? (
        <>
          <ol className="divide-y divide-border">{rows.slice(0, limit).map((r) => <RowLine key={`${r.symbol}:${r.kind}:${r.date}:${r.title}`} r={r} watched={watch.has(r.symbol)} toggle={toggle} onOpen={onOpen} />)}</ol>
          {rows.length > limit ? <button type="button" className="m-4 text-xs text-primary underline" onClick={() => setLimit(limit + 200)}>Show more ({rows.length - limit} left)</button> : null}
        </>
      ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">{view.rows.length ? `No company date matches these filters (${view.rows.length.toLocaleString("en-US")} stored in all); widen the days ahead or clear a filter.` : "No company date is stored yet: see Data status for which calendar has been read."}</p>}
      {view.notes.length ? <div className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">{view.notes.map((n) => <p key={n}>{n}</p>)}</div> : null}
      <MarketDates view={view} days={f.maxDays} sector={f.sector} />
    </Panel>
  );
}

/** catboll: why no row is a BUY call, the records behind it, and every kind of event with its count or why it is empty. */
function VerdictNote({ view }: { view: CalendarView }) {
  return (
    <div className="space-y-2 px-4 pt-2 text-xs sm:px-5">
      <p>
        No catalyst rule has a passing record for direction (the tested size score says how big, not which way), so no date here is a BUY call. A stock&apos;s own reading is on its page.
      </p>
      <VerdictLines ids={[SETUP_LIFT_ID, SIZE_ID, CALENDAR_FORWARD_ID]} intro="The records behind the verdicts (from the register, as the test ledger reads them):" />
      {view.kinds?.length ? (
        <details>
          <summary className="cursor-pointer text-muted">Every kind of event: {view.kinds.filter((k) => k.rows).length} with rows, {view.kinds.filter((k) => !k.rows).length} empty (and why)</summary>
          <ul className="mt-1 space-y-0.5">
            {view.kinds.map((k) => <li key={k.kind}><span className="font-medium">{k.label}</span>: {k.rows ? `${k.rows.toLocaleString("en-US")}` : <span className="text-muted">none. {k.why}</span>}</li>)}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function MarketDates({ view, days, sector = null }: { view: CalendarView; days: number; sector?: string | null }) {
  const until = new Date(Date.parse(`${view.day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const list = view.market.filter((m) => m.date <= until && !["market-holiday", "half-day", "claims", "auction"].includes(m.kind) && (!sector || !m.sectors || m.sectors.includes("all") || m.sectors.includes(sector)));
  return (
    <details className="border-t border-border px-4 py-2 text-xs sm:px-5">
      <summary className="cursor-pointer text-muted">Market-wide and sector dates in this window ({list.length}): Fed, inflation and jobs reports, index and expiry days, FDA committees</summary>
      <ul className="mt-2 space-y-0.5">{list.map((m) => <li key={`${m.date}:${m.kind}:${m.title}`}><span className="font-mono text-muted">{m.date}</span> {m.title}{m.sectors?.length ? <span className="ml-1 rounded border border-border px-1">{m.sectors.map((x) => (x === "all" ? "whole market" : x)).join(", ")}</span> : null} <span className="text-muted">({m.scope}; {m.source})</span></li>)}</ul>
    </details>
  );
}

function Just({ onOpen }: { onOpen?: Open }) {
  const fn = useServerFn(loadCatalysts5JustFn);
  const got = useLoad(() => fn());
  const rows: JustRow[] = got?.rows ?? [];
  return (
    <Panel label="Just happened">
      <PanelHeader eyebrow="Catalysts · last 72 hours" title="Just happened" aside={<UntestedChip note="Events from SEC filings, the catalyst identifier and small-company deals, with the move since the close before. What history says is a size record; no call on what comes next." />}>
        Company events of the last 72 hours, largest move first, with the close before the event, the newest close, and what events of the same kind did before.<SecHoldNote />
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : !got.rows ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got.unavailable}</p> : rows.length ? (
        <ul className="divide-y divide-border">
          {rows.slice(0, 150).map((r) => (
            <li key={`${r.symbol}:${r.label}:${r.day}`} className="px-4 py-2 text-xs sm:px-5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="w-20 font-mono text-muted">{r.day}</span>
                <Sym s={r.symbol} onOpen={onOpen} />
                <span className="rounded border border-border px-1.5 py-0.5">{r.label}</span>
                <span className="text-muted">{r.url ? <a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.source}</a> : r.source}</span>
                {r.move != null ? <span className={`ml-auto font-mono tabular-nums ${r.move > 0 ? "text-up" : r.move < 0 ? "text-down" : "text-muted"}`}>{r.move > 0 ? "+" : ""}{pc1(r.move)} since</span> : <span className="ml-auto text-muted">no close yet</span>}
              </div>
              {r.title ? <p className="mt-0.5 truncate text-muted" title={r.title}>{r.title}</p> : null}
              <p className="mt-0.5 text-muted">{r.history}</p>
            </li>
          ))}
        </ul>
      ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">No company event stored for the last 72 hours.</p>}
    </Panel>
  );
}

function HistoryExplorer({ onOpen }: { onOpen?: Open }) {
  const s = catalysts5Study;
  const [type, setType] = useState<string>("");
  return (
    <>
      <Panel label="Past explosions and what came before">
        <PanelHeader eyebrow="Catalysts · history" title="Past explosions and what came before them" aside={<UntestedChip note={`Registered before any outcome: ${s.registered[0]} and ${s.registered[1]}, with two addenda. Judged once on the first complete run.`} />}>
          An explosion here is a close at least {Math.round((RULE.e5.ratio - 1) * 100)}% above the lowest of the 5 closes before it (also reported: +50% in one session, a double within 20 sessions). For each kind of event the study counts how often such a run began within {RULE.window} sessions, against stocks the same price on the same days without that event.
        </PanelHeader>
        {s.status !== "scored" ? (
          <div className="space-y-2 px-4 py-3 text-sm text-muted sm:px-5">
            <p>Not run yet. The study is written down and scored in GitHub Actions against the deployed stores (SEC filing lists since 2019, small-company deals, insider buys, halts, short interest, House trades, Marketstack and stored closes; delisted names are not read). Its first run is its verdict.</p>
            <p>Until then the only measured catalyst is the earnings report, below.</p>
          </div>
        ) : (
          <>
            <p className="px-4 pt-3 text-xs text-muted sm:px-5">Run {s.ranAt.slice(0, 10)} on {s.totals.symbols.toLocaleString("en-US")} stocks ({Object.entries(s.totals.bySource).map(([k, v]) => `${k === "ms" ? "Marketstack 15 years" : k === "cd" ? "stored closes" : k} ${v}`).join(", ")}), {s.totals.firstDay} to {s.totals.lastDay}; {s.totals.onsets.e5.toLocaleString("en-US")} explosions; {s.totals.splitDropped} dropped as split errors. Today&apos;s listings only (delisted names are not read): runs that ended in collapse and delisting are undercounted.</p>
            <div className="overflow-x-auto px-4 py-3 sm:px-5">
              <table className="w-full min-w-[760px] text-xs">
                <thead><tr className="text-left text-muted">{["Event", "N", "Runs after", "Matched stocks", "Lift (95%)", "Lead (sessions)", "Median peak", "Verdict"].map((h) => <th key={h} className="border-b border-border p-1 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {[...s.types].sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0)).map((t) => (
                    <tr key={t.type} className="border-b border-border/50">
                      <td className="p-1">{t.label}</td>
                      <td className="p-1 font-mono tabular-nums">{t.n.toLocaleString("en-US")}</td>
                      <td className="p-1 font-mono tabular-nums">{pc1(t.hitRate)}</td>
                      <td className="p-1 font-mono tabular-nums">{pc1(t.n ? t.expected / t.n : null)}</td>
                      <td className="p-1 font-mono tabular-nums">{t.lift != null ? `${t.lift.toFixed(1)}x` : "–"}{t.interval ? ` (${t.interval[0].toFixed(1)}-${t.interval[1].toFixed(1)})` : ""}</td>
                      <td className="p-1 font-mono tabular-nums">{t.leadMedian ?? "–"}</td>
                      <td className="p-1 font-mono tabular-nums">{pc(t.peakMedian)}</td>
                      <td className="p-1">{t.verdict}{t.controlNear ? <span className="text-muted" title="Events whose matched stocks came from the +-20-session rule (registered addendum)"> · {t.controlNear} near</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border px-4 py-3 text-xs sm:px-5">
              <p className="font-medium">What came before the explosions (descriptive, not a test)</p>
              <p className="mt-1 text-muted">{pc(s.backward.onsets ? s.backward.noEvent / s.backward.onsets : null)} of {s.backward.onsets.toLocaleString("en-US")} explosions had no stored event at all in the 20 sessions before: the stores do not see press releases or social posts.</p>
              <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
                {[...s.backward.rows].filter((r) => r.onsetShare > 0).sort((a, b) => b.onsetShare - a.onsetShare).map((r) => (
                  <li key={r.type}>{r.label}: <span className="font-mono">{pc1(r.onsetShare)}</span> <span className="text-muted">vs {pc1(r.controlShare)} of matched days</span></li>
                ))}
              </ul>
            </div>
            <div className="border-t border-border px-4 py-3 text-xs sm:px-5">
              <label className="flex items-center gap-2">Browse the largest explosions{" "}
                <select aria-label="Preceding event" className="min-h-9 rounded-md border border-border bg-bg px-2" value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="">any preceding event</option>
                  {s.types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
                </select>
              </label>
              <ul className="mt-2 divide-y divide-border/50">
                {s.backward.sample.filter((o) => !type || o.before.some((b) => b.type === type)).slice(0, 100).map((o) => (
                  <li key={o.s + o.day} className="py-1">
                    <span className="font-mono text-muted">{o.day}</span> <Sym s={o.s} onOpen={onOpen} /> <span className="font-mono text-up">+{pc(o.peak)}</span> <span className="text-muted">({o.band}{o.volumeFlag ? ", volume 5x" : ""})</span>
                    <span className="text-muted"> · before: {o.before.length ? o.before.map((b) => `${b.type} ${b.sessionsBefore === 0 ? "same day" : `${b.sessionsBefore}d`}`).join(", ") : "no stored event"}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="border-t border-border px-4 py-3 text-xs sm:px-5">
              <p className="font-medium">Readings on top of an event (set-up lift)</p>
              <ul className="mt-1 space-y-0.5">
                {s.setup.map((r) => <li key={r.reading + r.population}>{r.label} ({r.population}): 25%+ move {pc1(r.hitWith)} with vs {pc1(r.hitWithout)} without, ratio {r.ratio?.toFixed(2) ?? "–"} (N {r.nWith.toLocaleString("en-US")}) · <span className={r.verdict === "passed" ? "text-up" : "text-muted"}>{r.verdict}</span></li>)}
              </ul>
            </div>
          </>
        )}
      </Panel>
      <div className="mt-4"><WhatMovesStocks /></div>
    </>
  );
}

function ForwardRecord() {
  const fn = useServerFn(loadCatalysts5TallyFn);
  const got = useLoad(() => fn());
  const t: ForwardTally | null = got?.tally ?? null;
  return (
    <Panel label="Forward record">
      <PanelHeader eyebrow="Catalysts · forward record" title="Logged before, graded after" aside={<UntestedChip note="Registered as 2026-12-14-catalysts5-calendar-forward. Judged at 1,000 graded events or on 2027-12-31; never re-scored." />}>
        Every company event dated in the next 10 sessions is written down after each close with the history figure and readings the tab showed, then graded once from the closes around the event: did it move 25% or more over two sessions?
      </PanelHeader>
      <div className="px-4 py-3 text-sm sm:px-5">
        {got === undefined ? <p className="text-muted">Loading…</p> : !t ? <p className="text-muted">{got.unavailable}</p> : !t.rows ? <p className="text-muted">No row written yet: the first rows are written after the next session&apos;s close.</p> : (
          <>
            <p>{t.rows.toLocaleString("en-US")} rows for {t.events.toLocaleString("en-US")} events since {t.firstDay}; {t.graded.toLocaleString("en-US")} graded, {t.big.toLocaleString("en-US")} moved 25%+ ({pc1(t.graded ? t.big / t.graded : null)}).</p>
            <ul className="mt-2 text-xs text-muted">{Object.entries(t.byKind).map(([k, v]) => <li key={k}>{KIND_LABEL[k as CompanyKind] ?? k}: {v.big} of {v.graded} graded moved 25%+</li>)}</ul>
            <p className="mt-2 text-xs text-muted">Not tested yet: this proves nothing until judged.</p>
          </>
        )}
      </div>
    </Panel>
  );
}

function DataStatus({ view }: { view: CalendarView }) {
  const now = Date.now();
  return (
    <Panel label="Calendar sources">
      <PanelHeader eyebrow="Catalysts · data status" title="Where each date comes from, and how fresh it is">
        Every calendar source behind this tab, when it was last read and how many dates it gave. Sources the site cannot read lawfully for free are named, not guessed.
      </PanelHeader>
      <ul className="divide-y divide-border">
        {view.sources.map((s) => {
          const age = s.readAt ? (now - Date.parse(s.readAt)) / 3600_000 : null;
          return (
            <li key={s.id} className="px-4 py-2 text-xs sm:px-5">
              <div className="flex flex-wrap items-baseline gap-x-2"><span className="font-medium">{s.name}</span><span className="text-muted">{s.rows.toLocaleString("en-US")} dates</span>{s.state ? <span className={`rounded border px-1 text-[10px] uppercase ${s.state === "read" ? "border-up/50 text-up" : s.state === "retired by rule" ? "border-border text-muted" : s.state.startsWith("held: ") ? "border-warn/50 text-warn" : "border-down/50 text-down"}`}>{s.state}</span> : null}<span className={`ml-auto ${age != null && age > 48 ? "text-down" : "text-muted"}`}>{s.readAt ? `read ${age! < 1 ? "under an hour" : `${Math.round(age!)} h`} ago` : "no read time"}{s.through ? ` · through ${s.through}` : ""}</span></div>
              <p className="mt-0.5 text-muted">{s.note}</p>
            </li>
          );
        })}
        <li className="px-4 py-2 text-xs text-muted sm:px-5">Not covered (no free, lawful source): FDA decision dates (PDUFA) and rejection letters, investor days and conferences, S&amp;P 500 additions (S&amp;P refused this site), token unlocks. Nasdaq&apos;s calendars are held: api.nasdaq.com refused this site on 2026-12-08 and is not asked until the owner clears it. Government contract awards are reported after the fact, so they appear under Just happened, not here.</li>
      </ul>
    </Panel>
  );
}

export function CatalystsTab({ onOpen }: { onOpen?: Open }) {
  const fn = useServerFn(loadCatalysts5CalendarFn);
  const got = useLoad(() => fn());
  const view = got?.view ?? null;
  const loading = <p className="px-4 py-3 text-sm text-muted">Loading…</p>;
  const missing = <p className="px-4 py-3 text-sm text-muted">{got?.unavailable ?? "The calendar could not be read."}</p>;
  return (
    <PageTabs
      param="ct"
      fallback="week"
      label="Catalysts sections"
      tabs={[{ key: "week", label: "This week" }, { key: "upcoming", label: "Upcoming", count: view?.rows.length ?? null }, { key: "just", label: "Just happened" }, { key: "search", label: "Company documents" }, { key: "history", label: "History explorer" }, { key: "record", label: "Forward record" }, { key: "status", label: "Data status" }]}
      panels={{
        week: got === undefined ? loading : view ? <ThisWeek view={view} onOpen={onOpen} /> : missing,
        upcoming: got === undefined ? loading : view ? <Upcoming view={view} onOpen={onOpen} /> : missing,
        just: <><Just onOpen={onOpen} /><CourtDockets /></>,
        search: <div className="space-y-4"><CompanyDocuments onOpen={onOpen} /><CompanyNumbers onOpen={onOpen} /><CompanySigns onOpen={onOpen} /><FilingsSearch onOpen={onOpen} /></div>,
        history: <HistoryExplorer onOpen={onOpen} />,
        record: <ForwardRecord />,
        status: got === undefined ? loading : view ? <DataStatus view={view} /> : missing,
      }}
    />
  );
}

/** The per-ticker catalyst timeline on a market page: past events with the move around each, and what is next. */
export function CatalystTimelineCard({ symbol }: { symbol: string }) {
  const fn = useServerFn(loadCatalysts5TimelineFn);
  const got = useLoad(() => fn({ data: { symbol } }), [symbol]);
  const v = got?.view;
  const items: TimelineItem[] = v?.items ?? [];
  return (
    <Panel label="Catalyst timeline">
      <PanelHeader eyebrow="Catalysts" title={`${symbol}: catalyst timeline`} aside={<UntestedChip note="Past events with the two-session move around each (close before to close after), and dated events ahead. A record, not a forecast." />}>
        What this company filed or announced, when, and how far the stock moved around it; then what is dated next.
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : !v ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got.unavailable}</p> : (
        <>
          {items.length ? (
            <ol className="max-h-96 divide-y divide-border overflow-y-auto">
              {items.map((it, i) => (
                <li key={`${it.day}:${it.kind}:${i}`} className="flex flex-wrap items-baseline gap-x-2 px-4 py-1.5 text-xs sm:px-5">
                  <span className={`w-20 font-mono ${it.when === "next" ? "text-primary" : "text-muted"}`}>{it.day}</span>
                  <span>{it.label}</span>
                  <span className="text-muted">{it.url ? <a className="underline" href={it.url} target="_blank" rel="noreferrer">{it.source}</a> : it.source}</span>
                  {it.move != null ? <span className={`ml-auto font-mono tabular-nums ${it.move > 0 ? "text-up" : it.move < 0 ? "text-down" : "text-muted"}`}>{it.move > 0 ? "+" : ""}{pc1(it.move)}</span> : null}
                </li>
              ))}
            </ol>
          ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">No stored event for {symbol}.</p>}
          <div className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
            {v.explosions.length ? <p>Runs of +50% within 5 sessions in the stored closes: {v.explosions.slice(0, 8).map((e) => `${e.day} (+${pc(e.gain)})`).join(", ")}.</p> : <p>No +50% run in the stored closes.</p>}
            {v.notes.map((n) => <p key={n}>{n}</p>)}
          </div>
        </>
      )}
    </Panel>
  );
}

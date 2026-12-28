// "All stocks under $10" (under10all stage B, 2026-12-12): the Under $10 tab's wide list. Every US common stock and
// ADR whose last close is under $10, one row each in the shared windowed table; a row opens the growth card (the one
// component, growth-card.tsx) in the drawer. A separate list from the tab's tested lists: rules in src/lib/under10-wide.ts.
import { SecHoldNote } from "@/components/source-hold";
import { LaggardMark } from "@/components/laggard-mark";
import { DayNote } from "@/components/day-note";
import { SymbolCatalystTypeChip } from "@/components/catalyst-id-chips";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadUnder10Wide, type WideLoad, type WideRow } from "@/lib/under10-wide.functions";
import { ABOVE_SESSIONS, GROWTH_BANDS, NO_FILTERS, NO_SECTOR, RUNWAY_BANDS, passesWide, reportCell, securityKindOf, whyShort, type GrowthBand, type RunwayBand, type WideFilters } from "@/lib/under10-wide";
import { nextReport } from "@/lib/growth-row";
import { verdictWord } from "@/lib/rating-words";
import { newYorkNow } from "@/lib/nyse-calendar";
import { View } from "@/components/ui/page-views";
import { WindowedTable } from "@/components/ui/windowed-table";
import { DetailDrawer } from "@/components/ui/detail-drawer";
import { CsvButton } from "@/components/ui/csv-button";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { BuysOnlyToggle, SignalCellView, StockBuyState, StockLinks, buysOnly, useSignalCells } from "@/components/signals-today";
import { noBuysHere } from "@/lib/buys6/shown";
import { nextSort, sortRows, type SortDir, type SortValue } from "@/components/ui/data-table-sort";
import { fmtPct, fmtUsd } from "@/components/ui/format";
import { AMBER, BADGE_LOOK } from "@/components/growth-row";
import { GrowthCardFor } from "@/components/growth-card";
import { useCatalystIndex } from "@/components/catalysts";
import { SqueezeChips, useSqueezeMap } from "@/components/squeeze-watch";
import { marketHref } from "@/lib/market-address";
// u10explode stage B (2026-12-13): setup parts, risk flags, screens and the drawer summary (under10-setup.tsx).
import { SetupCell, SetupNote, SetupScreens, SetupSummary, passesScreen, useSetupView, useSetups } from "@/components/under10-setup";
import type { ScreenKey } from "@/lib/under10-setup";

const money = (x: number) => (Number.isFinite(x) ? `$${x.toFixed(x < 2 ? 3 : 2)}` : "–");
const pct0 = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : x >= 9 ? ">10x" : fmtPct(x, 0));
/** Said on every row and under the table: no forward estimate is written for this list's companies. */
export const NO_LIVE_RECORD = "live record: not kept for this list yet";
const QUEUED = "figures not read yet (queued)";

type Col = { key: string; label: string; numeric: boolean; value: (r: WideRow) => SortValue; title?: string; right?: boolean };

const runwayValue = (r: WideRow): SortValue => (r.noBurn ? Number.MAX_SAFE_INTEGER : r.runway);
const runwayWords = (r: WideRow) => (r.st !== "ok" ? "–" : r.noBurn ? "no burn" : r.runway == null ? "not on file" : r.runway < 1 ? "under 1 quarter" : r.runway > 40 ? "40+ quarters" : `~${Math.round(r.runway)} quarter${Math.round(r.runway) === 1 ? "" : "s"}`);
const sharesWords = (r: WideRow) => (r.sharesOdd ? "not comparable" : r.shares == null ? "not on file" : Math.abs(r.shares) < 0.005 ? "unchanged" : fmtPct(r.shares, 0));
const rangeWords = (r: WideRow) => (r.lo == null || r.hi == null ? "no range" : `${fmtPct(r.lo, 0)} to ${fmtPct(r.hi, 0)}`);

export function Under10Wide() {
  const fetchView = useServerFn(loadUnder10Wide);
  const [load, setLoad] = useState<WideLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView().then((l) => alive && setLoad(l)).catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const [filters, setFilters] = useState<WideFilters>(NO_FILTERS);
  const [sort, setSort] = useState<{ key: string; dir: SortDir }>({ key: "dv", dir: "desc" });
  const [open, setOpen] = useState<string | null>(null);
  const sq = useSqueezeMap();
  // tabs10: a stock outside the nightly scan reads its BUY / NOT A BUY from its Screener row (same rule, same reading).
  const listed = useMemo(() => (load?.view?.rows ?? []).map((r) => r.s), [load]);
  const signalCells = useSignalCells(listed);
  const [onlyBuys, setOnlyBuys] = useState(false);
  const setupLoad = useSetupView();
  const setups = useSetups(load?.view?.rows, setupLoad.view);
  const [screen, setScreen] = useState<ScreenKey | null>(null);
  const idx = useCatalystIndex()?.index ?? null;
  const today = newYorkNow(Date.now()).day;
  const view = load?.view ?? null;
  const reportOf = (r: WideRow) => {
    if (!r.end) return null;
    const e = idx?.recs?.[r.s]?.e;
    return nextReport(r.end, today, e ? { date: e[0], confirmed: e[2] === 1 } : null);
  };
  const cols: Col[] = [
    { key: "s", label: "Ticker", numeric: false, value: (r) => r.s },
    { key: "n", label: "Name", numeric: false, value: (r) => r.n },
    { key: "p", label: "Price", numeric: true, right: true, value: (r) => r.p, title: `The last regular-session close on the list's day; under it, now: ${NOW_HEADER_TITLE}` },
    { key: "chg", label: "Day", numeric: true, right: true, value: (r) => r.chg, title: "That session's close against the close before it" },
    { key: "sig", label: "Signal", numeric: true, value: (r) => signalCells.cells.get(r.s)?.rank ?? null, title: "BUY or NOT A BUY after the last stored close, with the reason when it is not one. Sorts BUY first. A BUY's record is beside it (hover the word)." },
    { key: "dv", label: "Dollar volume", numeric: true, right: true, value: (r) => r.dv, title: "That session's close times its volume on every US exchange" },
    { key: "yoy", label: "Revenue growth", numeric: true, right: true, value: (r) => r.yoy, title: "The latest filed quarter's revenue against the same quarter a year earlier" },
    { key: "pGrow", label: "Growth to continue", numeric: true, value: (r) => r.pGrow, title: "The card's reading of whether revenue growth continues, with its test badge. Sorts by the chance that next quarter beats a year ago." },
    { key: "hi", label: "Next quarter vs a year ago", numeric: true, value: (r) => (r.lo != null && r.hi != null ? (r.lo + r.hi) / 2 : null), title: "The range for next quarter's revenue against the same quarter a year ago (8 in 10 past cases landed inside a range drawn this way), with the range's own test badge" },
    { key: "runway", label: "Cash runway", numeric: true, value: runwayValue, title: "Cash over the latest quarter's operating outflow. Ignores debt and money the company could raise." },
    { key: "shares", label: "Shares in a year", numeric: true, right: true, value: (r) => r.shares, title: "Change in shares outstanding over about a year, from SEC filings. A change over +1,000% is a split or a change of units between two filings, not new shares: it reads \"not comparable\" and is left out of sorts and filters." },
    { key: "setup", label: "Setup", numeric: true, value: (r) => setups.get(r.s)?.setup.net ?? null, title: "Six stated parts (business, share count, price trend, squeeze fuel, report ahead, insider buying), each for, against, neutral or not read; sorts by parts for minus parts against. Untested: a count, not a score. Avoid flags in amber." },
    { key: "sq", label: "Squeeze", numeric: true, value: (r) => sq?.get(r.s)?.score ?? null, title: "The short squeeze watch's reading, where it scored the stock this session" },
    { key: "rep", label: "Next report", numeric: false, value: (r) => reportOf(r)?.date ?? null },
    // tabs7: since when the list has had the stock under $10 (its own daily record; "before" its first day for those
    // already under then). Sorts newest first when descending.
    { key: "since", label: "Under $10 since", numeric: false, value: (r) => r.since ?? "", title: "The first session of this stretch under $10 on the list's own daily record; stocks already under $10 when the record began read 'before' its first day" },
  ];
  const sectors = useMemo(() => [...new Set((view?.rows ?? []).map((r) => r.sec).filter(Boolean))].sort(), [view]);
  const shown = useMemo(() => {
    const kept = (view?.rows ?? []).filter((r) => passesWide(r, filters) && passesScreen(setups.get(r.s), screen));
    const rows = onlyBuys ? buysOnly(kept, (r) => r.s, signalCells.cells) : kept;
    const col = cols.find((c) => c.key === sort.key) ?? cols.find((c) => c.key === "dv")!;
    return sortRows(rows, col.value, sort.dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, filters, sort, sq, idx, setups, screen, signalCells, onlyBuys]);
  const at = open ? shown.findIndex((r) => r.s === open) : -1;
  const openRow = at >= 0 ? shown[at] : null;
  const c = view?.counts ?? null;
  const n = (x: number) => x.toLocaleString("en-US");
  const set = (patch: Partial<WideFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const filtered = filters !== NO_FILTERS && JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <View k="wide">
      <section className="rounded-xl border border-border bg-surface p-4" data-testid="under10-wide">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">All stocks under $10{c ? ` (${n(c.under)} names)` : load === undefined ? <span aria-hidden="true" className="invisible"> (0,000 names)</span> : ""}</h2>
          <Pill tone="muted" title="This list has no rule and no test of its own: it is every stock under $10, with each company's growth card.">not a tested list</Pill>
        </div>
        <p className="mt-1 text-sm text-muted">
          Every US common stock and ADR whose last close is under $10, with its growth card. A stock that falls under $10 joins that session; one that rises to $10 or more stays for {ABOVE_SESSIONS} sessions marked &quot;now above $10&quot;, then leaves. Press a row for the whole card.
        </p>
        <p className="mt-1 text-xs text-muted">
          Most names here can never read {verdictWord("stocks-wide", true)}: the stock rule needs $5 a share and $20M of trading a day. The other sub-tabs (Growing revenue, Early revenue, With good news, Price flags) are the tested lists, each with its own rule and forward record. The revenue-growth reading on each row carries the badges of its history test; its {NO_LIVE_RECORD} (the live record is written only for the tested lists&apos; companies).
        </p>
        <StockBuyState read={signalCells} className="mt-1" />
        {load === undefined && <p className="mt-3 min-h-[100dvh] text-sm text-muted">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The list did not load.</p>}
        {load && !view && <p className="mt-3 text-sm text-muted">{load.unavailable ? `The list is not available right now: ${load.unavailable}` : "The list has not been built yet: it is built on the server from the first whole day's listing after this was added, and fills in from then."}</p>}
        {view && c && (
          <>
            <p className="mt-2 text-xs text-muted" data-testid="under10-wide-counts">
              From the {view.day} close: {n(c.under)} under $10, {n(c.above)} now above $10, {n(c.newThisWeek)} new this week. {n(c.withQuarters)} have SEC quarters on file, {n(c.complete)} cards are complete (a usable revenue history and the latest report&apos;s evidence read), {n(c.noQuarters)} have no usable quarters (funds are left out; foreign filers and new listings say why), {n(c.unread)} are not read yet. Companies are read from the SEC on the server, the most traded first, up to 40 a pass twice an hour. List kept since {view.started}; table built {view.at.slice(0, 16).replace("T", " ")} UTC.<SecHoldNote />
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <select value={filters.sector} onChange={(e) => set({ sector: e.target.value })} aria-label="Sector" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
                <option value="">Every sector</option>
                {sectors.map((s) => (<option key={s} value={s}>{s}</option>))}
                {(view?.rows ?? []).some((r) => !r.sec) && <option value={NO_SECTOR}>No sector on file ({n((view?.rows ?? []).filter((r) => !r.sec).length)})</option>}
              </select>
              <select value={filters.growth} onChange={(e) => set({ growth: e.target.value as GrowthBand })} aria-label="Revenue growth" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
                {GROWTH_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
              </select>
              <select value={filters.runway} onChange={(e) => set({ runway: e.target.value as RunwayBand })} aria-label="Cash runway" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
                {RUNWAY_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
              </select>
              {([["hasRevenue", "Has revenue"], ["newOnly", "New this week"], ["hideDerivatives", "Hide warrants, rights and units"]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={filters[k]} onClick={() => set({ [k]: !filters[k] })} className={`min-h-8 rounded-full border px-2 ${filters[k] ? "border-primary bg-primary/15 text-fg" : "border-border text-muted"}`}>
                  {label}
                </button>
              ))}
              <BuysOnlyToggle on={onlyBuys} onChange={setOnlyBuys} />
              <input type="search" value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Search symbol or name" aria-label="Search the list" className="min-h-8 w-full rounded-md border border-border bg-surface px-2 sm:w-52" />
              {(filtered || screen || onlyBuys) && <button type="button" onClick={() => { setFilters(NO_FILTERS); setScreen(null); setOnlyBuys(false); }} className="min-h-8 text-muted underline decoration-border underline-offset-2 hover:text-fg">Clear filters</button>}
              <span className="ml-auto flex items-center gap-2">
                <span className="text-muted">{n(shown.length)} of {n(view.rows.length)}</span>
                <CsvButton
                  name={`under-10-all-${view.day}`}
                  header={["Ticker", "Name", "Sector", "Price", "Day change", "Dollar volume", "Revenue growth (yoy)", "Latest quarter", "Growth to continue", "Chance next quarter beats a year ago", "Chance badge", "Expected low", "Expected high", "Range badge", "Runway (quarters)", "No cash burn", "Shares in a year", "Setup parts for", "Setup parts against", "Setup parts read", "Avoid flag", "Risk flags", "Squeeze score", "Next report", "Under $10 since", "Now above $10 since", "Figures"]}
                  rows={shown.map((r) => [r.s, r.n, r.sec, r.p, r.chg, r.dv, r.yoy, r.end, r.verdict, r.pGrow, r.badge, r.lo, r.hi, r.rangeBadge, r.runway, r.noBurn ? "yes" : "", r.shares, setups.get(r.s)?.setup.nFor ?? "", setups.get(r.s)?.setup.nAgainst ?? "", setups.get(r.s)?.setup.nRead ?? "", setups.get(r.s)?.setup.avoid == null ? "" : setups.get(r.s)!.setup.avoid ? "yes" : "no", (setups.get(r.s)?.setup.flags ?? []).map((f) => f.text).join("; "), sq?.get(r.s)?.score ?? "", reportOf(r)?.date ?? "", r.since ?? `before ${view.started}`, r.above ?? "", r.st === "ok" ? "on file" : r.st === "unread" ? QUEUED : "no usable quarters"])}
                />
              </span>
            </div>
            <SetupScreens setups={setups} screen={screen} onScreen={setScreen} view={setupLoad.view} />
            <div className="mt-2">
              <WindowedTable
                rows={shown}
                colSpan={cols.length}
                label="All stocks under $10"
                tableClass="w-full text-xs"
                head={
                  <thead className="sticky top-0 z-10 bg-surface">
                    <tr className="text-left text-muted">
                      {cols.map((col) => (
                        <th key={col.key} scope="col" aria-sort={sort.key === col.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`whitespace-nowrap border-b border-border py-1 pr-3 font-medium ${col.right ? "text-right" : ""}`}>
                          <button type="button" title={col.title} onClick={() => setSort((s) => nextSort(s, col.key, col.numeric))} className="min-h-8 hover:text-fg">
                            {col.label}{sort.key === col.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                }
                renderRow={(r) => {
                  const b = r.badge ? BADGE_LOOK[r.badge] : null;
                  const rb = r.rangeBadge ? BADGE_LOOK[r.rangeBadge] : null;
                  const rep = reportOf(r);
                  const look = r.firm ? (r.tone === "supports" ? "text-up" : r.tone === "warns" ? "text-down" : "") : "";
                  return (
                    <tr key={r.s} onClick={() => setOpen(r.s)} className="cursor-pointer border-b border-border align-top hover:bg-primary/5">
                      <td className="whitespace-nowrap py-1.5 pr-3">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(r.s); }} aria-label={`${r.s}: open the growth card`} className="cell-tap font-mono font-semibold text-fg underline decoration-border underline-offset-2 hover:decoration-fg">{r.s}</button>
                        <span className="ml-1"><StockLinks symbol={r.s} /></span>
                        <SymbolCatalystTypeChip symbol={r.s} className="ml-1" price={r.p} />
                        <LaggardMark symbol={r.s} />
                        {securityKindOf(r.s) ? <span className={`ml-1 rounded bg-warn/10 px-1 text-[10px] ${AMBER}`} title="Nasdaq's fifth letter marks this as a warrant (W), right (R) or unit (U), not a common share: it can expire worthless and trades on the share's price. Hide these with the filter above.">{securityKindOf(r.s)}</span> : null}
                        {r.isNew && <span className="ml-1 rounded bg-primary/15 px-1 text-[10px] text-fg" title={`First closed under $10 on ${r.since}`}>new under $10 since {r.since}</span>}
                        {r.above && <span className={`ml-1 rounded bg-warn/10 px-1 text-[10px] ${AMBER}`} title={`Closed at $10 or more since ${r.above}; it stays on this list for ${ABOVE_SESSIONS} sessions, then leaves.`}>now above $10</span>}
                      </td>
                      <td className="max-w-[14rem] truncate py-1.5 pr-3 text-muted" title={`${r.n}${r.sec ? ` · ${r.sec}` : ""}`}>{r.n}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">{money(r.p)}<NowCell id={r.s} inline className="block font-sans" /></td>
                      <td className={`whitespace-nowrap py-1.5 pr-3 text-right font-mono ${r.chg == null ? "text-muted" : r.chg > 0 ? "text-up" : r.chg < 0 ? "text-down" : ""}`}>{r.chgOdd ? <span title="The close is five times the close before it or more, or a fifth of it or less: a share split or a bad prior close, so no day change is shown.">split?</span> : r.chg == null ? (r.chgNote ? null : "–") : fmtPct(r.chg, 1)}<DayNote change={r.chg} note={r.chgNote} /></td>
                      <td className="whitespace-nowrap py-1.5 pr-3" onClick={(e) => e.stopPropagation()}><SignalCellView cell={signalCells.cells.get(r.s)} notRead={signalCells.notRead.get(r.s)} /></td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">{r.dv == null ? "–" : fmtUsd(r.dv, 1)}</td>
                      {r.st !== "ok" ? (
                        <td colSpan={5} className={`py-1.5 pr-3 ${r.st === "unread" ? AMBER : "text-muted"}`} title={r.why ?? undefined}>
                          {r.st === "unread" ? QUEUED : r.why?.startsWith("No recent quarterly figures") ? r.why.split(". ")[0] : "no usable quarters on file"}
                          {r.st !== "unread" && r.why && !r.why.startsWith("No recent quarterly figures") ? <span className="text-muted">: {whyShort(r.why)}</span> : null}
                        </td>
                      ) : (
                        <>
                          <td className={`whitespace-nowrap py-1.5 pr-3 text-right font-mono ${r.yoy == null ? "text-muted" : r.yoy > 0 ? "text-up" : r.yoy < 0 ? "text-down" : ""}`} title={r.end ? `Quarter to ${r.end}` : undefined}>{r.hasRev ? pct0(r.yoy) : "no revenue"}</td>
                          <td className="min-w-[13rem] py-1.5 pr-3">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className={look}>{r.verdict ?? "–"}</span>
                              {b && r.pGrow != null && <Pill tone={b.tone} title="The test badge of the chance that revenue keeps growing (its history test)">{`${Math.round(r.pGrow * 100)} in 100 · ${b.label}`}</Pill>}
                            </span>
                            <span className="block text-[10px] text-muted">{NO_LIVE_RECORD}</span>
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3">
                            <span className="flex items-center gap-1.5">
                              <span className="font-mono">{rangeWords(r)}</span>
                              {rb && r.lo != null && <Pill tone={rb.tone} title="The expected range's own test badge">{rb.label}</Pill>}
                            </span>
                            {r.clash && <span className={`block text-[10px] ${AMBER}`} title="The chance and the range are two separate estimates of the same thing (next quarter's revenue against the same quarter a year ago) and here they point opposite ways. Open the row: the card says which of the two passed its test.">disagrees with the chance: open the card</span>}
                          </td>
                          <td className={`whitespace-nowrap py-1.5 pr-3 ${r.noBurn ? "text-up" : r.runway != null && r.runway < 4 ? "text-down" : ""}`}>{runwayWords(r)}</td>
                          <td className={`whitespace-nowrap py-1.5 pr-3 text-right font-mono ${r.shares != null && r.shares > 0.2 ? "text-down" : ""}`}>{sharesWords(r)}</td>
                        </>
                      )}
                      <td className="py-1.5 pr-3 text-[11px]"><SetupCell x={setups.get(r.s)} /></td>
                      <td className="py-1.5 pr-3" onClick={(e) => e.stopPropagation()}><SqueezeChips symbol={r.s} map={sq} /></td>
                      <td className={`whitespace-nowrap py-1.5 pr-3 ${rep?.late ? AMBER : "text-muted"}`} title={rep ? `${rep.text} (${rep.basis})` : undefined}>{reportCell(rep)}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-xs">{r.since ?? <span className="font-sans text-muted">before {view.started}</span>}{r.isNew && <span className="ml-1 font-sans text-[10px] text-primary">new</span>}</td>
                    </tr>
                  );
                }}
              />
              {shown.length === 0 && <p className="mt-2 text-sm text-muted">{onlyBuys ? noBuysHere(signalCells) : "No stock on the list matches these filters."}</p>}
            </div>
            <SetupNote view={setupLoad.view} />
            <p className="mt-2 text-xs text-muted">
              Prices are the regular-session close of {view.day} from the day&apos;s listing; dollar volume is that close times the session&apos;s volume on every exchange. Revenue growth is the latest filed quarter against the same quarter a year earlier, from the company&apos;s SEC filings. &quot;Growth to continue&quot; is the card&apos;s model reading: the chance did not pass its history test and is labelled so; the expected range passed its own. Runway is cash over the latest quarter&apos;s operating outflow. A description of filed figures with labelled estimates; no advice. {NO_LIVE_RECORD[0].toUpperCase()}{NO_LIVE_RECORD.slice(1)}.
            </p>
          </>
        )}
        {openRow && (
          <DetailDrawer
            title={`${openRow.s} · ${openRow.n}`}
            eyebrow={`All stocks under $10${openRow.above ? " · now above $10" : openRow.isNew ? ` · new under $10 since ${openRow.since}` : ""}`}
            position={`${at + 1} of ${shown.length}`}
            onClose={() => setOpen(null)}
            onStep={(by) => setOpen(shown[Math.min(shown.length - 1, Math.max(0, at + by))].s)}
          >
            <SetupSummary row={openRow} x={setups.get(openRow.s)} view={setupLoad.view} unavailable={setupLoad.unavailable} />
            <GrowthCardFor key={openRow.s} symbol={openRow.s} name={openRow.n} heading={false} />
            <p className="mt-2 text-xs text-muted">
              <a href={marketHref(openRow.s)} className="underline decoration-border underline-offset-2 hover:text-fg hover:decoration-fg">Open {openRow.s}&apos;s page</a> for its chart, filings, options and news. {NO_LIVE_RECORD[0].toUpperCase()}{NO_LIVE_RECORD.slice(1)}.
            </p>
          </DetailDrawer>
        )}
      </section>
    </View>
  );
}

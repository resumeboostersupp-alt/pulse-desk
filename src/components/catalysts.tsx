// Upcoming catalysts on the page: the next-catalyst chip for any stock row, the earnings-inside-the-window warning,
// the stock page's 30-day card, and the "Catalysts this week" calendar (Today and Live). Every list page shares one
// read of the index row (useCatalystIndex). Context only: nothing here changes a score, a range or a list. Since
// 2026-12-07 every earnings date carries its expected size (catalyst-size.ts), and the calendar ranks by it.
import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useEffect, useMemo, useState } from "react";
import { UntestedChip } from "@/components/ui/untested-chip";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { readWatch } from "@/components/watch-star";
import {
  catalystsFor,
  chipText,
  CONFIDENCE_WORD,
  daysAway,
  earningsInsideWindow,
  EARLIER_VERDICTS,
  groupByDay,
  KIND_WORD,
  nextCatalyst,
  RANGE_REGISTER_ID,
  FORWARD_REGISTER_ID,
  recordOfLite,
  UNTESTED,
  sizeSentence,
  type Catalyst,
} from "@/lib/catalysts";
import { loadCatalystIndexFn, loadCatalystSizeTallyFn, loadStockCatalystsFn, type CatalystIndexLoad, type StockCatalystsLoad } from "@/lib/catalysts.functions";
import { catalystRangeResults } from "@/lib/catalyst-range-results";
import { EARNINGS_HEADLINE, EARNINGS_WEEKS, EARNINGS_WHY } from "@/lib/tests2/earnings-weeks";
import { catalystSizeResults } from "@/lib/catalyst-size-results";
import { mathfixA } from "@/lib/mathfix-a-results";
import { SIZE_FORWARD_ID, SIZE_HISTORY_ID, SIZE_UNTESTED, sizePartLines, expectedSize, impliedRatio, pctMove, rankBySize, type ForwardTally, type SizedEvent } from "@/lib/catalyst-size";
import type { CatalystIndex } from "@/lib/catalysts.server";
import { ReadAt } from "@/components/ui/read-at";

// ------------------------------------------------------------------ the size score's standing

const sizeRes = catalystSizeResults;
const r3 = (x: number | null) => (x == null ? "–" : x.toFixed(2));
/** Whether the history test passed (fully or in part) — then the size figures say so instead of "untested". */
export const SIZE_TESTED: boolean = String(sizeRes.verdict) !== "did not pass";
/** The short label beside every size figure. */
export const SIZE_LABEL = SIZE_TESTED ? `Size score beat 20-day volatility on history (Part A); its edge over past report moves mostly reflects general swing (Part B, see the note); options-implied moves untested` : SIZE_UNTESTED;
/** Part A, Part B with its caveat, and Part B's net check, in plain words (owner 2026-12-07: both parts visible). */
export const SIZE_PARTS = sizePartLines(sizeRes, mathfixA.catalystNet);
/** The long label, for tooltips and method folds. */
export const SIZE_NOTE = SIZE_TESTED
  ? `The size score ${String(sizeRes.verdict)} its registered history test (${SIZE_HISTORY_ID}): over ${sizeRes.main.events.toLocaleString("en-US")} earnings reports in ${sizeRes.main.groups} quarters (2010 to 2026) it ranked the size of the report move with an average rank correlation of ${r3(sizeRes.main.rho.score)}, against ${r3(sizeRes.main.rho.vol)} for 20-day volatility alone and ${r3(sizeRes.main.rho.m8)} for the stock's median past report move alone. It says how big, never which way. ${SIZE_PARTS.caveat} ${SIZE_PARTS.net ?? ""} The options-implied move is shown as context and is untested. The live record (${SIZE_FORWARD_ID}) is running.`
  : `${SIZE_UNTESTED}: the size score did not pass its history test (${SIZE_HISTORY_ID}). ${sizeRes.headline}`;

// ------------------------------------------------------------------ the shared index read

let indexPromise: Promise<CatalystIndexLoad> | null = null;
let indexAt = 0;
const INDEX_KEEP_MS = 10 * 60_000;

/** The catalyst index (one kv row), read once per ten minutes for every chip on the page. */
export function useCatalystIndex(): CatalystIndexLoad | null {
  const fetchIndex = useServerFn(loadCatalystIndexFn);
  const [load, setLoad] = useState<CatalystIndexLoad | null>(null);
  useEffect(() => {
    let cancel = false;
    if (!indexPromise || Date.now() - indexAt > INDEX_KEEP_MS) {
      indexAt = Date.now();
      // clientwatch: shared by every view, so it ends at the section deadline instead of waiting for good.
      indexPromise = readWithin(fetchIndex(), "The catalyst store").catch((e: unknown) => ({ index: null, unavailable: failedWords(e, "The catalyst store could not be read.") }) as CatalystIndexLoad);
    }
    void indexPromise.then((l) => !cancel && setLoad(l));
    return () => {
      cancel = true;
    };
  }, [fetchIndex]);
  return load;
}

/** One stock's next 30 days from the index: its own company events, then market-wide and macro ones. */
export function useStockCatalystList(symbol: string): { list: Catalyst[]; read: boolean; day: string | null; loading: boolean } {
  const load = useCatalystIndex();
  return useMemo(() => {
    const idx = load?.index;
    if (!idx) return { list: [], read: false, day: null, loading: !load };
    const s = symbol.toUpperCase();
    const list = catalystsFor({ from: idx.day, rec: recordOfLite(s, idx.recs[s]), macro: idx.releases, fda: idx.fda, tag: idx.tags?.[s] ?? null, size: idx.sizes?.[s] ?? null });
    return { list, read: idx.read.includes(s), day: idx.day, loading: false };
  }, [load, symbol]);
}

const TONE: Record<Catalyst["scope"], "accent" | "muted" | "up" | "down"> = { company: "accent", sector: "muted", macro: "muted", market: "muted" };

function CatalystLine({ c, today }: { c: Catalyst; today: string }) {
  const n = daysAway(today, c.date);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1 text-sm">
      <span className="w-24 shrink-0 tabular-nums text-muted">{new Date(`${c.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</span>
      <span className="min-w-0 flex-1">
        <span className={c.scope === "company" ? "font-medium" : ""}>{c.title}</span>
        <span className="text-muted">
          {" "}· {c.time ?? "time –"} · {n <= 0 ? "today" : n === 1 ? "tomorrow" : `${n} days`} · {c.scope === "company" ? CONFIDENCE_WORD[c.confidence] : c.scope === "sector" ? "sector" : "market-wide"}
        </span>
        {c.detail ? <span className="block text-xs text-muted">{c.detail}</span> : null}
        <span className="block text-xs text-muted">
          Source: {c.url ? <a className="underline" href={c.url} target="_blank" rel="noreferrer">{c.source || KIND_WORD[c.kind]}</a> : c.source || "–"}
        </span>
      </span>
    </li>
  );
}

/**
 * The next-catalyst chip for one stock row: "Earnings Thu after close · 4 days". Tapping it folds out the full 30-day
 * list. When the stock's own dates have not been read yet the chip shows the next market-wide event and says so.
 */
export function CatalystChip({ symbol, className = "" }: { symbol: string; className?: string }) {
  const { list, read, day, loading } = useStockCatalystList(symbol);
  const [open, setOpen] = useState(false);
  if (loading) return <span className={`text-xs text-muted ${className}`}>…</span>;
  const next = nextCatalyst(list);
  if (!day || !next) return <span className={`text-xs text-muted ${className}`} title="No catalyst stored for the next 30 days">–</span>;
  const own = next.scope === "company";
  return (
    <span className={`relative inline-block max-w-full ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={`${own ? (next.size ? `${sizeSentence(symbol.toUpperCase(), next)}. ${SIZE_LABEL}.` : `${next.title} (${CONFIDENCE_WORD[next.confidence]})`) : `Market-wide: ${next.title}`}${read ? "" : ". This stock's own dates have not been read yet."} ${UNTESTED}`}
        className={`inline-flex min-h-8 max-w-full flex-wrap items-center gap-1 rounded-full border px-2 text-xs ${own ? "border-primary/50 text-fg" : "border-border text-muted"}`}
      >
        {own && next.confidence === "estimated" ? <span aria-hidden="true">≈</span> : null}
        {chipText(next, day)}
        {!own ? <span className="text-muted">{read ? " · market" : " · market (own dates –)"}</span> : null}
      </button>
      {open && (
        <span className="absolute left-0 top-full z-20 mt-1 block w-80 max-w-[85vw] rounded-lg border border-border bg-surface p-2 text-left shadow-lg">
          <span className="block text-xs font-semibold uppercase tracking-wider text-muted">{symbol} · next 30 days</span>
          <ul className="mt-1 max-h-72 overflow-auto">
            {list.slice(0, 25).map((c, i) => (
              <CatalystLine key={`${c.kind}-${c.date}-${i}`} c={c} today={day} />
            ))}
          </ul>
          <span className="mt-1 block text-xs text-muted">{UNTESTED}</span>
        </span>
      )}
    </span>
  );
}

/** The swing-trade warning for a signal row: the stock's earnings date falls inside its holding window. Untested. */
export function EarningsWindowChip({ symbol, sessions = 20, day }: { symbol: string; sessions?: number; day?: string }) {
  const load = useCatalystIndex();
  const idx = load?.index;
  if (!idx) return null;
  const rec = recordOfLite(symbol.toUpperCase(), idx.recs[symbol.toUpperCase()]);
  const where = earningsInsideWindow(rec.earnings?.date ?? null, day ?? idx.day, sessions);
  if (where !== "inside") return null;
  return (
    <Pill tone="down" title={`Earnings ${rec.earnings?.date} (${rec.earnings?.confirmed ? "confirmed" : "estimated"}) falls inside the ${sessions}-session holding window. On history, earnings weeks broke the weekly range far more often (${RANGE_REGISTER_ID}). Whether signals with earnings inside the window turn out differently is being recorded forward (${FORWARD_REGISTER_ID}). ${UNTESTED}`}>
      Earnings inside the {sessions}-session window · untested
    </Pill>
  );
}

function SizeTallyLine() {
  const fetchTally = useServerFn(loadCatalystSizeTallyFn);
  const [tally, setTally] = useState<ForwardTally | null | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    fetchTally()
      .then((l) => !cancel && setTally(l.tally))
      .catch(() => !cancel && setTally(null));
    return () => {
      cancel = true;
    };
  }, [fetchTally]);
  if (tally === undefined) return <p>Live record ({SIZE_FORWARD_ID}): loading…</p>;
  if (!tally) return <p>Live record ({SIZE_FORWARD_ID}): nothing written yet; the first rows are written after the close before the first report it covers.</p>;
  return (
    <p>
      Live record ({SIZE_FORWARD_ID}): {tally.written.toLocaleString("en-US")} reports written before the event, {tally.graded.toLocaleString("en-US")} graded ({tally.confirmed.toLocaleString("en-US")} with a confirmed date, {tally.withImplied.toLocaleString("en-US")} with an options-implied move). {tally.note}
    </p>
  );
}

/** The size score's two tested parts, visible: Part A; Part B with its caveat beside it; Part B's net check beside that. */
function SizeParts({ className = "" }: { className?: string }) {
  if (!SIZE_TESTED) return null;
  return (
    <div className={`space-y-0.5 text-xs text-muted ${className}`}>
      <p>{SIZE_PARTS.partA}</p>
      <p>
        {SIZE_PARTS.partB} <span className="text-fg">{SIZE_PARTS.caveat}</span>
      </p>
      {SIZE_PARTS.net && <p>{SIZE_PARTS.net}</p>}
    </div>
  );
}

function MethodFold() {
  const r = catalystRangeResults;
  const p = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const s = catalystSizeResults;
  return (
    <Fold lazy summary="How catalysts are found, and what they are tested for" hint="sources, confidence, tests" className="border-t border-border">
      <div className="space-y-2 text-sm text-muted">
        <p>Company dates: Nasdaq's earnings date (its vendor's estimate; marked confirmed only when Finnhub gives the same day), Nasdaq's dividend history (ex-dividend and pay dates declared by the company), Nasdaq's splits calendar, and IPO lock-up expiry worked out as the IPO date plus 180 days. Shareholder meetings are in none of these feeds and show as –.</p>
        <p>
          Expected size of an earnings report: the stock's own median move over its last up to 8 reports (from the close before the report day to the close after it, so before-the-open and after-the-close reports are measured alike), its 20-day volatility, and where the site's options collector has the stock, the options-implied move (straddle ÷ price to the first expiry after the report, which includes ordinary days too). The size score blends the first two: the stock's own history shrunk toward its volatility times {s.cFrozen ?? "–"} (the typical report-to-volatility ratio, fixed on history). The calendar ranks by it. It is a size, not a direction.
        </p>
        <p>{SIZE_NOTE} Under $10 stocks: rank correlation {r3(s.under10.rho.score)} for the score against {r3(s.under10.rho.vol)} and {r3(s.under10.rho.m8)}. On ordinary two-session windows ten sessions later (the placebo) the score did not beat volatility ({r3(s.placebo.vsVol.mean)}), so its edge is the report, not ordinary swings. {s.disclosures[0]} {s.disclosures[1]}</p>
        <SizeTallyLine />
        <p>Not covered, with the reason: S&P 500 additions and deletions (S&P Dow Jones Indices' announcements page refused this site); company drug-approval (PDUFA) dates (in no free source this site reads); investor days and conferences (no free source).</p>
        <p>Market-wide: options expiry (third Friday), quad witching and the S&P rebalance (third Friday of March, June, September, December), the Russell reconstitution (last Friday of June), the Nasdaq-100 annual reconstitution (announced the second Friday of December, effective the Monday after the third Friday), NYSE holidays and half days, the Fed's meeting table, CPI, jobs and PPI (a hand table: the labour statistics site refuses this site, so PPI dates rest on one secondary calendar and are marked estimated), weekly jobless claims, BEA's GDP and PCE dates, Census releases and Treasury note and bond auctions. Energy names add EIA's weekly oil and gas reports; farm names add USDA's WASDE; drug and biotech, medical-device and tobacco names add the FDA's advisory committee meetings for their kind of product (from the FDA's own calendar; the meeting page names the product, and the site does not match a meeting to one company).</p>
        <p>Each stock is read at most twice a day, one stock at a time with a pause; a refusal stops every Nasdaq read on this site until someone has checked.</p>
        <p>
          Tested on history ({r.registerId}): {EARNINGS_HEADLINE} {EARNINGS_WHY} In the earlier tests, {EARLIER_VERDICTS.earningsWeek} {EARLIER_VERDICTS.fomcWeek}
        </p>
        <p>
          So earnings weeks are riskier for a swing range (held {p(EARNINGS_WEEKS.held)} against {p(EARNINGS_WEEKS.other)}), but the registered widening did not repair the range, so no range or score changes. {UNTESTED} Whether board and explosive signals with earnings inside their holding window turn out differently is recorded forward ({FORWARD_REGISTER_ID}). No advice, no sizing, no orders.
        </p>
      </div>
    </Fold>
  );
}

/** The stock page's card: a 30-day timeline strip and the list. */
export function StockCatalystsCard({ symbol }: { symbol: string }) {
  const fetchOne = useServerFn(loadStockCatalystsFn);
  const [load, setLoad] = useState<StockCatalystsLoad | null>(null);
  useEffect(() => {
    let cancel = false;
    setLoad(null);
    fetchOne({ data: { symbol } })
      .then((l) => !cancel && setLoad(l))
      .catch(() => !cancel && setLoad({ view: null, unavailable: "The catalysts could not be loaded." }));
    return () => {
      cancel = true;
    };
  }, [fetchOne, symbol]);
  const view = load?.view;
  const own = view?.list.filter((c) => c.scope === "company" || c.scope === "sector") ?? [];
  const wide = view?.list.filter((c) => c.scope === "macro" || c.scope === "market") ?? [];
  return (
    <Panel label="Upcoming catalysts">
      <PanelHeader eyebrow="Next 30 days" title="Upcoming catalysts" lineage="earnings-date">
        {!load ? "Loading…" : load.unavailable ? <span className="text-down">{load.unavailable}</span> : view?.note ?? (view?.readAt ? <>Company dates <ReadAt at={view.readAt} every="3 days" from="earnings-date" />.</> : "This stock's own dates have not been read yet: –.")}
      </PanelHeader>
      {view && (
        <>
          <Timeline list={view.list} today={view.day} />
          <div className="grid gap-x-6 px-4 py-2 sm:grid-cols-2 sm:px-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">This company{view.sector ? ` · ${view.sector}` : ""}</p>
              {own.length ? <ul>{own.map((c, i) => <CatalystLine key={`o${i}`} c={c} today={view.day} />)}</ul> : <p className="py-1 text-sm text-muted">– Nothing stored for the next 30 days{view.readAt ? "" : " (not read yet)"}.</p>}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Market-wide</p>
              <ul>{wide.filter((c) => c.kind !== "claims").slice(0, 12).map((c, i) => <CatalystLine key={`w${i}`} c={c} today={view.day} />)}</ul>
            </div>
          </div>
          <p className="px-4 pb-2 text-xs text-muted sm:px-5">{UNTESTED} Earnings sizes: {SIZE_LABEL}.</p>
          <SizeParts className="px-4 pb-2 sm:px-5" />
        </>
      )}
      <MethodFold />
    </Panel>
  );
}

/** A 30-day strip with a mark per catalyst day; company days stand out. Also the shape price charts can take as markers. */
export function catalystMarkers(list: readonly Catalyst[]): Array<{ date: string; label: string; company: boolean }> {
  return list.filter((c) => c.kind !== "claims").map((c) => ({ date: c.date, label: KIND_WORD[c.kind], company: c.scope === "company" }));
}

function Timeline({ list, today, days = 30 }: { list: readonly Catalyst[]; today: string; days?: number }) {
  const marks = catalystMarkers(list);
  return (
    <div className="px-4 pt-3 sm:px-5" aria-hidden="true">
      <div className="relative h-8 rounded bg-surface-2">
        {marks.map((m, i) => {
          const x = Math.max(0, Math.min(1, daysAway(today, m.date) / days));
          return <span key={i} title={`${m.date}: ${m.label}`} className={`absolute top-1 h-6 w-1 rounded ${m.company ? "bg-primary" : "bg-muted/50"}`} style={{ left: `calc(${(x * 100).toFixed(1)}% - 2px)` }} />;
        })}
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] text-muted">
        <span>today</span>
        <span>+15 days</span>
        <span>+30 days</span>
      </div>
    </div>
  );
}

export type BigCatalyst = SizedEvent & { catalyst: Catalyst };

/**
 * Every stored company event (earnings, splits, lock-ups, ex-dividend) of the stocks the index holds within `days`,
 * each earnings date with its expected size; ranked by expected size (unknown last, by date). Pure over the index.
 */
export function bigCatalysts(idx: CatalystIndex, days: number, only?: ReadonlySet<string> | null): BigCatalyst[] {
  const out: BigCatalyst[] = [];
  for (const [s, l] of Object.entries(idx.recs)) {
    if (only && only.size && !only.has(s)) continue;
    for (const c of catalystsFor({ from: idx.day, rec: recordOfLite(s, l), days, includeMarket: false, size: idx.sizes?.[s] ?? null })) {
      if (c.scope !== "company" || c.kind === "dividend-pay") continue;
      out.push({ symbol: s, kind: c.kind, date: c.date, days: daysAway(idx.day, c.date), confidence: c.confidence, size: c.size ?? null, catalyst: c });
    }
  }
  return rankBySize(out);
}

/** The Today digest's "next big catalysts": the largest expected earnings moves in the next `days` days. */
export function useBigCatalysts(days = 3, n = 6): { list: BigCatalyst[]; day: string | null; load: CatalystIndexLoad | null } {
  const load = useCatalystIndex();
  return useMemo(() => {
    const idx = load?.index;
    if (!idx) return { list: [], day: null, load };
    return { list: bigCatalysts(idx, days).filter((e) => e.kind === "earnings" && expectedSize(e.size) != null).slice(0, n), day: idx.day, load };
  }, [load, days, n]);
}

type KindFilter = "all" | "earnings" | "lockup" | "split" | "ex-dividend";
const KIND_FILTERS: Array<[KindFilter, string]> = [["all", "All company"], ["earnings", "Earnings"], ["lockup", "Lock-ups"], ["split", "Splits"], ["ex-dividend", "Ex-dividend"]];
const SIZE_FILTERS: Array<[number, string]> = [[0, "Any size"], [0.03, "±3%+"], [0.05, "±5%+"], [0.1, "±10%+"]];

function SizeLine({ e, today }: { e: BigCatalyst; today: string }) {
  const c = e.catalyst;
  const n = daysAway(today, c.date);
  const sz = e.size;
  const ratio = impliedRatio(sz);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1 text-sm">
      <span className="w-14 shrink-0 font-mono font-medium">{e.symbol}</span>
      <span className="w-20 shrink-0 text-right font-mono tabular-nums" title={sz ? `Size score ${pctMove(sz.score)}. ${SIZE_LABEL}.` : "No size: no past reports and no stored closes"}>
        {sz?.score != null ? pctMove(sz.score) : "–"}
      </span>
      <span className="min-w-0 flex-1">
        <span>{KIND_WORD[c.kind]} {new Date(`${c.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}{c.time ? ` ${c.time}` : ""}</span>
        <span className="text-muted"> · {n <= 0 ? "today" : n === 1 ? "tomorrow" : `${n} days`} · {CONFIDENCE_WORD[c.confidence]}</span>
        {c.kind === "earnings" ? (
          <span className="block text-xs text-muted">
            {sizeSentence(e.symbol, c)}
            {ratio != null ? ` · implied ÷ typical ${ratio.toFixed(2)}` : ""}
            {sz?.close != null ? ` · last stored close $${sz.close.toFixed(2)}` : ""}
          </span>
        ) : null}
      </span>
    </li>
  );
}

/**
 * "Catalysts this week": by default the stocks' own dated events ranked by expected size (filters: kind, size, days
 * ahead, under $10), with the market-wide dates in one line; or every date by day. Filter: the watchlist, or the symbols
 * passed in (such as the board's). Used on Today and on the Live tab.
 */
export function CatalystCalendar({ days = 7, symbols, title = "Catalysts this week", todayOnly = false }: { days?: number; symbols?: readonly string[]; title?: string; todayOnly?: boolean }) {
  const load = useCatalystIndex();
  const [filter, setFilter] = useState<"mine" | "all">("mine");
  const [view, setView] = useState<"size" | "date">("size");
  const [kind, setKind] = useState<KindFilter>("all");
  const [minSize, setMinSize] = useState(0);
  const [ahead, setAhead] = useState(todayOnly ? 0 : days);
  const [under10, setUnder10] = useState(false);
  const idx = load?.index;
  const [watched, setWatched] = useState<string[]>([]);
  useEffect(() => {
    if (symbols) return;
    const read = () => setWatched(readWatch().filter((w) => w.kind === "equity").map((w) => w.symbol));
    read();
    window.addEventListener("pulse-desk-watch", read);
    return () => window.removeEventListener("pulse-desk-watch", read);
  }, [symbols]);
  const mine = useMemo(() => new Set((symbols ?? watched).map((s) => s.toUpperCase())), [symbols, watched]);
  const span = todayOnly ? 0 : ahead;
  const groups = useMemo(() => {
    if (!idx || view !== "date") return [];
    const wide = catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: span });
    const first: Catalyst[] = [];
    const rest: Catalyst[] = [];
    for (const [s, l] of Object.entries(idx.recs)) {
      if (filter === "mine" && mine.size && !mine.has(s)) continue;
      for (const c of catalystsFor({ from: idx.day, rec: recordOfLite(s, l), days: span, includeMarket: false, size: idx.sizes?.[s] ?? null })) if (c.kind === "earnings" || c.kind === "split" || c.kind === "lockup") (mine.has(s) ? first : rest).push({ ...c, title: `${s} ${c.title.charAt(0).toLowerCase()}${c.title.slice(1)}` });
    }
    const fda = (idx.fda ?? []).filter((m) => m.date >= idx.day && daysAway(idx.day, m.date) <= span).map((m) => ({ kind: "fda-adcomm" as const, scope: "sector" as const, title: `FDA: ${m.title}`, date: m.date, time: null, confidence: "scheduled" as const, source: "FDA advisory committee calendar", url: m.url }));
    return groupByDay([...wide.filter((c) => c.kind !== "claims" || todayOnly), ...fda, ...first, ...rest.slice(0, Math.max(0, 200 - first.length))]);
  }, [idx, span, filter, mine, todayOnly, view]);
  const ranked = useMemo(() => {
    if (!idx || view !== "size") return { list: [] as BigCatalyst[], total: 0, wide: [] as Catalyst[] };
    const all = bigCatalysts(idx, span, filter === "mine" && mine.size ? mine : null);
    const list = rankBySize(all, { kinds: kind === "all" ? null : [kind], minSize: minSize || null, maxDays: span, under10 });
    const wide = catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: span }).filter((c) => c.kind !== "claims" && c.kind !== "auction" && c.kind !== "census");
    return { list, total: all.length, wide };
  }, [idx, view, span, filter, mine, kind, minSize, under10]);
  const btn = (on: boolean) => `min-h-9 rounded-full border px-3 ${on ? "border-primary text-primary" : "border-border text-muted"}`;
  return (
    <Panel label={title}>
      <PanelHeader
        eyebrow={todayOnly ? "Today" : `Next ${span} days`}
        title={title}
        aside={
          <div className="flex flex-wrap gap-1 text-xs">
            {(["size", "date"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} className={btn(view === v)}>
                {v === "size" ? "Biggest expected moves" : "By date"}
              </button>
            ))}
            {mine.size
              ? (["mine", "all"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f} className={btn(filter === f)}>
                    {f === "mine" ? (symbols ? "Watchlist and board" : "Watchlist") : "Every stock read"}
                  </button>
                ))
              : null}
          </div>
        }
      >
        {!load ? "Loading…" : load.unavailable ? <span className="text-down">{load.unavailable}</span> : idx?.at ? `Earnings dates for ${idx.readCount.toLocaleString("en-US")} of ${idx.listedCount.toLocaleString("en-US")} listed stocks${idx.calendarThrough ? ` (Nasdaq's whole-market earnings calendar read through ${new Date(`${idx.calendarThrough}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })})` : ""}, stored ${new Date(idx.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${idx.refused ? "; Nasdaq refused this site, so no new dates are being read" : ""}${idx.sizeDay ? `; sizes built after the ${idx.sizeDay} close` : "; sizes not built yet"}.` : "No company dates stored yet: market-wide dates only."}
      </PanelHeader>
      {idx && view === "size" && (
        <div className="px-4 py-2 sm:px-5">
          <div className="flex flex-wrap gap-1 text-xs" role="group" aria-label="Filters">
            {KIND_FILTERS.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={btn(kind === k)}>{label}</button>
            ))}
            {SIZE_FILTERS.map(([v, label]) => (
              <button key={label} type="button" onClick={() => setMinSize(v)} aria-pressed={minSize === v} className={btn(minSize === v)}>{label}</button>
            ))}
            {!todayOnly
              ? [2, 7, 14, 30].map((d) => (
                  <button key={d} type="button" onClick={() => setAhead(d)} aria-pressed={ahead === d} className={btn(ahead === d)}>{d} days</button>
                ))
              : null}
            <button type="button" onClick={() => setUnder10((u) => !u)} aria-pressed={under10} className={btn(under10)}>Under $10</button>
          </div>
          {ranked.list.length ? (
            <ul className="mt-1 divide-y divide-border">
              {ranked.list.slice(0, 40).map((e) => <SizeLine key={`${e.symbol}-${e.kind}-${e.date}`} e={e} today={idx.day} />)}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted">– No stored company event matches{ranked.total ? ` (${ranked.total.toLocaleString("en-US")} before the filters)` : ""}.</p>
          )}
          {ranked.list.length > 40 ? <p className="text-xs text-muted">The 40 largest of {ranked.list.length.toLocaleString("en-US")} shown.</p> : null}
          {ranked.wide.length ? (
            <p className="mt-2 text-xs text-muted">
              Market-wide in these days: {ranked.wide.slice(0, 10).map((c) => chipText(c, idx.day)).join("; ")}.
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted">Size = expected move either way on the report, never a direction. Under $10 uses the last stored close.</p>
          <SizeParts className="mt-1" />
        </div>
      )}
      {idx && view === "date" && (
        <div className="divide-y divide-border">
          {groups.length ? (
            groups.map((g) => (
              <div key={g.date} className="px-4 py-2 sm:px-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {new Date(`${g.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" })}
                  {g.date === idx.day ? " · today" : ""}
                </p>
                <ul>
                  {g.items.map((c, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2 py-0.5 text-sm">
                      <span className="w-24 shrink-0 text-xs tabular-nums text-muted">{c.time ?? "–"}</span>
                      <span className="min-w-0 flex-1">
                        {c.title}
                        {c.scope === "company" ? <span className="text-muted"> · {CONFIDENCE_WORD[c.confidence]}</span> : null}
                      </span>
                      <Pill tone={TONE[c.scope]}>{c.scope === "company" ? "company" : c.scope === "sector" ? "sector" : "market-wide"}</Pill>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <p className="px-4 py-3 text-sm text-muted sm:px-5">– Nothing scheduled{todayOnly ? " today" : ""}.</p>
          )}
        </div>
      )}
      <p className="px-4 pb-2 pt-1 text-xs text-muted sm:px-5">Consensus figures for economic releases are not free to read and show as –. <UntestedChip /></p>
      <MethodFold />
    </Panel>
  );
}

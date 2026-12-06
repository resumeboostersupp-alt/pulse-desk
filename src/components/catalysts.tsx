// Upcoming catalysts on the page: the next-catalyst chip for any stock row, the earnings-inside-the-window warning,
// the stock page's 30-day card, and the "Catalysts this week" calendar (Today and Live). Every list page shares one
// read of the index row (useCatalystIndex). Context only: nothing here changes a score, a range or a list.
import { useEffect, useMemo, useState } from "react";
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
  type Catalyst,
} from "@/lib/catalysts";
import { loadCatalystIndexFn, loadStockCatalystsFn, type CatalystIndexLoad, type StockCatalystsLoad } from "@/lib/catalysts.functions";
import { catalystRangeResults } from "@/lib/catalyst-range-results";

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
      indexPromise = fetchIndex().catch(() => ({ index: null, unavailable: "The catalyst store could not be read." }) as CatalystIndexLoad);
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
    const list = catalystsFor({ from: idx.day, rec: recordOfLite(s, idx.recs[s]), macro: idx.releases });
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
    <span className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={`${own ? `${next.title} (${CONFIDENCE_WORD[next.confidence]})` : `Market-wide: ${next.title}`}${read ? "" : ". This stock's own dates have not been read yet."} ${UNTESTED}`}
        className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs ${own ? "border-primary/50 text-fg" : "border-border text-muted"}`}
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

function MethodFold() {
  const r = catalystRangeResults;
  const p = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  return (
    <Fold summary="How catalysts are found, and what they are tested for" hint="sources, confidence, tests" className="border-t border-border">
      <div className="space-y-2 text-sm text-muted">
        <p>Company dates: Nasdaq's earnings date (its vendor's estimate; marked confirmed only when Finnhub gives the same day), Nasdaq's dividend history (ex-dividend and pay dates declared by the company), Nasdaq's splits calendar, and IPO lock-up expiry worked out as the IPO date plus 180 days. Shareholder meetings are in none of these feeds and show as –.</p>
        <p>Market-wide: options expiry (third Friday), quad witching and the S&P rebalance (third Friday of March, June, September, December), the Russell reconstitution (last Friday of June), NYSE holidays and half days, the Fed's meeting table, CPI, jobs and PPI (a hand table: the labour statistics site refuses this site, so PPI dates rest on one secondary calendar and are marked estimated), weekly jobless claims, BEA's GDP and PCE dates, Census releases and Treasury note and bond auctions. Energy names add EIA's weekly oil and gas reports; farm names add USDA's WASDE.</p>
        <p>Each stock is read at most twice a day, one stock at a time with a pause; a refusal stops every Nasdaq read on this site until someone has checked.</p>
        <p>
          Tested on history ({r.registerId}): {r.headline} In the earlier tests, {EARLIER_VERDICTS.earningsWeek} {EARLIER_VERDICTS.fomcWeek}
        </p>
        <p>
          So earnings weeks are riskier for a swing range (held {p(r.coverage.event.cov80)} against {p(r.coverage.clean.cov80)}), but the registered widening did not repair the range, so no range or score changes. {UNTESTED} Whether board and explosive signals with earnings inside their holding window turn out differently is recorded forward ({FORWARD_REGISTER_ID}). No advice, no sizing, no orders.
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
      <PanelHeader eyebrow="Next 30 days" title="Upcoming catalysts">
        {!load ? "Loading…" : load.unavailable ? <span className="text-down">{load.unavailable}</span> : view?.note ?? (view?.readAt ? `Company dates read ${new Date(view.readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : "This stock's own dates have not been read yet: –.")}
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
          <p className="px-4 pb-2 text-xs text-muted sm:px-5">{UNTESTED}</p>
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

/**
 * "Catalysts this week": market-wide and macro events by day, with the earnings of the stocks the index holds (filter:
 * the watchlist, or the symbols passed in, such as the board's). Used on Today and on the Live tab.
 */
export function CatalystCalendar({ days = 7, symbols, title = "Catalysts this week", todayOnly = false }: { days?: number; symbols?: readonly string[]; title?: string; todayOnly?: boolean }) {
  const load = useCatalystIndex();
  const [filter, setFilter] = useState<"mine" | "all">("mine");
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
  const groups = useMemo(() => {
    if (!idx) return [];
    const span = todayOnly ? 0 : days;
    const wide = catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: span });
    const first: Catalyst[] = [];
    const rest: Catalyst[] = [];
    for (const [s, l] of Object.entries(idx.recs)) {
      if (filter === "mine" && mine.size && !mine.has(s)) continue;
      for (const c of catalystsFor({ from: idx.day, rec: recordOfLite(s, l), days: span, includeMarket: false })) if (c.kind === "earnings" || c.kind === "split" || c.kind === "lockup") (mine.has(s) ? first : rest).push({ ...c, title: `${s} ${c.title.charAt(0).toLowerCase()}${c.title.slice(1)}` });
    }
    return groupByDay([...wide.filter((c) => c.kind !== "claims" || todayOnly), ...first, ...rest.slice(0, Math.max(0, 200 - first.length))]);
  }, [idx, days, filter, mine, todayOnly]);
  return (
    <Panel label={title}>
      <PanelHeader
        eyebrow={todayOnly ? "Today" : `Next ${days} days`}
        title={title}
        aside={
          mine.size ? (
            <div className="flex gap-1 text-xs">
              {(["mine", "all"] as const).map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f} className={`min-h-9 rounded-full border px-3 ${filter === f ? "border-primary text-primary" : "border-border text-muted"}`}>
                  {f === "mine" ? (symbols ? "Watchlist and board" : "Watchlist") : "Every stock read"}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        {!load ? "Loading…" : load.unavailable ? <span className="text-down">{load.unavailable}</span> : idx?.at ? `Company dates for ${idx.readCount.toLocaleString("en-US")} of ${idx.listedCount.toLocaleString("en-US")} listed stocks, stored ${new Date(idx.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${idx.refused ? "; Nasdaq refused this site, so no new dates are being read" : ""}.` : "No company dates stored yet: market-wide dates only."}
      </PanelHeader>
      {idx && (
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
      <p className="px-4 pb-2 pt-1 text-xs text-muted sm:px-5">Consensus figures for economic releases are not free to read and show as –. {UNTESTED}</p>
      <MethodFold />
    </Panel>
  );
}

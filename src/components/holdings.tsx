import { useEffect, useMemo, useRef, useState } from "react";
import { LiveQuote } from "@/components/ui/live-quote";
import { CatalystChip } from "@/components/catalysts";
import { TiltChip } from "@/components/tilt-chip";
import { useServerFn } from "@tanstack/react-start";
import { loadSeries, type Quote, type Series } from "@/lib/market.functions";
import { fmt } from "@/lib/signals";
import { daysHeld, gainOn, holdingStatus, type Holding } from "@/lib/holdings";
import { loadPortfolio, type PortfolioNow } from "@/lib/portfolio.functions";
import { loadHoldingContext } from "@/lib/bets.functions";
import type { HoldingContext } from "@/lib/outside.server";
import { playsCompare } from "@/lib/plays-compare";
import { outsideCheck } from "@/lib/outside-check";
import type { PlaysResult } from "@/lib/plays.functions";
import { TREND_RULES, monthEnds } from "@/lib/trend";
import { trendResults } from "@/lib/trend-results";
import { Fold } from "@/components/ui/fold";
import { HoldingsTogether } from "@/components/holdings-together";
import { HoldingAdd } from "@/components/proof-tabs";
import { HoldingsGlance } from "@/components/holdings-glance";
import { MarketCard, type CardMarket } from "@/components/market-card";
import { SortChips, useSavedView } from "@/components/tabs-upgrade";
import { showingLine, sortBy } from "@/lib/tabs-upgrade";
import { fundCardLine } from "@/lib/together";
import { changeSince, exportHoldings, holdingSplitFactor, holdingValues, importHoldingsText, onTodaysShares, signedPct } from "@/lib/desk-figures";
import { MAX_HOLDINGS, parseHoldings } from "@/lib/holdings";
import { listingCurrency } from "@/lib/world-exchanges";
import { fmtSignedPct } from "@/components/ui/format";

type Candidate = { id: string; symbol: string; name: string; kind: Quote["kind"] };

const digits = (price: number) => (price < 20 ? 4 : 2);
const signed = (x: number, d = 1) => fmtSignedPct(x, d);
/** How often each holding's daily series is read again while the page is open, and how soon a failed read is retried. */
const REFRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;
/** When a price is from: the time today, else the date. */
const priceWhen = (ms: number) => {
  const at = new Date(ms);
  return at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : at.toLocaleDateString([], { month: "short", day: "numeric" });
};

function HoldingCard({
  holding,
  series,
  failed,
  live,
  plays,
  portfolio,
  onPaid,
  onQty,
  onRemove,
  onOpen,
  spy,
  value,
}: {
  /** The S&P 500 fund's daily bars, for "the S&P over the same days". null while loading or when they failed. */
  spy: Series | null;
  /** Its dollar value and share of the priced total, when a quantity is set. */
  value: { value: number | null; weight: number | null; gain: number | null; currency?: string | null };
  onQty: (qty: number | null) => void;
  holding: Holding;
  series: Series | undefined;
  failed: boolean;
  /** The board's latest price for it and when that price is from (ms), if the board carries it. */
  live: { price: number; asOf: number | null; change: number | null; feed?: string | null } | null;
  plays: PlaysResult | null;
  /** The nine funds' readings: undefined while loading, null when they failed. */
  portfolio: PortfolioNow | null | undefined;
  onPaid: (paid: number) => void;
  onRemove: () => void;
  onOpen: () => void;
}) {
  const fetchContext = useServerFn(loadHoldingContext);
  const [context, setContext] = useState<HoldingContext | null>(null);
  useEffect(() => {
    let live = true;
    fetchContext({ data: { symbol: holding.symbol, kind: holding.kind, name: holding.name } })
      .then((c) => live && setContext(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchContext, holding.symbol, holding.kind, holding.name]);
  const read = useMemo(() => {
    if (!series) return null;
    const bars = series.bars.filter((bar) => Number.isFinite(bar.c) && bar.c > 0);
    if (bars.length < 30) return null;
    const lastBar = bars[bars.length - 1];
    const last = live?.price ?? lastBar.c;
    // When the price shown is from: the board's own time, or the last daily bar's close.
    const at = live ? live.asOf : lastBar.t;
    const source = live ? "latest price" : "last daily close";
    const months = monthEnds(bars.map((bar) => ({ d: new Date(bar.t).toISOString().slice(0, 10), c: bar.c }))).map((m) => m.c);
    const up12 = TREND_RULES.find((rule) => rule.id === "mom12")?.up(months, months.length - 1) ?? null;
    const list = plays?.plays?.lists.momentum ?? [];
    const pick = holding.kind === "equity" ? list.find((row) => row.symbol === holding.id) : undefined;
    const rule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
    const dropped = playsCompare.groups.find((row) => row.id === "left");
    const outside = outsideCheck();
    const status = holdingStatus({
      confirmed: outside.confirmed,
      outsideNote: outside.note,
      leftAfter: dropped ? { first: dropped.first.gap, second: dropped.second.gap, verdict: dropped.verdict } : null,
      kind: holding.kind,
      symbol: holding.symbol,
      listed: pick && pick.rank != null && plays?.plays ? { months: pick.months ?? 1, rank: pick.rank, of: plays.plays.stocks } : null,
      left: holding.kind === "equity" && (plays?.plays?.left ?? []).some((row) => row.symbol === holding.id),
      // The exit can only be read once a ranking with last month's leavers is stored.
      listKnown: list.length > 0 && plays?.plays?.left != null,
      up12,
      trend: trendResults.rows.find((row) => row.kind === holding.kind && row.rule === "mom12"),
      holdRule: rule ? { medianStay: rule.medianStay, meanStay: rule.meanStay } : null,
    });
    return { last, status, at, source };
  }, [series, live, plays, holding]);

  // dataaudit9 H1: the price paid on today's share basis (a split since the holding was added divides it).
  const paidNow = onTodaysShares(holding, holdingSplitFactor(series?.events, holding.since, new Date().toISOString().slice(0, 10))).paid;
  const gain = read ? gainOn(paidNow, read.last) : null;
  // The S&P 500 fund over the same days, from the first close on or after the day it was added (a yardstick, not advice).
  const bench = spy && holding.since && holding.id !== "SPY" ? changeSince(spy.bars, holding.since) : null;
  const held = daysHeld(holding.since);
  // The list and trend readings are descriptions, not registered tests: they move into the tested fold.
  const holdingNote = useMemo(() => (read ? { headline: read.status.headline, why: read.status.why } : null), [read]);
  const market = useMemo<CardMarket>(() => ({ id: holding.id, symbol: holding.symbol, name: holding.name, kind: holding.kind as CardMarket["kind"] }), [holding.id, holding.symbol, holding.name, holding.kind]);
  // One co-movement line for a fund in the record (2026-12-02-xasset-comovement-record).
  const together = fundCardLine(holding.symbol, holding.kind);
  return (
    <li className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="truncate">
          <span className="font-mono text-lg font-semibold">{holding.symbol}</span>
          <span className="ml-2 text-sm font-normal text-muted">{holding.name}</span>
        </h2>
        <p className="text-xs text-muted" suppressHydrationWarning>{holding.kind}{holding.since ? ` · held since ${holding.since}` : ""}{held != null ? ` · ${held} day${held === 1 ? "" : "s"}` : ""}</p>
        {holding.kind === "equity" && <p className="mt-1 flex items-center gap-1 text-xs"><span className="text-muted">Next catalyst</span> <CatalystChip symbol={holding.symbol} /></p>}
        {holding.kind === "equity" && <TiltChip symbol={holding.symbol} className="mt-1" />}
      </div>

      {/* The four tested readings lead; the price paid never changes them. */}
      <MarketCard market={market} variant="full" frame="embedded" as="h3" held portfolio={portfolio} holdingNote={holdingNote} />

      <div className="grid grid-cols-3 gap-px border-t border-border bg-border">
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <label className="text-xs text-muted" htmlFor={`paid-${holding.id}`}>You paid</label>
          <input
            id={`paid-${holding.id}`}
            type="number"
            min="0"
            step="any"
            defaultValue={holding.paid}
            onBlur={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next) && next > 0 && next !== holding.paid) onPaid(next);
            }}
            className="mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border bg-bg px-2 py-1 font-mono text-base tabular-nums"
          />
          {paidNow !== holding.paid && <p className="truncate text-[11px] text-muted" title="A split since you added this holding: the gain compares today's price with what you paid per share on today's share count">{`${fmt(paidNow, digits(paidNow))} a share after the split`}</p>}
        </div>
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <p className="text-xs text-muted">Now</p>
          <p className="mt-1 flex min-h-11 items-center truncate font-mono text-base tabular-nums sm:text-lg">{read ? (holding.kind === "equity" || holding.kind === "crypto" ? <LiveQuote id={holding.id} kind={holding.kind} fallback={{ price: read.last, asOf: read.at }} digits={digits(read.last)} /> : live?.feed && (holding.kind === "futures" || holding.kind === "fx") ? <LiveQuote id={live.feed} kind={holding.kind} fallback={{ price: read.last, asOf: read.at }} digits={digits(read.last)} /> : fmt(read.last, digits(read.last))) : failed ? "No data" : "–"}</p>
          {read && <p className="truncate text-[11px] text-muted" suppressHydrationWarning>{read.source}{read.at != null && Number.isFinite(read.at) ? `, ${priceWhen(read.at)}` : ""}</p>}
        </div>
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <p className="text-xs text-muted">Since you bought</p>
          <p className={`mt-1 flex min-h-11 items-center font-mono text-base tabular-nums sm:text-lg ${gain == null ? "text-muted" : gain >= 0 ? "text-up" : "text-down"}`}>{gain == null ? "–" : signed(gain)}</p>
          <p className="truncate text-[11px] text-muted" title={bench ? `The S&P 500 fund (SPY) from the ${bench.from} close to its latest close` : undefined}>{bench ? `S&P from the ${bench.from.slice(5)} close ${signedPct(bench.change)}` : "S&P same days –"}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-px border-t border-border bg-border">
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <label className="text-xs text-muted" htmlFor={`qty-${holding.id}`}>Quantity</label>
          <input
            id={`qty-${holding.id}`}
            type="number"
            min="0"
            step="any"
            placeholder="optional"
            defaultValue={holding.qty ?? ""}
            onBlur={(event) => {
              const raw = event.target.value.trim();
              const next = raw === "" ? null : Number(raw);
              if (next === null) {
                if (holding.qty != null) onQty(null);
              } else if (Number.isFinite(next) && next > 0 && next !== holding.qty) onQty(next);
            }}
            className="mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border bg-bg px-2 py-1 font-mono text-base tabular-nums"
          />
        </div>
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <p className="text-xs text-muted">Worth</p>
          <p className="mt-1 flex min-h-11 items-center truncate font-mono text-base tabular-nums">{value.value != null ? (value.currency ? `${value.value.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${value.currency}` : `$${value.value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`) : "–"}</p>
          <p className="truncate text-[11px] text-muted">{value.weight != null ? `${(value.weight * 100).toFixed(1)}% of what is priced` : value.currency && value.value != null ? `in ${value.currency}, not added to the dollar total` : "set a quantity"}</p>
        </div>
        <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
          <p className="text-xs text-muted">Today</p>
          <p className={`mt-1 flex min-h-11 items-center font-mono text-base tabular-nums ${live?.change == null ? "text-muted" : live.change >= 0 ? "text-up" : "text-down"}`}>{signedPct(live?.change, 2)}</p>
          <p className="truncate text-[11px] text-muted">{value.gain != null ? `${Math.round(value.gain) === 0 ? "" : value.gain > 0 ? "+" : "−"}${value.currency ? "" : "$"}${Math.abs(value.gain).toLocaleString("en-US", { maximumFractionDigits: 0 })}${value.currency ? ` ${value.currency}` : ""} since you bought` : "from the board"}</p>
        </div>
      </div>

      {together && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">With US stocks</p>
          <p className="mt-1">
            {together.sentence} <span className="text-xs text-muted">({together.bands}{together.layerNote ? `; ${together.layerNote}` : ""})</span>
          </p>
          {together.decades && <p className="mt-0.5 text-xs text-muted">{together.decades.sentence}</p>}
        </div>
      )}

      {context && context.lines.length > 0 && (
        <div className="border-t border-border">
          <Fold summary="Also on the public record" hint="background only">
            <ul className="space-y-1 text-sm text-muted">
              {context.lines.map((line) => (
                <li key={line.source}>
                  <a href={line.url} target="_blank" rel="noreferrer" className="text-fg underline-offset-2 hover:underline">{line.source}</a>: {line.text}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted">Background only. None of this has been tested here as a reason to buy or sell.</p>
          </Fold>
        </div>
      )}

      <div className="flex border-t border-border text-sm">
        <button type="button" onClick={onOpen} className="flex min-h-11 flex-1 items-center px-4 text-left font-medium text-primary hover:bg-surface-2">Chart →</button>
        <button type="button" onClick={onRemove} className="flex min-h-11 items-center border-l border-border px-4 text-muted hover:bg-surface-2 hover:text-down">Remove</button>
      </div>
    </li>
  );
}

export function HoldingsPage({
  holdings,
  board,
  plays,
  suggestions,
  onAdd,
  onPaid,
  onQty,
  onReplace,
  onRemove,
  onOpen,
}: {
  onQty: (id: string, qty: number | null) => void;
  /** Replaces the whole list (an import). */
  onReplace: (list: Holding[]) => void;
  holdings: Holding[];
  board: Quote[];
  plays: PlaysResult | null;
  /** Markets the visitor is already watching, offered as one-click additions. */
  suggestions: Candidate[];
  onAdd: (market: Candidate, paid: number) => void;
  onPaid: (id: string, paid: number) => void;
  onRemove: (id: string) => void;
  onOpen: (holding: Holding) => void;
}) {
  const fetchSeries = useServerFn(loadSeries);
  const [series, setSeries] = useState<Record<string, Series>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const ids = holdings.map((h) => h.id).join("|");
  // When each holding's series was last asked for, and whether that ask failed; read by the timer below.
  const [asked, setAsked] = useState<Record<string, { at: number; ok: boolean }>>({});
  const [tick, setTick] = useState(0);
  // Replies that land after the page has closed are dropped; replies to an earlier pass of the timer are kept.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const now = Date.now();
    for (const holding of holdings) {
      const last = asked[holding.id];
      // First read; a refresh every REFRESH_MS so "Now" does not go stale; a failed read is retried after RETRY_MS.
      if (last && now - last.at < (last.ok ? REFRESH_MS : RETRY_MS)) continue;
      setAsked((cur) => ({ ...cur, [holding.id]: { at: now, ok: true } }));
      fetchSeries({ data: { id: holding.id, kind: holding.kind as Quote["kind"], symbol: holding.symbol, name: holding.name } })
        .then((result) => {
          if (!mounted.current) return;
          setSeries((cur) => ({ ...cur, [holding.id]: result }));
          setFailed((cur) => ({ ...cur, [holding.id]: false }));
        })
        .catch(() => {
          if (!mounted.current) return;
          setAsked((cur) => ({ ...cur, [holding.id]: { at: Date.now(), ok: false } }));
          // A failed refresh keeps the series already shown; only a holding with nothing to show reads "No data".
          setFailed((cur) => ({ ...cur, [holding.id]: true }));
        });
    }
    // The list of ids and the timer are what matter; the maps are written by this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, tick]);

  const fetchFunds = useServerFn(loadPortfolio);
  const [funds, setFunds] = useState<PortfolioNow | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchFunds()
      .then((p) => live && setFunds(p ?? null))
      .catch(() => live && setFunds(null));
    return () => {
      live = false;
    };
  }, [fetchFunds]);
  const liveQuote = (id: string) => {
    const row = board.find((quote) => quote.id === id);
    return row && Number.isFinite(row.price) && row.price > 0 ? { price: row.price, asOf: row.asOf != null && Number.isFinite(row.asOf) ? row.asOf : null, change: Number.isFinite(row.change) ? row.change : null, feed: row.feed ?? null } : null;
  };
  // The S&P 500 fund's bars, read once for the "same days" yardstick on every card.
  const [spy, setSpy] = useState<Series | null>(null);
  useEffect(() => {
    if (!holdings.length || spy) return;
    let alive = true;
    fetchSeries({ data: { id: "SPY", kind: "equity", symbol: "SPY", name: "S&P 500 ETF" } }).then((s) => alive && setSpy(s)).catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdings.length > 0]);
  // Dollar value and weights, for the holdings with a quantity: the board's price, else the last daily close.
  const priceOf = (id: string) => {
    const live = liveQuote(id)?.price;
    if (live != null) return live;
    const bars = series[id]?.bars ?? [];
    const last = bars.length ? bars[bars.length - 1].c : null;
    return last != null && Number.isFinite(last) && last > 0 ? last : null;
  };
  // dataaudit9 H1: price paid and quantity on today's share basis, from the splits each holding's series reports.
  const splitDay = new Date().toISOString().slice(0, 10);
  const adjusted = holdings.map((h) => onTodaysShares(h, holdingSplitFactor(series[h.id]?.events, h.since, splitDay)));
  const adjustedOf = (h: Holding) => adjusted[holdings.indexOf(h)] ?? h;
  const values = holdingValues(adjusted, priceOf, listingCurrency);
  const valueOf = (id: string) => values.rows.find((r) => r.id === id) ?? { value: null, weight: null, gain: null, currency: null };
  const [fileNote, setFileNote] = useState<string | null>(null);
  const download = () => {
    const blob = new Blob([exportHoldings(holdings)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pulse-desk-holdings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    const raw = importHoldingsText(await file.text());
    const list = raw ? parseHoldings(JSON.stringify(raw)) : [];
    if (!raw || !list.length) {
      setFileNote("That file is not a holdings list this page wrote. Nothing was changed.");
      return;
    }
    if (holdings.length && !window.confirm(`Replace your ${holdings.length} holding${holdings.length === 1 ? "" : "s"} with the ${list.length} in this file?`)) return;
    onReplace(list);
    setFileNote(`Read ${list.length} holding${list.length === 1 ? "" : "s"} from the file${raw.length > list.length ? `; ${raw.length - list.length} could not be read or were past the ${MAX_HOLDINGS} limit` : ""}.`);
  };
  const livePrice = (id: string) => liveQuote(id)?.price ?? null;
  // The card list's sort and filter, kept in this browser (tabs upgrade 2026-12-07). "Added" is the order typed in.
  const { view, sortOn, setQuery } = useSavedView("holdings", HOLDING_SORTS.map((o) => o.key), { key: "added", dir: "asc" });
  const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = holdings.filter((h) => words.every((w) => `${h.symbol} ${h.name} ${h.kind}`.toLowerCase().includes(w)));
  const sinceBought = (h: Holding) => {
    const price = priceOf(h.id);
    const paid = adjustedOf(h).paid;
    return price != null && paid > 0 ? price / paid - 1 : null;
  };
  const shown =
    view.key === "added"
      ? view.dir === "asc" ? matching : [...matching].reverse()
      : sortBy(matching, (h) => (view.key === "symbol" ? h.symbol : view.key === "today" ? liveQuote(h.id)?.change ?? null : view.key === "gain" ? sinceBought(h) : valueOf(h.id).value), view.dir);
  const offered = suggestions.filter((item) => !holdings.some((h) => h.id === item.id)).slice(0, 12);
  const rule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
  return (
    <div className="space-y-4">
      <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="px-4 pt-4 sm:px-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Holdings</p>
          <h1 className="mt-0.5 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">{holdings.length ? `${holdings.length} position${holdings.length === 1 ? "" : "s"}, read against what has been scored` : "What you hold, read against what has been scored"}</h1>
          <p className="mt-1 text-sm text-muted">Each card answers four questions from the registered tests, then shows what you paid and where it is now.</p>
        </div>
        <Fold summary="How to read this" className="mt-2 border-t border-border">
          <div className="space-y-2 text-muted">
            <p>
              Each card answers four questions, one line each: hold or not (the ten-month rule, for the nine funds it was tested on), how far it might move this week (how far, not which way), where an order could sit, and whether waiting for a better price made a difference. Where no registered test passed for this kind of market, the line says so and shows no figure. Tap a line for the evidence; the fold under it lists every test that touches this holding and what it found.
            </p>
            <p>
              The strongest-tenth list and the twelve-month trend are descriptions, not registered tests, so they sit in that fold.
              {rule ? ` The list's rule keeps a name until it drops off at a monthly check, typically ${rule.medianStay} months.` : ""}
            </p>
            <p className="text-xs">
              {outsideCheck().confirmed ? "" : "The strongest-tenth list is a lead, not a proven edge: it held in this site's own history but not on complete data that includes failed companies. "}Your list is kept in this browser only and is never sent anywhere. The cards apply the same rules to everyone; they know nothing about your taxes, your other holdings or what you can afford to lose.
            </p>
            <p className="text-fg">To add a position, use the box below, or search for any market at the top of the page, open it, and press <span className="font-medium">I hold this</span>.</p>
          </div>
        </Fold>
        <HoldingAdd board={board} held={holdings.map((h) => h.id)} onAdd={(market, paid) => onAdd({ id: market.id, symbol: market.symbol, name: market.name, kind: market.kind }, paid)} />
        {offered.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2 sm:px-5">
            <span className="text-xs text-muted">From your watchlist:</span>
            {offered.map((item) => {
              const price = livePrice(item.id);
              return (
                <button key={item.id} type="button" disabled={price == null} onClick={() => price != null && onAdd(item, price)} title={price == null ? "No live price yet" : `Add at ${price}`} className="inline-flex min-h-11 items-center rounded-full border border-border px-3 font-mono text-sm hover:bg-surface-2 disabled:opacity-50">
                  + {item.symbol}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm sm:px-5">
          <span className="text-muted">{holdings.length} of {MAX_HOLDINGS} kept in this browser.</span>
          <button type="button" onClick={download} disabled={!holdings.length} className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface-2 disabled:opacity-50">Save to a file</button>
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border px-3 text-sm hover:bg-surface-2">
            Load from a file
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
          </label>
          {fileNote && <span className="w-full text-xs text-muted">{fileNote}</span>}
        </div>
        {values.priced > 0 && (
          <div className="border-t border-border px-4 py-3 sm:px-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">What the quantities add up to</p>
            <p className="mt-1 font-mono text-lg">
              {values.total != null ? `$${values.total.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "–"}
              {values.cost != null && values.total != null ? <span className={`ml-2 text-sm ${values.total >= values.cost ? "text-up" : "text-down"}`}>{signedPct(values.total / values.cost - 1)} on ${values.cost.toLocaleString("en-US", { maximumFractionDigits: 0 })} paid</span> : null}
            </p>
            <ul className="mt-2 space-y-1">
              {holdings.map((h) => ({ h, v: valueOf(h.id) })).filter(({ v }) => v.weight != null).sort((a, b) => (b.v.weight ?? 0) - (a.v.weight ?? 0)).map(({ h, v }) => (
                <li key={h.id} className="flex items-center gap-2 text-xs">
                  <span className="w-16 shrink-0 font-mono">{h.symbol}</span>
                  <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-bg"><span className="block h-full bg-primary" style={{ width: `${((v.weight ?? 0) * 100).toFixed(1)}%` }} /></span>
                  <span className="w-12 shrink-0 text-right font-mono">{((v.weight ?? 0) * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-muted">
              {values.priced} of {holdings.length} have a quantity and a price in US dollars.{values.otherCurrency ? ` ${values.otherCurrency} priced in another currency ${values.otherCurrency === 1 ? "is" : "are"} left out of this total.` : ""} Priced at the board's latest print, else the last daily close. Arithmetic on what you typed; it is not advice.
            </p>
          </div>
        )}
      </section>

      {holdings.length === 0 && (
        <section className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">
          Nothing here yet. Add what you hold with the box above and each position gets the four tested readings: hold or not, how far it may move, price levels and whether waiting made a difference, each saying when nothing passed.
        </section>
      )}

      <HoldingsGlance holdings={holdings} board={board} series={series} />

      <HoldingsTogether holdings={holdings} series={series} />

      {holdings.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <input
            type="search"
            value={view.query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter your holdings"
            aria-label="Filter your holdings by symbol or name"
            className="min-h-9 w-full rounded-lg border border-border bg-bg px-3 text-sm sm:w-56"
          />
          <SortChips options={HOLDING_SORTS} view={view} onSort={sortOn} />
          <span className="text-xs text-muted">{showingLine(shown.length, holdings.length, "holdings")}</span>
        </div>
      )}
      {holdings.length > 0 && !shown.length && (
        <p className="text-sm text-muted">
          None of your holdings matches “{view.query}”.{" "}
          <button type="button" className="text-primary underline" onClick={() => setQuery("")}>Clear the filter</button>
        </p>
      )}

      <ul className="grid min-w-0 gap-4 xl:grid-cols-2">
        {shown.map((holding) => (
          <HoldingCard
            key={holding.id}
            holding={holding}
            series={series[holding.id]}
            failed={!!failed[holding.id] && !series[holding.id]}
            live={liveQuote(holding.id)}
            plays={plays}
            portfolio={funds}
            onPaid={(paid) => onPaid(holding.id, paid)}
            onQty={(qty) => onQty(holding.id, qty)}
            spy={spy}
            value={valueOf(holding.id)}
            onRemove={() => onRemove(holding.id)}
            onOpen={() => onOpen(holding)}
          />
        ))}
      </ul>
    </div>
  );
}

/** The Holdings card list's sorts (display only). */
const HOLDING_SORTS = [
  { key: "added", label: "Added", first: "asc" },
  { key: "symbol", label: "Symbol", first: "asc" },
  { key: "today", label: "Today", first: "desc" },
  { key: "gain", label: "Since bought", first: "desc" },
  { key: "value", label: "Value", first: "desc" },
] as const satisfies ReadonlyArray<{ key: string; label: string; first: "asc" | "desc" }>;

// The opened market's header and the cards beside its chart (owner 2026-12-07 late: "upgrade our stock and asset
// tickers"; "is the price of a stock or asset going to go down or up"). It leads with that plain answer and how far to
// trust it (register 2026-12-07-ticker-header-readings-history), then the live price, the day's and the year's range,
// volume against its usual, size, dates ahead and the listing facts. Every figure names its source and day; "–" when
// missing. Arithmetic on figures the page already reads, plus one store-only read (loadTickerProfile). Not advice.
import { PriceCheck } from "@/components/price-check";
import { marketKindWord } from "@/lib/market-layout";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link2, Plus, X } from "lucide-react";
import { LiveQuote, QuoteAge } from "@/components/ui/live-quote";
import { fmtSignedPct as signedPct, toneOfText } from "@/components/ui/format";
import { DAY_BASIS_WORDS, dayBasis } from "@/lib/day-basis";
import { SINCE_LAST_TRADE } from "@/lib/futures-prior";
import { useStockCatalystList } from "@/components/catalysts";
import { NextEarningsChip } from "@/components/ui/earnings-cell";
import { useCoinDesk } from "@/components/coin-desk";
import { useStockFacts } from "@/components/stock-facts";
import { loadSeries, type Series, type SeriesMeta } from "@/lib/market.functions";
import { loadTickerProfile, type TickerProfile } from "@/lib/ticker-profile.functions";
import { loadCompanyFundamentals, type FundamentalsView } from "@/lib/company-fundamentals.functions";
import { valuation } from "@/lib/outside/sec-facts";
import { otherTwelveMonths } from "@/lib/sig19/revenue";
import { notKnown, type Figure } from "@/lib/sig20/figures";
import { sharedPageRead } from "@/lib/shared-read";
import { marketClock } from "@/lib/live-top";
import { sessionLabel } from "@/lib/stream-hub";
import { streamSourceOf, useStreamPrice } from "@/lib/use-stream-price";
import { READING_WORDS, bigWords, bucketReadings, bucketsOf, volumeSoFarFor, dayRangeLabel, headerFigures, headerLead, shareUrl, type HeaderBar, type ReadingId } from "@/lib/ticker-header";
import { tickerHeaderResults } from "@/lib/ticker-header-results";
import { changeText, isTreasuryYield } from "@/lib/yield-change";
import { compareShortcuts } from "@/lib/compare-shortcuts";
import { HEADER_TRADED } from "@/lib/tests3/round3e";

type Kind = "equity" | "crypto" | "fx" | "futures";
type Market = { id: string; symbol: string; name: string; kind: Kind; feed?: string; /** Where a coin is read (Quote.venue): Kraken counts its day from 00:00 UTC. */ venue?: string; /** e2e3: how the shown change is measured (Quote.dayBasis), when the caller knows it. */ dayBasis?: "rolling-24h" | "utc-day"; /** Quote.sinceLastTrade (futures): the change is not the day's. */ sinceLastTrade?: true };

const DASH = "–";
// Signed percent: true minus, no sign on a change that rounds to zero (it read "+0.00%" on a flat day).
const pctTxt = (x: number | null | undefined, d = 2) => signedPct(x, d, DASH);
const priceTxt = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : x.toLocaleString("en-US", { minimumFractionDigits: x < 10 ? 4 : 2, maximumFractionDigits: x < 10 ? 4 : 2 }));
const dayTxt = (day: string | null | undefined) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : DASH);
const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : `$${bigWords(x)}`);

// ------------------------------------------------------------------ shared reads

const profileMemo = new Map<string, { at: number; p: Promise<TickerProfile | null> }>();

/** One store-only read per stock, shared by the header, key stats, related tickers and the chart's event markers. */
export function useTickerProfile(symbol: string | null | undefined, kind: string | null | undefined): TickerProfile | null | undefined {
  const read = useServerFn(loadTickerProfile);
  const s = kind === "equity" && symbol ? symbol.toUpperCase() : null;
  const [v, setV] = useState<TickerProfile | null | undefined>(undefined);
  useEffect(() => {
    if (!s) {
      setV(null);
      return;
    }
    let alive = true;
    let hit = profileMemo.get(s);
    if (!hit || Date.now() - hit.at > 10 * 60_000) {
      hit = { at: Date.now(), p: read({ data: { symbol: s } }).catch(() => null) };
      profileMemo.set(s, hit);
    }
    setV(undefined);
    hit.p.then((x) => alive && setV(x));
    return () => {
      alive = false;
    };
  }, [read, s]);
  return v;
}

/** The chart's event markers from the profile: halts, House trades and unusual options days, as small flags. Labels, not signals. */
export function profileFlags(profile: TickerProfile | null | undefined): Array<{ t: number; text: string }> {
  if (!profile?.events.length) return [];
  const byDay = new Map<string, string[]>();
  for (const e of profile.events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e.text]);
  return [...byDay].map(([day, texts]) => ({ t: Date.parse(`${day}T00:00:00Z`), text: [...new Set(texts)].join("; ") }));
}

/** Another market's daily bars to lay over the chart (compare-with). Null while none is chosen; "error" text when it failed. */
export function useCompareBars(compare: { id: string; kind: Kind } | null): { bars: Series["bars"] | null; error: string | null; loading: boolean } {
  const fetchSeries = useServerFn(loadSeries);
  const [state, setState] = useState<{ bars: Series["bars"] | null; error: string | null; loading: boolean }>({ bars: null, error: null, loading: false });
  useEffect(() => {
    if (!compare) {
      setState({ bars: null, error: null, loading: false });
      return;
    }
    let alive = true;
    setState({ bars: null, error: null, loading: true });
    fetchSeries({ data: { id: compare.id, kind: compare.kind, symbol: compare.id, name: compare.id } })
      .then((s) => alive && setState({ bars: s.bars, error: null, loading: false }))
      .catch((e: unknown) => alive && setState({ bars: null, error: e instanceof Error ? e.message : "not found", loading: false }));
    return () => {
      alive = false;
    };
  }, [fetchSeries, compare?.id, compare?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** What a typed compare symbol means for the open market's kind: a coin gets "-USD", a currency pair stays as typed. */
export function compareIdOf(typed: string, kind: Kind): string | null {
  const t = typed.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9^=.-]{1,16}$/.test(t)) return null;
  if (kind === "crypto" && !t.includes("-")) return `${t}-USD`;
  return t;
}

// ------------------------------------------------------------------ the price

/** The big price: live with a tick flash and "Live · Ns", the day's change, and the pre-market or after-hours print. */
export function TickerPrice({ market, fallback, change, lastClose }: { market: Market; fallback: { price: number | null; asOf: number | null | undefined }; change: number | null; /** The newest daily close, for the out-of-hours move. */ lastClose: number | null }) {
  const streamId = market.kind === "crypto" ? market.id : (market.feed ?? market.id);
  const quote = useStreamPrice(streamId, streamSourceOf(streamId, market.kind));
  const session = market.kind === "equity" ? sessionLabel(quote?.session) : null;
  const clock = market.kind === "equity" && !market.id.startsWith("^") ? marketClock(Date.now()).session : "closed";
  const outOfHours = clock === "pre" || clock === "after";
  return (
    <div className="text-right">
      {/* tabs21: one line for the price and its change (never wraps), and the age on its own fixed line under it. */}
      <p className="whitespace-nowrap font-mono text-2xl" data-ticker-price="">
        <LiveQuote id={streamId} kind={market.kind} fallback={fallback} flash showAge={false} />
        {(() => {
          // Colour from the figure as written (a change that rounds to 0.00% is not a rise), and the basis named as the
          // row is measured (day-basis.ts: over the last 24 h, or since 00:00 UTC where the source allows only that; e2e3, dataaudit4 M3, M6).
          const shown = fallback.price != null && change != null && Number.isFinite(change) ? changeText(market.id, fallback.price, change, (x) => pctTxt(x)) : DASH;
          const basis = isTreasuryYield(market.id) ? "Change in the yield from the previous session's close, in basis points (0.01 percentage point)." : `Change ${DAY_BASIS_WORDS[dayBasis(market)]}.`;
          return (
            <span className={`ml-2 text-sm ${toneOfText(shown)}`} title={basis}>
              {shown}{market.sinceLastTrade && shown !== DASH ? <span className="ml-1 font-sans text-xs text-muted">{SINCE_LAST_TRADE.text}</span> : null}
            </span>
          );
        })()}
      </p>
      <QuoteAge id={streamId} kind={market.kind} fallback={fallback} className="h-4" />
      {/* Which source the price came from and whether the other live sources agree (feeds round 4, price-consensus.ts). */}
      <PriceCheck id={market.id} kind={market.kind} stream={quote} />
      {session && quote && lastClose ? (
        <p className="text-xs text-muted" title="A trade outside regular hours (9:30 AM–4:00 PM ET), against the newest regular-session close.">
          {session}: <span className="font-mono">{priceTxt(quote.price)}</span> <span className={toneOfText(pctTxt(quote.price / lastClose - 1))}>{pctTxt(quote.price / lastClose - 1)}</span> from the close {priceTxt(lastClose)}
        </p>
      ) : outOfHours ? (
        // tabs27: before the open and after the close the line keeps its place until the first trade outside hours lands.
        <p aria-hidden="true" className="text-xs">&nbsp;</p>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ the strip under the title

function RangeBar({ label, hover, low, high, pos, note }: { label: string; hover: string; low: number | null; high: number | null; pos: number | null; note: string }) {
  return (
    <div className="min-w-0 bg-surface px-3 py-2 min-[420px]:col-span-2" title={hover}>
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <div className="mt-1 flex items-center gap-2 font-mono text-xs">
        <span className="shrink-0">{priceTxt(low)}</span>
        <span className="relative h-1.5 min-w-12 flex-1 rounded-full bg-surface-2" role="img" aria-label={pos == null ? `${label}: –` : `${label}: ${Math.round(pos * 100)}% of the way from low to high`}>
          {pos != null && <span className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-primary" style={{ left: `${Math.round(pos * 100)}%` }} />}
        </span>
        <span className="shrink-0">{priceTxt(high)}</span>
      </div>
      <p className="truncate text-[11px] text-muted">{pos == null ? note : `${Math.round(pos * 100)}% of the way up · ${note}`}</p>
    </div>
  );
}

function Cell({ label, hover, value, note }: { label: string; hover: string; value: string; note: string }) {
  return (
    <div className="min-w-0 bg-surface px-3 py-2" title={hover}>
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="font-mono text-sm">{value}</p>
      <p className="truncate text-[11px] text-muted">{note}</p>
    </div>
  );
}


/**
 * The header strip: the plain up-or-down answer first, then the ranges, volume, size, dates ahead, listing facts,
 * compare-with and the share link. `bars` are the open chart's daily bars (empty while loading).
 */
export function TickerStrip({ market, bars, meta, livePrice, liveAt, profile, compare, onCompare, compareState, part }: {
  market: Market;
  bars: readonly HeaderBar[];
  meta: SeriesMeta | null | undefined;
  livePrice: number | null;
  /** When the live price was printed (ms); a print older than the newest daily bar is not used. */
  liveAt?: number | null;
  profile: TickerProfile | null | undefined;
  compare: string | null;
  onCompare: (typed: string | null) => void;
  compareState: { loading: boolean; error: string | null };
  /** uiux7: draw one part where the market page's fixed order puts it (market-layout.ts): the up-or-down line, the
   * range and size tiles, or the facts row. Omitted: all three, in the old order. */
  part?: "lead" | "cells" | "facts";
}) {
  const yearN = market.kind === "crypto" ? 365 : market.kind === "fx" ? 260 : 252;
  const f = useMemo(() => headerFigures(bars, livePrice, yearN, liveAt ?? null), [bars, livePrice, yearN, liveAt]);
  const isStock = market.kind === "equity";
  const isFund = (meta?.type ?? "").toUpperCase() === "ETF";
  // The test scored stocks only; other kinds get no up-or-down line from it.
  // While the session runs, the newest bar's volume is the day so far: show it, labelled, but keep it out of the
  // registered volume bucket (the test scored full-day volumes). Re-checked whenever the bars or the live price move.
  const soFar = volumeSoFarFor(market.kind, f.day, Date.now());
  const buckets = useMemo(() => (isStock && !isFund ? bucketsOf(bucketReadings(f, Date.now())) : []), [isStock, isFund, f]);
  const lead = useMemo(() => (isStock && !isFund ? headerLead(tickerHeaderResults, buckets) : null), [isStock, isFund, buckets]);
  const cat = useStockCatalystList(isStock ? market.symbol : "");
  const chips = useMemo(() => {
    if (!isStock) return [];
    const company = cat.list.filter((c) => c.scope === "company");
    const earn = company.find((c) => c.kind === "earnings");
    const rest = company.filter((c) => c !== earn).slice(0, 2);
    return [...(earn ? [earn] : []), ...rest].slice(0, 3);
  }, [cat.list, isStock]);
  // Size: Nasdaq's market value on the list's build day, moved with the price since (shares unchanged).
  const capNow = profile?.cap && profile.capLast && f.price ? (profile.cap * f.price) / profile.capLast : (profile?.cap ?? null);
  const [copied, setCopied] = useState(false);
  const [typed, setTyped] = useState("");
  const share = () => {
    const url = shareUrl(`${window.location.origin}${window.location.pathname}`, market);
    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    };
    if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) void navigator.share({ title: `${market.symbol} on Pulse Desk`, url }).catch(() => undefined);
    else void navigator.clipboard?.writeText(url).then(done, () => window.prompt("Copy this link", url));
  };
  const asOf = f.day ? `daily bars to ${dayTxt(f.day)}${livePrice != null ? ", moved by the live price" : ""}` : "waiting for the chart's bars";
  const volNote = f.avgVolume30 != null ? `usual: ${bigWords(f.avgVolume30)} a day (30 sessions)` : "no 30-session average";
  const cells: ReactElement[] = [
    <RangeBar key="day" label={dayRangeLabel(f.day, Date.now())} hover={READING_WORDS.dayRange.hover + " The day's low and high so far, from the newest daily bar (Yahoo; a coin: Coinbase or Yahoo)."} low={f.dayLow} high={f.dayHigh} pos={f.dayRange} note={f.dayHigh == null ? "no high and low for this bar" : "low to high"} />,
    <RangeBar key="year" label={f.yearBars >= yearN ? "52-week range (intraday)" : `${f.yearBars}-bar range (intraday)`} hover={READING_WORDS.yearRange.hover + " Lowest intraday low and highest intraday high of the loaded daily bars, so it can be wider than the 52-week high and low of closes shown below the chart."} low={f.yearLow} high={f.yearHigh} pos={f.yearRange} note={f.yearBars >= yearN ? "a year of daily bars" : "less than a year of history"} />,
  ];
  // A currency pair has no traded volume on these feeds: no tile, rather than "0 today · usual: 0 a day" (dataaudit M26).
  if (market.kind !== "fx" && (f.volVsAvg != null || f.volume != null) && ((f.volume ?? 0) > 0 || (f.avgVolume30 ?? 0) > 0))
    cells.push(<Cell key="vol" label={soFar ? "Volume vs usual, so far today" : "Volume vs usual"} hover={READING_WORDS.volume.hover + (soFar ? " The session is still running, so today's volume is only part of a day and this reads low until the close; the tested volume reading is left out until the day is complete." : "")} value={f.volVsAvg != null ? `${f.volVsAvg.toFixed(2)}×` : DASH} note={`${bigWords(f.volume)} ${soFar ? "so far today" : "today"} · ${volNote}`} />);
  // A Treasury yield's change is in basis points of the yield, not a percent of it (dataaudit3 item 4).
  if (f.ytd != null) cells.push(<Cell key="ytd" label="This year" hover={isTreasuryYield(market.id) ? "The change in the yield since the last close of last year, in basis points (0.01 percentage point)." : "The change since the last close of last year."} value={changeText(market.id, f.price, f.ytd, (x) => pctTxt(x, 1))} note="since Dec 31 close" />);
  if (isStock && capNow != null) cells.push(<Cell key="cap" label="Company value" hover="Market value: share price times shares. Nasdaq's figure on the stock list's build day, moved with the price since." value={money(capNow)} note={`Nasdaq ${dayTxt(profile?.capAt)}, moved with price`} />);

  const leadPart = (
    <>
      {lead && (
        <div className={`rounded-lg border px-3 py-2 text-sm ${lead.trust === "passed" ? "border-primary/50" : "border-border"}`}>
          <p className="font-medium">{lead.answer}</p>
          <p className="mt-0.5 text-xs text-muted">How far to trust it: {lead.trust === "passed" ? "passed a registered test" : lead.trust === "no edge" ? "tested, no edge" : "untested"}. Not advice.</p>
          <details className="mt-1 text-xs text-muted">
            <summary className="cursor-pointer select-none">The numbers behind this</summary>
            {lead.lines.map((l) => (
              <p key={l} className="mt-1">{l}</p>
            ))}
            <p className="mt-1">Tested on today's listed US stocks 2022–2026 (stocks that later delisted are missing), register entry 2026-12-07-ticker-header-readings-history. The test used closing figures; during the session these are figures so far. {HEADER_TRADED}</p>
          </details>
        </div>
      )}
      {!lead && (
        <p className="rounded-lg border border-border px-3 py-2 text-sm">
          <span className="font-medium">Up or down? Untested for {isFund ? "funds" : market.kind === "crypto" ? "coins" : market.kind === "fx" ? "currencies" : market.kind === "futures" ? "futures" : "this one"} on this header: </span>
          <span className="text-muted">the figures below describe where the price is, not where it goes. See the cards further down for anything tested on this kind of market.</span>
        </p>
      )}
    </>
  );
  const cellsPart = (
    <>
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs min-[420px]:grid-cols-2 xl:grid-cols-4">{cells}</div>
      <p className="text-[11px] text-muted">From {asOf}. Descriptions of where the price sits; none is a tested signal.</p>
    </>
  );
  const quick = compareShortcuts(market, isStock ? profile?.sectorFund ?? null : null, profile?.sector ?? null);
  const factsPart = (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full border border-border px-2 py-0.5 text-muted" title="What kind of market this is, and where it trades (Yahoo's chart answer).">
          {marketKindWord(market.kind, { symbol: market.symbol, fund: isFund })} · {meta?.exchange ?? DASH} · {meta?.currency ?? DASH}
        </span>
        {isStock && profile?.sector && (
          <span className="rounded-full border border-border px-2 py-0.5 text-muted" title="Sector and industry as Nasdaq's stock screener lists them.">
            {profile.sector}
            {profile.industry ? ` · ${profile.industry}` : ""}
          </span>
        )}
        {chips.map((c) => (
          <span key={`${c.kind}-${c.date}`} className="rounded-full border border-primary/50 px-2 py-0.5 text-primary" title={`${c.title}. Source: ${c.source || DASH}. ${c.confidence}.`}>
            {c.kind === "earnings" ? "Next earnings" : c.title.slice(0, 30)} {dayTxt(c.date)}
            {c.time ? `, ${c.time}` : ""}
          </span>
        ))}
        {isStock && !cat.loading && !chips.some((c) => c.kind === "earnings") && <NextEarningsChip symbol={market.symbol.toUpperCase()} />}
        <button type="button" onClick={share} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border px-2 text-muted hover:border-primary hover:text-primary sm:min-h-0 sm:py-0.5" title="Copy a link that opens this market on this page.">
          <Link2 size={12} aria-hidden="true" /> {copied ? "Link copied" : "Share"}
        </button>
        {compare ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-primary/50 px-2 py-0.5 text-primary">
            Compared with {compare}
            {compareState.loading ? " (loading…)" : compareState.error ? ` (${compareState.error})` : ""}
            <button type="button" onClick={() => onCompare(null)} aria-label="Stop comparing" className="grid h-6 w-6 place-items-center hover:text-fg">
              <X size={12} />
            </button>
          </span>
        ) : (
          <form
            className="inline-flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim()) onCompare(typed);
              setTyped("");
            }}
          >
            <label className="sr-only" htmlFor="compare-with">Compare with another ticker</label>
            <input id="compare-with" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Compare with…" className="h-9 w-32 rounded-full border border-border bg-transparent px-2 text-xs sm:h-7" maxLength={16} />
            <button type="submit" aria-label="Lay it over the chart" className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted hover:text-primary sm:h-7 sm:w-7">
              <Plus size={12} />
            </button>
            {/* ux1: one tap to compare with the market or the stock's own sector fund (Nasdaq's sector, SPDR fund). */}
            {quick.map((q) => (
              <button key={q.id} type="button" onClick={() => onCompare(q.id)} title={q.title} className="inline-flex h-9 items-center rounded-full border border-border px-2 text-muted hover:border-primary hover:text-primary sm:h-7">
                vs {q.id}
              </button>
            ))}
          </form>
        )}
      </div>
  );
  if (part === "lead") return <div className="mb-4">{leadPart}</div>;
  if (part === "cells") return <div className="space-y-2">{cellsPart}</div>;
  if (part === "facts") return <div className="mb-4">{factsPart}</div>;
  return (
    <div className="mb-4 space-y-2">
      {leadPart}
      {cellsPart}
      {factsPart}
    </div>
  );
}

// ------------------------------------------------------------------ key stats

function StatGrid({ title, rows, note, loading }: { title: string; rows: Array<{ label: string; hover: string; value: string; note: string }>; note: string; loading: boolean }) {
  const shown = rows.filter((r) => r.value !== DASH);
  // Nothing on record and nothing still loading: the card stays out of the way.
  if (!shown.length && !loading) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm">
        <span className="font-medium">Up or down? These figures cannot tell you.</span> <span className="text-muted">They say what the company or market is, not where its price goes; none has passed a test on this site as a sign of direction.</span>
      </p>
      {shown.length ? (
        // tabs42: two columns from the phone up (one column drew seven short figures 1 per row: about 400 px of a
        // stock page on a phone; markets:stock@phone 13,643 px, live check 51589205865).
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs lg:grid-cols-3" data-stat-grid>
          {shown.map((r) => (
            <div key={r.label} className="min-w-0 bg-surface px-3 py-2" title={r.hover}>
              <dt className="text-[11px] uppercase tracking-wider text-muted">{r.label}</dt>
              <dd className="font-mono text-sm">{r.value}</dd>
              <dd className="truncate text-[11px] text-muted">{r.note}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-muted">Reading…</p>
      )}
      <p className="mt-2 text-xs text-muted">{note} Hover a figure for what it means. Not advice.</p>
    </section>
  );
}

const ratioTxt = (r: { value: number | null } | null | undefined) => (r?.value == null || !Number.isFinite(r.value) ? DASH : r.value.toFixed(1));

function StockStats({ symbol, price }: { symbol: string; price: number | null }) {
  const read = useServerFn(loadCompanyFundamentals);
  const [v, setV] = useState<FundamentalsView | null | undefined>(undefined);
  const asked = useMemo(() => ({ s: symbol }), [symbol]);
  useEffect(() => {
    let alive = true;
    setV(undefined);
    // tabs28: the same read as the full card lower on the page, asked once; the ratios are worked out here from the
    // price on screen, so a first read made before the price arrived no longer leaves them blank.
    sharedPageRead(`fundamentals:${asked.s}`, () => read({ data: { symbol: asked.s, price: null } }))
      .then((x) => alive && setV(x))
      .catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
  }, [read, asked]);
  const list = useMemo(() => [symbol], [symbol]);
  const facts = useStockFacts(list);
  const d = v?.data ?? null;
  const ys = d?.years ?? [];
  const yNew = ys.at(-1);
  const yOld = ys.at(-2);
  const growth = yNew?.revenue && yOld?.revenue && yOld.revenue > 0 ? yNew.revenue / yOld.revenue - 1 : null;
  const margin = d?.ttm.revenue && d.ttm.netIncome != null && d.ttm.revenue > 0 ? d.ttm.netIncome / d.ttm.revenue : null;
  const val = v ? valuation(d, price, v.splits, undefined, v.listed ?? null) : undefined;
  const filed = d?.filed ? `SEC filing ${dayTxt(d.filed)}` : "SEC filings";
  const shortLine = facts?.[symbol.toUpperCase()]?.shortInterest ?? null;
  // sig19: revenue that is only a part of the company's sales is not shown; the second source's is, under its name.
  const held = d?.held ?? null;
  const second = otherTwelveMonths(held);
  const salesNote = (own: string) => (held ? "sales not read in full" : own);
  // sig20: a figure its own filings speak against reads "not known"; the reason is beside the company's figures below.
  const gone = (...ks: Figure[]) => ks.some((k) => notKnown(d, k) != null);
  const why = (own: string, ...ks: Figure[]) => (gone(...ks) ? "its filings do not agree on it" : own);
  const rows = [
    ...(second ? [{ label: "Sales, twelve months", hover: "The last four quarters' sales added up, from a second source.", value: second.lo === second.hi ? money(second.lo) : `${money(second.lo)} to ${money(second.hi)}`, note: `${second.source}, to ${dayTxt(second.end)}` }] : []),
    { label: "Company value", hover: "Share price times the newest share count on file.", value: val?.unclear ? "not clear" : money(val?.marketValue), note: val?.unclear ? "the filed share count does not fit what is priced" : `${filed} × price` },
    { label: "Price to profit (P/E)", hover: "Share price over the last twelve months' profit per share. High means the price assumes a lot of future profit; negative profit shows –.", value: gone("eps") ? "not known" : ratioTxt(val?.priceToEarnings), note: why(d?.ttm.end ? `twelve months to ${dayTxt(d.ttm.end)}` : filed, "eps") },
    { label: "Price to sales", hover: "Company value over the last twelve months' sales.", value: held || gone("revenue") ? "not known" : val?.unclear ? "not clear" : ratioTxt(val?.priceToSales), note: why(salesNote(filed), "revenue") },
    { label: "Price to book", hover: "Company value over stockholders' equity on the balance sheet.", value: gone("equity") ? "not known" : val?.unclear ? "not clear" : ratioTxt(val?.priceToBook), note: why(filed, "equity") },
    { label: "Sales growth", hover: "Newest fiscal year's sales against the year before.", value: held ? "not known" : growth == null ? DASH : pctTxt(growth, 1), note: held ? salesNote(filed) : yNew ? `fiscal year to ${dayTxt(yNew.end)}` : filed },
    { label: "Profit margin", hover: "The last twelve months' profit as a share of sales.", value: held || gone("revenue", "netIncome") ? "not known" : margin == null ? DASH : pctTxt(margin, 1).replace("+", ""), note: why(salesNote(filed), "revenue", "netIncome") },
    { label: "Sold short", hover: "Shares borrowed and sold, betting on a fall (FINRA's twice-monthly figure).", value: shortLine ? "on record" : DASH, note: shortLine ?? "FINRA" },
  ];
  return <StatGrid title="Key figures" rows={rows} loading={v === undefined} note={v === undefined ? "Reading the SEC figures the site keeps…" : v === null || v.status !== "ok" ? `The SEC's figures are not on record for ${symbol}${v?.note ? `: ${v.note}` : "."}` : `From the company's SEC filings (kept by the site, read ${v.readAt ? dayTxt(v.readAt.slice(0, 10)) : DASH}) and FINRA.`} />;
}

function CoinStats({ id }: { id: string }) {
  const coin = useCoinDesk(id);
  const sym = id.replace(/-USD$/i, "").toLowerCase();
  const all = coin?.supply.data ?? null;
  const row = all?.[sym] ?? null;
  const total = all ? Object.values(all).reduce((s, r) => s + (r.marketCap ?? 0), 0) : 0;
  const sv = coin?.supplyView;
  const at = coin?.supply.readAt ? dayTxt(coin.supply.readAt.slice(0, 10)) : DASH;
  const rows = [
    { label: "Coin value (all coins)", hover: "Price times coins in circulation.", value: money(row?.marketCap), note: `CoinGecko, ${at}` },
    { label: "Share of the listed coins' value", hover: "This coin's value over the total of the coins on CoinGecko's top list (its dominance among them).", value: row?.marketCap && total > 0 ? `${((row.marketCap / total) * 100).toFixed(1)}%` : DASH, note: `CoinGecko top list, ${at}` },
    { label: "Coins in circulation", hover: "Coins that exist and can trade now.", value: bigWords(sv?.circulating ?? row?.circulating), note: `CoinGecko, ${at}` },
    { label: "Most there can ever be", hover: "The fixed cap on the number of coins, if the coin has one.", value: bigWords(sv?.max ?? row?.max), note: sv?.issuedShare != null ? `${Math.round(sv.issuedShare * 100)}% issued` : "no cap on record" },
    { label: "Traded in 24 hours", hover: "Dollar value traded across all venues CoinGecko counts.", value: money(row?.volumeUsd), note: `CoinGecko, ${at}` },
  ];
  return <StatGrid title="Key figures" rows={rows} loading={coin === undefined} note={coin === undefined ? "Reading the coin figures the site keeps…" : "Supply from CoinGecko as the coin desk reads it. The developer score is on the developer card below."} />;
}

/** The key-figures grid, by kind: a company's valuation, growth and margins; a coin's supply and share. Currencies and futures say where to look. */
export function KeyStats({ market, price, isFund }: { market: Market; price: number | null; isFund: boolean }) {
  if (market.kind === "equity" && !isFund) return <StockStats symbol={market.symbol} price={price} />;
  if (market.kind === "crypto") return <CoinStats id={market.id} />;
  return null;
}

// ------------------------------------------------------------------ related tickers

/** Same-industry stocks by size and the sector's fund, each opening its own page. Facts, not suggestions. */
export function RelatedTickers({ profile, onOpen }: { profile: TickerProfile | null | undefined; onOpen: (m: { id: string; symbol: string; name: string; kind: "equity" }) => void }) {
  if (!profile || (!profile.peers.length && !profile.sectorFund)) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Related tickers</h2>
      <p className="mt-1 text-sm text-muted">Companies in the same {profile.peersFrom ?? "industry"}{profile.industry && profile.peersFrom === "industry" ? ` (${profile.industry})` : profile.sector ? ` (${profile.sector})` : ""}, largest first, and the sector's fund. They often move together; that says nothing about which way.</p>
      <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {profile.sectorFund && (
          <li>
            <button type="button" onClick={() => onOpen({ id: profile.sectorFund!, symbol: profile.sectorFund!, name: `${profile.sector} sector fund (SPDR)`, kind: "equity" })} className="min-h-9 rounded-full border border-primary/50 px-2.5 text-primary hover:bg-surface-2 sm:min-h-0 sm:py-0.5" title="The SPDR fund that holds this sector's large US companies.">
              {profile.sectorFund} · sector fund
            </button>
          </li>
        )}
        {profile.peers.map((p) => (
          <li key={p.symbol}>
            <button type="button" onClick={() => onOpen({ id: p.symbol, symbol: p.symbol, name: p.name, kind: "equity" })} className="min-h-9 rounded-full border border-border px-2.5 hover:border-primary hover:text-primary sm:min-h-0 sm:py-0.5" title={`${p.name}: about ${money(p.cap)} (Nasdaq, ${dayTxt(profile.capAt)})`}>
              {p.symbol} <span className="text-muted">{money(p.cap)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">From Nasdaq's stock screener as the site's stock list kept it on {dayTxt(profile.capAt)}. Funds holding this stock: the site does not read fund holdings.{profile.notes.length ? ` ${profile.notes.join(" ")}` : ""}</p>
    </section>
  );
}

export type { ReadingId };

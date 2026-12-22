import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { LiveRangeNote } from "@/components/models5-lines";
import { SURVIVOR_LIMIT } from "@/lib/models5-summary";
import { useServerFn } from "@tanstack/react-start";
import { Area, Bar, Cell, ComposedChart, Customized, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { Crosshair, PaneCursor, crosshairHandlers, scaleSpy, useHoverStore, type Spy } from "@/components/chart-crosshair";
import { Fold } from "@/components/ui/fold";
import { REL_VOL_BARS, chartRows, hasOhlc, hasVolume, windowHighLow, type ChartBar, type ChartRow } from "@/lib/chart-rows";
import { classicPivots, fibonacci, regime, volumeProfile } from "@/lib/indicators";
import { relativeLine, spanBarsFor, yearBarsOf, yearWindowLabel } from "@/lib/desk-figures";
import { pctPlace } from "@/lib/ordinal";
import { loadPriceTargetView, type PriceTargetView } from "@/lib/price-target.functions";
import { priceTargetResults as PT } from "@/lib/price-target-results";
import { indicatorDirection as ID } from "@/lib/indicator-direction-results";
import { wordIs } from "@/lib/verdict-words";
import type { BarEvents } from "@/lib/price-quality";
import { useStockCatalystList } from "@/components/catalysts";
import { KIND_WORD } from "@/lib/catalysts";
import { useCoinDesk } from "@/components/coin-desk";
import { COIN_KIND_WORD } from "@/lib/coin-catalysts";
import { coinPaneRows } from "@/lib/coin-chart";
import { CatalystCard, CatalystChips, CatalystMarks, CatalystTable, useCatalystFilter } from "@/components/chart-catalysts";
import { COIN_KIND_GROUP, GROUPS, STOCK_KIND_GROUP, aheadRows, catalystSessions, dayOfT, eventOfCatalyst, eventOfCoinCatalyst, placeIntraday, stackRows, type ChartEvent, type EventRow, type EventStack } from "@/lib/chart-catalysts";
import { INTRADAY_SPANS, SESSION_NAME, SPAN_SPEC, SPAN_STORE_KEY, barWordOf, initialSpan, liveBadge, previousSessionClose, zoneFor, type IntradaySpan } from "@/lib/intraday";
import { aggregateBars, axisTicks, barRule, barWord, needFor, sessionAxis, sessionCount, withBreaks } from "@/lib/session-axis";
import { useIntraday } from "@/lib/use-intraday";
import { ytdBars } from "@/lib/ticker-header";
import { fmtSignedPct } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";
import { chartSummary, tickDigits } from "@/lib/chart-kit";
import { useVerdictBand, type BandState } from "@/lib/signals/use-verdict-band";
import { historyLine } from "@/lib/signals/verdict-history";
import { boardOfKind, verdictWord } from "@/lib/rating-words";
import { ratingEvidence } from "@/lib/rating-evidence";
import { sharedPageRead } from "@/lib/shared-read";

// The stock, coin or fund page's price chart: candles or a close line, overlays, a volume pane, up to two lower indicator
// panes, the tested 12-month range where one exists, splits and dividends, and a regime label. A coin's chart is built
// for crypto (owner 2026-12-06): no earnings, dividends or splits; its catalyst flags come from the coin catalyst list
// (network upgrades, the halving, Deribit and CME expiries, the Fed and CPI as market-wide), and its lower panes add
// cumulative volume delta, funding, open interest and (Bitcoin) spot ETF flows, with forced closes marked. Indicator maths:
// src/lib/indicators.ts (pure, tested). Every indicator is a description; each chip says whether register entry
// 2026-12-06-indicator-direction-baselines tested it and what it found. Nothing here is advice.
// Intraday spans (1D, 5D, 1M; owner 2026-12-07 "We also need live charts") read src/lib/intraday.functions.ts and, on
// 1D and 5D, move the newest bar with every streamed tick (src/lib/use-intraday.ts); indicators are then computed on
// those bars, and lines that need daily history (52-week, the tested range) are hidden.
// Catalysts (owner 2026-12-09): a fourth chip group beside Averages / Bands / Levels. Each chip is a marker layer over
// events the site already has stored (src/lib/chart-catalysts.ts and .server.ts; no outside request on a page view);
// splits, dividends and news days, once drawn by their own marks, are now layers of it. Flags are context, not signals.

/** Daily spans in bars; YTD_SPAN (-1) is the bars since the year began, worked out from the bars (ticker-header.ts ytdBars). */
export type Span = -1 | 60 | 120 | 250 | 500 | 1260 | 2520;
export const YTD_SPAN = -1 as const;
// "Max" is every daily bar the site reads: up to ten years (Yahoo's range=10y; Coinbase's history for some coins is shorter).
const SPANS: ReadonlyArray<readonly [Span, string, string?]> = [[60, "3M"], [120, "6M"], [YTD_SPAN, "YTD", "Since the year began"], [250, "1Y"], [500, "2Y"], [1260, "5Y"], [2520, "Max", "All the daily history the site reads, up to 10 years"]];
/** A span in bars for the loaded bars (YTD counts this year's bars). */
export function spanBarsOf(span: Span, bars: ReadonlyArray<{ t: number }>, kind?: string | null): number {
  // Scaled to the kind's daily bars a year: a coin's 1Y is a year of coin days (dataaudit2 M8).
  return span === YTD_SPAN ? ytdBars(bars) : spanBarsFor(span, bars, kind);
}

type OverlayId = "sma20" | "sma50" | "sma100" | "sma200" | "ema9" | "ema21" | "ema50" | "ema200" | "bollinger" | "donchian" | "vwap" | "ichimoku" | "pivots" | "fib" | "hl52" | "vprofile";
type PaneId = "rsi" | "stochRsi" | "macd" | "atr" | "adx" | "obv" | "bbands" | CoinPaneId;
type CoinPaneId = "cvd" | "funding" | "oi" | "etf";

/** Which test (if any) scored each chip, by the results file's model id. */
const TESTED: Partial<Record<OverlayId | PaneId, string>> = { sma200: "sma200", bollinger: "bollinger", bbands: "bollinger", donchian: "donchian", rsi: "rsi", macd: "macd", adx: "adx", obv: "obv" };

const OVERLAYS: ReadonlyArray<{ id: OverlayId; label: string; group: "Averages" | "Bands" | "Levels"; color: string; first?: boolean }> = [
  { id: "sma20", label: "SMA 20", group: "Averages", color: "var(--color-series-amber)", first: true },
  { id: "sma50", label: "SMA 50", group: "Averages", color: "var(--color-muted)", first: true },
  { id: "sma200", label: "SMA 200", group: "Averages", color: "var(--color-series-slate)", first: true },
  { id: "bollinger", label: "Bollinger 20, 2", group: "Bands", color: "var(--color-series-gold)", first: true },
  { id: "vwap", label: "VWAP (window)", group: "Bands", color: "var(--color-series-purple)", first: true },
  { id: "hl52", label: "52-week high/low", group: "Levels", color: "var(--color-muted)", first: true },
  { id: "sma100", label: "SMA 100", group: "Averages", color: "var(--color-series-olive)" },
  { id: "ema9", label: "EMA 9", group: "Averages", color: "var(--color-series-copper)" },
  { id: "ema21", label: "EMA 21", group: "Averages", color: "var(--color-series-coral)" },
  { id: "ema50", label: "EMA 50", group: "Averages", color: "var(--color-series-lavender)" },
  { id: "ema200", label: "EMA 200", group: "Averages", color: "var(--color-series-blue)" },
  { id: "donchian", label: "Donchian 20", group: "Bands", color: "var(--color-series-teal)" },
  { id: "ichimoku", label: "Ichimoku cloud", group: "Bands", color: "var(--color-series-periwinkle)" },
  { id: "pivots", label: "Pivots (last session)", group: "Levels", color: "var(--color-series-copper)" },
  { id: "fib", label: "Fibonacci of window", group: "Levels", color: "var(--color-series-khaki)" },
  { id: "vprofile", label: "Volume by price", group: "Levels", color: "var(--color-muted)" },
];

/** charts1 item 7: the lower panes in the main control row; the rest sit under "More". */
const FIRST_PANES: ReadonlySet<PaneId> = new Set<PaneId>(["rsi", "macd"]);

const PANES: ReadonlyArray<{ id: PaneId; label: string }> = [
  { id: "rsi", label: "RSI 14" },
  { id: "stochRsi", label: "Stoch RSI" },
  { id: "macd", label: "MACD 12, 26, 9" },
  { id: "atr", label: "ATR 14" },
  { id: "adx", label: "ADX 14" },
  { id: "obv", label: "OBV" },
  { id: "bbands", label: "Bollinger %B and bandwidth" },
];

/** A coin chart's own panes (order flow and leverage), shown before the indicator panes. All untested context. */
const COIN_PANES: ReadonlyArray<{ id: CoinPaneId; label: string; btcOnly?: boolean }> = [
  { id: "cvd", label: "Volume delta (OKX spot)" },
  { id: "funding", label: "Funding (OKX perp)" },
  { id: "oi", label: "Open interest (OKX)" },
  { id: "etf", label: "ETF flows (US spot)", btcOnly: true },
];

const LINE_KEY: Partial<Record<OverlayId, string>> = { sma20: "sma20", sma50: "sma50", sma100: "sma100", sma200: "sma200", ema9: "ema9", ema21: "ema21", ema50: "ema50", ema200: "ema200", vwap: "vwap" };

const UNTESTED = "Untested — shown as context, not used in any score.";
const BAND_FILL: Record<BandState, string> = { buy: "var(--color-up)", sell: "var(--color-down)", not: "var(--color-muted)", none: "transparent" };
const BAND_OPACITY: Record<BandState, number> = { buy: 0.85, sell: 0.75, not: 0.3, none: 0 };
/** "Thu, Dec 17 Earnings · Wed, Dec 16 Fed decision + CPI": the flags ahead in words, one entry per day. */
function aheadWords(ahead: readonly EventRow[]): string {
  const byDay = new Map<string, string[]>();
  for (const r of ahead) byDay.set(r.date, [...(byDay.get(r.date) ?? []), (KIND_WORD as Record<string, string>)[r.type] ?? (COIN_KIND_WORD as Record<string, string>)[r.type] ?? GROUPS[r.group].label]);
  return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, w]) => `${shortDay(d)} ${[...new Set(w)].join(" + ")}`).join(" · ");
}
const DASH = "–";
/** The loading skeleton's 24 candle shapes (low and high, out of 100): a fixed gentle walk, the same on every page. */
const SKELETON: ReadonlyArray<readonly [number, number]> = Array.from({ length: 24 }, (_, i) => {
  const mid = 50 + Math.sin(i / 3) * 18 + i * 0.6;
  return [mid - 8 - (i % 3) * 3, mid + 8 + (i % 4) * 2] as const;
});

const DAY_MS = 86400_000;
const AHEAD_DAYS = 30;
const catDay = (date: string) => Date.parse(`${date}T12:00:00Z`);
const shortDay = (date: string) => new Date(catDay(date)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** The chip's test words, read from the results file. */
function testWords(id: OverlayId | PaneId): string | null {
  const modelId = TESTED[id];
  if (!modelId) return null;
  if (ID.status !== "scored") return "tested: registered, not yet run";
  const m = ID.models.find((x) => x.id === modelId);
  if (!m || !m.verdict) return null;
  return m.verdict === "PASS" ? "tested: passed" : m.verdict === "VOID" ? "tested: void" : "tested: no edge";
}

const num = (x: unknown, d = 2): string => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);
const priceDigits = (p: number) => (p >= 1000 ? 0 : p >= 20 ? 2 : p >= 1 ? 3 : 5);
const pctTxt = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const big = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : Math.abs(x) >= 1e9 ? `${(x / 1e9).toFixed(2)}B` : Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : x.toFixed(0));
const signedBig = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "−" : "+"}${big(Math.abs(x))}` : DASH);
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const monthEnd = (month: string) => Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12);

type Scales = { x: (t: number) => number; y: (v: number) => number; left: number; top: number; width: number; height: number; /** One slot of the session axis in pixels. */ slot: number };
/**
 * Recharts 2 hands a Customized child its axes' scales; this reads them without leaning on its internal types. charts1:
 * the x axis is the session axis (a bar's place, not its time), so `x` takes a time and places it through `xOf`.
 */
function scalesOf(props: unknown, xOf: (t: number) => number): Scales | null {
  const p = props as { xAxisMap?: Record<string, { scale?: (v: number) => number }>; yAxisMap?: Record<string, { scale?: (v: number) => number }>; offset?: { left: number; top: number; width: number; height: number } };
  const xa = p.xAxisMap ? Object.values(p.xAxisMap)[0] : undefined;
  const ya = p.yAxisMap ? Object.values(p.yAxisMap)[0] : undefined;
  if (!xa?.scale || !ya?.scale || !p.offset) return null;
  const xs = xa.scale;
  return { x: (t: number) => xs(xOf(t)), y: ya.scale, ...p.offset, slot: Math.abs(xs(1) - xs(0)) || 1 };
}

const chipClass = (on: boolean) => `min-h-11 rounded-md border px-2 py-1 text-left font-mono text-xs sm:min-h-0 ${on ? "border-primary text-fg" : "border-border text-muted"}`;

/** ux2 C: the span buttons' row, the same in every state (loading, failed, drawn): one sideways-scrolling row on a phone.
 * The loading state's row used to wrap onto three rows there, and the page jumped 114 px up when the bars landed. */
const SPAN_ROW = "-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&>*]:shrink-0";

export function PriceChart({
  bars,
  symbol,
  kind,
  span: spanIn,
  onSpan,
  benchBars,
  benchName,
  benchLabel,
  events,
  loading,
  error,
  onRetry,
  market,
  windowZone,
  newsFlags,
  compare,
  verdictBench,
}: {
  bars: readonly ChartBar[];
  symbol: string;
  kind: "equity" | "crypto" | "fx" | "futures";
  span: Span;
  onSpan: (s: Span) => void;
  benchBars?: readonly ChartBar[] | null;
  benchName?: string;
  benchLabel?: string;
  events?: BarEvents | null;
  loading?: boolean;
  error?: string | null;
  /** dataaudit5 D3: shown beside an error as "Ask again" (the history's time budget ran out, or the read failed). */
  onRetry?: () => void;
  /** The market's id and stream symbol, for the intraday spans. Without it only the daily spans show. */
  market?: { id: string; feed?: string | null } | null;
  /** A buying window's zone (buying-windows.ts), shaded on the daily spans. A description, not a tested level. */
  windowZone?: { low: number; past: number; anchor: number; label: string } | null;
  /** Days with stored news of an event kind (news-pipeline.ts chartFlags): small triangles along the top. Labels, not signals. */
  newsFlags?: ReadonlyArray<{ t: number; text: string }> | null;
  /** Another market laid over the daily spans (the header's compare-with), started level with this price. Not a signal. */
  compare?: { bars: readonly ChartBar[]; label: string } | null;
  /** ux1: SPY's daily bars, for replaying the BUY / NOT A BUY verdict on each past day (the rule compares with SPY). */
  verdictBench?: readonly ChartBar[] | null;
}) {
  // ux2: the gradient under the price line, one id per chart so two charts on a page never share a fill.
  const priceFill = `pf${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [on, setOn] = useState<Set<OverlayId>>(() => new Set<OverlayId>(["sma20", "sma50"]));
  const span = spanBarsOf(spanIn, bars, kind);
  // charts-d: up to two lower panes at once (RSI with MACD, say); a third choice drops the oldest. Off by default.
  const [panes, setPanes] = useState<PaneId[]>(kind === "crypto" ? ["cvd"] : []);
  const togglePane = (id: PaneId) => setPanes((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2)));
  const [log, setLog] = useState(false);
  const [candles, setCandles] = useState(true);
  const [showRel, setShowRel] = useState(false);
  // The 12-month range would squeeze a short window into a corner, so it starts shown from 2-year windows up; the chip overrides.
  const [fanChoice, setFanChoice] = useState<boolean | null>(null);
  const showFan = fanChoice ?? spanIn >= 500;

  // Intraday span (null = a daily span). Opens on the viewer's last choice; else 1D for coins, currencies and futures
  // always and for stocks while US stocks trade; else the page's daily default.
  const [intra, setIntra] = useState<IntradaySpan | null>(null);
  useEffect(() => {
    if (!market) return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(SPAN_STORE_KEY);
    } catch { /* storage off */ }
    const first = initialSpan(kind, Date.now(), stored);
    if (typeof first === "string") setIntra(first);
    else {
      setIntra(null);
      if (first != null) onSpan(first as Span);
    }
    // Only when the market's kind changes (a coin after a stock, say); later choices are the viewer's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, !!market]);
  const chooseSpan = (next: IntradaySpan | Span) => {
    try {
      window.localStorage.setItem(SPAN_STORE_KEY, String(next));
    } catch { /* storage off */ }
    if (typeof next === "string") setIntra(next);
    else {
      setIntra(null);
      onSpan(next);
    }
  };
  const streamId = market ? (kind === "crypto" ? market.id : (market.feed ?? market.id)) : null;
  const intraday = useIntraday(market && intra && streamId ? { id: market.id, kind, streamId } : null, market ? intra : null);
  // A coin's 1M is hourly (Coinbase has no 30-minute candles), so the bar's words come from the read itself.
  const spec = intra ? { ...SPAN_SPEC[intra], ...(intraday.series && intraday.series.span === intra ? { barMs: intraday.series.barMs, barWord: barWordOf(intraday.series.barMs) } : {}) } : null;
  const zone = zoneFor(kind, intraday.series?.timezone ?? null);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!intra || !SPAN_SPEC[intra].live) return;
    const t = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(t);
  }, [intra]);
  const timeText = (t: number, withDay = false) =>
    new Date(t).toLocaleString("en-US", { timeZone: zone.tz, hour: "numeric", minute: "2-digit", ...(withDay ? { weekday: "short", month: "short", day: "numeric" } : {}) });
  const badge = intra && spec?.live ? liveBadge(intraday.tick?.receivedAt ?? null, intraday.tick?.asOf ?? (intraday.bars.at(-1)?.t ?? null), clock, intraday.tick?.source ?? null, (t) => `${timeText(t)} ${zone.label}`) : null;
  const ibars = intra && market ? intraday.bars : null;
  // charts1 item 3: the read's bars added up into the span's drawn bar (session-axis.ts BAR_RULE: 5D draws 30-minute
  // bars from the 5-minute read). The page's figures (summary, last price, previous close) still come from `ibars`.
  const readMs = spec?.barMs ?? null;
  const shownMs = intra && readMs ? barRule(intra, kind, readMs) : null;
  const shownWord = shownMs ? barWord(shownMs) : null;
  const abars = useMemo(() => (ibars && readMs && shownMs ? aggregateBars(ibars, shownMs, readMs, zone.tz) : null), [ibars, readMs, shownMs, zone.tz]);
  const cbars: readonly ChartBar[] = abars ?? bars;
  const cspan = abars ? abars.length : span;
  // charts1 item 4: an indicator is drawn only when the bars it runs on (every drawn bar of an intraday read; the whole
  // daily history, since daily indicators are worked out before the window is cut) reach its need; else its chip says so.
  const barsHere = cbars.length;
  const ready = (id: string) => {
    const n = needFor(id);
    return n == null || barsHere >= n;
  };
  const shortOf = (id: string) => (ready(id) ? null : `needs ${needFor(id)} bars, has ${barsHere}`);
  const isOn = (id: OverlayId) => on.has(id) && ready(id);
  const toggle = (id: OverlayId) =>
    setOn((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // The tested 12-month range (register 2026-12-02-price-target-12m), stocks only, and only while that test passes.
  const fetchTarget = useServerFn(loadPriceTargetView);
  const [target, setTarget] = useState<PriceTargetView | null>(null);
  const rangePassed = wordIs(PT.verdict, "passFail", "PASS");
  useEffect(() => {
    let alive = true;
    setTarget(null);
    if (kind !== "equity" || !rangePassed) return;
    // tabs22: one read shared with the Price target card (shared-read.ts).
    sharedPageRead(`price-target:${symbol}`, () => fetchTarget({ data: { symbol } }))
      .then((v) => alive && setTarget(v))
      .catch(() => alive && setTarget(null));
    return () => {
      alive = false;
    };
  }, [fetchTarget, symbol, kind, rangePassed]);
  const own = target?.own ?? null;

  // Upcoming catalysts from the shared catalyst index: a stock's own dates plus market-wide ones; other assets get the market-wide ones only.
  const cat = useStockCatalystList(kind === "equity" ? symbol : "");
  // A coin's own figures (catalysts, order flow, leverage), shared with the coin page's cards.
  const coin = useCoinDesk(kind === "crypto" ? symbol : null);
  const isCoin = kind === "crypto";
  const coinRows = useMemo(() => (isCoin && !ibars ? coinPaneRows(coin) : null), [isCoin, coin, ibars]);
  useEffect(() => {
    if ((!isCoin || intra) && panes.some((x) => COIN_PANES.some((p) => p.id === x))) setPanes((cur) => cur.filter((x) => !COIN_PANES.some((p) => p.id === x)));
  }, [isCoin, panes, intra]);

  const ohlc = useMemo(() => hasOhlc(cbars.slice(-cspan)), [cbars, cspan]);
  const vol = useMemo(() => hasVolume(cbars.slice(-cspan)), [cbars, cspan]);
  // pipeline9: a US listing's daily bars are counted by NYSE session, so a missing one is named, not stepped over.
  const usDaily = kind === "equity" && !ibars && !/[.^=]/.test(symbol);
  const rows = useMemo(() => chartRows(cbars, cspan, { usSessions: usDaily }), [cbars, cspan, usDaily]);
  // ux1: the verdict replayed on each day of the window (a band under the price, with a mark where it changed).
  const [showVerdict, setShowVerdict] = useState(true);
  const band = useVerdictBand(!ibars && showVerdict && rows.length ? bars : null, kind, verdictBench ?? null, rows.length ? rows[0].t : null);
  // ux1: the keyboard crosshair (arrow keys on the focused plot), as an index into the drawn rows.
  const [kbAt, setKbAt] = useState<number | null>(null);
  // charts1 item 8: the crosshair keeps its own state (chart-crosshair.tsx), so moving the pointer never redraws the chart.
  const hover = useHoverStore();
  const plotSpy = useRef<Spy | null>(null);
  const volSpy = useRef<Spy | null>(null);
  const PlotSpy = useMemo(() => scaleSpy(plotSpy), []);
  const VolSpy = useMemo(() => scaleSpy(volSpy), []);
  const paneSpies = useRef(new Map<string, { ref: { current: Spy | null }; Comp: (props: unknown) => null }>());
  const paneSpy = (id: string) => {
    let e = paneSpies.current.get(id);
    if (!e) {
      const ref: { current: Spy | null } = { current: null };
      e = { ref, Comp: scaleSpy(ref) };
      paneSpies.current.set(id, e);
    }
    return e;
  };
  useEffect(() => {
    setKbAt(null);
    hover.set(null);
  }, [symbol, spanIn, intra, hover]);
  // The keyboard crosshair is the same crosshair, on the close of the bar it has reached.
  useEffect(() => hover.set(kbAt == null ? null : { i: kbAt, y: null, touch: true }), [kbAt, hover]);
  // charts1 item 9: the plot's width, so candles are drawn only where each has room (4 px a bar) and a line otherwise.
  const [plotW, setPlotW] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = `more${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const rel = useMemo(() => (benchBars && showRel && !ibars ? relativeLine(bars as ChartBar[], benchBars as ChartBar[], span) : null), [bars, benchBars, span, showRel, ibars]);
  // Compare-with: the other market's close on the same day, scaled so its first shared day starts level with this price.
  const cmp = useMemo(() => {
    if (!compare?.bars.length || ibars) return null;
    const byDay = new Map(compare.bars.filter((b) => Number.isFinite(b.c) && b.c > 0).map((b) => [new Date(b.t).toISOString().slice(0, 10), b.c]));
    const win = (bars as ChartBar[]).slice(-span);
    const other = win.map((b) => byDay.get(new Date(b.t).toISOString().slice(0, 10)) ?? null);
    const k = other.findIndex((x) => x != null);
    if (k < 0) return null;
    const scale = win[k].c / (other[k] as number);
    const line = other.map((x) => (x == null ? null : x * scale));
    const firstOther = other[k] as number;
    const lastK = other.map((x, i) => (x != null ? i : -1)).filter((i) => i >= 0).at(-1) as number;
    return { line, own: win[lastK].c / win[k].c - 1, them: (other[lastK] as number) / firstOther - 1 };
  }, [compare, bars, span, ibars]);
  const yearBars = yearBarsOf(kind);
  const reg = useMemo(() => regime(bars.map((b) => b.h ?? b.c), bars.map((b) => b.l ?? b.c), bars.map((b) => b.c), yearBars), [bars, yearBars]);
  const hl52 = useMemo(() => windowHighLow(bars, yearBars), [bars, yearBars]);
  // "52w" only when a full year of bars is loaded; a shorter history says how many bars it covers.
  const yearTag = yearWindowLabel(Math.min(bars.length, yearBars), yearBars, isCoin ? "day" : "session").replace("52-week", "52w");
  const winHL = useMemo(() => windowHighLow(cbars, cspan), [cbars, cspan]);
  const last = rows.at(-1) ?? null;
  const prevBar = cbars.length > 1 ? cbars[cbars.length - 2] : null;
  const pivots = useMemo(() => {
    // The last finished session: the newest bar's high, low and close.
    const b = bars.at(-1);
    return b ? classicPivots(b.h, b.l, b.c) : null;
  }, [bars]);
  const fibs = useMemo(() => (winHL ? fibonacci(winHL.high, winHL.low) : []), [winHL]);
  // Volume by price puts each of the source's bars at its own close (on an intraday span, the read before it is added up).
  const profile = useMemo(() => {
    if (!vol) return [];
    const src: ReadonlyArray<{ c: number; v?: number | null }> = ibars ?? rows;
    return volumeProfile(src.map((r) => r.c), src.map((r) => r.v ?? null), 24);
  }, [rows, ibars, vol]);
  // charts1 item 6: each drawn bar's 20-bar average volume (the bars before it, the same mean as the read-out's "×
  // its 20-bar average"), worked out on every loaded bar so a short window still has it from its first bar.
  const volAvg = useMemo(() => {
    if (!vol) return null;
    const v = cbars.map((b) => (b.v != null && Number.isFinite(b.v) ? b.v : null));
    const out: Array<number | null> = new Array(v.length).fill(null);
    let sum = 0;
    let have = 0;
    for (let i = 0; i < v.length; i++) {
      if (i >= REL_VOL_BARS) {
        if (have === REL_VOL_BARS) out[i] = sum / REL_VOL_BARS;
        const old = v[i - REL_VOL_BARS];
        if (old != null) {
          sum -= old;
          have--;
        }
      }
      if (v[i] != null) {
        sum += v[i] as number;
        have++;
      }
    }
    return out.slice(-rows.length);
  }, [vol, cbars, rows.length]);
  // The volume pane's top: the 98th-percentile bar with a little room, so one closing-auction bar no longer flattens
  // every other bar into the floor (the photo). A taller bar is cut at the top and marked; the read-out has its volume.
  const volCap = useMemo(() => {
    if (!vol) return null;
    const vs = rows.map((r) => r.v).filter((x): x is number => x != null && x > 0).sort((a, b) => a - b);
    if (!vs.length) return null;
    const p98 = vs[Math.min(vs.length - 1, Math.floor(vs.length * 0.98))];
    const avgMax = Math.max(0, ...(volAvg ?? []).map((x) => x ?? 0));
    return Math.min(vs[vs.length - 1], Math.max(p98 * 1.15, avgMax * 1.6));
  }, [vol, rows, volAvg]);

  // Rows the chart draws: the window, the benchmark line, and (when shown) the tested range's end point after the last bar.
  // charts1 items 1 and 2: the session axis. Nights, weekends and holidays take no room; a hole inside a session keeps
  // its slot and every line breaks there (withBreaks), so no average is drawn across time with no bars.
  const axis = useMemo(() => sessionAxis(rows, { barMs: shownMs, tz: intra ? zone.tz : "UTC", weekdays: kind !== "crypto", missing: rows.map((r) => !!r.noPrev) }), [rows, shownMs, intra, zone.tz, kind]);
  const data = useMemo(() => {
    const base = rows.map((r, i) => {
      const c = coinRows?.get(new Date(r.t).toISOString().slice(0, 10));
      const ib = abars?.[abars.length - rows.length + i];
      return { ...r, vAvg: volAvg?.[i] ?? null, rel: rel?.[i] ?? null, cmp: cmp?.line[cmp.line.length - rows.length + i] ?? null, ...(c ? { cvdD: c.cvd ?? null, deltaD: c.delta ?? null, fundingD: c.funding ?? null, oiD: c.oi ?? null, etfD: c.etf ?? null } : {}), ...(ib ? { s: ib.s ?? null, live: ib.live ?? null, n: ib.n, lastT: ib.lastT } : {}) };
    });
    const out = withBreaks(base, axis) as Array<{ t: number; x: number; [k: string]: unknown }>;
    if (showFan && own && rows.length && !ibars) {
      const setT = monthEnd(own.setAt);
      const endT = monthEnd(own.forMonth);
      // The fan starts at the set month-end close (or the window's first bar if that is later) and opens to the tested edges.
      const startT = Math.max(setT, rows[0].t);
      const startRow = out.find((r) => r.t >= startT && !r.gap);
      if (startRow) {
        startRow.fan80 = [own.setClose, own.setClose];
        startRow.fan50 = [own.setClose, own.setClose];
      }
      out.push({ t: endT, x: axis.xOf(endT), fan80: [own.r80[0], own.r80[1]], fan50: [own.r50[0], own.r50[1]], target: own.target });
    }
    return out;
  }, [rows, rel, cmp, showFan, own, coinRows, ibars, abars, axis, volAvg]);
  // The data row a drawn bar is on (the keyboard crosshair steps through bars; holes are not stops).
  const dataOfRow = useMemo(() => data.filter((r) => !r.gap && typeof r.c === "number"), [data]);
  // A slot's width in pixels at the current size (the plot less its price axis), for the candles-or-line choice.
  const slots = data.length ? Math.max(1, data[data.length - 1].x - data[0].x + 1.2) : 1;
  const slotPx = plotW ? (plotW - 60) / slots : null;
  const drawCandles = candles && ohlc && rows.length <= 400 && (slotPx == null || slotPx >= 4);

  const shownPanes = panes.filter((p) => ready(p));
  const visibleLines = OVERLAYS.filter((o) => isOn(o.id) && LINE_KEY[o.id]);
  // charts-d: the squeeze stretches (the Swing tab's tightest-Bollinger rule), shaded with the bands on daily spans.
  const squeezeRuns = useMemo(() => {
    if (ibars) return [];
    const out: Array<{ from: number; to: number }> = [];
    let start: number | null = null;
    rows.forEach((r, i) => {
      if (r.bbSqueeze === true && start == null) start = r.t;
      const endsHere = r.bbSqueeze === true && (i === rows.length - 1 || rows[i + 1].bbSqueeze !== true);
      if (endsHere && start != null) {
        out.push({ from: start, to: r.t });
        start = null;
      }
    });
    return out;
  }, [rows, ibars]);
  // catboll: the squeeze breaks (first close outside a band after a squeeze; chart-rows.ts bbBreak), marked on the price.
  const breakMarks = useMemo(() => (ibars ? [] : rows.filter((r) => r.bbBreak === 1 || r.bbBreak === -1).map((r) => ({ t: r.t, c: r.c, up: r.bbBreak === 1, relVol: typeof r.relVol === "number" ? r.relVol : null }))), [rows, ibars]);
  // Catalysts: events the page already holds (its catalyst list, the loaded series' splits and dividends, the stored
  // news days) merged with the one stored read; the chips pick which layers are drawn.
  const pageEvents = useMemo((): ChartEvent[] => {
    const out: ChartEvent[] = [];
    if (isCoin) for (const c of coin?.catalysts ?? []) if (COIN_KIND_GROUP[c.kind]) out.push(eventOfCoinCatalyst(c, COIN_KIND_GROUP[c.kind]!));
    if (kind === "equity") for (const c of cat.list) if (STOCK_KIND_GROUP[c.kind]) out.push(eventOfCatalyst(c, STOCK_KIND_GROUP[c.kind]!));
    for (const sp of events?.splits ?? []) out.push({ id: `split:${dayOfT(sp.t)}`, group: "shares", type: sp.ratio >= 1 ? "split" : "reverse-split", date: dayOfT(sp.t), title: `Split ${sp.ratio >= 1 ? `${num(sp.ratio, sp.ratio % 1 ? 2 : 0)} for 1` : `1 for ${num(1 / sp.ratio, 0)}`}`, source: "The loaded price series", url: null, own: true, sign: null });
    for (const d of events?.dividends ?? []) out.push({ id: `ex-dividend:${dayOfT(d.t)}`, group: "dividends", type: "ex-dividend", date: dayOfT(d.t), title: `Ex-dividend ${num(d.amount, d.amount < 1 ? 3 : 2)}`, source: "The loaded price series", url: null, own: true, sign: null });
    for (const f of newsFlags ?? []) out.push({ id: `newsflag:${dayOfT(f.t)}`, group: "news", type: "news day", date: dayOfT(f.t), title: f.text, detail: "Labels from word rules, not signals.", source: "The site's stored news", url: null, own: true, sign: null });
    return out;
  }, [isCoin, coin, kind, cat.list, events, newsFlags]);
  const filter = useCatalystFilter({ kind, symbol: kind === "equity" ? symbol : (market?.id ?? symbol), bars, extra: pageEvents });
  const flagDay = (isCoin ? coin?.today : cat.day) ?? (filter.load?.day || null);
  // Flags after the last daily bar, inside the next 30 days (the shaded area); none on the intraday spans.
  const ahead = useMemo((): EventRow[] => (intra || !rows.length ? [] : aheadRows(filter.shown, flagDay, AHEAD_DAYS)), [filter.shown, flagDay, intra, rows.length]);
  // Past flags inside the drawn window; on an intraday span a day's events sit on that day's first bar.
  const pastMarks = useMemo((): EventRow[] => {
    if (!rows.length) return [];
    const a = rows[0].t;
    const b = rows[rows.length - 1].t;
    const past = filter.shown.filter((r) => !r.future);
    return (abars ? placeIntraday(past, abars, zone.tz) : past).filter((r) => r.t >= a - DAY_MS / 2 && r.t <= b + DAY_MS / 2);
  }, [filter.shown, rows, abars, zone.tz]);
  const catRows = useMemo(() => [...pastMarks, ...ahead], [pastMarks, ahead]);
  const onlySessions = useMemo(() => (filter.only && !intra ? catalystSessions(pastMarks) : null), [filter.only, intra, pastMarks]);
  // The x-axis runs into the next 30 days only when there is a catalyst to draw there.
  // In places on the session axis (half a slot of room at each end so the first and last candles are whole).
  const xDomain: [number, number] | null = data.length ? [data[0].x - 0.6, Math.max(data[data.length - 1].x + 0.6, ahead.length && flagDay ? axis.xOf(catDay(flagDay) + AHEAD_DAYS * DAY_MS) : -Infinity)] : null;
  // Forced closes (OKX, the last 100 or so, minutes old) are marked on the newest bar.
  const liqMark = isCoin ? coin?.liq.data?.find((l) => l.coin === coin.coin) ?? null : null;
  // The flag under the pointer and the pinned one (a click or tap pins; the card then takes clicks and shows its link).
  const [catHover, setCatHover] = useState<EventStack | null>(null);
  const [catPin, setCatPin] = useState<EventStack | null>(null);
  const plotRef = useRef<HTMLDivElement | null>(null);
  const plotShown = rows.length > 0 && !loading && !error && !(intra && (intraday.loading || intraday.error));
  useEffect(() => {
    const el = plotRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((list) => setPlotW(Math.round(list[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    setPlotW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, [plotShown]);
  // The flags take the pointer, so their layer must keep one identity across renders (a component made afresh each
  // render is unmounted and remounted, and a click that straddles a render is lost). The newest drawing code is kept
  // in a ref and called through one stable component.
  const layerDraw = useRef<(props: unknown) => ReactNode>(() => null);
  const CatalystLayerStable = useMemo(() => (props: unknown) => layerDraw.current(props), []);
  useEffect(() => {
    setCatHover(null);
    setCatPin(null);
  }, [symbol, spanIn, intra, filter.selected]);
  // Pre-market, after hours and overnight runs of drawn bars, shaded, in places on the session axis.
  const bands = useMemo(() => {
    const out: Array<{ x1: number; x2: number; s: "pre" | "post" | "overnight" }> = [];
    if (!abars || !intraday.series?.sessions) return out;
    for (const r of data) {
      const s = r.s as string | null | undefined;
      if (r.gap || !s || s === "regular") continue;
      const cur = out[out.length - 1];
      if (cur && cur.s === s && r.x - cur.x2 <= 1.5) cur.x2 = r.x + 0.5;
      else out.push({ x1: r.x - 0.5, x2: r.x + 0.5, s: s as "pre" | "post" | "overnight" });
    }
    return out;
  }, [abars, data, intraday.series?.sessions]);
  // charts1: a thin line before each trading day's first bar, where the closed time was taken out (every multi-day intraday span).
  const separators = useMemo(() => (abars ? axis.sessions.slice(1).map((x) => x.x - 0.5) : []), [abars, axis]);
  const ticks = useMemo(() => axisTicks(rows, axis, { span: intra ?? "daily", tz: intra ? zone.tz : "UTC", max: 8 }), [rows, axis, intra, zone.tz]);
  const tickLabel = useMemo(() => new Map(ticks.map((k) => [k.x, k.label])), [ticks]);
  // charts-d: 5D draws the newest day's previous session close too, read from its own 5-minute bars (1D's comes with the read).
  const prev5 = useMemo(() => (intra === "5D" && ibars ? previousSessionClose(ibars, zone.tz) : null), [intra, ibars, zone.tz]);
  const prevClose = intra === "1D" ? (intraday.series?.prevClose ?? null) : (prev5?.c ?? null);
  const prevWord = intra === "1D" ? (intraday.series?.prevCloseWord ?? "previous close") : isCoin ? "close of the previous UTC day" : "previous session close";

  const spanButtons = (
    <>
      {market &&
        INTRADAY_SPANS.map((s) => (
          <button key={s} type="button" onClick={() => chooseSpan(s)} aria-pressed={intra === s} className={`min-h-11 min-w-11 rounded-md border px-2 py-1 font-mono text-xs sm:min-h-0 sm:min-w-0 ${intra === s ? "border-primary bg-primary text-primary-ink" : "border-border text-muted"}`}>
            {s}
          </button>
        ))}
      {SPANS.map(([days, label, hint]) => (
        <button key={label} type="button" title={hint} onClick={() => chooseSpan(days)} aria-pressed={!intra && spanIn === days} className={`min-h-11 min-w-11 rounded-md border px-2 py-1 font-mono text-xs sm:min-h-0 sm:min-w-0 ${!intra && spanIn === days ? "border-primary bg-primary text-primary-ink" : "border-border text-muted"}`}>
          {label}
        </button>
      ))}
      {badge && (
        <span className={`inline-flex items-center gap-1 self-center font-mono text-xs ${badge.live ? "text-primary" : "text-muted"}`} title="Streamed trades move the newest bar; the bars are read again every minute (1D) to correct them.">
          {badge.live && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-up motion-reduce:animate-none" aria-hidden="true" />}
          {badge.text}
        </span>
      )}
    </>
  );

  // charts-c: loading, failed and empty states hold the plot's own height (h-72 + the volume pane), so the page does
  // not jump when the bars land; the words are unchanged. ux2 C: a currency has no volume pane, so its holder is the
  // plot's height alone (the live check measured the page moving up 57 px when a currency's bars landed).
  // tabs20: the holder and the plot are told apart by key, so the plot is a new box, never the holder restyled. React
  // reused the holder's box for the plot, and the browser counted that box (a pulsing, composited one) as moving from
  // just under the sticky header to off the screen: 0.29-0.64 of layout shift on every market page in the live check of
  // 814ab6f6, while on a phone the chart was below the fold the whole time.
  // charts1 item 9: while loading, faint candle shapes in the reserved height (a skeleton), the words over them.
  const holder = (text: ReactNode, tone: "muted" | "down", busy = false) => (
    <div key="holder" data-chart-holder role={busy ? "status" : tone === "down" ? "alert" : undefined} aria-live={busy ? "polite" : undefined} className={`flex ${kind === "fx" ? "h-72" : "h-[21.5rem]"} relative w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-border px-4 text-center text-sm ${tone === "down" ? "text-down" : "text-muted"} ${busy ? "bg-surface-2/60 motion-safe:animate-pulse" : ""}`}>
      {busy && (
        <svg className="pointer-events-none absolute inset-x-4 bottom-8 top-6 h-[calc(100%-3.5rem)] w-[calc(100%-2rem)] text-muted" viewBox="0 0 240 100" preserveAspectRatio="none" aria-hidden="true">
          {SKELETON.map(([lo, hi], i) => <rect key={i} x={i * 10 + 3} y={100 - hi} width={4} height={hi - lo} fill="currentColor" opacity={0.12} />)}
        </svg>
      )}
      <span className="relative">{text}</span>
    </div>
  );
  if (intra && market && (intraday.loading || intraday.error || !rows.length))
    return (
      <div>
        <div className={SPAN_ROW}>{spanButtons}</div>
        {holder(intraday.loading ? `Loading ${spec?.barWord} bars…` : intraday.error ? `${intra} chart: ${intraday.error}. The daily spans still work.` : `No ${spec?.barWord} bars came back for this symbol.`, intraday.error ? "down" : "muted", intraday.loading)}
      </div>
    );
  const withSpans = (body: ReactNode) => (
    <div>
      <div className={SPAN_ROW}>{spanButtons}</div>
      {body}
    </div>
  );
  if (loading) return withSpans(holder("Loading history…", "muted", true));
  if (error)
    return withSpans(
      holder(
        <span>
          {error}
          {onRetry && (
            <>
              {" "}
              <button type="button" onClick={onRetry} className="min-h-11 rounded-md border border-border px-2 py-1 text-xs text-muted underline-offset-2 hover:underline sm:min-h-0">
                Ask again
              </button>
            </>
          )}
        </span>,
        "down",
      ),
    );
  if (!rows.length) return withSpans(holder("No daily history came back for this symbol.", "muted"));

  const digits = priceDigits(last?.c ?? 1);
  // charts-a: the one plain line under the chart, from the closes it draws (lib/chart-kit chartSummary).
  // charts-a: the price axis reads "1.08" seven times on a currency's 1D (and "77, 77, 78, 78" on oil): enough decimals
  // for the drawn range that neighbouring ticks differ.
  const yd = rows.length ? tickDigits(Math.min(...rows.map((r) => r.l ?? r.c)), Math.max(...rows.map((r) => r.h ?? r.c)), 5) : 2;
  // charts1 item 5: the price axis wide enough for its longest label and the newest-price tag (never clipped), the same
  // width under every pane so their bars line up.
  const yw = Math.max(52, Math.ceil(Math.max(num(Math.max(...rows.map((r) => r.h ?? r.c)), yd).length, num(last?.c, digits).length) * 6.4) + 12);
  // charts1 item 10: the summary reads the source's own bars (on an intraday span, the read before it is added up), so the
  // bar size changes none of its figures; a stock's 5D or 1M names the sessions it shows ("over 5 sessions"), not the
  // calendar days from its first bar to its last.
  const summary = chartSummary((ibars ?? rows).map((r) => ({ t: r.t, v: r.c })), { unit: "price", digits, tz: intra ? zone.tz : undefined, sessions: ibars && kind === "equity" && intra !== "1D" ? sessionCount(ibars, zone.tz) : undefined });
  // On intraday bars the 52-week lines mean nothing; they are hidden.
  const shownFirst = OVERLAYS.filter((o) => o.first && !(intra && o.id === "hl52"));
  const shownMore = OVERLAYS.filter((o) => !o.first);
  const moreOn = shownMore.filter((o) => on.has(o.id)).length + panes.filter((p) => !FIRST_PANES.has(p) && PANES.some((x) => x.id === p)).length;
  const timeOfRow = (i: number) => (rows[i] ? (intra ? `${timeText(rows[i].t, true)} ${zone.label}` : dayLabel(rows[i].t)) : "");
  const stackHandlers = crosshairHandlers(hover, plotSpy, plotRef, axis.xs);

  const paneChip = (p: (typeof PANES)[number]) => {
    const short = shortOf(p.id);
    const words = short ?? (intra ? null : testWords(p.id));
    const active = panes.includes(p.id) && !short;
    return (
      <button key={p.id} type="button" onClick={() => togglePane(p.id)} aria-pressed={active} disabled={!!short} title={short ? `${p.label} needs ${needFor(p.id)} ${shownWord ?? "daily"} bars before its first value; this chart has ${barsHere}.` : undefined} className={`${chipClass(active)} disabled:cursor-not-allowed disabled:opacity-60`}>
        {p.label}
        {words && <span className="text-muted"> — {words}</span>}
      </button>
    );
  };
  const coinChip = (p: (typeof COIN_PANES)[number]) => {
    const active = panes.includes(p.id);
    return (
      <button key={p.id} type="button" onClick={() => togglePane(p.id)} aria-pressed={active} className={chipClass(active)} title={UNTESTED}>
        {p.label}
      </button>
    );
  };

  const chip = (o: (typeof OVERLAYS)[number]) => {
    const short = shortOf(o.id);
    // On an intraday span the bars are said once, above the chips; on the daily spans each chip keeps its test result.
    const words = short ?? (intra ? null : testWords(o.id));
    return (
      <button key={o.id} type="button" onClick={() => toggle(o.id)} aria-pressed={on.has(o.id) && !short} disabled={!!short} title={short ? `${o.label} needs ${needFor(o.id)} ${shownWord ?? "daily"} bars before its first value; this chart has ${barsHere}.` : undefined} className={`${chipClass(on.has(o.id) && !short)} disabled:cursor-not-allowed disabled:opacity-60`}>
        <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: o.color }} aria-hidden="true" />
        {o.label}
        {words && <span className="text-muted"> — {words}</span>}
      </button>
    );
  };

  /** One crosshair read-out with every value on screen. */
  const tip = ({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Record<string, unknown> }> }) => {
    const r = payload?.[0]?.payload;
    if (!active || !r || r.gap) return null;
    const lines: Array<[string, ReactNode]> = [];
    if (typeof r.c === "number") {
      if (ohlc) lines.push(["O / H / L / C", `${num(r.o, digits)} / ${num(r.h, digits)} / ${num(r.l, digits)} / ${num(r.c, digits)}`]);
      else lines.push(["Close", num(r.c, digits)]);
      lines.push(["Change", typeof r.noPrev === "string" ? `no bar for ${r.noPrev}, the session before` : pctTxt(r.chg as number | null, 2)]);
      if (vol) lines.push(["Volume", `${big(r.v as number | null)}${typeof r.relVol === "number" ? ` (${r.relVol.toFixed(1)}× its 20-${spec ? "bar" : "day"} average)` : ""}`]);
      for (const o of visibleLines) lines.push([o.label, num(r[LINE_KEY[o.id]!], digits)]);
      if (isOn("bollinger")) lines.push(["Bollinger", `${num(r.bbLower, digits)} – ${num(r.bbUpper, digits)}`]);
      if (isOn("bollinger") && !intra && typeof r.bbPct === "number") lines.push(["Band width", `${r.bbSqueeze ? "squeeze: " : ""}wider than ${Math.round(r.bbPct * 100)}% of its past year`]);
      if (isOn("donchian")) lines.push(["Donchian", `${num(r.dcLower, digits)} – ${num(r.dcUpper, digits)}`]);
      if (isOn("ichimoku")) lines.push(["Ichimoku", `conv. ${num(r.tenkan, digits)}, base ${num(r.kijun, digits)}, cloud ${num(r.spanA, digits)} / ${num(r.spanB, digits)}`]);
      if (showRel && rel) lines.push([`vs ${benchLabel ?? "benchmark"}`, num(r.rel, digits)]);
      if (cmp && compare) lines.push([`${compare.label} (started level)`, num(r.cmp, digits)]);
      if (shownPanes.includes("bbands") || isOn("bollinger")) {
        if (typeof r.bbPctB === "number" && typeof r.bbWidth === "number") lines.push(["%B / bandwidth", `${Math.round(r.bbPctB * 100)}% / ${(r.bbWidth * 100).toFixed(1)}%`]);
        if (r.bbBreak === 1 || r.bbBreak === -1) lines.push(["Band broke", `${r.bbBreak === 1 ? "up" : "down"} after a squeeze${typeof r.relVol === "number" ? `, volume ${r.relVol.toFixed(1)}x its 20-day mean` : ""}`]);
      }
      if (shownPanes.includes("rsi")) lines.push(["RSI 14", num(r.rsi, 1)]);
      if (shownPanes.includes("stochRsi")) lines.push(["Stoch RSI %K / %D", `${num(r.stochK, 1)} / ${num(r.stochD, 1)}`]);
      if (shownPanes.includes("macd")) lines.push(["MACD / signal / hist", `${num(r.macd, digits)} / ${num(r.macdSignal, digits)} / ${num(r.macdHist, digits)}`]);
      if (shownPanes.includes("atr")) lines.push(["ATR 14", num(r.atr, digits)]);
      if (shownPanes.includes("adx")) lines.push(["ADX / +DI / −DI", `${num(r.adx, 1)} / ${num(r.plusDI, 1)} / ${num(r.minusDI, 1)}`]);
      if (shownPanes.includes("obv")) lines.push(["OBV", big(r.obv as number | null)]);
      if (shownPanes.includes("cvd")) lines.push(["Volume delta (day / running)", `${signedBig(r.deltaD)} / ${signedBig(r.cvdD)}`]);
      if (shownPanes.includes("funding")) lines.push(["Funding, mean per 8 h", typeof r.fundingD === "number" ? `${(r.fundingD * 100).toFixed(4)}%` : DASH]);
      if (shownPanes.includes("oi")) lines.push(["Open interest", typeof r.oiD === "number" ? `$${big(r.oiD)}` : DASH]);
      if (shownPanes.includes("etf")) lines.push(["ETF net flow", typeof r.etfD === "number" ? `${r.etfD < 0 ? "−" : ""}$${big(Math.abs(r.etfD))}` : DASH]);
    }
    const vp = !intra && typeof r.t === "number" ? band.byDay.get(dayOfT(r.t as number)) : undefined;
    if (vp && vp.code != null) lines.push(["Verdict that day (replayed)", vp.code > 0 ? `${verdictWord(boardOfKind(kind), true)} ${vp.code === 2 ? "strong" : "weak"}` : `NOT A BUY${vp.reason ? ` · ${vp.reason}` : ""}`]);
    if (Array.isArray(r.fan80) && typeof r.target === "number") {
      lines.push(["Tested range, 8 in 10", `${num((r.fan80 as number[])[0], digits)} – ${num((r.fan80 as number[])[1], digits)}`]);
      lines.push(["Tested range, 5 in 10", `${num((r.fan50 as number[])[0], digits)} – ${num((r.fan50 as number[])[1], digits)}`]);
    }
    return (
      <div className="max-w-[18rem] rounded-lg border border-border bg-surface px-2 py-1.5 text-[11px] shadow">
        <div className="mb-1 text-muted">{intra ? `${timeText(r.t as number, true)} ${zone.label}${r.s && r.s !== "regular" ? ` · ${SESSION_NAME[r.s as "pre" | "post" | "overnight"]}` : ""}${r.live ? " · built from live trades" : ""}` : dayLabel(r.t as number)}</div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-2">
          {lines.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-mono">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  };

  /** The keyboard crosshair's spoken line: the day, its prices and the verdict that day. */
  const kbWords = (r: ChartRow): string => {
    const when = intra ? `${timeText(r.t, true)} ${zone.label}` : dayLabel(r.t);
    const px = ohlc ? `open ${num(r.o, digits)}, high ${num(r.h, digits)}, low ${num(r.l, digits)}, close ${num(r.c, digits)}` : `close ${num(r.c, digits)}`;
    const vp = !intra ? band.byDay.get(dayOfT(r.t)) : undefined;
    const verdict = vp?.code != null ? `, verdict ${verdictWord(boardOfKind(kind), vp.code > 0)}` : "";
    return `${when}: ${px}, ${r.noPrev ? `no day change: no bar for ${r.noPrev}` : `change ${pctTxt(r.chg, 2)}`}${vol && r.v != null ? `, volume ${big(r.v)}` : ""}${verdict}.`;
  };

  const sc = (props: unknown) => scalesOf(props, axis.xOf);
  /**
   * Candles (wick and body), drawn from the chart's own scales. charts1 item 9: crisp at any size (the wick on a whole
   * pixel, the body an odd number of pixels wide around it, 3 to 15 by the slot's width); every up candle is hollow and
   * every down candle filled (owner 2026-12-14), since candles are drawn only where a slot has 4 px or more.
   */
  const Candles = (props: unknown) => {
    const s = sc(props);
    if (!s) return null;
    const w = Math.max(3, Math.min(15, 2 * Math.floor(s.slot * 0.36) + 1));
    return (
      <g aria-hidden="true" shapeRendering="crispEdges">
        {rows.map((r) => {
          const cx = Math.round(s.x(r.t)) + 0.5;
          const up = r.o != null && r.c >= r.o;
          const color = r.o != null ? (up ? "var(--color-up)" : "var(--color-down)") : "var(--color-muted)";
          const top = Math.round(s.y(Math.max(r.o ?? r.c, r.c)));
          const bot = Math.round(s.y(Math.min(r.o ?? r.c, r.c)));
          const x0 = cx - w / 2;
          // The wick is drawn above and below the body, never through a hollow body.
          return (
            <g key={r.t} opacity={onlySessions && !onlySessions.has(dayOfT(r.t)) ? 0.22 : 1}>
              {r.h != null && <line x1={cx} x2={cx} y1={Math.round(s.y(r.h))} y2={top} stroke={color} strokeWidth={1} />}
              {r.l != null && <line x1={cx} x2={cx} y1={bot} y2={Math.round(s.y(r.l))} stroke={color} strokeWidth={1} />}
              {up ? <rect x={x0 + 0.5} y={top + 0.5} width={w - 1} height={Math.max(1, bot - top - 1)} fill="none" stroke={color} strokeWidth={1} /> : <rect x={x0} y={top} width={w} height={Math.max(1, bot - top)} fill={color} />}
            </g>
          );
        })}
      </g>
    );
  };

  /**
   * The newest price as a tag on the right axis (green when it is at or above the previous close, red below), with a
   * faint line across; the previous close's words sit at the left end of its own line, away from the newest bars and
   * the tag (the photo had them over the line and the price).
   */
  const PriceTags = (props: unknown) => {
    const s = sc(props);
    if (!s || !last) return null;
    const right = s.left + s.width;
    const yl = Math.round(s.y(last.c)) + 0.5;
    const ref = prevClose ?? (intra ? null : (prevBar?.c ?? null));
    const color = ref == null ? "var(--color-chart-price)" : last.c >= ref ? "var(--color-up)" : "var(--color-down)";
    const prevText = prevClose != null ? `${prevWord} ${num(prevClose, digits)}` : null;
    const yp = prevClose != null ? Math.round(s.y(prevClose)) + 0.5 : null;
    return (
      <g data-price-tag="">
        <line x1={s.left} x2={right} y1={yl} y2={yl} stroke={color} strokeOpacity={0.55} strokeDasharray="1 3" shapeRendering="crispEdges" />
        <rect x={right + 1} y={yl - 8.5} width={yw - 2} height={16} rx={2} fill={color} />
        <text x={right + 4} y={yl + 3.5} fontSize={10} fill="var(--color-bg)" fontFamily="ui-monospace, monospace">{num(last.c, digits)}</text>
        {prevText && yp != null && (
          <g>
            <rect x={s.left + 2} y={yp - 14} width={prevText.length * 5.3 + 8} height={12} rx={2} fill="var(--color-surface)" opacity={0.85} />
            <text x={s.left + 6} y={yp - 5} fontSize={9} fill="var(--color-muted)">{prevText}</text>
          </g>
        )}
      </g>
    );
  };

  /** Volume by price at the right edge: each slice's bar length is its share of the largest slice. */
  const Profile = (props: unknown) => {
    const s = sc(props);
    if (!s || !profile.length) return null;
    const maxV = Math.max(...profile.map((p) => p.volume));
    if (!(maxV > 0)) return null;
    const room = s.width * 0.22;
    const right = s.left + s.width;
    return (
      <g aria-hidden="true">
        {profile.map((p) => {
          const y1 = s.y(p.hi);
          const y2 = s.y(p.lo);
          const len = (p.volume / maxV) * room;
          return <rect key={p.lo} x={right - len} y={Math.min(y1, y2)} width={len} height={Math.max(1, Math.abs(y2 - y1) - 1)} fill="var(--color-muted)" opacity={0.18} />;
        })}
      </g>
    );
  };

  /**
   * The catalyst layers: the shaded "next 30 days" with the flags ahead, the past flags with a ring on the price line,
   * and (with "only days with a catalyst" on a line chart) the day's own stretch of the line redrawn at full strength.
   */
  const closeAt = new Map(rows.map((r, i) => [r.t, i]));
  layerDraw.current = (props: unknown) => {
    const s = sc(props);
    if (!s || !rows.length) return null;
    const x0 = s.x(rows[rows.length - 1].t);
    const x1 = s.left + s.width;
    const stacks = stackRows(catRows, s.x);
    const active = (catPin ?? catHover)?.t ?? null;
    return (
      <g>
        {ahead.length > 0 && x1 > x0 && <rect x={x0} y={s.top} width={x1 - x0} height={s.height} fill="var(--color-primary)" opacity={0.04} aria-hidden="true" />}
        {ahead.length > 0 && x1 - x0 > 60 && <text x={x1 - 4} y={s.top + 10} textAnchor="end" fontSize={9} fill="var(--color-muted)">next {AHEAD_DAYS} days</text>}
        {onlySessions && !drawCandles && (
          <g aria-hidden="true">
            {rows.map((r, i) => (i > 0 && onlySessions.has(dayOfT(r.t)) ? <line key={r.t} x1={s.x(rows[i - 1].t)} y1={s.y(rows[i - 1].c)} x2={s.x(r.t)} y2={s.y(r.c)} stroke="var(--color-chart-price)" strokeWidth={2.25} strokeLinecap="round" /> : null))}
          </g>
        )}
        <CatalystMarks
          stacks={stacks}
          top={s.top}
          height={s.height}
          yOf={(st) => {
            const i = closeAt.get(st.t);
            return i == null ? null : s.y(rows[i].c);
          }}
          active={active}
          onHover={(st) => setCatHover(st)}
          onPin={(st) => setCatPin((cur) => (cur && cur.t === st.t && cur.future === st.future ? null : st))}
        />
      </g>
    );
  };

  /** Forced closes on the newest bar: a downward triangle for longs closed, upward for shorts, sized by the larger side. */
  const LiqMark = (props: unknown) => {
    const s = sc(props);
    if (!s || !liqMark || !rows.length) return null;
    const r = rows[rows.length - 1];
    const x = s.x(r.t);
    const longs = liqMark.longUsd >= liqMark.shortUsd;
    const y = longs ? s.y(r.l ?? r.c) + 10 : s.y(r.h ?? r.c) - 10;
    return (
      <g>
        <title>{`Forced closes, OKX ${liqMark.coin}-USDT perpetual, the last ${liqMark.count} over ${liqMark.minutes} minutes (newest ${new Date(liqMark.newest).toISOString().slice(11, 16)} UTC): longs ${big(liqMark.longUsd)}, shorts ${big(liqMark.shortUsd)}. ${UNTESTED}`}</title>
        <path d={longs ? `M${x - 5},${y - 4} h10 l-5,8 z` : `M${x - 5},${y + 4} h10 l-5,-8 z`} fill={longs ? "var(--color-down)" : "var(--color-up)"} />
      </g>
    );
  };

  /** Volume bars coloured by an up or down bar; one taller than the pane is cut at the top and marked by a short line. */
  const VolumeBars = (props: unknown) => {
    const s = sc(props);
    if (!s) return null;
    const w = Math.max(1, Math.min(15, 2 * Math.floor(s.slot * 0.36) + 1));
    const base = Math.round(s.y(0));
    const top = s.top;
    return (
      <g aria-hidden="true" shapeRendering="crispEdges">
        {rows.map((r) => {
          if (r.v == null || !(r.v > 0)) return null;
          const x = Math.round(s.x(r.t)) + 0.5 - w / 2;
          const cut = volCap != null && r.v > volCap;
          const y = cut ? top : Math.round(s.y(r.v));
          const fill = r.up ? "var(--color-up)" : "var(--color-down)";
          return (
            <g key={r.t}>
              <rect x={x} y={y} width={w} height={Math.max(0, base - y)} fill={fill} opacity={typeof r.relVol === "number" && r.relVol >= 2 ? 0.95 : 0.5} />
              {cut && <line x1={x - 1} x2={x + w + 1} y1={top + 0.5} y2={top + 0.5} stroke="var(--color-fg)" strokeWidth={1} />}
            </g>
          );
        })}
      </g>
    );
  };

  const MacdBars = (props: unknown) => {
    const s = sc(props);
    if (!s) return null;
    const w = Math.max(1, Math.min(10, s.slot * 0.6));
    const zero = s.y(0);
    return (
      <g aria-hidden="true">
        {rows.map((r) => {
          const h = r.macdHist as number | null;
          if (h == null) return null;
          const y = s.y(h);
          return <rect key={r.t} x={s.x(r.t) - w / 2} y={Math.min(y, zero)} width={w} height={Math.abs(zero - y)} fill={h >= 0 ? "var(--color-up)" : "var(--color-down)"} opacity={0.6} />;
        })}
      </g>
    );
  };

  /**
   * ux1: the verdict band along the foot of the price plot: green where the indicator rule read BUY, red on a sell
   * reading, grey on any other NOT A BUY, nothing where the rule could not be read; a triangle where it changed
   * (up: to BUY, down: to NOT A BUY), left out when the window holds more changes than can be told apart.
   */
  const tOfDay = new Map(rows.map((r) => [dayOfT(r.t), r.t]));
  const VerdictBand = (props: unknown) => {
    const s = sc(props);
    if (!s || !band.runs.length) return null;
    const half = Math.max(0.5, s.slot / 2);
    const y = s.top + s.height - 6;
    const marks = band.changes.length <= 40 ? band.changes : [];
    return (
      <g aria-hidden="true" data-verdict-band="">
        {band.runs.map((run) => {
          if (run.state === "none") return null;
          const a = tOfDay.get(run.from);
          const b = tOfDay.get(run.to);
          if (a == null || b == null) return null;
          const x0 = s.x(a) - half;
          const x1 = s.x(b) + half;
          return <rect key={run.from} x={x0} y={y} width={Math.max(1, x1 - x0)} height={6} fill={BAND_FILL[run.state]} opacity={BAND_OPACITY[run.state]} />;
        })}
        {marks.map((c) => {
          const t = tOfDay.get(c.day);
          if (t == null) return null;
          const x = s.x(t);
          return c.to === "buy" ? <path key={c.day} d={`M${x - 4},${y - 2} h8 l-4,-7 z`} fill="var(--color-up)" /> : <path key={c.day} d={`M${x - 4},${y - 9} h8 l-4,7 z`} fill="var(--color-muted)" />;
        })}
      </g>
    );
  };

  // charts1 item 5: the session axis's own labels (hours on 1D, each trading day's start on 5D and 1M, weeks, months
  // or years on the daily spans), each on a bar's place, never a mid-session hour.
  const xAxis = (show: boolean) => (
    <XAxis dataKey="x" type="number" scale="linear" domain={xDomain ?? ["dataMin", "dataMax"]} allowDataOverflow hide={!show} ticks={ticks.map((k) => k.x)} interval="preserveStartEnd" tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => tickLabel.get(x) ?? ""} minTickGap={16} />
  );

  const fanNote = own ? `Tested 12-month range from the ${own.setAt} month-end close: the darker band is the range that held about 5 times in 10 on history (${Math.round(((PT.halves[0].in50 + PT.halves[1].in50) / 2) * 100)}%), the lighter about 8 in 10 (${Math.round(((PT.halves[0].in80 + PT.halves[1].in80) / 2) * 100)}%), register 2026-12-02-price-target-12m. Only the end of ${own.forMonth} was tested; the straight edges between are drawn, not forecast.` : null;

  return (
    <div>
      {/* uiux7 C: one row on a phone that scrolls sideways (it wrapped onto four rows of 44 px buttons above the plot). */}
      <div className={SPAN_ROW}>
        {spanButtons}
        {ohlc && (
          <button type="button" onClick={() => setCandles((v) => !v)} aria-pressed={candles} className={chipClass(candles)}>
            {candles ? "Candles" : "Line"}
          </button>
        )}
        <button type="button" onClick={() => setLog((v) => !v)} aria-pressed={log} className={chipClass(log)}>
          {log ? "Log scale" : "Linear scale"}
        </button>
        {!intra && (
          <button type="button" onClick={() => setShowVerdict((v) => !v)} aria-pressed={showVerdict} className={chipClass(showVerdict)} title="The BUY / NOT A BUY verdict replayed on each day: a band along the foot of the chart">
            BUY history
          </button>
        )}
        {benchBars && !intra && (
          <button type="button" onClick={() => setShowRel((v) => !v)} aria-pressed={showRel} className={chipClass(showRel)}>
            vs {benchLabel ?? "benchmark"}
          </button>
        )}
        {own && !intra && (
          <button type="button" onClick={() => setFanChoice(!showFan)} aria-pressed={showFan} className={chipClass(showFan)}>
            Tested 12-month range
          </button>
        )}
      </div>

      {/* charts1 item 8: one stack (price, volume, lower panes) shares the crosshair: mouse, pen or touch (tap, then drag sideways). */}
      <div data-chart-stack="" className="touch-pan-y" {...stackHandlers}>
      <div
        key="plot"
        className="relative h-72 w-full touch-pan-y rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        ref={plotRef}
        role="group"
        tabIndex={0}
        aria-roledescription="chart"
        aria-label={`${symbol} price chart${summary ? `: ${summary}` : ""}. Left and right arrows step through the ${intra ? "bars" : "days"}; Home and End jump to the first and last; Escape leaves.`}
        onKeyDown={(e) => {
          const n = rows.length;
          if (!n) return;
          const step = e.shiftKey ? 10 : 1;
          const at = kbAt ?? n - 1;
          const next = e.key === "ArrowLeft" ? Math.max(0, at - (kbAt == null ? 0 : step)) : e.key === "ArrowRight" ? Math.min(n - 1, at + (kbAt == null ? 0 : step)) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "Escape" ? null : undefined;
          if (next === undefined) return;
          e.preventDefault();
          setKbAt(next);
        }}
        onBlur={() => setKbAt(null)}
      >
        <p className="sr-only" aria-live="polite" aria-atomic="true">{kbAt != null && rows[kbAt] ? kbWords(rows[kbAt]) : ""}</p>
        {(catPin ?? catHover) && <CatalystCard stack={(catPin ?? catHover) as EventStack} left={(catPin ?? catHover)!.x} width={plotRef.current?.clientWidth ?? 320} pinned={!!catPin} onClose={() => setCatPin(null)} />}
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            {xAxis(!vol && !shownPanes.length)}
            <YAxis scale={log ? "log" : "linear"} domain={["auto", "auto"]} allowDataOverflow={false} orientation="right" width={yw} tickCount={7} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(v: number) => num(v, yd)} />
            <Customized component={PlotSpy} />
            {bands.map((b) => (
              <ReferenceArea key={b.x1} x1={b.x1} x2={b.x2} ifOverflow="hidden" fill={b.s === "pre" ? "var(--color-series-blue)" : b.s === "post" ? "var(--color-series-purple)" : "var(--color-series-slate)"} fillOpacity={b.s === "overnight" ? 0.12 : 0.08} stroke="none" label={{ value: SESSION_NAME[b.s], position: "insideTopLeft", fontSize: 9, fill: "var(--color-muted)" }} />
            ))}
            {separators.map((x) => <ReferenceLine key={x} x={x} stroke="var(--color-border)" strokeDasharray="2 3" />)}
            {prevClose != null && <ReferenceLine y={prevClose} stroke="var(--color-muted)" strokeDasharray="5 4" ifOverflow="extendDomain" />}
            {isOn("ichimoku") && <Area dataKey="cloud" stroke="none" fill="var(--color-series-periwinkle)" fillOpacity={0.15} isAnimationActive={false} connectNulls={false} />}
            {isOn("bollinger") && squeezeRuns.map((q) => <ReferenceArea key={`sq${q.from}`} x1={axis.xOf(q.from) - 0.5} x2={axis.xOf(q.to) + 0.5} ifOverflow="hidden" fill="var(--color-series-gold)" fillOpacity={0.14} stroke="none" />)}
            {isOn("bollinger") && <Area dataKey="bbBand" stroke="var(--color-series-gold)" strokeOpacity={0.5} strokeWidth={1} fill="var(--color-series-gold)" fillOpacity={0.08} isAnimationActive={false} />}
            {isOn("bollinger") && breakMarks.map((m) => <ReferenceDot key={`bk${m.t}`} x={axis.xOf(m.t)} y={m.c} r={4} ifOverflow="hidden" fill={m.up ? "var(--color-up)" : "var(--color-down)"} stroke="var(--color-surface)" strokeWidth={1} label={{ value: m.up ? "▲" : "▼", position: m.up ? "top" : "bottom", fontSize: 10, fill: m.up ? "var(--color-up)" : "var(--color-down)" }} />)}
            {showFan && own && <Area dataKey="fan80" stroke="var(--color-primary)" strokeOpacity={0.5} strokeDasharray="4 3" fill="var(--color-primary)" fillOpacity={0.08} connectNulls isAnimationActive={false} />}
            {showFan && own && <Area dataKey="fan50" stroke="var(--color-primary)" strokeOpacity={0.7} fill="var(--color-primary)" fillOpacity={0.16} connectNulls isAnimationActive={false} />}
            {isOn("vprofile") && profile.length > 0 && <Customized component={Profile} />}
            {isOn("donchian") && <Line dataKey="dcUpper" stroke="var(--color-series-teal)" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {isOn("donchian") && <Line dataKey="dcLower" stroke="var(--color-series-teal)" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {isOn("ichimoku") && <Line dataKey="tenkan" stroke="var(--color-series-coral)" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {isOn("ichimoku") && <Line dataKey="kijun" stroke="var(--color-series-periwinkle)" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {visibleLines.map((o) => (
              <Line key={o.id} dataKey={LINE_KEY[o.id]} stroke={o.color} dot={false} strokeWidth={o.id === "sma20" ? 1.5 : 1} isAnimationActive={false} />
            ))}
            {cmp && <Line dataKey="cmp" stroke="var(--color-series-orange)" dot={false} strokeWidth={1.5} connectNulls isAnimationActive={false} />}
            {showRel && rel && <Line dataKey="rel" stroke="var(--color-series-purple)" dot={false} strokeWidth={1.25} strokeDasharray="4 3" connectNulls isAnimationActive={false} />}
            {/* Invisible high and low lines give the price axis its range when candles (drawn by hand) replace the line. */}
            {drawCandles && <Line dataKey="h" stroke="transparent" dot={false} activeDot={false} isAnimationActive={false} />}
            {drawCandles && <Line dataKey="l" stroke="transparent" dot={false} activeDot={false} isAnimationActive={false} />}
            {!drawCandles && (
              <defs>
                <linearGradient id={priceFill} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style={{ stopColor: "var(--color-chart-price)", stopOpacity: onlySessions ? 0.08 : 0.28 }} />
                  <stop offset="100%" style={{ stopColor: "var(--color-chart-price)", stopOpacity: 0 }} />
                </linearGradient>
              </defs>
            )}
            {drawCandles ? <Customized component={Candles} /> : <Area dataKey="c" type="linear" stroke="var(--color-chart-price)" strokeOpacity={onlySessions ? 0.25 : 1} fill={`url(#${priceFill})`} dot={false} strokeWidth={1.75} isAnimationActive={false} />}
            {windowZone && !intra && <ReferenceArea y1={windowZone.low} y2={windowZone.past} ifOverflow="extendDomain" fill="var(--color-up)" fillOpacity={0.1} stroke="none" label={{ value: `${windowZone.label}: ${num(windowZone.low, digits)}–${num(windowZone.past, digits)}`, position: "insideTopRight", fontSize: 10, fill: "var(--color-muted)" }} />}
            {windowZone && !intra && <ReferenceLine y={windowZone.anchor} stroke="var(--color-up)" strokeOpacity={0.6} strokeDasharray="4 3" />}
            {isOn("hl52") && hl52 && !intra && <ReferenceLine y={hl52.high} stroke="var(--color-up)" strokeDasharray="2 4" label={{ value: `${yearTag} high ${num(hl52.high, digits)}`, position: "insideTopLeft", fontSize: 10, fill: "var(--color-muted)" }} />}
            {isOn("hl52") && hl52 && !intra && <ReferenceLine y={hl52.low} stroke="var(--color-down)" strokeDasharray="2 4" label={{ value: `${yearTag} low ${num(hl52.low, digits)}`, position: "insideBottomLeft", fontSize: 10, fill: "var(--color-muted)" }} />}
            {isOn("pivots") && pivots && (["r2", "r1", "p", "s1", "s2"] as const).map((k) => <ReferenceLine key={k} y={pivots[k]} stroke="var(--color-series-copper)" strokeOpacity={k === "p" ? 0.9 : 0.5} strokeDasharray="1 3" label={{ value: `${k.toUpperCase()} ${num(pivots[k], digits)}`, position: "insideRight", fontSize: 9, fill: "var(--color-muted)" }} />)}
            {isOn("fib") && fibs.map((f) => <ReferenceLine key={f.level} y={f.price} stroke="var(--color-series-khaki)" strokeOpacity={0.6} strokeDasharray="6 4" label={{ value: `${(f.level * 100).toFixed(1)}%`, position: "insideLeft", fontSize: 9, fill: "var(--color-muted)" }} />)}
            {!intra && showVerdict && band.runs.length > 0 && <Customized component={VerdictBand} />}
            {(catRows.length > 0 || ahead.length > 0) && <Customized component={CatalystLayerStable} />}
            {liqMark && <Customized component={LiqMark} />}
            <Customized component={PriceTags} />
          </ComposedChart>
        </ResponsiveContainer>
        <Crosshair store={hover} spy={plotSpy} xs={axis.xs} ys={rows.map((r) => r.c)} tip={(i) => tip({ active: true, payload: [{ payload: dataOfRow[i] as Record<string, unknown> }] })} timeOf={!vol && !shownPanes.length ? timeOfRow : undefined} priceOf={(y) => (plotSpy.current?.y.invert ? num(plotSpy.current.y.invert(y), digits) : "")} axisWidth={yw} hidden={!!(catPin || catHover)} />
      </div>

      {vol && (
        <div className="relative h-14 w-full" aria-label="Volume">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 2, right: 4, left: 0, bottom: 0 }}>
              {xAxis(!shownPanes.length)}
              <YAxis domain={[0, volCap ?? "dataMax"]} allowDataOverflow orientation="right" width={yw} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(v: number) => big(v)} tickCount={2} />
              <Customized component={VolSpy} />
              <Line dataKey="v" stroke="none" dot={false} activeDot={false} isAnimationActive={false} />
              <Customized component={VolumeBars} />
              <Line dataKey="vAvg" stroke="var(--color-fg)" strokeOpacity={0.55} strokeWidth={1} dot={false} activeDot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
          <PaneCursor store={hover} spy={volSpy} xs={axis.xs} timeOf={!shownPanes.length ? timeOfRow : undefined} />
        </div>
      )}

      {shownPanes.map((pane, k) => (
        <div key={pane} className="relative mt-1 h-28 w-full" role="img" aria-label={`${[...PANES, ...COIN_PANES].find((p) => p.id === pane)?.label ?? pane} pane`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              {xAxis(k === shownPanes.length - 1)}
              <YAxis orientation="right" width={yw} domain={pane === "rsi" || pane === "stochRsi" ? [0, 100] : pane === "adx" ? [0, "auto"] : ["auto", "auto"]} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(v: number) => (pane === "obv" || pane === "cvd" || pane === "oi" || pane === "etf" ? signedBig(v).replace(/^\+/, "") : pane === "funding" ? `${(v * 100).toFixed(3)}%` : pane === "bbands" ? `${Math.round(v * 100)}%` : num(v, pane === "macd" || pane === "atr" ? 2 : 0))} tickCount={3} />
              <Customized component={paneSpy(pane).Comp} />
              {pane === "rsi" && <ReferenceLine y={70} stroke="var(--color-down)" strokeDasharray="3 3" />}
              {pane === "rsi" && <ReferenceLine y={30} stroke="var(--color-up)" strokeDasharray="3 3" />}
              {pane === "rsi" && <Line dataKey="rsi" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "stochRsi" && <ReferenceLine y={80} stroke="var(--color-down)" strokeDasharray="3 3" />}
              {pane === "stochRsi" && <ReferenceLine y={20} stroke="var(--color-up)" strokeDasharray="3 3" />}
              {pane === "stochRsi" && <Line dataKey="stochK" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "stochRsi" && <Line dataKey="stochD" stroke="var(--color-series-purple)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "macd" && <ReferenceLine y={0} stroke="var(--color-border)" />}
              {pane === "macd" && <Customized component={MacdBars} />}
              {pane === "macd" && <Line dataKey="macd" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "macd" && <Line dataKey="macdSignal" stroke="var(--color-series-purple)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "atr" && <Line dataKey="atr" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "adx" && <ReferenceLine y={25} stroke="var(--color-border)" strokeDasharray="3 3" />}
              {pane === "adx" && <Line dataKey="adx" stroke="var(--color-fg)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "adx" && <Line dataKey="plusDI" stroke="var(--color-up)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "adx" && <Line dataKey="minusDI" stroke="var(--color-down)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "obv" && <Line dataKey="obv" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "bbands" && <YAxis yAxisId="bw" orientation="left" width={40} domain={[0, "auto"]} tick={{ fontSize: 9, fill: "var(--color-series-gold)" }} tickFormatter={(v: number) => `${(v * 100).toFixed(0)}%`} tickCount={3} />}
              {pane === "bbands" && <ReferenceLine y={1} stroke="var(--color-up)" strokeDasharray="3 3" />}
              {pane === "bbands" && <ReferenceLine y={0} stroke="var(--color-down)" strokeDasharray="3 3" />}
              {pane === "bbands" && squeezeRuns.map((q) => <ReferenceArea key={`psq${q.from}`} x1={axis.xOf(q.from) - 0.5} x2={axis.xOf(q.to) + 0.5} ifOverflow="hidden" fill="var(--color-series-gold)" fillOpacity={0.14} stroke="none" />)}
              {pane === "bbands" && <Line dataKey="bbPctB" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "bbands" && <Line yAxisId="bw" dataKey="bbWidth" stroke="var(--color-series-gold)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "cvd" && <ReferenceLine y={0} stroke="var(--color-border)" />}
              {pane === "cvd" && <Line dataKey="cvdD" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} connectNulls={false} isAnimationActive={false} />}
              {pane === "funding" && <ReferenceLine y={0.0001} stroke="var(--color-down)" strokeDasharray="3 3" label={{ value: "H8 line 0.01%", position: "insideTopLeft", fontSize: 9, fill: "var(--color-muted)" }} />}
              {pane === "funding" && <ReferenceLine y={0} stroke="var(--color-border)" />}
              {pane === "funding" && <Line dataKey="fundingD" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} connectNulls={false} isAnimationActive={false} />}
              {pane === "oi" && <Line dataKey="oiD" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} connectNulls={false} isAnimationActive={false} />}
              {pane === "etf" && <ReferenceLine y={0} stroke="var(--color-border)" />}
              {pane === "etf" && <Bar dataKey="etfD" isAnimationActive={false}>{data.map((r, i) => {
                    const x = (r as Record<string, unknown>).etfD;
                    return <Cell key={i} fill={typeof x === "number" && x < 0 ? "var(--color-down)" : "var(--color-up)"} />;
                  })}</Bar>}
            </ComposedChart>
          </ResponsiveContainer>
          <PaneCursor store={hover} spy={paneSpy(pane).ref} xs={axis.xs} timeOf={k === shownPanes.length - 1 ? timeOfRow : undefined} />
        </div>
      ))}
      </div>

      {summary && <p className="mt-1.5 text-sm" data-chart-summary="">{summary}</p>}

      {/* charts1 item 7: lines and panes in one compact row (the common ones, then "More"), the bars they run on said once. */}
      <div className="mb-2 flex flex-wrap items-center gap-2" role="group" aria-label="Lines and panes">
        <span className="font-mono text-xs text-muted" data-chart-bars="">{intra ? `On ${shownWord} bars:` : "Lines:"}</span>
        {shownFirst.map(chip)}
        {PANES.filter((p) => FIRST_PANES.has(p.id)).map(paneChip)}
        {isCoin && !intra && COIN_PANES.filter((p) => !p.btcOnly || coin?.coin === "BTC").map(coinChip)}
        <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-controls={moreId} className={chipClass(moreOpen)}>
          More{moreOn ? ` · ${moreOn} on` : ""} {moreOpen ? "▴" : "▾"}
        </button>
      </div>
      {moreOpen && (
        <div id={moreId} className="mb-2 rounded-lg border border-border p-2">
          {(["Averages", "Bands", "Levels"] as const).map((g) => (
            <div key={g} className="mb-2">
              <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">{g}</div>
              <div className="flex flex-wrap gap-2">{shownMore.filter((o) => o.group === g).map(chip)}</div>
            </div>
          ))}
          <div className="text-[11px] uppercase tracking-wider text-muted">Lower panes (two at a time)</div>
          <div className="mt-1 flex flex-wrap gap-2">{PANES.filter((p) => !FIRST_PANES.has(p.id)).map(paneChip)}</div>
        </div>
      )}
      {/* uiux7: the plot sits right under its span buttons; the regime chips, overlay switches and catalyst layers
          follow it (they were about 630 px of controls above the chart on a phone). */}
      <div className="mb-2 mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-border px-2 py-0.5 text-muted" title={UNTESTED}>
          Trend: <span className="text-fg">{reg.trend ?? DASH}</span>
          {reg.vs200 != null && ` (${pctTxt(reg.vs200)} vs 200-day${reg.adx != null ? `, ADX ${reg.adx.toFixed(0)}` : ""})`}
        </span>
        <span className="rounded-full border border-border px-2 py-0.5 text-muted" title={UNTESTED}>
          Swing: <span className="text-fg">{reg.volLabel ?? DASH}</span>
          {reg.vol20 != null && ` (${(reg.vol20 * 100).toFixed(0)}% a year${reg.volPct != null ? `, ${pctPlace(reg.volPct)} percentile of its year` : ""})`}
        </span>
        <span className="rounded-full border border-border px-2 py-0.5 text-muted" title={UNTESTED}>
          From {yearTag === "52w" ? "1-year" : yearTag} high: <span className="text-fg">{pctTxt(reg.drawdown)}</span>
        </span>
        <span className="text-[11px] text-muted">{UNTESTED}</span>
      </div>

      <CatalystChips filter={filter} inWindow={catRows.length} className="mb-2" note={intra ? "On this intraday span a day's events sit on that day's first bar; the moves are still measured on daily closes." : null} />

      <p className="mt-2 font-mono text-xs text-muted">
        {drawCandles ? `Candles (${shownWord ?? "daily"}): hollow green closed at or above its open, filled red below` : `Solid line: ${shownWord ?? "daily"} close`}
        {vol ? ` · volume below, green on an up ${spec ? "bar" : "day"}, with its 20-${spec ? "bar" : "day"} average as a thin line; a bar at twice that average or more is drawn darker${volCap != null && rows.some((r) => r.v != null && r.v > volCap) ? ", and one taller than the pane is cut at the top (a short line marks it; the read-out has its volume)" : ""}` : ""}
        {isOn("bollinger") && squeezeRuns.length ? " · shaded gold: Bollinger squeeze (band width in the narrowest 20% of its own past year, the Swing tab's rule)" : ""}
        {isOn("bollinger") && breakMarks.length ? ` · ▲/▼: the band broke up or down after a squeeze (${breakMarks.length} in this window; tested as a buy rule with the trend and with 1.5x volume: no edge after costs)` : ""}
        {shownPanes.includes("bbands") ? " · Bollinger pane: %B (blue, right axis: 0% on the lower band, 100% on the upper) and bandwidth (gold, left axis: band gap over the 20-day average)" : ""}
        {spec?.live ? " · the newest bar moves with each streamed trade (volume only from fetched bars, so a bar built from trades shows none until the next read)" : ""}
        {prevClose != null ? ` · dashed line: ${prevWord}` : ""} · tag on the right: the newest price
        {bands.length ? " · shaded: pre-market (blue), after hours (purple), overnight (grey)" : ""}
        {separators.length ? " · dotted lines: a new trading day (nights, weekends and holidays take no room on the time axis)" : ""}
        {cmp && compare ? ` · orange: ${compare.label}, started level with the price (${compare.label} ${signedFixed(cmp.them * 100, 1)}% against ${signedFixed(cmp.own * 100, 1)}% over the shared days; a description, not a signal)` : ""}
        {showRel && rel ? ` · dashed purple: price relative to ${benchName ?? "the benchmark"}, started level with the price (rising means it did better)` : ""}
        {catRows.length ? ` · flags on the date axis: ${catRows.length} catalyst${catRows.length === 1 ? "" : "s"} in this window (a letter is the layer, a number several at one place; hover or tap for what happened; context, not signals)` : ""}
        {onlySessions ? " · the price is dimmed except on days with a switched-on catalyst" : ""}
        {!intra && showVerdict && band.runs.length ? ` · band along the foot: the BUY / NOT A BUY verdict replayed on each day (green BUY, grey NOT A BUY, red NOT A BUY on a sell reading; a triangle where it changed${band.changes.length > 40 ? `, left out here: ${band.changes.length} changes in this window` : ""})` : ""}
        {liqMark ? ` · triangle on the last bar: forced closes on OKX in the last ${liqMark.minutes} minutes (red down: longs closed more, green up: shorts)` : ""}
        {candles && ohlc && !drawCandles ? (rows.length > 400 ? " · candles from 1Y and shorter windows" : " · a line here: candles need 4 px a bar, and this window is too narrow for them") : ""}. {intra ? "Last" : "Last close"} {num(last?.c, digits)}
        {intra
          ? `${prevClose != null && last ? ` (${pctTxt(last.c / prevClose - 1, 2)} vs ${prevWord})` : ""}. ${rows.length} ${shownWord} bars${shownMs !== readMs && ibars ? `, each added up from the source's ${spec?.barWord} bars (${ibars.length} read)` : ""} from ${intraday.series?.source ?? "the source"}, times in ${zone.label}, nights and weekends left out of the time axis${intraday.series ? `, read ${timeText(intraday.series.readAt)}` : ""}${intraday.series?.badPrints ? `; ${intraday.series.badPrints} bad print${intraday.series.badPrints === 1 ? "" : "s"} left out` : ""}.`
          : `${prevBar ? (last?.noPrev ? ` (no day change: the chart has no bar for ${last.noPrev}, the session before)` : ` (${pctTxt(last?.chg, 2)} on the day)`) : ""}. Ten years of daily bars are loaded.`}
      </p>
      {!intra && showVerdict && band.runs.length > 0 && (
        <p className="mt-1 text-xs text-muted" data-verdict-history="">
          BUY history in this window: {historyLine({ points: band.points, runs: band.runs, changes: band.changes }, verdictWord(boardOfKind(kind), true)) ?? "the rule could not be read on any day"}{band.pending ? " (still working back through the days…)" : ""}. Each day is the indicator rule (trend, MACD, RSI, strength against SPY) read on that day's closes only, so no day sees a later price; the Signal card's tested board rules are not replayed. {kind === "equity" ? ratingEvidence("stocks-indicator", "buy").line : "Its live record is not judged yet (register 2026-12-14-signals1-indicator-rule-forward)."} This is where it read BUY, not how BUY days turned out.
        </p>
      )}
      {showFan && fanNote && <p className="mt-1 text-xs text-muted">{fanNote} {SURVIVOR_LIMIT}</p>}
      {showFan && fanNote && <LiveRangeNote model="price-12m" />}
      {!intra && (
        <p className="mt-1 text-xs text-muted">
          {!isCoin && cat.loading
            ? "Catalysts: loading…"
            : ahead.length
              ? <>Flags ahead (next {AHEAD_DAYS} days{kind === "equity" || isCoin ? "" : ", market-wide and calendar days only"}): {aheadWords(ahead)}. {isCoin ? "Coloured flags are the network's own events (upgrades, the halving); grey are expiries and market-wide days." : kind === "equity" ? "Coloured flags are this company's own dates." : "Coloured flags are this market's own report and decision days; grey are market-wide days."} {UNTESTED}</>
              : `Catalysts: no switched-on catalyst in the next ${AHEAD_DAYS} days${isCoin ? (coin === undefined ? " (reading…)" : coin ? "" : " (the coin figures could not be read)") : kind === "equity" && !cat.day ? " (the catalyst store could not be read)" : ""}.`}
        </p>
      )}
      <CatalystTable rows={catRows} symbol={symbol} windowWords={intra ? `${intra} span` : undefined} className="mt-2" />

      <Fold lazy summary="How these lines are drawn, and what was tested" hint="method" className="mt-2" inset>
        <ul className="list-disc space-y-1 pl-5 text-xs">
          <li>
            Every indicator is computed on the whole ten-year history, then the window is cut, so a 3-month view still has its 200-day average. A missing day is a gap: averages across it show {DASH}, never a guess. Maths: SMA plain mean; EMA seeded with the SMA of its first n days; RSI, ATR and ADX use Wilder's smoothing; Bollinger uses the population standard deviation (20 days, 2 widths); Ichimoku 9, 26, 52 with the cloud drawn 26 days ahead of the bars that made it (it stops at the last bar); VWAP is anchored at the window's first day; pivots are the classic ones from the last session's high, low and close; Fibonacci levels run from the window's high to its low; volume by price puts each day's volume at its close.
          </li>
          <li>
            Register entry 2026-12-06-indicator-direction-baselines tested seven of these on the 200 largest US stocks, 2012 onward, for the direction of the next five sessions against the base rate of up weeks. {ID.status === "scored" ? ID.headline : "It is registered and not yet run."} The chips above carry each result. Everything without a test result is {UNTESTED.toLowerCase().replace(/\.$/, "")}.
          </li>
          <li>The trend, swing and drawdown labels describe where the price stands; they were not tested as forecasts. Trend: close against its 200-day average, "sideways" when ADX is under 20. Swing: 20-day realised volatility against its own past year (lower third calm, upper third wild).</li>
          <li>
            The shaded 12-month range appears only for stocks and only while its test passes (register 2026-12-02-price-target-12m); no untested cone is drawn. The range is set on dividend-adjusted month-end closes; the candles are not adjusted for dividends, so for a payer the start point can sit a little off the candle.
          </li>
          {isCoin && (
            <li>
              Coin charts: no earnings, dividends or splits exist for a coin, so none is drawn. Flags are the coin's catalyst list (network upgrades from a hand-entered, cited table, the Bitcoin halving estimated from the block height, Deribit quarterly and CME expiries by rule, and the Fed and CPI as market-wide). Coin panes: volume delta is OKX spot taker buying minus selling per OKX day (00:00 Hong Kong, labelled with the UTC day it mostly covers), added up from the first day OKX gives (about 180 days); funding is the day's mean of OKX's 8-hour perpetual rates, with the H8 line (0.01%) dashed; open interest is OKX's futures total in dollars; ETF flows are the US spot Bitcoin funds' daily net flow (TFTC, CC BY 4.0, last 30 days). Each is {UNTESTED.toLowerCase().replace(/\.$/, "")}; register 2026-12-07-crypto-orderflow-forward is testing hourly order flow forward.
            </li>
          )}
          <li>
            Intraday spans: 1D reads 1-minute bars and draws 5-minute ones (15-minute for coins, currencies and futures, which trade around the clock; stocks and funds include pre-market from 4:00 AM and after hours to 8:00 PM ET, shaded; Yahoo gives no overnight bars, so overnight trades appear only as they stream), 5D reads 5-minute bars and draws 30-minute ones (1-hour around the clock), 1M reads 30-minute bars (hourly for coins: Coinbase has no 30-minute candles) and draws 1-hour ones (4-hour around the clock). A drawn bar adds up the bars read inside it (first open, highest high, lowest low, last close, summed volume) and never spans two days or the pre-market, regular and after-hours parts; the summary line, the last price and the previous close are read from the bars before they are added up. The time axis is a session axis: nights, weekends and holidays take no room (a thin line marks each new day), and a missing bar inside a session leaves its slot empty with every line broken there, never drawn across it. Stocks, funds, futures and currencies read Yahoo; coins read Coinbase's candles, in UTC. On 1D and 5D each streamed trade (Yahoo, Coinbase or Pyth, whichever is newer) moves the newest bar's high, low and close, and a trade past the bar's end starts the next bar; a trade older than the newest bar is ignored, and a price five times or a fifth of the last close is treated as a bad print. The bars are read again every minute on 1D (every two on 5D) and the fresh read replaces the built ones. Averages, bands, VWAP (from the window's first bar) and the lower panes are computed on the drawn bars themselves, and one is drawn only when the chart has the bars it needs (SMA 200 needs 200, MACD 34, RSI 15; its chip says so otherwise); the 52-week lines, the tested range and catalyst flags need daily history and are hidden. The register's tests were run on daily bars, so none of them applies here.
          </li>
          <li>
            Catalysts: each chip is a layer of dated events read from what the site already has stored (no request leaves the site when this page opens). A chip with nothing stored for this asset is drawn disabled and says why. Most stores are short or partial (the newest 8-K only, the newest 12 Form 4 filings, 60 days of halts, six short interest reports, 180 days of headlines), so an empty stretch is not a quiet history; each live chip's hover text says what its record covers. Big-move days are computed from the bars on this chart: a close at least twice the root-mean-square of the prior 60 daily moves. A flag's two moves are what followed that one event; no typical move per event type is shown, because no registered study of them exists yet. Flags are context, not signals.
          </li>
          <li>Not advice: no line here says to buy, sell or how much.</li>
        </ul>
      </Fold>
    </div>
  );
}

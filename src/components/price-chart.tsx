import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LiveRangeNote } from "@/components/models5-lines";
import { SURVIVOR_LIMIT } from "@/lib/models5-summary";
import { useServerFn } from "@tanstack/react-start";
import { ReadOut, useGeoStore, useHoverStore, useStoreFact, useStoreValue, type GeoStore } from "@/components/chart-crosshair";
import type { PlotHover } from "@/lib/lwc-spec";
import { usePalette, tokenOf, type ChartToken } from "@/lib/chart-palette";
import { big, num, plotHeight, pricePlot, signedBig, type PaneOn } from "@/lib/price-plot";
import { plotLabel } from "@/lib/lwc-adapter";
import { Fold } from "@/components/ui/fold";
import { chartRows, hasOhlc, hasVolume, windowHighLow, type ChartBar, type ChartRow } from "@/lib/chart-rows";
import { classicPivots, fibonacci, regime, volumeProfile } from "@/lib/indicators";
import { relativeLine, spanBarsFor, yearBarsOf, yearWindowLabel } from "@/lib/desk-figures";
import { pctPlace } from "@/lib/ordinal";
import { loadPriceTargetView, type PriceTargetView } from "@/lib/price-target.functions";
import { priceTargetResults as PT } from "@/lib/price-target-results";
import { pastWords } from "@/lib/sig22/shown";
import { indicatorDirection as ID } from "@/lib/indicator-direction-results";
import { wordIs } from "@/lib/verdict-words";
import type { BarEvents } from "@/lib/price-quality";
import { useStockCatalystList } from "@/components/catalysts";
import { KIND_WORD } from "@/lib/catalysts";
import { useCoinDesk } from "@/components/coin-desk";
import { COIN_KIND_WORD } from "@/lib/coin-catalysts";
import { coinPaneRows } from "@/lib/coin-chart";
import { CatalystCard, CatalystChips, CatalystMarks, CatalystTable, useCatalystFilter } from "@/components/chart-catalysts";
import { COIN_KIND_GROUP, GROUPS, STOCK_KIND_GROUP, aheadRows, catalystSessions, dayOfT, eventOfCatalyst, eventOfCoinCatalyst, placeIntraday, stackRows, stackTone, type ChartEvent, type EventRow, type EventStack } from "@/lib/chart-catalysts";
import { INTRADAY_SPANS, SESSION_NAME, SPAN_SPEC, SPAN_STORE_KEY, barWordOf, initialSpan, liveBadge, previousSessionClose, zoneFor, type IntradaySpan } from "@/lib/intraday";
import { aggregateBars, barRule, barWord, needFor, sessionAxis, sessionCount, withBreaks } from "@/lib/session-axis";
import { useIntraday } from "@/lib/use-intraday";
import { loadIntraday } from "@/lib/intraday.functions";
import type { IntradayBar } from "@/lib/intraday";
import { EXT_STORE_KEY, WARM_SPAN, extendedMs, hasExtended, intradayRows, regularOnly, sessionRuns, volumeAverage, volumeCap, warmBars } from "@/lib/price-view";
import { ytdBars } from "@/lib/ticker-header";
import { fmtSignedPct } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";
import { chartSummary, tickDigits } from "@/lib/chart-kit";
import { useVerdictBand } from "@/lib/signals/use-verdict-band";
import { historyLine } from "@/lib/signals/verdict-history";
import { boardOfKind, verdictWord } from "@/lib/rating-words";
import { sharedPageRead } from "@/lib/shared-read";

// charts2: the plot is drawn by TradingView's lightweight-charts (canvas), loaded only where a chart renders and only in
// a browser (src/components/lwc-plot.tsx); what it draws is built in src/lib/price-plot.ts from the rows worked out here.
const LwcPlot = lazy(() => import("@/components/lwc-plot"));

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

const priceDigits = (p: number) => (p >= 1000 ? 0 : p >= 20 ? 2 : p >= 1 ? 3 : 5);
const pctTxt = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const monthEnd = (month: string) => Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12);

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
  // charts2 item 4: the canvas's colours, read from the site's tokens for the current theme (null on the server).
  const palette = usePalette();
  // charts2: the plot is drawn only in a browser, after the first paint (the server and the first paint draw the skeleton
  // in the same reserved height, so nothing moves when the chart arrives).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [on, setOn] = useState<Set<OverlayId>>(() => new Set<OverlayId>(["sma20", "sma50"]));
  const span = spanBarsOf(spanIn, bars, kind);
  // buys6: on a stock the replay is the older, looser uptrend rule, so its days are never worded as BUY calls.
  const equity = kind === "equity";
  const replayWord = equity ? "Up" : verdictWord(boardOfKind(kind), true);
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
  // charts3 item 1: a stock's 1D opens on the regular session; "Extended hours" adds pre-market and after hours, drawn
  // faint in 30-minute bars (the viewer's choice is kept). Coins, currencies and futures have no session to cut.
  const [extended, setExtended] = useState(false);
  useEffect(() => {
    try {
      setExtended(window.localStorage.getItem(EXT_STORE_KEY) === "1");
    } catch { /* storage off */ }
  }, []);
  const toggleExtended = () =>
    setExtended((v) => {
      try {
        window.localStorage.setItem(EXT_STORE_KEY, v ? "0" : "1");
      } catch { /* storage off */ }
      return !v;
    });
  const sessionsRead = !!(intra && intraday.series?.sessions && ibars && hasExtended(ibars));
  const showExt = sessionsRead && extended;
  // charts3 item 3: the averages' warm-up, the next span's read before the first shown bar.
  const warmRead = useWarmRead(market && intra ? { id: market.id, kind } : null, intra);
  // charts1 item 3: the read's bars added up into the span's drawn bar (session-axis.ts BAR_RULE: 5D draws 30-minute
  // bars from the 5-minute read). The page's figures (summary, last price, previous close) still come from `ibars`.
  const readMs = spec?.barMs ?? null;
  const shownMs = intra && readMs ? barRule(intra, kind, readMs) : null;
  const shownWord = shownMs ? barWord(shownMs) : null;
  const extMs = intra && intraday.series ? extendedMs(intra, intraday.series.sessions) : undefined;
  const abars = useMemo(() => (ibars && readMs && shownMs ? aggregateBars(sessionsRead && !showExt ? regularOnly(ibars) : ibars, shownMs, readMs, zone.tz, extMs) : null), [ibars, readMs, shownMs, zone.tz, extMs, sessionsRead, showExt]);
  const warm = useMemo(() => (abars && shownMs && warmRead ? warmBars(warmRead.bars, { firstT: abars[0]?.t ?? null, ms: shownMs, readMs: warmRead.readMs, tz: zone.tz }) : []), [abars, shownMs, warmRead, zone.tz]);
  const cbars: readonly ChartBar[] = abars ?? bars;
  const cspan = abars ? abars.length : span;
  // charts1 item 4: an indicator is drawn only when the bars it runs on (every drawn bar of an intraday read; the whole
  // daily history, since daily indicators are worked out before the window is cut) reach its need; else its chip says so.
  const barsHere = cbars.length + warm.length;
  const ready = (id: string) => {
    const n = needFor(id);
    return n == null || barsHere >= n;
  };
  const shortOf = (id: string) => (ready(id) ? null : `needs ${needFor(id)} bars`);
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
  const rows = useMemo(() => (abars ? intradayRows(abars, warm) : chartRows(cbars, cspan, { usSessions: usDaily })), [abars, warm, cbars, cspan, usDaily]);
  // ux1: the verdict replayed on each day of the window (a band under the price, with a mark where it changed).
  const [showVerdict, setShowVerdict] = useState(true);
  const band = useVerdictBand(!ibars && showVerdict && rows.length ? bars : null, kind, verdictBench ?? null, rows.length ? rows[0].t : null);
  // ux1: the keyboard crosshair (arrow keys on the focused plot), as an index into the drawn rows.
  const [kbAt, setKbAt] = useState<number | null>(null);
  // charts1 item 8: the crosshair keeps its own state (chart-crosshair.tsx), so moving the pointer never redraws the chart.
  const hover = useHoverStore();
  // charts2: the plot's geometry (bumped on every resize), for the catalyst flags drawn over the canvas.
  const geo = useGeoStore();
  useEffect(() => {
    setKbAt(null);
    hover.set(null);
  }, [symbol, spanIn, intra, hover]);
  // The keyboard crosshair is the same crosshair, on the close of the bar it has reached.
  useEffect(() => hover.set(kbAt == null ? null : { i: kbAt, y: null, x: null, touch: true, objectId: null }), [kbAt, hover]);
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
  // charts3: the newest read bar (on an intraday span it can be after hours, left out of a regular-session chart); the
  // page's "Last" figure reads it, as before.
  const newest = ibars?.at(-1) ?? null;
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
  const volAvg = useMemo(() => (vol ? volumeAverage(abars ? [...warm, ...abars] : cbars, rows.length) : null), [vol, abars, warm, cbars, rows.length]);
  // The volume pane's top (charts3 item 4, price-view.ts volumeCap): the 95th-percentile bar with room, so the
  // closing auction and the opening minutes no longer flatten every other bar into the floor (the photo). A taller bar
  // is cut at the top and marked; the read-out and the legend have its volume.
  const volCap = useMemo(() => (vol ? volumeCap(rows.map((r) => r.v), volAvg ?? []) : null), [vol, rows, volAvg]);

  // Rows the chart draws: the window, the benchmark line, and (when shown) the tested range's end point after the last bar.
  // charts1 items 1 and 2: the session axis. Nights, weekends and holidays take no room; a hole inside a session keeps
  // its slot and every line breaks there (withBreaks), so no average is drawn across time with no bars.
  const axis = useMemo(() => sessionAxis(abars ?? rows, { barMs: shownMs, tz: intra ? zone.tz : "UTC", weekdays: kind !== "crypto", missing: rows.map((r) => !!r.noPrev), extMs }), [abars, rows, shownMs, intra, zone.tz, kind, extMs]);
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
  // charts2-b: zoomed in, candles draw wherever the zoom gives each bar 4 px (a 2-year line becomes candles); the whole
  // window keeps charts1's rule (at most 400 bars, 4 px a slot).
  const zoomFits = useStoreFact(geo, (g) => (g && g.zoomed ? g.barPx >= 4 : null), null);
  const drawCandles = candles && ohlc && (zoomFits ?? (rows.length <= 400 && (slotPx == null || slotPx >= 4)));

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
  // charts2: a catalyst's ring on the price (a marker on the canvas) under the pointer; the card shows it as for a flag.
  const [ringHover, setRingHover] = useState<EventStack | null>(null);
  useEffect(() => {
    setCatHover(null);
    setCatPin(null);
    setRingHover(null);
  }, [symbol, spanIn, intra, filter.selected]);
  // Pre-market, after hours and overnight runs of drawn bars, shaded, in places on the session axis.
  // charts3 item 2: one shaded stretch per run (price-view.ts sessionRuns), never a stripe per bar.
  const bands = useMemo(() => (abars && intraday.series?.sessions ? sessionRuns(data, zone.tz) : []), [abars, data, intraday.series?.sessions, zone.tz]);
  // charts1: a thin line before each trading day's first bar, where the closed time was taken out (every multi-day intraday span).
  const separators = useMemo(() => (abars ? axis.sessions.slice(1).map((x) => x.x - 0.5) : []), [abars, axis]);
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
    <div key="holder" data-chart-holder role={busy ? "status" : tone === "down" ? "alert" : undefined} aria-live={busy ? "polite" : undefined} className={`flex ${kind === "fx" ? "h-[24rem] sm:h-72 lg:h-[26rem]" : "h-[27.5rem] sm:h-[21.5rem] lg:h-[29.5rem]"} relative w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-border px-4 text-center text-sm ${tone === "down" ? "text-down" : "text-muted"} ${busy ? "bg-surface-2/60 motion-safe:animate-pulse" : ""}`}>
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
  const tip = ({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Record<string, unknown> }> }, objectId: string | null = null) => {
    const r = payload?.[0]?.payload;
    if (!active || !r || r.gap) return null;
    const lines: Array<[string, ReactNode]> = [];
    if (typeof r.c === "number") {
      // charts3: the bar's open, high, low, close and each line's value are in the legend along the plot's top.
      lines.push(["Change", typeof r.noPrev === "string" ? `no bar for ${r.noPrev}, the session before` : pctTxt(r.chg as number | null, 2)]);
      if (vol) lines.push(["Volume", `${big(r.v as number | null)}${typeof r.relVol === "number" ? ` (${r.relVol.toFixed(1)}× its 20-${spec ? "bar" : "day"} average)` : ""}`]);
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
    if (vp && vp.code != null) lines.push([equity ? "Older uptrend rule that day (not a BUY call)" : "Verdict that day (replayed)", vp.code > 0 ? `${replayWord} ${vp.code === 2 ? "strong" : "weak"}` : `${equity ? "not up" : "NOT A BUY"}${vp.reason ? ` · ${vp.reason}` : ""}`]);
    if (Array.isArray(r.fan80) && typeof r.target === "number") {
      lines.push(["Tested range, 8 in 10", `${num((r.fan80 as number[])[0], digits)} – ${num((r.fan80 as number[])[1], digits)}`]);
      lines.push(["Tested range, 5 in 10", `${num((r.fan50 as number[])[0], digits)} – ${num((r.fan50 as number[])[1], digits)}`]);
    }
    // charts2: the forced-closes mark on the newest bar, under the pointer (it was the mark's own hover text).
    if (objectId === "liq" && liqMark) lines.push(["Forced closes", `OKX ${liqMark.coin}-USDT perpetual, the last ${liqMark.count} over ${liqMark.minutes} minutes (newest ${new Date(liqMark.newest).toISOString().slice(11, 16)} UTC): longs ${big(liqMark.longUsd)}, shorts ${big(liqMark.shortUsd)}. ${UNTESTED}`]);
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
    const verdict = vp?.code != null ? `, ${equity ? `older uptrend rule ${vp.code > 0 ? "up" : "not up"}` : `verdict ${verdictWord(boardOfKind(kind), vp.code > 0)}`}` : "";
    return `${when}: ${px}, ${r.noPrev ? `no day change: no bar for ${r.noPrev}` : `change ${pctTxt(r.chg, 2)}`}${vol && r.v != null ? `, volume ${big(r.v)}` : ""}${verdict}.`;
  };

  // charts2: the plot for the chart engine (src/lib/price-plot.ts): the rows above, placed on charts1's session axis.
  const x0 = data.length ? data[0].x : 0;
  const placeOf = (t: number) => axis.xOf(t) - x0;
  const ringRows = new Map<number, EventRow[]>();
  for (const r of pastMarks) ringRows.set(r.t, [...(ringRows.get(r.t) ?? []), r]);
  const plotSpec =
    palette && mounted
      ? pricePlot(
          {
            key: `${symbol}|${intra ?? spanIn}|${shownMs ?? "daily"}`,
            data,
            barMs: intra ? shownMs : null,
            tz: intra ? zone.tz : null,
            weekdays: kind !== "crypto",
            span: intra ?? "daily",
            zoneLabel: zone.label,
            until: xDomain ? xDomain[1] - 0.6 : null,
            candles: drawCandles,
            log,
            yd,
            lines: visibleLines.map((o) => ({ id: o.id, key: LINE_KEY[o.id]!, color: tokenOf(o.color) ?? "muted", width: o.id === "sma20" ? 2 : 1, label: o.label })),
            watermark: symbol,
            legendTitle: `${symbol} · ${shownWord ?? "daily"}`,
            bollinger: isOn("bollinger"),
            donchian: isOn("donchian"),
            ichimoku: isOn("ichimoku"),
            squeezeRuns,
            breakMarks,
            cmp: !!cmp,
            rel: !!(showRel && rel),
            fan: showFan && own && rows.length && !ibars ? { startT: Math.max(monthEnd(own.setAt), rows[0].t), endX: axis.xOf(monthEnd(own.forMonth)), setClose: own.setClose, r80: [own.r80[0], own.r80[1]], r50: [own.r50[0], own.r50[1]] } : null,
            windowZone: windowZone && !intra ? windowZone : null,
            hl52: isOn("hl52") && hl52 && !intra ? { high: hl52.high, low: hl52.low, tag: yearTag } : null,
            pivots: isOn("pivots") ? pivots : null,
            fibs: isOn("fib") ? fibs : [],
            prevClose: prevClose != null ? { price: prevClose, words: `${prevWord} ${num(prevClose, digits)}` } : null,
            last: last ? { price: last.c, ref: prevClose ?? (intra ? null : (prevBar?.c ?? null)), digits } : null,
            profile: isOn("vprofile") ? profile : [],
            verdict: !intra && showVerdict ? { runs: band.runs, changes: band.changes } : null,
            ahead: ahead.length ? { text: `next ${AHEAD_DAYS} days` } : null,
            sessionBands: bands,
            sessionNames: SESSION_NAME,
            separators,
            vol: vol ? { cap: volCap, barWord: spec ? "bar" : "day" } : null,
            panes: shownPanes as PaneOn[],
            onlyDays: onlySessions,
            dayOf: dayOfT,
            liq: liqMark ? { longs: liqMark.longUsd >= liqMark.shortUsd } : null,
            rings: [...ringRows.entries()].map(([t, list]) => ({ t, tone: stackTone({ rows: list }) as ChartToken, id: `cat:${t}` })),
          },
          palette,
          { pan: true },
        )
      : null;
  const plotPx = plotHeight({ vol, panes: shownPanes.length });
  const onPlotHover = (h: PlotHover) => {
    hover.set(h);
    // A catalyst's ring under the pointer opens its card, as its flag does.
    const id = h?.objectId ?? null;
    const t = id && id.startsWith("cat:") ? Number(id.slice(4)) : null;
    if (t == null) {
      if (ringHover) setRingHover(null);
      return;
    }
    if (ringHover?.t === t) return;
    const g = geo.get();
    const list = ringRows.get(t);
    if (list && g) setRingHover({ t, x: (g.xAt(placeOf(t)) ?? 0) + g.left, rows: list, future: false });
  };
  const onRing = (id: string) => {
    const t = id.startsWith("cat:") ? Number(id.slice(4)) : null;
    const list = t == null ? undefined : ringRows.get(t);
    const g = geo.get();
    if (t == null || !list || !g) return;
    const st: EventStack = { t, x: (g.xAt(placeOf(t)) ?? 0) + g.left, rows: list, future: false };
    setCatPin((cur) => (cur && cur.t === st.t ? null : st));
  };
  const card = catPin ?? catHover ?? ringHover;
  const skeleton = (
    <svg className="pointer-events-none absolute inset-x-4 bottom-8 top-6 h-[calc(100%-3.5rem)] w-[calc(100%-2rem)] text-muted" viewBox="0 0 240 100" preserveAspectRatio="none" aria-hidden="true" data-chart-skeleton="">
      {SKELETON.map(([lo, hi], i) => <rect key={i} x={i * 10 + 3} y={100 - hi} width={4} height={hi - lo} fill="currentColor" opacity={0.12} />)}
    </svg>
  );

  const fanNote = own ? `Tested 12-month range from the ${own.setAt} month-end close: the darker band is the range that held about 5 times in 10 on history (${Math.round(((PT.halves[0].in50 + PT.halves[1].in50) / 2) * 100)}%), the lighter about 8 in 10 (${Math.round(((PT.halves[0].in80 + PT.halves[1].in80) / 2) * 100)}%), register 2026-12-02-price-target-12m. Only the end of ${own.forMonth} was tested; the straight edges between are drawn, not forecast.` : null;

  return (
    <div>
      {/* uiux7 C: one row on a phone that scrolls sideways (it wrapped onto four rows of 44 px buttons above the plot). */}
      <div className={SPAN_ROW}>
        {spanButtons}
        {/* charts3 item 6: one toolbar: the spans, then how the price is drawn, then what is shown. */}
        <span aria-hidden="true" className="mx-0.5 hidden w-px self-stretch bg-border sm:inline-block" />
        {ohlc && (
          <div role="group" aria-label="Draw the price as" className="inline-flex overflow-hidden rounded-md border border-border">
            {([[true, "Candles"], [false, "Line"]] as const).map(([v, word]) => (
              <button key={word} type="button" onClick={() => setCandles(v)} aria-pressed={candles === v} className={`min-h-11 px-2 py-1 font-mono text-xs sm:min-h-0 ${candles === v ? "bg-surface-2 text-fg" : "text-muted"}`}>
                {word}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setLog((v) => !v)} aria-pressed={log} className={chipClass(log)} title="Log scale: equal moves in percent take equal height">
          Log scale
        </button>
        {sessionsRead && (
          <button type="button" onClick={toggleExtended} aria-pressed={showExt} className={chipClass(showExt)} title="Pre-market (from 4:00 AM ET) and after hours (to 8:00 PM ET), drawn faint in 30-minute bars; the price scale follows the regular session">
            Extended hours
          </button>
        )}
        {!intra && (
          <button type="button" onClick={() => setShowVerdict((v) => !v)} aria-pressed={showVerdict} className={chipClass(showVerdict)} title={equity ? "The older uptrend rule replayed on each day: a band along the foot of the chart. Not a BUY call." : "The BUY / NOT A BUY verdict replayed on each day: a band along the foot of the chart"}>
            {equity ? "Uptrend history" : "BUY history"}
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

      {/* charts2: one canvas (price, volume, lower panes) on the chart engine, sharing one crosshair: mouse, pen, touch
          (a tap shows it, a sideways drag moves it, an up-and-down drag scrolls the page) and the keyboard. */}
      <div data-chart-stack="" className="touch-pan-y">
      <div
        key="plot"
        className="relative h-[calc(var(--plot-h)+6rem)] w-full touch-pan-y rounded-md sm:h-[var(--plot-h)] lg:h-[calc(var(--plot-h)+8rem)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        style={{ "--plot-h": `${plotPx}px` } as CSSProperties}
        ref={plotRef}
        role="group"
        tabIndex={0}
        aria-roledescription="chart"
        aria-label={`${plotLabel(symbol, { bars: rows.length, barWord: shownWord ?? "daily", sessions: ibars && intra !== "1D" ? sessionCount(ibars, zone.tz) : null, summary })} Left and right arrows step through the ${intra ? "bars" : "days"}; Home and End jump to the first and last; Escape leaves. The bars are also in the table under the chart.`}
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
        {plotSpec ? (
          <Suspense fallback={skeleton}>
            <LwcPlot spec={plotSpec} className="h-full w-full" hoverAt={kbAt} onHover={onPlotHover} onGeo={geo.set} onClickObject={onRing}>
              <FlagLayer geo={geo} rows={catRows} placeOf={placeOf} active={card?.t ?? null} onHover={(st) => setCatHover(st)} onPin={(st) => setCatPin((cur) => (cur && cur.t === st.t && cur.future === st.future ? null : st))} />
              <ReadOut store={hover} tip={(i, id) => tip({ active: true, payload: [{ payload: dataOfRow[i] as Record<string, unknown> }] }, id)} width={plotW} axisWidth={yw} hidden={!!card} top={44} />
              {card && <CatalystCard stack={card} left={card.x} width={plotRef.current?.clientWidth ?? 320} pinned={!!catPin} onClose={() => setCatPin(null)} />}
            </LwcPlot>
          </Suspense>
        ) : (
          skeleton
        )}
      </div>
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
        {bands.length ? " · shaded and faint: pre-market and after hours, in 30-minute bars (the price scale follows the regular session, so a far print can sit past its edge)" : ""}
        {separators.length ? " · dotted lines: a new trading day (nights, weekends and holidays take no room on the time axis)" : ""}
        {cmp && compare ? ` · orange: ${compare.label}, started level with the price (${compare.label} ${signedFixed(cmp.them * 100, 1)}% against ${signedFixed(cmp.own * 100, 1)}% over the shared days; a description, not a signal)` : ""}
        {showRel && rel ? ` · dashed purple: price relative to ${benchName ?? "the benchmark"}, started level with the price (rising means it did better)` : ""}
        {catRows.length ? ` · flags on the date axis: ${catRows.length} catalyst${catRows.length === 1 ? "" : "s"} in this window (a letter is the layer, a number several at one place; hover or tap for what happened; context, not signals)` : ""}
        {onlySessions ? " · the price is dimmed except on days with a switched-on catalyst" : ""}
        {!intra && showVerdict && band.runs.length ? ` · band along the foot: ${equity ? "the older uptrend rule replayed on each day (green up, grey not up, red a sell reading" : "the BUY / NOT A BUY verdict replayed on each day (green BUY, grey NOT A BUY, red NOT A BUY on a sell reading"}; a triangle where it changed${band.changes.length > 40 ? `, left out here: ${band.changes.length} changes in this window` : ""})` : ""}
        {liqMark ? ` · triangle on the last bar: forced closes on OKX in the last ${liqMark.minutes} minutes (red down: longs closed more, green up: shorts)` : ""}
        {candles && ohlc && !drawCandles ? (rows.length > 400 ? " · candles from 1Y and shorter windows" : " · a line here: candles need 4 px a bar, and this window is too narrow for them") : ""}. {intra ? "Last" : "Last close"} {num(newest?.c ?? last?.c, digits)}{intra && newest && newest.s && newest.s !== "regular" && !showExt ? ` (${SESSION_NAME[newest.s].toLowerCase()}, not drawn: "Extended hours" shows it)` : ""}
        {intra
          ? `${prevClose != null && last ? ` (${pctTxt((newest?.c ?? last.c) / prevClose - 1, 2)} vs ${prevWord})` : ""}. ${rows.length} ${shownWord} bars${shownMs !== readMs && ibars ? `, each added up from the source's ${spec?.barWord} bars (${ibars.length} read)` : ""} from ${intraday.series?.source ?? "the source"}, times in ${zone.label}, nights and weekends left out of the time axis${intraday.series ? `, read ${timeText(intraday.series.readAt)}` : ""}${intraday.series?.badPrints ? `; ${intraday.series.badPrints} bad print${intraday.series.badPrints === 1 ? "" : "s"} left out` : ""}.`
          : `${prevBar ? (last?.noPrev ? ` (no day change: the chart has no bar for ${last.noPrev}, the session before)` : ` (${pctTxt(last?.chg, 2)} on the day)`) : ""}. Ten years of daily bars are loaded.`}
      </p>
      {!intra && showVerdict && band.runs.length > 0 && (
        <p className="mt-1 text-xs text-muted" data-verdict-history="">
          {equity ? "Uptrend history in this window:" : "BUY history in this window:"} {historyLine({ points: band.points, runs: band.runs, changes: band.changes }, replayWord) ?? "the rule could not be read on any day"}{band.pending ? " (still working back through the days…)" : ""}. Each day is the indicator rule (trend, MACD, RSI, strength against SPY) read on that day's closes only, so no day sees a later price; the Signal card's tested board rules are not replayed. {equity ? "A stock's verdict today uses a stricter rule, so a green day here is not a BUY call." : `${pastWords(kind, market?.id ?? symbol)?.line ?? ""} This is where it read BUY, not how BUY days turned out.`}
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
      {/* charts2 item 5: every drawn bar as a table, for screen readers and anyone who wants the figures (built only when opened). */}
      <Fold lazy summary="The bars as a table" hint={`${rows.length} ${shownWord ?? "daily"} bars`} className="mt-2" inset>
        <BarTable rows={rows} ohlc={ohlc} vol={vol} when={(t) => (intra ? `${timeText(t, true)} ${zone.label}` : dayLabel(t))} digits={digits} caption={`${symbol}: each ${shownWord ?? "daily"} bar drawn on the chart, the newest first`} />
      </Fold>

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
            Intraday spans: 1D reads 1-minute bars and draws 5-minute ones (15-minute for coins, currencies and futures, which trade around the clock; a stock's 1D shows the regular session, and "Extended hours" adds pre-market from 4:00 AM and after hours to 8:00 PM ET, shaded and faint, added up into 30-minute bars and left out of the price scale's range; Yahoo gives no overnight bars, so overnight trades appear only as they stream), 5D reads 5-minute bars and draws 30-minute ones (1-hour around the clock), 1M reads 30-minute bars (hourly for coins: Coinbase has no 30-minute candles) and draws 1-hour ones (4-hour around the clock). A drawn bar adds up the bars read inside it (first open, highest high, lowest low, last close, summed volume) and never spans two days or the pre-market, regular and after-hours parts; the summary line, the last price and the previous close are read from the bars before they are added up. The time axis is a session axis: nights, weekends and holidays take no room (a thin line marks each new day), and a missing bar inside a session leaves its slot empty with every line broken there, never drawn across it. Stocks, funds, futures and currencies read Yahoo; coins read Coinbase's candles, in UTC. On 1D and 5D each streamed trade (Yahoo, Coinbase or Pyth, whichever is newer) moves the newest bar's high, low and close, and a trade past the bar's end starts the next bar; a trade older than the newest bar is ignored, and a price five times or a fifth of the last close is treated as a bad print. The bars are read again every minute on 1D (every two on 5D) and the fresh read replaces the built ones. Averages, bands, VWAP (from the window's first bar) and the lower panes are computed on the drawn bars themselves, on the regular session only, with the sessions before the window in front of them (the 5D read's 5-minute bars before a 1D, the 1M read's 30-minute bars before a 5D, added up the same way), so an average is drawn from the first bar; one is drawn only when the chart has the bars it needs (SMA 200 needs 200, MACD 34, RSI 15; its chip says so otherwise); the 52-week lines, the tested range and catalyst flags need daily history and are hidden. The register's tests were run on daily bars, so none of them applies here.
          </li>
          <li>
            Catalysts: each chip is a layer of dated events read from what the site already has stored (no request leaves the site when this page opens). A chip with nothing stored for this asset is drawn disabled and says why. Most stores are short or partial (the newest 8-K only, the newest 12 Form 4 filings, 60 days of halts, six short interest reports, 180 days of headlines), so an empty stretch is not a quiet history; each live chip's hover text says what its record covers. Big-move days are computed from the bars on this chart: a close at least twice the root-mean-square of the prior 60 daily moves. A flag's two moves are what followed that one event; no typical move per event type is shown, because no registered study of them exists yet. Flags are context, not signals.
          </li>
          <li>
            The chart is drawn with TradingView Lightweight Charts™ (Apache License 2.0; copyright TradingView, Inc.,{" "}
            <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">tradingview.com</a>). Every bar, line and level on it is the site's own figure, worked out as described above.
          </li>
          <li>Not advice: no line here says to buy, sell or how much.</li>
        </ul>
      </Fold>
    </div>
  );
}

/**
 * charts3 item 3: the next span's read (5D before a 1D, 1M before a 5D), for the averages' warm-up. The server keeps one
 * read for every viewer (2 and 10 minutes); this asks once and again every ten minutes. No read, no warm-up: the
 * averages then start at their 20th bar, as before.
 */
function useWarmRead(market: { id: string; kind: "equity" | "crypto" | "fx" | "futures" } | null, intra: IntradaySpan | null): { bars: IntradayBar[]; readMs: number } | null {
  const fetchIntraday = useServerFn(loadIntraday);
  const span = intra === "1D" || intra === "5D" ? WARM_SPAN[intra] : null;
  const id = market?.id ?? null;
  const kind = market?.kind ?? null;
  const key = `${id}|${kind}|${span}`;
  const [got, setGot] = useState<{ key: string; bars: IntradayBar[]; readMs: number } | null>(null);
  useEffect(() => {
    if (!id || !kind || !span) return;
    let alive = true;
    const go = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetchIntraday({ data: { id, kind, span } })
        .then((r) => {
          if (alive && !("error" in r)) setGot({ key: `${id}|${kind}|${span}`, bars: r.bars, readMs: r.barMs });
        })
        .catch(() => undefined);
    };
    go();
    const t = window.setInterval(go, 10 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [fetchIntraday, id, kind, span]);
  return got && got.key === key ? got : null;
}

/**
 * The catalyst flags along the price pane's foot (charts1's flags, unchanged: a letter per layer, a number for several,
 * keyboard-reachable, hover or tap for the card), drawn over the canvas at the engine's own places, so they follow the
 * plot when it is resized.
 */
function FlagLayer({ geo, rows, placeOf, active, onHover, onPin }: { geo: GeoStore; rows: readonly EventRow[]; placeOf: (t: number) => number; active: number | null; onHover: (s: EventStack | null) => void; onPin: (s: EventStack) => void }) {
  const g = useStoreValue(geo, null);
  if (!g || !rows.length) return null;
  const stacks = stackRows(rows, (t) => {
    const x = g.xAt(placeOf(t));
    return x == null ? Number.NaN : x + g.left;
  });
  return (
    <svg className="pointer-events-none absolute left-0 top-0 z-[5] overflow-visible" width={g.left + g.width} height={g.height} data-chart-flags="">
      <g style={{ pointerEvents: "auto" }}>
        <CatalystMarks stacks={stacks} top={0} height={g.height} active={active} onHover={onHover} onPin={onPin} />
      </g>
    </svg>
  );
}

/** The table under the chart (charts2 item 5): the drawn bars, the newest first, at most the newest 500. */
const TABLE_MAX = 500;
function BarTable({ rows, ohlc, vol, when, digits, caption }: { rows: readonly ChartRow[]; ohlc: boolean; vol: boolean; when: (t: number) => string; digits: number; caption: string }) {
  const shown = rows.slice(-TABLE_MAX).reverse();
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-xs">
        <caption className="mb-1 text-left text-muted">
          {caption}
          {rows.length > TABLE_MAX ? ` (the newest ${TABLE_MAX} of ${rows.length})` : ""}.
        </caption>
        <thead>
          <tr className="text-left text-muted">
            <th scope="col" className="py-1 pr-2 font-normal">When</th>
            {ohlc && <th scope="col" className="py-1 pr-2 text-right font-normal">Open</th>}
            {ohlc && <th scope="col" className="py-1 pr-2 text-right font-normal">High</th>}
            {ohlc && <th scope="col" className="py-1 pr-2 text-right font-normal">Low</th>}
            <th scope="col" className="py-1 pr-2 text-right font-normal">Close</th>
            <th scope="col" className="py-1 pr-2 text-right font-normal">Change</th>
            {vol && <th scope="col" className="py-1 text-right font-normal">Volume</th>}
          </tr>
        </thead>
        <tbody className="font-mono">
          {shown.map((r) => (
            <tr key={r.t} className="border-t border-border">
              <th scope="row" className="py-0.5 pr-2 text-left font-normal">{when(r.t)}</th>
              {ohlc && <td className="py-0.5 pr-2 text-right">{num(r.o, digits)}</td>}
              {ohlc && <td className="py-0.5 pr-2 text-right">{num(r.h, digits)}</td>}
              {ohlc && <td className="py-0.5 pr-2 text-right">{num(r.l, digits)}</td>}
              <td className="py-0.5 pr-2 text-right">{num(r.c, digits)}</td>
              <td className="py-0.5 pr-2 text-right">{r.noPrev ? DASH : pctTxt(r.chg, 2)}</td>
              {vol && <td className="py-0.5 text-right">{big(r.v)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Area, Bar, Cell, ComposedChart, Customized, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { chartRows, hasOhlc, hasVolume, windowHighLow, type ChartBar, type ChartRow } from "@/lib/chart-rows";
import { classicPivots, fibonacci, regime, volumeProfile } from "@/lib/indicators";
import { relativeLine, yearBarsOf, yearWindowLabel } from "@/lib/desk-figures";
import { pctPlace } from "@/lib/ordinal";
import { loadPriceTargetView, type PriceTargetView } from "@/lib/price-target.functions";
import { priceTargetResults as PT } from "@/lib/price-target-results";
import { indicatorDirection as ID } from "@/lib/indicator-direction-results";
import { wordIs } from "@/lib/verdict-words";
import type { BarEvents } from "@/lib/price-quality";
import { catalystMarkers, useStockCatalystList } from "@/components/catalysts";
import { CONFIDENCE_WORD, KIND_WORD, type Catalyst, type CatalystKind } from "@/lib/catalysts";
import { useCoinDesk } from "@/components/coin-desk";
import { COIN_KIND_WORD } from "@/lib/coin-catalysts";
import { coinChartCatalysts, coinPaneRows } from "@/lib/coin-chart";
import { INTRADAY_SPANS, SESSION_NAME, SPAN_SPEC, SPAN_STORE_KEY, barWordOf, dayStarts, initialSpan, liveBadge, sessionBands, zoneFor, type IntradaySpan } from "@/lib/intraday";
import { useIntraday } from "@/lib/use-intraday";
import { ytdBars } from "@/lib/ticker-header";

// The stock, coin or fund page's price chart: candles or a close line, overlays, a volume pane, one lower indicator
// pane, the tested 12-month range where one exists, splits and dividends, and a regime label. A coin's chart is built
// for crypto (owner 2026-12-06): no earnings, dividends or splits; its catalyst flags come from the coin catalyst list
// (network upgrades, the halving, Deribit and CME expiries, the Fed and CPI as market-wide), and its lower panes add
// cumulative volume delta, funding, open interest and (Bitcoin) spot ETF flows, with forced closes marked. Indicator maths:
// src/lib/indicators.ts (pure, tested). Every indicator is a description; each chip says whether register entry
// 2026-12-06-indicator-direction-baselines tested it and what it found. Nothing here is advice.
// Intraday spans (1D, 5D, 1M; owner 2026-12-07 "We also need live charts") read src/lib/intraday.functions.ts and, on
// 1D and 5D, move the newest bar with every streamed tick (src/lib/use-intraday.ts); indicators are then computed on
// those bars, and lines that need daily history (52-week, the tested range, catalysts, splits) are hidden.

/** Daily spans in bars; YTD_SPAN (-1) is the bars since the year began, worked out from the bars (ticker-header.ts ytdBars). */
export type Span = -1 | 60 | 120 | 250 | 500 | 1260 | 2520;
export const YTD_SPAN = -1 as const;
// "Max" is every daily bar the site reads: up to ten years (Yahoo's range=10y; Coinbase's history for some coins is shorter).
const SPANS: ReadonlyArray<readonly [Span, string, string?]> = [[60, "3M"], [120, "6M"], [YTD_SPAN, "YTD", "Since the year began"], [250, "1Y"], [500, "2Y"], [1260, "5Y"], [2520, "Max", "All the daily history the site reads, up to 10 years"]];
/** A span in bars for the loaded bars (YTD counts this year's bars). */
export function spanBarsOf(span: Span, bars: ReadonlyArray<{ t: number }>): number {
  return span === YTD_SPAN ? ytdBars(bars) : span;
}

type OverlayId = "sma20" | "sma50" | "sma100" | "sma200" | "ema9" | "ema21" | "ema50" | "ema200" | "bollinger" | "donchian" | "vwap" | "ichimoku" | "pivots" | "fib" | "hl52" | "vprofile" | "catalysts";
type PaneId = "rsi" | "stochRsi" | "macd" | "atr" | "adx" | "obv" | CoinPaneId;
type CoinPaneId = "cvd" | "funding" | "oi" | "etf";

/** Which test (if any) scored each chip, by the results file's model id. */
const TESTED: Partial<Record<OverlayId | PaneId, string>> = { sma200: "sma200", bollinger: "bollinger", donchian: "donchian", rsi: "rsi", macd: "macd", adx: "adx", obv: "obv" };

const OVERLAYS: ReadonlyArray<{ id: OverlayId; label: string; group: "Averages" | "Bands" | "Levels"; color: string; first?: boolean }> = [
  { id: "sma20", label: "SMA 20", group: "Averages", color: "var(--color-primary)", first: true },
  { id: "sma50", label: "SMA 50", group: "Averages", color: "var(--color-muted)", first: true },
  { id: "sma200", label: "SMA 200", group: "Averages", color: "#6f8f9a", first: true },
  { id: "bollinger", label: "Bollinger 20, 2", group: "Bands", color: "#c9a14a", first: true },
  { id: "vwap", label: "VWAP (window)", group: "Bands", color: "#b07cc6", first: true },
  { id: "hl52", label: "52-week high/low", group: "Levels", color: "var(--color-muted)", first: true },
  { id: "catalysts", label: "Catalysts", group: "Levels", color: "var(--color-primary)", first: true },
  { id: "sma100", label: "SMA 100", group: "Averages", color: "#8aa37a" },
  { id: "ema9", label: "EMA 9", group: "Averages", color: "#e0b25a" },
  { id: "ema21", label: "EMA 21", group: "Averages", color: "#d98a5f" },
  { id: "ema50", label: "EMA 50", group: "Averages", color: "#a98bd6" },
  { id: "ema200", label: "EMA 200", group: "Averages", color: "#5f9fd9" },
  { id: "donchian", label: "Donchian 20", group: "Bands", color: "#5fb3a1" },
  { id: "ichimoku", label: "Ichimoku cloud", group: "Bands", color: "#7a9ad6" },
  { id: "pivots", label: "Pivots (last session)", group: "Levels", color: "#c98a6a" },
  { id: "fib", label: "Fibonacci of window", group: "Levels", color: "#9a8f6f" },
  { id: "vprofile", label: "Volume by price", group: "Levels", color: "var(--color-muted)" },
];

const PANES: ReadonlyArray<{ id: PaneId; label: string }> = [
  { id: "rsi", label: "RSI 14" },
  { id: "stochRsi", label: "Stoch RSI" },
  { id: "macd", label: "MACD 12, 26, 9" },
  { id: "atr", label: "ATR 14" },
  { id: "adx", label: "ADX 14" },
  { id: "obv", label: "OBV" },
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
const DASH = "–";

/** Catalyst kinds drawn on the chart: the stock's own dates and the biggest market-wide days. Claims, auctions and the rest stay on the catalysts card. */
const CHART_KINDS = new Set<CatalystKind>(["earnings", "ex-dividend", "split", "lockup", "fomc", "cpi", "jobs"]);
const DAY_MS = 86400_000;
const AHEAD_DAYS = 30;
const catDay = (date: string) => Date.parse(`${date}T12:00:00Z`);
const shortDay = (date: string) => new Date(catDay(date)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export type ChartCatalyst = { t: number; date: string; company: boolean; items: Catalyst[] };
/** One flag on the chart, stock or coin: its day, whether it is the asset's own (coloured), the hover text and the footer words. */
type Flag = { t: number; date: string; company: boolean; tip: string; words: string };

/** The catalysts a price chart draws: the chart kinds, after the last bar and within the next 30 days, one entry per day. Pure. */
export function chartCatalysts(list: readonly Catalyst[], lastBarT: number, today: string | null): ChartCatalyst[] {
  if (!today || !Number.isFinite(lastBarT)) return [];
  const end = catDay(today) + AHEAD_DAYS * DAY_MS;
  const shown = list.filter((c) => CHART_KINDS.has(c.kind));
  // catalystMarkers (catalysts.tsx) is the shared marker shape; it keeps the list's order, so index i is item i.
  const marks = catalystMarkers(shown);
  const byDay = new Map<string, ChartCatalyst>();
  shown.forEach((c, i) => {
    const t = catDay(c.date);
    if (!(t > lastBarT && t <= end)) return;
    const cur = byDay.get(c.date) ?? { t, date: c.date, company: false, items: [] };
    cur.items.push(c);
    cur.company = cur.company || marks[i]?.company === true;
    byDay.set(c.date, cur);
  });
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

/** The chip's test words, read from the results file. */
function testWords(id: OverlayId | PaneId): string | null {
  const modelId = TESTED[id];
  if (!modelId) return null;
  if (ID.status !== "scored") return "tested: registered, not yet run";
  const m = ID.models.find((x) => x.id === modelId);
  if (!m || !m.verdict) return null;
  return m.verdict === "PASS" ? "tested: passed" : m.verdict === "VOID" ? "tested: void" : "tested: no edge";
}

const num = (x: unknown, d = 2): string => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);
const priceDigits = (p: number) => (p >= 1000 ? 0 : p >= 20 ? 2 : p >= 1 ? 3 : 5);
const pctTxt = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? DASH : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
const big = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : Math.abs(x) >= 1e9 ? `${(x / 1e9).toFixed(2)}B` : Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : x.toFixed(0));
const signedBig = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "−" : "+"}${big(Math.abs(x))}` : DASH);
const dayLabel = (t: number) => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const monthEnd = (month: string) => Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12);

type Scales = { x: (v: number) => number; y: (v: number) => number; left: number; top: number; width: number; height: number };
/** Recharts 2 hands a Customized child its axes' scales; this reads them without leaning on its internal types. */
function scalesOf(props: unknown): Scales | null {
  const p = props as { xAxisMap?: Record<string, { scale?: (v: number) => number }>; yAxisMap?: Record<string, { scale?: (v: number) => number }>; offset?: { left: number; top: number; width: number; height: number } };
  const xa = p.xAxisMap ? Object.values(p.xAxisMap)[0] : undefined;
  const ya = p.yAxisMap ? Object.values(p.yAxisMap)[0] : undefined;
  if (!xa?.scale || !ya?.scale || !p.offset) return null;
  return { x: xa.scale, y: ya.scale, ...p.offset };
}

const chipClass = (on: boolean) => `min-h-11 rounded-md border px-2 py-1 text-left font-mono text-xs sm:min-h-0 ${on ? "border-primary text-fg" : "border-border text-muted"}`;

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
  market,
  windowZone,
  newsFlags,
  compare,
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
  /** The market's id and stream symbol, for the intraday spans. Without it only the daily spans show. */
  market?: { id: string; feed?: string | null } | null;
  /** A buying window's zone (buying-windows.ts), shaded on the daily spans. A description, not a tested level. */
  windowZone?: { low: number; past: number; anchor: number; label: string } | null;
  /** Days with stored news of an event kind (news-pipeline.ts chartFlags): small triangles along the top. Labels, not signals. */
  newsFlags?: ReadonlyArray<{ t: number; text: string }> | null;
  /** Another market laid over the daily spans (the header's compare-with), started level with this price. Not a signal. */
  compare?: { bars: readonly ChartBar[]; label: string } | null;
}) {
  const [on, setOn] = useState<Set<OverlayId>>(() => new Set<OverlayId>(["sma20", "sma50", "catalysts"]));
  const span = spanBarsOf(spanIn, bars);
  const [pane, setPane] = useState<PaneId | null>(kind === "crypto" ? "cvd" : null);
  const [log, setLog] = useState(false);
  const [candles, setCandles] = useState(true);
  const [showRel, setShowRel] = useState(false);
  // The 12-month range would squeeze a short window into a corner, so it starts shown from 2-year windows up; the chip overrides.
  const [fanChoice, setFanChoice] = useState<boolean | null>(null);
  const showFan = fanChoice ?? span >= 500;
  const [showEvents, setShowEvents] = useState(true);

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
  const cbars: readonly ChartBar[] = ibars ?? bars;
  const cspan = ibars ? ibars.length : span;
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
    fetchTarget({ data: { symbol } })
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
    if ((!isCoin || intra) && pane && COIN_PANES.some((p) => p.id === pane)) setPane(null);
  }, [isCoin, pane, intra]);

  const ohlc = useMemo(() => hasOhlc(cbars.slice(-cspan)), [cbars, cspan]);
  const vol = useMemo(() => hasVolume(cbars.slice(-cspan)), [cbars, cspan]);
  const rows = useMemo(() => chartRows(cbars, cspan), [cbars, cspan]);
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
  const profile = useMemo(() => (vol ? volumeProfile(rows.map((r) => r.c), rows.map((r) => r.v), 24) : []), [rows, vol]);
  const drawCandles = candles && ohlc && rows.length <= 400;

  // Rows the chart draws: the window, the benchmark line, and (when shown) the tested range's end point after the last bar.
  const data = useMemo(() => {
    const out: Array<ChartRow | { t: number; [k: string]: unknown }> = rows.map((r, i) => {
      const c = coinRows?.get(new Date(r.t).toISOString().slice(0, 10));
      const ib = ibars?.[ibars.length - rows.length + i];
      return { ...r, rel: rel?.[i] ?? null, cmp: cmp?.line[cmp.line.length - rows.length + i] ?? null, ...(c ? { cvdD: c.cvd ?? null, deltaD: c.delta ?? null, fundingD: c.funding ?? null, oiD: c.oi ?? null, etfD: c.etf ?? null } : {}), ...(ib ? { s: ib.s ?? null, live: ib.live ?? null } : {}) };
    });
    if (showFan && own && rows.length && !ibars) {
      const setT = monthEnd(own.setAt);
      const endT = monthEnd(own.forMonth);
      // The fan starts at the set month-end close (or the window's first bar if that is later) and opens to the tested edges.
      const startT = Math.max(setT, rows[0].t);
      const startRow = out.find((r) => r.t >= startT) as ChartRow | undefined;
      if (startRow) {
        startRow.fan80 = [own.setClose, own.setClose];
        startRow.fan50 = [own.setClose, own.setClose];
      }
      out.push({ t: endT, fan80: [own.r80[0], own.r80[1]], fan50: [own.r50[0], own.r50[1]], target: own.target });
    }
    return out;
  }, [rows, rel, cmp, showFan, own, coinRows, ibars]);

  const visibleLines = OVERLAYS.filter((o) => on.has(o.id) && LINE_KEY[o.id]);
  const flagDay = isCoin ? coin?.today ?? null : cat.day;
  const ahead = useMemo((): Flag[] => {
    if (!on.has("catalysts") || !rows.length || intra) return [];
    const lastT = rows[rows.length - 1].t;
    if (isCoin)
      return coinChartCatalysts(coin?.catalysts ?? [], lastT, coin?.today ?? null).map((m) => ({
        t: m.t,
        date: m.date,
        company: m.network,
        tip: m.items.map((c) => `${c.title}${c.time ? `, ${c.time}` : ""} (${c.scope === "market-wide" ? "market-wide" : CONFIDENCE_WORD[c.confidence]}; ${c.source})`).join("; "),
        words: m.items.map((c) => COIN_KIND_WORD[c.kind]).join(" + "),
      }));
    return chartCatalysts(cat.list, lastT, cat.day).map((m) => ({
      t: m.t,
      date: m.date,
      company: m.company,
      tip: m.items.map((c) => `${c.title}${c.time ? `, ${c.time}` : ""} (${c.scope === "company" ? CONFIDENCE_WORD[c.confidence] : "market-wide"})`).join("; "),
      words: m.items.map((c) => KIND_WORD[c.kind]).join(" + "),
    }));
  }, [on, rows, cat.list, cat.day, isCoin, coin, intra]);
  // The x-axis runs into the next 30 days only when there is a catalyst to draw there.
  const xDomain: [number, number] | null = data.length ? [data[0].t, Math.max(data[data.length - 1].t, ahead.length && flagDay ? catDay(flagDay) + AHEAD_DAYS * DAY_MS : 0)] : null;
  // Forced closes (OKX, the last 100 or so, minutes old) are marked on the newest bar.
  const liqMark = isCoin ? coin?.liq.data?.find((l) => l.coin === coin.coin) ?? null : null;

  const marks = useMemo(() => {
    if (!showEvents || !events || !rows.length || intra) return [] as Array<{ t: number; kind: "split" | "dividend"; text: string }>;
    const a = rows[0].t;
    const b = rows[rows.length - 1].t + 86400_000;
    return [
      ...events.splits.filter((s) => s.t >= a && s.t <= b).map((s) => ({ t: s.t, kind: "split" as const, text: `Split ${s.ratio >= 1 ? `${num(s.ratio, s.ratio % 1 ? 2 : 0)} for 1` : `1 for ${num(1 / s.ratio, 0)}`}` })),
      ...events.dividends.filter((d) => d.t >= a && d.t <= b).map((d) => ({ t: d.t, kind: "dividend" as const, text: `Ex-dividend ${num(d.amount, d.amount < 1 ? 3 : 2)}` })),
    ];
  }, [events, rows, showEvents, intra]);
  // News flags on the daily spans only, inside the drawn window.
  const newsMarks = useMemo(() => {
    if (!showEvents || !newsFlags?.length || !rows.length || intra) return [] as Array<{ t: number; text: string }>;
    const a = rows[0].t;
    const b = rows[rows.length - 1].t + 86400_000;
    return newsFlags.filter((f) => f.t >= a && f.t <= b);
  }, [newsFlags, rows, showEvents, intra]);
  const barMs = spec?.barMs ?? null;
  const bands = useMemo(() => (ibars && barMs && intraday.series?.sessions ? sessionBands(ibars, barMs) : []), [ibars, barMs, intraday.series?.sessions]);
  const separators = useMemo(() => (ibars && intra === "5D" ? dayStarts(ibars, zone.tz) : []), [ibars, intra, zone.tz]);
  const prevClose = intra === "1D" ? (intraday.series?.prevClose ?? null) : null;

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

  if (intra && market && (intraday.loading || intraday.error || !rows.length))
    return (
      <div>
        <div className="mb-2 flex flex-wrap gap-2">{spanButtons}</div>
        <p className={`text-sm ${intraday.error ? "text-down" : "text-muted"}`}>{intraday.loading ? `Loading ${spec?.barWord} bars…` : intraday.error ? `${intra} chart: ${intraday.error}. The daily spans still work.` : `No ${spec?.barWord} bars came back for this symbol.`}</p>
      </div>
    );
  if (loading) return <p className="text-sm text-muted">Loading history…</p>;
  if (error) return <p className="text-sm text-down">{error}</p>;
  if (!rows.length) return <p className="text-sm text-muted">No daily history came back for this symbol.</p>;

  const digits = priceDigits(last?.c ?? 1);
  // On intraday bars the 52-week lines and the 30-day catalyst flags mean nothing; they are hidden.
  const shownFirst = OVERLAYS.filter((o) => o.first && !(intra && (o.id === "hl52" || o.id === "catalysts")));
  const shownMore = OVERLAYS.filter((o) => !o.first);
  const barWords = spec ? `on ${spec.barWord} bars` : null;
  const moreOn = shownMore.filter((o) => on.has(o.id)).length;

  const chip = (o: (typeof OVERLAYS)[number]) => {
    const words = barWords ?? testWords(o.id);
    return (
      <button key={o.id} type="button" onClick={() => toggle(o.id)} aria-pressed={on.has(o.id)} className={chipClass(on.has(o.id))}>
        <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: o.color }} aria-hidden="true" />
        {o.label}
        {words && <span className="text-muted"> — {words}</span>}
      </button>
    );
  };

  /** One crosshair read-out with every value on screen. */
  const tip = ({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Record<string, unknown> }> }) => {
    const r = payload?.[0]?.payload;
    if (!active || !r) return null;
    const lines: Array<[string, ReactNode]> = [];
    if (typeof r.c === "number") {
      if (ohlc) lines.push(["O / H / L / C", `${num(r.o, digits)} / ${num(r.h, digits)} / ${num(r.l, digits)} / ${num(r.c, digits)}`]);
      else lines.push(["Close", num(r.c, digits)]);
      lines.push(["Change", pctTxt(r.chg as number | null, 2)]);
      if (vol) lines.push(["Volume", big(r.v as number | null)]);
      for (const o of visibleLines) lines.push([o.label, num(r[LINE_KEY[o.id]!], digits)]);
      if (on.has("bollinger")) lines.push(["Bollinger", `${num(r.bbLower, digits)} – ${num(r.bbUpper, digits)}`]);
      if (on.has("donchian")) lines.push(["Donchian", `${num(r.dcLower, digits)} – ${num(r.dcUpper, digits)}`]);
      if (on.has("ichimoku")) lines.push(["Ichimoku", `conv. ${num(r.tenkan, digits)}, base ${num(r.kijun, digits)}, cloud ${num(r.spanA, digits)} / ${num(r.spanB, digits)}`]);
      if (showRel && rel) lines.push([`vs ${benchLabel ?? "benchmark"}`, num(r.rel, digits)]);
      if (cmp && compare) lines.push([`${compare.label} (started level)`, num(r.cmp, digits)]);
      if (pane === "rsi") lines.push(["RSI 14", num(r.rsi, 1)]);
      if (pane === "stochRsi") lines.push(["Stoch RSI %K / %D", `${num(r.stochK, 1)} / ${num(r.stochD, 1)}`]);
      if (pane === "macd") lines.push(["MACD / signal / hist", `${num(r.macd, digits)} / ${num(r.macdSignal, digits)} / ${num(r.macdHist, digits)}`]);
      if (pane === "atr") lines.push(["ATR 14", num(r.atr, digits)]);
      if (pane === "adx") lines.push(["ADX / +DI / −DI", `${num(r.adx, 1)} / ${num(r.plusDI, 1)} / ${num(r.minusDI, 1)}`]);
      if (pane === "obv") lines.push(["OBV", big(r.obv as number | null)]);
      if (pane === "cvd") lines.push(["Volume delta (day / running)", `${signedBig(r.deltaD)} / ${signedBig(r.cvdD)}`]);
      if (pane === "funding") lines.push(["Funding, mean per 8 h", typeof r.fundingD === "number" ? `${(r.fundingD * 100).toFixed(4)}%` : DASH]);
      if (pane === "oi") lines.push(["Open interest", typeof r.oiD === "number" ? `$${big(r.oiD)}` : DASH]);
      if (pane === "etf") lines.push(["ETF net flow", typeof r.etfD === "number" ? `${r.etfD < 0 ? "−" : ""}$${big(Math.abs(r.etfD))}` : DASH]);
    }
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

  /** Candles (wick and body), drawn from the chart's own scales. */
  const Candles = (props: unknown) => {
    const s = scalesOf(props);
    if (!s) return null;
    const w = Math.max(1, Math.min(9, (s.width / rows.length) * 0.7));
    return (
      <g aria-hidden="true">
        {rows.map((r) => {
          const x = s.x(r.t);
          const color = r.o != null ? (r.c >= r.o ? "var(--color-up)" : "var(--color-down)") : "var(--color-muted)";
          const top = s.y(Math.max(r.o ?? r.c, r.c));
          const bot = s.y(Math.min(r.o ?? r.c, r.c));
          return (
            <g key={r.t}>
              {r.h != null && r.l != null && <line x1={x} x2={x} y1={s.y(r.h)} y2={s.y(r.l)} stroke={color} strokeWidth={1} />}
              <rect x={x - w / 2} y={top} width={w} height={Math.max(1, bot - top)} fill={color} />
            </g>
          );
        })}
      </g>
    );
  };

  /** Volume by price at the right edge: each slice's bar length is its share of the largest slice. */
  const Profile = (props: unknown) => {
    const s = scalesOf(props);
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

  /** Split and ex-dividend marks along the bottom edge. */
  const Marks = (props: unknown) => {
    const s = scalesOf(props);
    if (!s || !marks.length) return null;
    const y = s.top + s.height - 6;
    return (
      <g>
        {marks.map((m) => (
          <g key={`${m.kind}${m.t}`}>
            <title>{`${m.text} · ${dayLabel(m.t)}`}</title>
            {m.kind === "split" ? <rect x={s.x(m.t) - 4} y={y - 4} width={8} height={8} fill="var(--color-primary)" /> : <circle cx={s.x(m.t)} cy={y} r={3.5} fill="#b07cc6" />}
          </g>
        ))}
      </g>
    );
  };

  /** Days with stored news of an event kind: a small triangle along the top edge, the kinds in its tooltip. */
  const NewsMarks = (props: unknown) => {
    const s = scalesOf(props);
    if (!s || !newsMarks.length) return null;
    const y = s.top + 4;
    return (
      <g>
        {newsMarks.map((m) => (
          <g key={`news${m.t}`}>
            <title>{`${m.text} · ${dayLabel(m.t)}`}</title>
            <path d={`M ${s.x(m.t) - 4} ${y - 3} L ${s.x(m.t) + 4} ${y - 3} L ${s.x(m.t)} ${y + 4} Z`} fill="var(--color-accent)" opacity={0.85} />
          </g>
        ))}
      </g>
    );
  };

  /** Upcoming catalysts: a dashed vertical line and a flag per day, shaded from the last bar into the next 30 days. */
  const CatalystFlags = (props: unknown) => {
    const s = scalesOf(props);
    if (!s || !ahead.length || !rows.length) return null;
    const x0 = s.x(rows[rows.length - 1].t);
    const x1 = s.left + s.width;
    return (
      <g>
        {x1 > x0 && <rect x={x0} y={s.top} width={x1 - x0} height={s.height} fill="var(--color-primary)" opacity={0.04} aria-hidden="true" />}
        {x1 - x0 > 60 && <text x={x1 - 4} y={s.top + s.height - 4} textAnchor="end" fontSize={9} fill="var(--color-muted)">next {AHEAD_DAYS} days</text>}
        {ahead.map((m) => {
          const x = s.x(m.t);
          if (!Number.isFinite(x)) return null;
          const color = m.company ? "var(--color-primary)" : "var(--color-muted)";
          return (
            <g key={m.date}>
              <title>{`${shortDay(m.date)}: ${m.tip}. ${UNTESTED}`}</title>
              <line x1={x} x2={x} y1={s.top + 12} y2={s.top + s.height} stroke={color} strokeDasharray="3 3" strokeWidth={1} />
              <path d={`M${x},${s.top + 2} h9 l-3,4 l3,4 h-9 z`} fill={color} />
              <rect x={x - 6} y={s.top} width={18} height={s.height} fill="transparent" />
            </g>
          );
        })}
      </g>
    );
  };

  /** Forced closes on the newest bar: a downward triangle for longs closed, upward for shorts, sized by the larger side. */
  const LiqMark = (props: unknown) => {
    const s = scalesOf(props);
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

  /** Volume bars coloured by an up or down close. */
  const VolumeBars = (props: unknown) => {
    const s = scalesOf(props);
    if (!s) return null;
    const w = Math.max(1, Math.min(9, (s.width / rows.length) * 0.7));
    const base = s.y(0);
    return (
      <g aria-hidden="true">
        {rows.map((r) => (r.v != null && r.v > 0 ? <rect key={r.t} x={s.x(r.t) - w / 2} y={s.y(r.v)} width={w} height={Math.max(0, base - s.y(r.v))} fill={r.up ? "var(--color-up)" : "var(--color-down)"} opacity={0.55} /> : null))}
      </g>
    );
  };

  const MacdBars = (props: unknown) => {
    const s = scalesOf(props);
    if (!s) return null;
    const w = Math.max(1, Math.min(6, (s.width / rows.length) * 0.6));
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

  const xAxis = (show: boolean) => (
    <XAxis dataKey="t" type="number" scale="time" domain={xDomain ?? ["dataMin", "dataMax"]} hide={!show} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(t: number) => (intra === "1D" ? timeText(t) : intra === "5D" ? new Date(t).toLocaleString("en-US", { timeZone: zone.tz, weekday: "short", hour: "numeric" }) : intra ? new Date(t).toLocaleDateString("en-US", { timeZone: zone.tz, month: "short", day: "numeric" }) : new Date(t).toLocaleDateString(undefined, span <= 250 && !(showFan && own) ? { month: "short", day: "numeric", timeZone: "UTC" } : { month: "short", year: "2-digit", timeZone: "UTC" }))} minTickGap={40} />
  );
  const tipStyle = { cursor: { stroke: "var(--color-muted)", strokeDasharray: "3 3" } };

  const fanNote = own ? `Tested 12-month range from the ${own.setAt} month-end close: the darker band is the range that held about 5 times in 10 on history (${Math.round(((PT.halves[0].in50 + PT.halves[1].in50) / 2) * 100)}%), the lighter about 8 in 10 (${Math.round(((PT.halves[0].in80 + PT.halves[1].in80) / 2) * 100)}%), register 2026-12-02-price-target-12m. Only the end of ${own.forMonth} was tested; the straight edges between are drawn, not forecast.` : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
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

      <div className="mb-2 flex flex-wrap gap-2">
        {spanButtons}
        {ohlc && (
          <button type="button" onClick={() => setCandles((v) => !v)} aria-pressed={candles} className={chipClass(candles)}>
            {candles ? "Candles" : "Line"}
          </button>
        )}
        <button type="button" onClick={() => setLog((v) => !v)} aria-pressed={log} className={chipClass(log)}>
          {log ? "Log scale" : "Linear scale"}
        </button>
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
        {events && !intra && (events.splits.length > 0 || events.dividends.length > 0) && (
          <button type="button" onClick={() => setShowEvents((v) => !v)} aria-pressed={showEvents} className={chipClass(showEvents)}>
            Splits, dividends
          </button>
        )}
      </div>

      <div className="mb-2 flex flex-wrap gap-2">{shownFirst.map(chip)}</div>
      <Fold summary="More overlays" hint={moreOn ? `${moreOn} on` : `${shownMore.length} more`} className="mb-2" inset>
        {(["Averages", "Bands", "Levels"] as const).map((g) => (
          <div key={g} className="mb-2">
            <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">{g}</div>
            <div className="flex flex-wrap gap-2">{shownMore.filter((o) => o.group === g).map(chip)}</div>
          </div>
        ))}
      </Fold>

      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} syncId="price-chart" syncMethod="value">
            {xAxis(!vol && !pane)}
            <YAxis scale={log ? "log" : "linear"} domain={["auto", "auto"]} allowDataOverflow={false} orientation="right" width={52} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(v: number) => num(v, v >= 1000 ? 0 : v >= 10 ? 0 : 2)} />
            <Tooltip content={tip} {...tipStyle} />
            {bands.map((b) => (
              <ReferenceArea key={b.from} x1={b.from} x2={b.to} ifOverflow="hidden" fill={b.s === "pre" ? "#5f9fd9" : b.s === "post" ? "#b07cc6" : "#6f8f9a"} fillOpacity={b.s === "overnight" ? 0.12 : 0.08} stroke="none" label={{ value: SESSION_NAME[b.s], position: "insideTopLeft", fontSize: 9, fill: "var(--color-muted)" }} />
            ))}
            {separators.map((t) => <ReferenceLine key={t} x={t} stroke="var(--color-border)" strokeDasharray="2 3" />)}
            {prevClose != null && <ReferenceLine y={prevClose} stroke="var(--color-muted)" strokeDasharray="5 4" ifOverflow="extendDomain" label={{ value: `${intraday.series?.prevCloseWord ?? "previous close"} ${num(prevClose, digits)}`, position: "insideBottomRight", fontSize: 9, fill: "var(--color-muted)" }} />}
            {on.has("ichimoku") && <Area dataKey="cloud" stroke="none" fill="#7a9ad6" fillOpacity={0.15} isAnimationActive={false} connectNulls={false} />}
            {on.has("bollinger") && <Area dataKey="bbBand" stroke="#c9a14a" strokeOpacity={0.5} strokeWidth={1} fill="#c9a14a" fillOpacity={0.08} isAnimationActive={false} />}
            {showFan && own && <Area dataKey="fan80" stroke="var(--color-primary)" strokeOpacity={0.5} strokeDasharray="4 3" fill="var(--color-primary)" fillOpacity={0.08} connectNulls isAnimationActive={false} />}
            {showFan && own && <Area dataKey="fan50" stroke="var(--color-primary)" strokeOpacity={0.7} fill="var(--color-primary)" fillOpacity={0.16} connectNulls isAnimationActive={false} />}
            {on.has("vprofile") && profile.length > 0 && <Customized component={Profile} />}
            {on.has("donchian") && <Line dataKey="dcUpper" stroke="#5fb3a1" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {on.has("donchian") && <Line dataKey="dcLower" stroke="#5fb3a1" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {on.has("ichimoku") && <Line dataKey="tenkan" stroke="#d98a5f" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {on.has("ichimoku") && <Line dataKey="kijun" stroke="#7a9ad6" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {visibleLines.map((o) => (
              <Line key={o.id} dataKey={LINE_KEY[o.id]} stroke={o.color} dot={false} strokeWidth={o.id === "sma20" ? 1.5 : 1} isAnimationActive={false} />
            ))}
            {cmp && <Line dataKey="cmp" stroke="#d08a3c" dot={false} strokeWidth={1.5} connectNulls isAnimationActive={false} />}
            {showRel && rel && <Line dataKey="rel" stroke="#b07cc6" dot={false} strokeWidth={1.25} strokeDasharray="4 3" connectNulls isAnimationActive={false} />}
            {/* Invisible high and low lines give the price axis its range when candles (drawn by hand) replace the line. */}
            {drawCandles && <Line dataKey="h" stroke="transparent" dot={false} activeDot={false} isAnimationActive={false} />}
            {drawCandles && <Line dataKey="l" stroke="transparent" dot={false} activeDot={false} isAnimationActive={false} />}
            {drawCandles ? <Customized component={Candles} /> :<Line dataKey="c" stroke="var(--color-fg)" dot={false} strokeWidth={1.75} isAnimationActive={false} />}
            {windowZone && !intra && <ReferenceArea y1={windowZone.low} y2={windowZone.past} ifOverflow="extendDomain" fill="var(--color-up)" fillOpacity={0.1} stroke="none" label={{ value: `${windowZone.label}: ${num(windowZone.low, digits)}–${num(windowZone.past, digits)}`, position: "insideTopRight", fontSize: 10, fill: "var(--color-muted)" }} />}
            {windowZone && !intra && <ReferenceLine y={windowZone.anchor} stroke="var(--color-up)" strokeOpacity={0.6} strokeDasharray="4 3" />}
            {on.has("hl52") && hl52 && !intra && <ReferenceLine y={hl52.high} stroke="var(--color-up)" strokeDasharray="2 4" label={{ value: `${yearTag} high ${num(hl52.high, digits)}`, position: "insideTopLeft", fontSize: 10, fill: "var(--color-muted)" }} />}
            {on.has("hl52") && hl52 && !intra && <ReferenceLine y={hl52.low} stroke="var(--color-down)" strokeDasharray="2 4" label={{ value: `${yearTag} low ${num(hl52.low, digits)}`, position: "insideBottomLeft", fontSize: 10, fill: "var(--color-muted)" }} />}
            {on.has("pivots") && pivots && (["r2", "r1", "p", "s1", "s2"] as const).map((k) => <ReferenceLine key={k} y={pivots[k]} stroke="#c98a6a" strokeOpacity={k === "p" ? 0.9 : 0.5} strokeDasharray="1 3" label={{ value: `${k.toUpperCase()} ${num(pivots[k], digits)}`, position: "insideRight", fontSize: 9, fill: "var(--color-muted)" }} />)}
            {on.has("fib") && fibs.map((f) => <ReferenceLine key={f.level} y={f.price} stroke="#9a8f6f" strokeOpacity={0.6} strokeDasharray="6 4" label={{ value: `${(f.level * 100).toFixed(1)}%`, position: "insideLeft", fontSize: 9, fill: "var(--color-muted)" }} />)}
            {marks.length > 0 && <Customized component={Marks} />}
            {newsMarks.length > 0 && <Customized component={NewsMarks} />}
            {ahead.length > 0 && <Customized component={CatalystFlags} />}
            {liqMark && <Customized component={LiqMark} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {vol && (
        <div className="h-14 w-full" aria-label="Volume">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 2, right: 4, left: 0, bottom: 0 }} syncId="price-chart" syncMethod="value">
              {xAxis(!pane)}
              <YAxis domain={[0, "dataMax"]} orientation="right" width={52} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(v: number) => big(v)} tickCount={2} />
              <Tooltip content={() => null} {...tipStyle} />
              <Line dataKey="v" stroke="none" dot={false} activeDot={false} isAnimationActive={false} />
              <Customized component={VolumeBars} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-2 flex flex-wrap gap-2">
        {isCoin && !intra &&
          COIN_PANES.filter((p) => !p.btcOnly || coin?.coin === "BTC").map((p) => {
            const active = pane === p.id;
            return (
              <button key={p.id} type="button" onClick={() => setPane(active ? null : p.id)} aria-pressed={active} className={chipClass(active)} title={UNTESTED}>
                {p.label}
              </button>
            );
          })}
        {PANES.map((p) => {
          const words = barWords ?? testWords(p.id);
          const active = pane === p.id;
          return (
            <button key={p.id} type="button" onClick={() => setPane(active ? null : p.id)} aria-pressed={active} className={chipClass(active)}>
              {p.label}
              {words && <span className="text-muted"> — {words}</span>}
            </button>
          );
        })}
      </div>

      {pane && (
        <div className="mt-1 h-28 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} syncId="price-chart" syncMethod="value">
              {xAxis(true)}
              <YAxis orientation="right" width={52} domain={pane === "rsi" || pane === "stochRsi" ? [0, 100] : pane === "adx" ? [0, "auto"] : ["auto", "auto"]} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(v: number) => (pane === "obv" || pane === "cvd" || pane === "oi" || pane === "etf" ? signedBig(v).replace(/^\+/, "") : pane === "funding" ? `${(v * 100).toFixed(3)}%` : num(v, pane === "macd" || pane === "atr" ? 2 : 0))} tickCount={3} />
              <Tooltip content={() => null} {...tipStyle} />
              {pane === "rsi" && <ReferenceLine y={70} stroke="var(--color-down)" strokeDasharray="3 3" />}
              {pane === "rsi" && <ReferenceLine y={30} stroke="var(--color-up)" strokeDasharray="3 3" />}
              {pane === "rsi" && <Line dataKey="rsi" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "stochRsi" && <ReferenceLine y={80} stroke="var(--color-down)" strokeDasharray="3 3" />}
              {pane === "stochRsi" && <ReferenceLine y={20} stroke="var(--color-up)" strokeDasharray="3 3" />}
              {pane === "stochRsi" && <Line dataKey="stochK" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "stochRsi" && <Line dataKey="stochD" stroke="#b07cc6" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "macd" && <ReferenceLine y={0} stroke="var(--color-border)" />}
              {pane === "macd" && <Customized component={MacdBars} />}
              {pane === "macd" && <Line dataKey="macd" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "macd" && <Line dataKey="macdSignal" stroke="#b07cc6" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "atr" && <Line dataKey="atr" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "adx" && <ReferenceLine y={25} stroke="var(--color-border)" strokeDasharray="3 3" />}
              {pane === "adx" && <Line dataKey="adx" stroke="var(--color-fg)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
              {pane === "adx" && <Line dataKey="plusDI" stroke="var(--color-up)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "adx" && <Line dataKey="minusDI" stroke="var(--color-down)" dot={false} strokeWidth={1} isAnimationActive={false} />}
              {pane === "obv" && <Line dataKey="obv" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} isAnimationActive={false} />}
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
        </div>
      )}

      <p className="mt-2 font-mono text-xs text-muted">
        {drawCandles ? "Candles: green closed above its open, red below" : `Solid line: ${spec ? spec.barWord : "daily"} close`}
        {vol ? ` · volume below, green on an up ${spec ? "bar" : "day"}` : ""}
        {spec?.live ? " · the newest bar moves with each streamed trade (volume only from fetched bars, so a bar built from trades shows none until the next read)" : ""}
        {prevClose != null ? ` · dashed line: ${intraday.series?.prevCloseWord ?? "previous close"}` : ""}
        {bands.length ? " · shaded: pre-market (blue), after hours (purple), overnight (grey)" : ""}
        {separators.length ? " · dotted lines: day boundaries" : ""}
        {cmp && compare ? ` · orange: ${compare.label}, started level with the price (${compare.label} ${cmp.them >= 0 ? "+" : ""}${(cmp.them * 100).toFixed(1)}% against ${(cmp.own >= 0 ? "+" : "") + (cmp.own * 100).toFixed(1)}% over the shared days; a description, not a signal)` : ""}
        {showRel && rel ? ` · dashed purple: price relative to ${benchName ?? "the benchmark"}, started level with the price (rising means it did better)` : ""}
        {marks.some((m) => m.kind === "split") ? " · square: split" : ""}
        {marks.some((m) => m.kind === "dividend") ? " · dot: ex-dividend" : ""}
        {newsMarks.length ? " · triangle at the top: a day with stored news of an event kind (hover for the kinds; labels from word rules, not signals)" : ""}
        {liqMark ? ` · triangle on the last bar: forced closes on OKX in the last ${liqMark.minutes} minutes (red down: longs closed more, green up: shorts)` : ""}
        {candles && ohlc && rows.length > 400 ? (intra ? " · candles when the window has 400 bars or fewer" : " · candles from 1Y and shorter windows") : ""}. {intra ? "Last" : "Last close"} {num(last?.c, digits)}
        {intra
          ? `${prevClose != null && last ? ` (${pctTxt(last.c / prevClose - 1, 2)} vs ${intraday.series?.prevCloseWord ?? "previous close"})` : ""}. ${rows.length} ${spec?.barWord} bars from ${intraday.series?.source ?? "the source"}, times in ${zone.label}${intraday.series ? `, read ${timeText(intraday.series.readAt)}` : ""}${intraday.series?.badPrints ? `; ${intraday.series.badPrints} bad print${intraday.series.badPrints === 1 ? "" : "s"} left out` : ""}.`
          : `${prevBar ? ` (${pctTxt(last?.chg, 2)} on the day)` : ""}. Ten years of daily bars are loaded.`}
      </p>
      {showFan && fanNote && <p className="mt-1 text-xs text-muted">{fanNote}</p>}
      {on.has("catalysts") && (
        <p className="mt-1 text-xs text-muted">
          {!isCoin && cat.loading
            ? "Catalysts: loading…"
            : ahead.length
              ? <>Flags ahead (next {AHEAD_DAYS} days{kind === "equity" || isCoin ? "" : ", market-wide only"}): {ahead.map((m) => `${shortDay(m.date)} ${m.words}`).join(" · ")}. {isCoin ? "Coloured flags are the network's own events (upgrades, the halving); grey are expiries and market-wide days." : "Coloured flags are this company's own dates."} {UNTESTED}</>
              : isCoin
                ? `Catalysts: no network upgrade, halving, quarterly or CME expiry, Fed or CPI day in the next ${AHEAD_DAYS} days${coin === undefined ? " (reading…)" : coin ? "" : " (the coin figures could not be read)"}.`
                : `Catalysts: none of earnings, ex-dividend, split, lock-up, Fed, CPI or jobs days in the next ${AHEAD_DAYS} days${cat.day ? "" : " (the catalyst store could not be read)"}.`}
        </p>
      )}

      <Fold summary="How these lines are drawn, and what was tested" hint="method" className="mt-2" inset>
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
            Intraday spans: 1D is 1-minute bars (stocks and funds include pre-market from 4:00 AM and after hours to 8:00 PM ET, shaded; Yahoo gives no overnight bars, so overnight trades appear only as they stream), 5D is 5-minute bars, 1M is 30-minute bars (hourly for coins: Coinbase has no 30-minute candles). Stocks, funds, futures and currencies read Yahoo; coins read Coinbase's candles, in UTC. On 1D and 5D each streamed trade (Yahoo, Coinbase or Pyth, whichever is newer) moves the newest bar's high, low and close, and a trade past the bar's end starts the next bar; a trade older than the newest bar is ignored, and a price five times or a fifth of the last close is treated as a bad print. The bars are read again every minute on 1D (every two on 5D) and the fresh read replaces the built ones. Averages, bands, VWAP (from the window's first bar) and the lower panes are computed on the intraday bars themselves; the 52-week lines, the tested range and catalyst flags need daily history and are hidden. The register's tests were run on daily bars, so none of them applies here.
          </li>
          <li>Not advice: no line here says to buy, sell or how much.</li>
        </ul>
      </Fold>
    </div>
  );
}

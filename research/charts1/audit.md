# charts1: the price chart on every market page

Owner 2026-12-22, a photo of CAL's 5D chart: "These charts not good and they are on each ticker. Please make the charts
really good". One chart component draws every stock, fund, index, coin, currency and future page
(src/components/price-chart.tsx), so every change below reaches every ticker.

## What the photo showed, and what changed

| # | Brief item | Done | Where | Test |
|---|---|---|---|---|
| 1 | Closed time drawn as time (nights and the weekend took ~70% of the 5D width) | yes | src/lib/session-axis.ts `sessionAxis`; the chart's x axis is the session axis (`dataKey="x"`) | session-axis.test.ts item 1 (three tests: no gap slots, weekend inside half a slot, daily weekdays and holidays) |
| 2 | Overlays bridged the gaps | yes | `withBreaks`: one empty row per hole inside a session; every line breaks there. Across a closed stretch the bars sit side by side | session-axis.test.ts item 2; session-axis-render.test.ts renders Recharts to markup on fixture bars and counts the drawn stretches (2 at a hole; 1 when the empty row is left out, the bridge) and the widest step across a weekend (one slot; was over half the width) |
| 3 | Wrong bar size for the span | yes | `BAR_RULE`, `barRule`, `aggregateBars` | session-axis.test.ts item 3 (the rule, the bar counts, OHLCV of an added-up bar, no bar across two days or session parts, anchored at 9:30) |
| 4 | Indicators on the wrong bars | yes | indicators run on the drawn bars; `NEEDS` per indicator; a chip short of bars is disabled and says "needs N bars, has M"; the bars are said once ("On 30-minute bars:") | session-axis.test.ts item 4 (each NEEDS number equals the first value's bar in indicators.ts; SMA 200 cannot exist on 65 half-hour bars) |
| 5 | Axes and labels | yes | `axisTicks` (hours on 1D, each session's start on 5D and 1M, weeks/months/quarters/years daily); price axis 7 ticks, width from its longest label; newest-price tag on the right edge; the previous close's words at the left end of its line | session-axis.test.ts item 5 |
| 6 | Volume | yes | volume pane scaled to its 98th-percentile bar (a taller one is cut at the top and marked), up/down colours, its 20-bar average as a line | (drawing; no figure) |
| 7 | Clutter | yes | the chart now comes before the passed-range block on every market page (market-layout.ts MARKET_ORDER); lines and panes in one row (SMA 20/50/200, Bollinger, VWAP, 52-week, RSI, MACD) with "More" for the rest; regime chips under it; catalysts stay in their fold (closed by default) with markers on the chart | market-layout.test.ts, nextlevel-range.test.ts |
| 8 | Crosshair and tooltip | yes | src/components/chart-crosshair.tsx: vertical line through price, volume and panes, horizontal line with the price on the right axis, the bar's time on the time axis, the read-out in the upper corner away from the pointer; pointer events (mouse, pen, touch: tap, drag sideways; the page still scrolls); the keyboard crosshair uses the same lines | session-axis.test.ts item 8 (`nearestIndex`, `tipSide`) |
| 9 | Look | yes | crisp candles (wick on a whole pixel, odd body width 3 to 15 px by slot); every up candle hollow, every down candle filled; candles only where a bar has 4 px, else the close line; loading skeleton in the reserved height; the empty and failed states unchanged (they already say why) | tabs20 / ux2 reserved-height tests still pass |
| 10 | Correctness | yes | every drawn bar is the source's bars added up (as-of = its newest read bar, `lastT`); the summary, last price, previous close, volume-by-price and the 52-week lines read the source's own bars; the summary's period on a stock's 5D/1M names sessions | session-axis.test.ts item 10 (failing first: "over 6 days" on five sessions) |

## The bar-size rule

| Span | Stocks and funds | Around the clock (coins, currencies, futures) | Read from the source |
|---|---|---|---|
| 1D | 5-minute (78 regular, up to 192 with pre/after) | 15-minute (96) | 1-minute |
| 5D | 30-minute (65) | 1-hour (120) | 5-minute |
| 1M | 1-hour (about 147) | 4-hour (about 180) | 30-minute (coins hourly) |
| 3M-1Y | daily (candles) | daily | daily |
| 2Y-Max | daily, as a close line | daily, as a close line | daily |

An added-up bar never spans two trading days or two session parts (pre-market, regular, after hours), is anchored at the
day's first regular bar (an hour bar is 9:30-10:30, as the exchange's own), takes the first open, the highest high, the
lowest low, the last close and the summed volume, and is dated no earlier than its first read bar. No empty bucket is
drawn. Daily spans keep daily bars: the register's indicator tests (2026-12-06-indicator-direction-baselines) were run on
daily bars, so weekly bars would change what the chips' test words mean.

## Figures: what did not change

- Summary line ("Up 3.1% over ..."), the newest price, "% vs previous close", the high and low of the window: read from
  the source's bars before they are added up (the newest added-up close is the newest read close; the window's highest
  high and lowest low are the same by construction, tested).
- The one wording fix: on a stock's 5D and 1M the summary's period is the sessions drawn ("over 5 sessions"), where it
  read the calendar time from the first bar to the last ("over 6 days" on Wednesday to Tuesday). The move and the
  extremes are unchanged (tested: only the period's words differ).
- New per-bar figures in the read-out are those of the drawn bar (a 30-minute bar's O/H/L/C, its change against the
  bar before, its volume against its 20-bar average). The indicators on intraday spans now run on the drawn bars, by
  design (item 4).
- 52-week lines: unchanged basis (the loaded daily bars' highs and lows over 252 sessions, splits undone, the same as
  before; formulas2 lists the three 52-week readings as an owner item, unchanged here).

## Library decision

Kept Recharts 2.15 (already in use; MIT). The session axis is a numeric bar-place axis with explicit ticks, so Recharts
needed no new feature; the crosshair is a small overlay of our own fed by the plot's scales. TradingView's
lightweight-charts (Apache-2.0, about 45 kB gzip) has a session axis and crosshair built in and is the better engine for
candles, but moving the catalyst flags, verdict band, tested-range fan, coin panes and keyboard reading onto it would be
a rewrite of a 1,000-line component and its source-grepping tests for no gain the owner can see today. No dependency
added; package.json and the lock file are unchanged, so npm audit is as on main.

## Size and paint, from the code (no page rendered on this Mac)

- Bundle: the chart lives in the client `routes-*.js` chunk. Main 3a1b0ad8 CI build: 8,494.73 kB (gzip 2,430.93 kB).
  This branch (CI run 51197228128, green): 8,509.02 kB (gzip 2,436.38 kB): +14.3 kB raw, +5.5 kB gzip, for the
  session-axis module, the crosshair and the new drawing code. No new dependency.
- Paint proxy, Recharts rendered to markup on fixture bars (price plot with two averages and candles, plus the volume
  pane), 20 renders averaged, this Mac:
  | Bars | SVG nodes | Render, 360 px | Render, 1,200 px |
  |---|---|---|---|
  | 390 (5D before: 5-minute) | 2,010 | 7.6 ms | 6.5 ms |
  | 65 (5D after: 30-minute) | 385 | 2.0 ms | about 2 ms |
  | 960 (1D before, stock with pre/after: 1-minute, drawn as a line) | 4,860 | 12.7 ms | 12.5 ms |
  | 192 (1D after: 5-minute, candles) | 1,020 | 3.4 ms | 3.3 ms |
- Pointer moves: before, Recharts' tooltip state redrew the whole chart (every candle and volume bar) on each move;
  after, only the crosshair overlay (about six elements) redraws.

## What the live check should show (CAL or any US stock, 5D, after a deploy)

- 5D: five sessions side by side, no flat line across a night or the weekend; a thin dotted line between days; the time
  axis reads "Wed 17", "Thu 18" ... at each day's first bar; "On 30-minute bars:" before the chips; about 65 candles,
  hollow green up, filled red down; SMA 20 and SMA 50 drawn, SMA 200's chip disabled with "needs 200 bars, has 65".
- A coloured tag with the newest price on the right axis; "previous session close 8.976" (or similar) at the left end of
  its dashed line, not over the newest bars.
- Volume under it with a thin average line; no bar flattened to the floor by one closing-auction bar.
- Pointer over the plot: dashed crosshair, price label on the right axis, time label on the bottom axis, read-out in the
  upper corner away from the pointer. On a phone: tap shows it, dragging sideways moves it, dragging up and down scrolls.
- The chart sits above "How far it may move" on every market page.
- 1D: 5-minute candles (15-minute on a coin); 1M: hour bars (4-hour on a coin); 3M-1Y daily candles; 2Y and up a line.

## Not verified

- No page was rendered in a browser (not allowed from this Mac): the pointer, touch, tag placement and resize are
  checked by type, by the pure tests and by markup rendering of fixture bars only.
- The 4 px candle threshold uses the plot width less 60 px for the axis; the exact switch point on a phone is unmeasured.

## Skipped as low value

- Weekly bars for 5Y and Max: they would change what the daily-tested indicator chips mean; the long spans draw a line.
- A switch to lightweight-charts: see the library decision.

## Changelog lines (integrator: changelog.ts is yours)

- feature: Every market page's price chart now draws trading sessions side by side, so nights and weekends no longer take most of a 5D chart and no line is drawn across closed time.
- feature: Intraday charts choose a readable bar for each span (5D shows 30-minute candles instead of 400 five-minute ones) and say the bar size once above the chips.
- fix: An indicator that needs more bars than the chart has (SMA 200 on a 5D chart) is no longer drawn as a stub; its chip says how many bars it needs.
- fix: A stock's 5D and 1M summary now names the sessions shown ("over 5 sessions") instead of the calendar days from the first bar to the last.
- feature: The price chart has a crosshair with the price and time on the axes, a tag with the newest price, and a read-out that never covers the bar it describes; it works by touch on a phone.
- feature: The chart now sits right under the price and its facts, above the range block, with its lines and panes in one row and a volume pane that shows its average.

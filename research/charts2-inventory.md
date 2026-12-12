# Chart inventory (charts2, 2026-12-12)

Every chart, sparkline, bar, gauge and meter in `src/components`, read from the code at origin/main 5a17bca. This is
the "before" count for the chart kit (stage C, `src/components/ui/charts/`, not started). Nothing in this document
changes a chart; the only chart changes so far are the catalysts filter (stages A and B). Paths are relative to
`src/components/`; `Lnn` is a line number. A "?" was not confirmed and is not counted.

## Totals

| Library | Charts |
|---|---|
| recharts | 21 (20 below + the price chart) |
| hand-drawn SVG | 22 |
| div-based bars, meters, heat cells | 27 |
| **All** | **70** |

Nine separate sparkline implementations exist (live-top, global-macro, patterns-extra, crypto-dev,
commodities-round2, politics-groups, attention-card, bet-value, props-week), plus `DaySpark`.

| Defect | Charts with it |
|---|---|
| a. axes missing or unreadable | 13 |
| b. values without units | 10 |
| c. labels clipped or likely to clip | 13 |
| d. no hover or title with the exact value | 22 |
| e. overflow at 375 px | 1 |
| f. colour that is not a theme token | 7 (incl. the price chart's 25 hex literals) |
| g. faint in the light theme | 13 |
| h. layout shift on load (no fixed height or skeleton) | 21 |
| i. blank when data is missing (no message) | 14 |
| j. misleading scale, not stated | 7 |
| k. up/down colours used for something else, or not used for up/down | 9 |
| l. no "as of" or source by the chart | 8 |
| m. no accessible name | 29 |

## What stands out

- **The shared chart helpers are unused.** `ui/chart-frame.tsx` exports `chartColors`, `chartAxis`, `chartGrid`,
  `chartTooltip` and `ChartFrame`; no component imports them (only `ui/README.md` mentions them). The global recharts
  CSS in `src/styles.css` is what keeps ticks and tooltips on the theme today.
- **No recharts chart has an accessible name.** Several put `aria-label` on a plain `<div>` with no role, which a
  screen reader ignores.
- **Light theme:** reference lines drawn in `--color-border` and range-bar tracks in `bg-surface-2` nearly vanish on
  white.
- **Colours outside the theme:** price-chart overlays and session bands (25 hex literals: SMA 200, EMA lines,
  Bollinger, Donchian, Ichimoku, pivots, Fibonacci, VWAP, compare and relative lines, pre/post-market shading),
  crypto-dev `SectorHeatmap` (rgba literals), bet-board depth stack (three hex), supply-shock-watch (`bg-amber-500`),
  growth-row (amber classes), hex fallbacks in props-week and options-unusual. The theme has six chart colours
  (primary, info, warn, up, down, muted); the price chart alone draws up to 17 overlay lines, so moving it onto
  tokens needs dash patterns or labels as the second channel. That is a kit decision, not a find-and-replace.
- **Misleading scales:** picks-models score-group bars run on a y-axis of 40 to 55 without saying so; coin-desk CVD
  and options-explorer IV rank use two y-axes; global-macro `TransitChart` fills an area from a min-max domain.

## Recharts

| # | Where | Component | Shows | Defects |
|---|---|---|---|---|
| 0 | price-chart.tsx | `PriceChart` | price, overlays, volume, indicator panes, catalysts | f (25 hex literals) · h (loading is a line of text, then a 288 px chart) · m (no accessible name on the plot) |
| 1 | fed-money.tsx:33 | `Chart` (used 3 times) | SOFR/EFFR vs target; reserves, RRP, TGA; deposits and loans | b (L40) · g (L107) · h · k (L135: reverse repo in the down colour as a category) · m |
| 2 | live-now.tsx:327 | `IntradayCharts` | SPY/QQQ 5-minute price and VWAP | b (L361) · c (L364: release labels cut to 14 characters and overlapping) · h (L346) · m |
| 3 | options-flow.tsx:519 | OI by strike | call and put open interest | b (L524) · c (caption inside the fixed-height box) · h · i · m |
| 4 | options-chain.tsx:225 | IV term structure | ATM IV by expiry | m · h ? |
| 5 | options-explorer.tsx:289 | OI by strike | calls and puts with the move band | b · c (L291: end bars cut in half) · h · m |
| 6 | options-explorer.tsx:303 | Skew smile | IV by strike | h · k (puts/calls in down/up) · m |
| 7 | options-explorer.tsx:314 | IV term structure | ATM IV by expiry | h · m |
| 8 | options-explorer.tsx:327 | IV rank history | 30-day IV and IV rank | b · h · j (two y-axes) · m |
| 9 | options-explorer.tsx:343 | Put/call history | OCC put/call, market vs name | g (L349) · h · m |
| 10 | options-unusual.tsx:695 | GEX by strike | dealer gamma | f (L701 hex fallback) · i · k (plus and minus share a colour) · m |
| 11 | sentiment-gauges.tsx:24 | `History` | each gauge's history | a (x-axis hidden) · g · h · m |
| 12 | coin-desk.tsx:127 | CVD | hourly delta bars and running CVD | g · h · j (two axes; bars not anchored to the zero line) · k · m |
| 13 | coin-desk.tsx:159 | Depth | cumulative bid and ask dollars | h · i · m |
| 14 | props-week.tsx:46 | `Spark` | target/carry share vs snap share | d · f (L54-55 hex fallbacks) · caption says "Blue" for a line drawn in the primary colour · e ? · m ? |
| 15 | macro-markets.tsx:107 | `TreasuryCurve` | 2s10s and 3m10y spreads | b · g · h · m |
| 16 | macro-markets.tsx:378 | `SeasonChart` (also commodities.tsx:239) | average change by calendar month | i (returns null) · k (current month repainted, sign lost) · l · m |
| 17 | picks-models.tsx:136 | Score-group bars | share that beat the average, by decile | j (L142: axis 40 to 55, unstated) · m |
| 18 | picks-models.tsx:158 | Combined calibration | said vs happened | m |
| 19 | picks-models.tsx:409 | Big-move calibration | said vs happened | m |
| 20 | congress-trades.tsx:478 | `StockChart` | closes with disclosure dots | d (dots have no tooltip) · h · m |

## Hand-drawn SVG

| # | Where | Component | Shows | Defects |
|---|---|---|---|---|
| 21 | day-spark.tsx:8 (and ui/kpi-row.tsx:45) | `DaySpark` | the day's 5-minute closes | c (stroke clipped at the edges: no padding in `sparkPath`) |
| 22 | live-top.tsx:56 | `Spark` | 30-second price trail since the page opened | c · d · l (start of the trail not labelled) · m (aria-hidden) |
| 23 | model-vs-market.tsx:57 | `ReliabilityPair` | said vs came true, Wilson bars | c (L72: "100%" tick at the edge) |
| 24 | model-vs-market.tsx:104 | `GapChart` | cumulative log-loss gap | c (L132) · g (0.05-opacity shading) |
| 25 | accuracy-charts.tsx:57 | `CalibrationCurve` | price said vs came true | c |
| 26 | accuracy-charts.tsx:106 | `RangeCoverageChart` | range said vs held | i · j ? |
| 27 | accuracy-charts.tsx:148 | `ScoreboardChart` | tests by day and verdict | i · 2.6-unit dots are small to tap |
| 28 | global-macro.tsx:26 | `Spark` | CLI level; ships a day | d |
| 29 | global-macro.tsx:204 | `TransitChart` | daily ships vs a year ago | h · j (area from a min-max domain) |
| 30 | swing-tab.tsx | `SetupChart` | 90 closes with entry, stop and target; catalysts (stage B) | a (no date or price axis) · c (10 px labels shrink to about 6 px on a phone) · d (the line itself) · l |
| 31 | polymarket-history.tsx:26 (and bet-board.tsx:167) | `ProbChart` | a week of Yes price and the outside view | a · d · g · h |
| 32 | politics-groups.tsx:13 | `PriceSpark` | market price line | none |
| 33 | patterns-extra.tsx:37 | `Spark` | three months of closes | c · d |
| 34 | nfl-team.tsx:140 | `Trend` | game margins and Elo | a/c (8 px text in a 640-wide drawing) · b · i · l |
| 35 | crypto-dev.tsx:45 | `Spark` | weekly commits | d · i · m |
| 36 | commodities-round2.tsx:173 | `Spark` | 12 months of world prices | d |
| 37 | challenge.tsx:22 | `ValueChart` | account vs yardstick | a (no y ticks) · d · i |
| 38 | buying-windows.tsx:138 | `MiniChart` | closes with the zone shaded | a · d · g · l |
| 39 | bet-value.tsx:51 | `Path` | the day's price path | none |
| 40 | bet-detail.tsx | `History` | a month of the leader's price; catalysts (stage B) | d (the line itself) · l ? |
| 41 | bet-board.tsx:55 | `DepthChart` | order-book depth | a · b · d · f (L91: three hex colours in the stack) · h |
| 42 | attention-card.tsx:21 | `Sparkline` | page views and headlines a day | a · b · d · h · i · j (missing days dropped, so time gaps collapse) |

## Div-based bars, meters and heat cells

| # | Where | Component | Shows | Defects |
|---|---|---|---|---|
| 43 | live-top.tsx:271 | Sector heat grid | 11 sector funds' day changes | l |
| 44 | options-flow.tsx:493 | Call/put premium split | premium share | d · i · m |
| 45 | options-unusual.tsx:108 | `WhyRow` bars | score points by part | e (fixed widths total about 336 px) |
| 46 | global-macro.tsx:241 | `ChokeCompare` | traffic vs a year ago | h · i |
| 47 | global-macro.tsx:309 | Tanker share bar | tanker share of ships | h |
| 48 | crypto-dev.tsx:174 | `SectorRanking` | commits by sector | d · l |
| 49 | crypto-dev.tsx:195 | `DevRanking` | coin developer ranking | d · h · i · l (source, no as-of) |
| 50 | crypto-dev.tsx:533 | `SectorHeatmap` | 24-hour change by group | f (rgba literals) · h · i · k |
| 51 | commodities-round2.tsx:41 | Overview heat cells | column heat | k ? |
| 52 | commodities-round2.tsx:48 | 52-week place bar | place in the range | g · m |
| 53 | commodities.tsx:46 | `RangeBar` | 52-week range marker | g · m |
| 54 | market-extra.tsx:45 | `Place` | 52-week range marker | c (marker overflows at 100%) · g |
| 55 | ticker-header.tsx:127 | `RangeBar` | day and 52-week range | g |
| 56 | challenge.tsx:194 | Progress bar | doublings toward the goal | d |
| 57 | buying-windows.tsx:110 | `ZoneBar` | price in the buy zone | a/b (compact version) · c · g |
| 58 | buying-windows.tsx:329 | `WeekStrip` | open windows a week | d · m |
| 59 | action-board.tsx:15 | `RoomBar` | distance from the rule line | a · j (clipped past ±15%, unstated) · m |
| 60 | supply-shock-watch.tsx:39 | `Heat` | shock-headline intensity | f (`bg-amber-500`) · j (two scales on one bar) · k (`bg-down` means "busy") · m |
| 61 | desk.tsx `CallBoard` | Crowd-chance bars | outcome chances | d · k (a chance drawn in the up colour) |
| 62 | desk.tsx `OddsBar` | Outcome chances | outcome chances | d · k |
| 63 | catalysts.tsx:272 | `Timeline` | catalyst marks over 30 days | m (aria-hidden wrapper hides the marks' titles) |
| 64 | growth-row.tsx:44 | `RevenueBars` | eight quarters of revenue | a · f (amber classes) |
| 65 | growth-row.tsx:95 | Cash-flow bars | operating cash flow | a |
| 66 | growth-row.tsx:137 | `RunwayBar` | quarters of cash | none |
| 67 | options-activity.tsx:29 | `LeanBar` | call share | none |
| 68 | cheap-context.tsx:254 | `RunBar` | a −30% to +30% run | a · d · m |
| 69 | holdings.tsx:433 | Weight bars | portfolio weights | g ? |

## Fixed so far (stages A and B)

- price-chart.tsx: the news triangle used `var(--color-accent)`, which the theme does not define; it is now a layer of
  the catalysts filter drawn in theme tokens.
- New chart parts (flags, card, table, overlay) use theme tokens only, have accessible names, keep a fixed place (no
  layout shift), and say why when they have nothing to show.

Nothing else in the tables above is fixed yet. The kit (stage C) is where the counts should fall; the "after" column
belongs in that stage's report.

# charts2: the price chart on TradingView's lightweight-charts

Owner 2026-12-22, a photo of CAL's chart: "These charts not good and they are on each ticker. Please make the charts
really good". charts1 fixed what the chart drew (sessions side by side, a bar size per span, indicators on the drawn
bars). charts2 moves the drawing to a canvas engine built for financial charts, keeping every charts1 rule, and adds
pan and zoom, indicator panes, a phone layout and the same engine for the site's other price-over-time charts.

Two patches: charts2-a (the engine swap, every charts1 feature on the new engine) and charts2-b (pan and zoom, the
phone, the other price charts, two fixes found by rendering fixture bars).

## The eight brief items

| # | Item | Done | Where | Test |
|---|---|---|---|---|
| 1 | Price chart and crosshair on lightweight-charts: candles, line or area, volume histogram on its own scale, SMA/EMA/Bollinger/VWAP as line series, previous close and range lines as price lines, catalyst marks as series markers, session axis, newest-price label, crosshair with axis labels, pan and zoom (wheel, pinch, drag) with a reset button, kinetic scroll on touch | yes (a: engine; b: pan, zoom, reset, kinetic) | src/lib/price-plot.ts (what is drawn, pure), src/lib/lwc-adapter.ts (times, slots, series points, axis words, pure), src/lib/lwc-apply.ts (the engine: the only importer of the library), src/components/lwc-plot.tsx (the lazily loaded plot), src/components/price-chart.tsx | lwc-adapter.test.ts, price-plot.test.ts, lwc-smoke.test.ts (the engine on a stand-in page), session-axis-render.test.ts (now draws with the engine) |
| 2 | charts1's rules kept (BAR_RULE, aggregateBars, NEEDS, chips, chartSummary, no figure changes); RSI, MACD, ATR, ADX, OBV, Stoch RSI, Bollinger %B as panes, each with its own scale | yes | session-axis.ts untouched; panes in price-plot.ts (RSI 0-100 with 70/30, MACD histogram by sign, Bollinger bandwidth on its own left scale, coin panes) | price-plot.test.ts (figures slot for slot, aggregated OHLC unchanged, panes, scales), session-axis.test.ts unchanged and passing |
| 3 | Licence, attribution, audit, lazy load, chunk sizes | yes | NOTICE (repo root); the chart keeps the library's TradingView link (layout.attributionLogo on); the method fold under every price chart names the library and its licence and links to tradingview.com; lightweight-charts 5.4.0 pinned in package.json and package-lock.json | dep-audit: 0 failing, 4 excused (the better-auth ones, as on main); price-plot.test.ts checks only lwc-apply.ts imports the library and only lwc-plot.tsx imports lwc-apply, loaded with React.lazy |
| 4 | Themes from the site's tokens, both themes, contrast, crisp on retina | yes | src/lib/chart-palette.ts reads the tokens from the page (written out as var(--color-…) so Tailwind keeps them) and follows prefers-color-scheme; the engine draws at the screen's pixel ratio | price-plot.test.ts item 4: every drawn colour is a token; marks and lines 3:1 and axis words 4.5:1 on the card, dark and light; no colour literal in the drawing modules |
| 5 | Accessibility: a spoken summary, a table | yes | the plot's aria-label ("CAL price chart, 5 sessions on 30-minute bars: Up 3.1% …" plus the keys); keyboard crosshair (arrows, Home, End, Escape) with a live region, as charts1; "The bars as a table" fold under the chart (newest first, up to 500 rows, built only when opened); catalyst flags stay buttons over the canvas | lwc-adapter.test.ts item 5; ux1 stage B (keys, live region) and the accessibility scan pass |
| 6 | Phone: full width, taller plot, touch crosshair, controls fit 360 px | yes (b) | plot and its loading holder 6rem taller under 640 px (the price pane takes it); a tap starts reading (crosshair shows, a sideways drag moves it, the next tap ends it), otherwise a sideways drag pans with kinetic scroll and a pinch zooms; an up-and-down drag always scrolls the page; the wheel scrolls the page unless pinched, ctrl/cmd held or swiped sideways | lwc-smoke.test.ts (pan options, reading turns the drag off); tabs20 / ux2 holder tests updated |
| 7 | Other price-over-time charts on the same engine | yes (b) | src/components/price-line-chart.tsx: the live page's SPY and QQQ today (VWAP dashed, previous close, release marks with words, the rest of the session as room ahead) and the market explorer's stored close history (ranges, log scale) now use pricePlot and the lazy plot; coin, futures and compare already go through the price chart | price-plot.test.ts item 7 (the live chart's spec, the stored history's spec, neither file imports Recharts) |
| 8 | Tests | yes | pure adapters with fixture tests; source-grepping tests follow the drawing to its new files without losing a check; an engine smoke test on a stand-in page (src/lib/fake-dom.ts: elements, events and a recording canvas; no jsdom dependency added) | scripts/charts2-suite.test.mjs runs the three new files |

Source-grepping tests changed, each keeping what it protected:
- tabs20 item 4: the plot is still its own keyed box apart from the holder; its height is the holder's (now through
  `--plot-h` and plotHeight; price-plot.test.ts checks the px: 21.5rem with volume, 18rem without; 6rem more on a phone).
- ux1 stage B: the verdict band is still passed with at most 40 change marks (now in price-plot.ts); keys, live region,
  touch-pan-y and the honest note unchanged.
- ux2 stage A: the price is still an area in the price token over a gradient of it (now the engine's area series; each
  chart is its own canvas, so no gradient id is shared); SMA 20 still amber; the grid still reads the grid token.
- ux2 stage C: the holder pair now carries the phone height.
- session-axis-render: charts1 drew with Recharts and read its SVG path; it now draws the line with lightweight-charts
  and reads the canvas calls; the same two claims (a hole breaks the line; no step across a weekend wider than a slot)
  and the same positive controls (joined, the hole is bridged; on clock time, the weekend step takes most of the width).

## Licence and attribution

lightweight-charts is Apache-2.0 with a NOTICE file ("TradingView Lightweight Charts™, Copyright (c) 2025 TradingView,
Inc."). Its README asks for that notice and a link to tradingview.com on the page. Met by: NOTICE at the repo root
reproducing it (and fancy-canvas's MIT licence); the library's own attribution logo-link left on in every chart (it sits
in the plot's lower left corner); the "How these lines are drawn" fold naming the library, its licence and linking to
tradingview.com; the notice repeated in the header of src/lib/lwc-apply.ts.

## Size, from CI's build logs (client chunks)

| | main 445c5db4 (CI 51205871346) | charts2-a (CI 51208192484) | charts2-b (CI 51210971051) |
|---|---|---|---|
| routes chunk | 8,522.21 kB (gzip 2,439.22) | 8,521.31 kB (gzip 2,440.37) | 8,522.56 kB (gzip 2,440.71) |
| lwc-plot chunk (lazy: the library and the engine, loaded only where a chart draws) | – | 193.27 kB (gzip 62.76) | 195.33 kB (gzip 63.50) |
| all client JS | 10,913.34 kB (gzip 3,159.18) | 11,105.71 kB (gzip 3,223.04) | 11,109.02 kB (gzip 3,224.16) |

A page with a price chart downloads about 63 kB gzip more, once, when the chart first draws; a page without one
downloads nothing more. The routes chunk is flat: the old Recharts drawing left it as the new plot data code came in. Recharts stays for the
site's other charts (bars, gauges, spreads), so it is not removed from the bundle.

## Rendered locally on fixture bars

A fixture page (five New York sessions of 30-minute bars) bundled with the engine and drawn in headless Chromium at
1,200 px and 360 px, 2x and 3x pixel ratio, with the site's dark tokens. It showed and led to two fixes in charts2-b:
- the volume and RSI axes wrote the price format ("200,000.00", "100.00"): a global price formatter overrode each pane's
  own; removed (now "200.0K", "80");
- the lower panes kept the heights worked out for the box before a pane was added: the engine now watches the box's
  height and gives the price pane the difference (264 px price, 56 volume, 112 each lower pane at 568 px).
Pointer, touch, reset button and the React page around the canvas were not rendered (no page of the site loaded).

## What the live check should show (CAL or any US stock, 5D, after a deploy)

- The chart arrives a moment after the page in the same reserved box (no jump); candles hollow green up, filled red
  down; the time axis "Tue 15 … 12 PM … Wed 16"; a dotted line between days; the small TradingView logo in the plot's
  lower left; volume under the price with its average and a white tick on any cut bar; a coloured newest-price tag.
- Pointer: dashed crosshair across price, volume and panes with the price and time on the axes; the read-out in the
  upper corner away from the pointer.
- Mouse drag pans, ctrl/cmd-wheel or a trackpad pinch zooms, an ordinary wheel scrolls the page; "Show the whole
  window" appears once panned or zoomed. On a 2Y chart, zooming in turns the line into candles.
- Phone: the plot is taller; a sideways swipe pans, a pinch zooms, a tap shows the crosshair and a sideways drag then
  moves it; up and down scrolls the page.
- RSI, MACD, ATR, ADX, OBV, Stoch RSI and Bollinger chips add panes under the volume, each with its own scale.
- "The bars as a table" under the chart lists each drawn bar; the method fold names the library and links to tradingview.com.
- Live page: SPY and QQQ today with dashed VWAP, the previous close and release marks with their names. Market explorer:
  a ticker's stored history on the same engine.

## Not verified

- No page of the site was loaded in a browser (not allowed from this Mac): the React page around the canvas (flags over
  the canvas, the read-out, the reset button, the table fold) is checked by type, by tests and by reading only.
- Touch gestures were not exercised on a real phone; the reading-mode tap and the wheel filter are by design and code.
- Whether the built chunk keeps the library's /*! @license header (Vite's minifier) was not checked; NOTICE and the
  on-chart link meet the licence without it.
- Light theme was not rendered; its token contrast is tested.

## Skipped as low value

- A drawing toolbar (trend lines, rulers): no owner ask; it would be state to store per user.
- Moving the bar, gauge and spread charts off Recharts: they are not price over time; the brief's item 7 is price charts.
- Weekly bars on long spans (charts1's reasoning stands: the indicator chips' tests are on daily bars).

## Changelog lines (integrator: changelog.ts is yours)

- feature: Every market page's price chart is now drawn by TradingView's charting engine on one canvas: sharper candles, a crosshair across price, volume and panes, and the same session axis, bar sizes and figures as before.
- feature: You can drag the price chart to look back, zoom with a pinch or ctrl-scroll, and return with "Show the whole window"; on a long span, zooming in turns the line into candles.
- feature: RSI, MACD, ATR, ADX, OBV, Stoch RSI and Bollinger %B open as panes under the price, each with its own scale.
- feature: On a phone the price chart is taller, a swipe moves through time, and a tap shows the crosshair, which you can then slide along the bars.
- feature: Every price chart has a table of the bars it draws, for screen readers and for checking a figure.
- feature: The live page's SPY and QQQ charts and the market explorer's history now use the same chart engine and look as every market page.
- fix: The volume and indicator scales show their own units (200K, RSI 80) rather than price decimals.

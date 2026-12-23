# charts3: the price chart made to look professional

Owner 2026-12-22, a photo of CCL's 1D chart (candles, 5-minute bars, SMA 20/50, dark, desktop): "These charts have to
look better upgrade them". charts1 fixed what the chart drew and charts2 moved it to TradingView's lightweight-charts;
charts3 fixes what the photo still shows, on the same engine, for every price chart.

One patch (charts3-a). No figure changes: every drawn bar is still the read's bars added up, every indicator is
chart-rows.ts's maths; nothing registered (display only).

## The photo's problems

| # | In the photo | Now | Where | Test |
|---|---|---|---|---|
| 1 | Pre-market and after hours took ~40% of the 1D width as sparse dashes with holes | A stock's 1D opens on the regular session (9:30-16:00 ET, 78 five-minute bars). An "Extended hours" chip (kept in the browser) adds pre-market and after hours, added up into 30-minute bars (11 + 8 slots, not 66 + 48 five-minute slivers), drawn faint (42% alpha), no bar made up | price-view.ts regularOnly, EXT_MS; session-axis.ts aggregateBars(extMs), sessionAxis(extMs); price-plot.ts "ext" series; price-chart.tsx toggle | price-view.test.ts item 1 (78 bars; 11 + 8 extended bars; volume and highs unchanged; no holes on the axis) |
| 2 | Shading drawn as vertical stripes, a label on each | One low-contrast stretch per pre-market or after-hours run of a day, its name once at its foot | price-view.ts sessionRuns; price-plot.ts vbands; lwc-apply.ts label | price-view.test.ts item 2 (one run each, with holes; never across a day) |
| 3 | SMAs start mid pre-market and break | The averages run on the regular session with the sessions before it as warm-up (5D's 5-minute read before a 1D, 1M's 30-minute read before a 5D, added up the same way), so SMA 20 is drawn from the first bar; with extended hours shown they stay the regular session's and are blank outside it; no line across a gap | price-view.ts warmBars, intradayRows; price-chart.tsx useWarmRead | price-view.test.ts item 3 (SMA 20 on bar 1 equals sma() over warm-up + shown closes; extended bars blank; no read = charts2's rows exactly; VWAP unchanged) |
| 4 | Volume pane squashed by the 4 PM auction | Top at the 95th-percentile bar + 25% (never under its average line); taller bars cut and marked; the pane keeps at least a fifth of the plot (it was 56 px of the plot); the pane separator in the border token | price-view.ts volumeCap; price-plot.ts VOLUME_SHARE; lwc-apply.ts sizePanes | price-view.test.ts item 4 (the auction is cut; the median bar uses over a fifth of the pane; v / average = the read-out's relative volume) |
| 5 | Axis words tiny, ticks crowded, a label under the last-price tag | Axis and plot words 12 px (were 10, labels 9); the engine spaces ticks for that size (fewer); the price scale at least 64 px; the axis keeps the newest price's decimals (the tag read "31.5" for 31.46); the newest-price line dotted in the up/down colour | lwc-apply.ts TEXT_PX; price-plot.ts priceFmt, last level | price-view.test.ts items 1-7 (dotted, down colour); renders |
| 6 | A short plot with whitespace; scattered controls | The plot 8rem taller from 1024 px up (loading holder the same; phone and tablet heights unchanged); one toolbar row: spans, then a Candles/Line pair, Log scale, Extended hours; the "needs 200 bars, has 143" words cut to "needs 200 bars" (the warm-up now gives 1D SMA 200 its bars); a legend along the plot's top left with the hovered (or newest) bar's O H L C and volume and each line's value in its colour; the floating read-out keeps the rest (change, relative volume, panes, verdict) under it | price-chart.tsx; lwc-apply.ts legendRows; chart-crosshair.tsx ReadOut top | lwc-smoke.test.ts charts3 item 6 (legend words, colours, follows the keyboard crosshair, drawn on the canvas); tabs20 / ux2 height tests |
| 7 | The opening spike and the first after-hours prints set the y-range | The price scale follows the regular session (the faint extended bars and the averages are left out of its range; the previous close and the newest price stay in view; top margin sized for the legend) | lwc-apply.ts noScale, scaleMargins | price-view.test.ts items 1-7 (noScale on ext and averages; newest price in extend) |
| 8 | Polish | The ticker as a faint watermark; candles from the site's tokens (up hollow, down filled, wicks in the body's colour, unchanged); grid in the chart-grid token; crosshair labels 12 px; the area gradient kept on Line | lwc-apply.ts DecorLayer watermark | lwc-smoke.test.ts (watermark drawn) |

The opening spike candle itself stays in the range: it is a regular-session bar (the brief's "regular-session range").

## Every other price chart

Coins, futures, currencies and compare go through the same price chart: 12 px words, the legend, watermark, the new
volume cap and the warm-up (a coin's 1D warms from its 5D read, 15-minute bars from 5-minute ones). The live page's
SPY/QQQ and the explorer (price-line-chart.tsx) get the engine changes (words, axis width, tag, volume share); their
callers pass no legend title, so no legend there (their files are page files, not edited).

## Rendered (fixture bars in headless Chromium; ~/.config/pulse-desk/patches/charts3-render/)

before-* is main 464d3434's pipeline on the same fixture; after-* this branch's. 1440 px and 360 px, 2x pixel ratio.
- 1D: before-1d-1440-dark (the photo's stripes, dashes, squashed volume) vs after-1d-1440-dark (regular session) and
  after-1d-ext-1440-dark (Extended hours on); phone before-1d-360-dark vs after-1d-360-dark, after-1d-ext-360-dark;
  light before-1d-1440-light vs after-1d-1440-light, after-1d-ext-1440-light; after-1d-hover-1440-dark (legend on a hovered bar).
- 5D: before-5d-1440-dark vs after-5d-1440-dark; before-5d-360-light vs after-5d-360-light.
- 1Y: before-1y-1440-dark vs after-1y-1440-dark.
- Coin: before-coin-1440-dark vs after-coin-1440-dark; before-coin-360-dark vs after-coin-360-dark.
The fixtures' warm-up reads are separate random walks, so on 5D the first stretch of SMA 20 sits away from the bars (a
fixture artefact: the real 1M read is the same stock's bars); the averages are left out of the range, so it clips.

## Size

From CI's build logs (client chunks), main run 51228439257 against this branch's run 51229587958 (green):

| | main | charts3 | change |
|---|---|---|---|
| routes chunk | 8,535.73 kB (gzip 2,443.63) | 8,539.96 kB (gzip 2,445.12) | +4.23 kB (gzip +1.49) |
| lwc-plot chunk (lazy) | 195.33 kB (gzip 63.50) | 197.86 kB (gzip 64.41) | +2.53 kB (gzip +0.91) |

About 2.4 kB gzip in all (the brief's ceiling: 15). No new dependency.

## Not verified

- No page of the site was loaded (not allowed from this Mac): the toolbar, the Extended hours chip, the read-out under
  the legend and the warm-up read were checked by type, tests and the canvas renders only; the renders draw the
  canvas, not the React page around it.
- The warm-up asks the server for the next span once per view and every ten minutes (the server keeps one read for
  every viewer for 2 or 10 minutes); its load on Yahoo was not measured.
- In the headless render the keyboard crosshair's horizontal line sat off the bar's close after a resize; the legend
  and the vertical line were right. Not reproduced in a real browser.

## Skipped as low value

- Warm-up for 1M (no longer read exists): its averages still start at their 20th bar.
- A legend on the live page's and explorer's line charts: their callers are page files (tabs32's); the read-out stays.
- Changing the attribution logo's place: the licence asks for it; it stays bottom left.

## Changelog lines (integrator: changelog.ts is yours)

- feature: A stock's 1D chart now shows the regular session by default; "Extended hours" adds pre-market and after hours as faint 30-minute bars, so the day's trading fills the chart instead of 40% sparse dashes.
- fix: Moving averages on 1D and 5D charts are drawn from the first bar, warmed up on the sessions before, and no longer start in the pre-market.
- fix: The volume pane is no longer flattened by the closing auction: its scale stops under it (the tall bar is marked) and the pane keeps a fifth of the chart.
- feature: Price charts have a legend with the hovered bar's open, high, low, close and volume and each line's value, larger axis words, and a taller plot on wide screens.
- fix: The price scale follows the regular session, so after-hours prints no longer stretch it, and the newest-price tag shows the price's decimals.

# tabs20 audit

Every tab, next round. The items are in order of value. Each section gives what was built, the evidence, and the test.

## Item 4 (top, coordinator note): what actually moved on the market pages

Source: the live check after tabs19 (run 50696760744, on 814ab6f6), "Layout shift trace on a phone" plus each load's
`shiftTrace`, `resized` and `shiftBy`.

The sticky "On this page" row was not the cause. Three elements moved:

1. **The chart's plot box, 0.29-0.64 on every market page, phone and wide.** On a phone, every market page has one
   shift of 0.29-0.64 with the same source: `div.relative.h-72` (the plot), "was 344 now 288". Its previous rect was
   always `[0, 114, 309, 344]` on a phone (114 px is the sticky header's bottom), and its current rect was off the
   screen. The rect is the same on a coin, a currency, a fund, an index, a stock and a future, so it does not depend
   on the page above the chart. On wide, the same shift reads "pushed off the screen from y 57 under the chart's span
   row" (57 px is the wide header's bottom).
   On a phone the chart was really below the fold the whole time: the Signal card held 100dvh above it. The browser
   counted it anyway because React had reused the loading holder's box (`h-[21.5rem]`, pulsing) as the plot (`h-72`):
   both are the second `div` under the chart's wrapper. **Fix:** the holder and the plot carry different keys
   (`key="holder"`, `key="plot"`), so the plot is a newly mounted box. A newly inserted box is never a layout-shift
   source.
2. **The Prices side list (`aside.order-2`), 0.28 at about 1.2 s on every phone market page.** The market section was
   54 px high ("Pick a market.") until the market opened at hydration, or when the board was first read on
   /?tab=markets. The Prices list sat under it at y 369, in view, and was pushed off the screen when the section grew
   to 3,000+ px. **Fix:** while no market is open and the board has not been read, the section holds
   `min-h-[100dvh] lg:min-h-0` (`MARKET_WAIT_HOLD`, market-layout.ts) and says "Opening the market…". On a computer the
   list sits beside the section, so nothing is held there.
3. **The Signal card on wide, 0.11-0.27.** The reading hold was phone-only (`sm:min-h-0`). On a 1440×900 screen the
   card grew from 74 px to 773-987 px with the chart in view under it (`section#signal` 74→773 on ^GSPC at 1,621 ms,
   74→987 on SPY and AAPL). **Fix:** `SIGNAL_READING_HOLD` is `min-h-[100dvh] sm:min-h-[40rem]`. 640 px keeps the chart
   under the fold until the card is read.

Before (run 50696760744):

| Page | Phone | Wide |
|---|---|---|
| coin | 0.654 | 0.394 |
| currency | 0.311 | 0.446 |
| fund | 0.554 | 0.318 |
| index | 0.666 | 0.599 |
| stock | 0.415 | 0.464 |
| future | 0.368 | 0.455 |
| /?tab=markets | 0.658 | 0.832 |

After: the live check runs on the live site (main), so it can only measure these fixes once the integrator merges and
deploys tabs20. The end-of-round dispatch is recorded in the hand-back.

Left on these pages after the fix (seen in the same run, not fixed this round):

- **Phone fund page, 0.147.** The price line grows from 32 to 82 px when the "market closed · last trade" stamp lands
  and wraps.
- **Wide /?tab=markets, 0.262.** The header grows 90 px at about 2 s.

Tests (src/lib/tabs20.test.ts, item 4):

- the holder and plot keys
- one holder for every state
- `MARKET_WAIT_HOLD` and the section's condition
- the new Signal hold

tabs14-b.test.ts now expects the new hold.

Not fixed (other builders' files, or lower value):

- **polymarket/all on a phone, 0.552.** The header line "Showing the stored prices from…" grows from 20 to 60 px at
  1,427 ms and pushes the view bar and the list 72 px. The cause is in bets.tsx, which bets9 owns this round. It is
  handed to the integrator.
- dividends/all (0.673, "Method and sources" 0→2,842 px at 1,446 ms) and spikes/all and spikes/today (0.58 and 0.56,
  heavy-volume section): next round.

## Item 1: plain BUY through ratingWords

rating-words.ts gains `boardOfKind`, `verdictWord` and `verdictNote`. All of the following now read the word from its
board's record (LEANS UP and "not a proven edge" until the record passes):

- Undervalued's badge, counts, column titles and Signal column
- the buy-flip notification and its alert name
- Screener scans, Every stock, Best buys and Opportunities
- Signals today and the tab buy line
- the chart's replayed verdict (hover, keyboard and history line)
- the Bollinger and catalyst CSV exports
- the nav badge
- the Every stock header count

A repo-wide guard in tabs20.test.ts fails on a new plain "BUY" literal outside the allowlist.

## Item 2: Undervalued short share

value/view.ts `shortOf` runs the filed count through pipeline4's `shortOverCount`. When it fails, `pctShares` is null
and `pctWhy` says why. The cell's title reads "No share of the count shown: …". The tests use the FBYD cases.

## Item 3: history export data quality

Register entry: `2026-12-21-tabs20-history-price-screen` (data rule, descriptive). It was appended before the screen
was written. Its "entered" field records that one prototype was run once beforehand, and that the constants were not
changed after it.

Bug found: eod rows appended after the pack's last day were divided by a later split a second time (BKNG
2026-01-02..04-06, ×25; KLAC to 06-12, ×10).

src/lib/learn/price-screen.ts (`SCREEN_VERSION` 1) does two things:

- It multiplies back a split applied twice.
- It leaves out placeholder closes, share-basis steps and steps onto no volume.

It runs in the export (`EXPORT_VERSION` 4, logged as `sc`) and in the Screener's Marketstack merge (`msScreened`).

Results on 5,039 US series (20-session excess vs SPY, 2025-07-25..2026-11-02), from
research/tabs20/price-screen-run.json:

- **Hits:** 389 doubled-split repairs, 91 placeholder runs, 390 share-basis steps and 35 steps onto no volume.
  311,008 sessions were left out.
- **All rows:** moves above +100% went from 8,834 to 6,456, and moves below −90% from 3,421 to 2,604. The largest move
  went from 15,520× to 1,899×.
- **Rows with $1M or more of daily volume:** moves above +100% went from 2,590 to 2,109, and moves below −90% from 863
  to 610. The largest move went from +1,552,022% to +7,597%.

The worst rows left (NCI, LGCL, CXAI, INHD, PAVS) are mostly real moves. Tests: price-screen.test.ts runs on real
windows (BKNG, KLAC, AKTS, TOVX, HUBC, ABVX) and on a synthetic BKNG msSeries.

## Item 5: lineage notes on main panels

These panels now carry `data-lineage` and a `title` from `lineageNote(...)`:

- **Undervalued's as-of line:** value-score
- **Short interest's report line:** short-share
- **Dividends' as-of line:** dividend-yield

lineage.ts itself was not edited, because commodities4 owns it.

## Item 6: "what's missing" pass: skipped

This is the lowest value this round. The round went to item 4, which the coordinator made the top item, and to the
data-quality bug in item 3.

## Side findings

- **The AAPL phone page shows "Marketstack real-time price $21,770.00 … 226 days ago".** The Marketstack live line
  shows a bogus, very stale price. It should be screened or dropped. That is for the next stocks round.

## Changelog lines (src/lib/changelog.ts, 2026-12-21)

- fix: Market pages keep their place while they load, on a phone and a computer: the chart, the Prices list and the
  Signal card no longer push what you are reading off the screen.
- fix: Every BUY word away from the rating badge reads LEANS UP, not a proven edge, until that board's record passes, so
  a plain BUY always has a passed record behind it.
- fix: Undervalued no longer shows an impossible short share when the filed share count is wrong; the cell says why it
  is left out.
- data: The stored price history behind the research export and the Screener no longer carries a split applied twice
  or placeholder closes: rows up over 100% in 20 sessions fell from 8,834 to 6,456.
- feature: Undervalued, Short interest and Dividends say where their figure comes from, how it is worked out and when
  it was read.

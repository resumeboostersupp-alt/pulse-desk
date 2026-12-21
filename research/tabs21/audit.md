# tabs21 audit

Every tab, next round (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"). Base:
origin/main e140e30d (tabs20 and accuracy2 merged). Data read only from the live check's stored artifacts (runs
50703166108 on 260bdcc4, before tabs20; 50706358972 and 50706500491 on 3b3698d7, after tabs20) and the repository.
Nothing was asked of any outside host from this Mac and the site was not opened in a browser. learn6's and
pipeline5's files were not edited (checked with `git diff --stat` against both before each commit).

## Value ranking (done in this order)

1. Items 1 and 2: pages that move while they load (the brief's top items; every visitor of the market pages, Stocks'
   sub-tabs, Dividends, Deals, Heavy-volume days and Under $10).
2. Item 4: what a buyer or bettor wants next on the owner's tabs (two changes that alter a decision).
3. Item 3: the slowest pages, by cause (diagnosis; no change was cheap and safe enough this round).
4. Item 5: lineage notes on more main panels.
5. Item 6: read-clock.ts tidy.

## Item 1: the market-page fix of tabs20, proved and finished

tabs20's fix holds. Shift (CLS sum) per market page, before (run 50703166108, 260bdcc4) and after tabs20 (run
50706500491, 3b3698d7):

| Page | Phone before | Phone after | Wide before | Wide after |
|---|---|---|---|---|
| coin | 0.369 | 0.029 | 0.344 | 0.007 |
| currency | 0.293 | 0.019 | 0.381 | 0.009 |
| fund | 0.492 | 0.052 | 0.508 | 0.130 |
| index | 0.363 | 0.040 | 0.590 | 0.152 |
| stock | 0.406 | 0.060 | 0.711 | 0.051 |
| future | 0.359 | 0.010 | 0.359 | 0.014 |
| /?tab=markets | 0.689 | 0.119 | 0.530 | 0.160 |

The other after-tabs20 run (50706358972) read phone fund 0.199, index 0.174, stock 0.160 and wide /?tab=markets 0.147,
index 0.149, fund 0.136: the same elements, so the run-to-run spread is about 0.1 on these pages.

What was still above 0.1, by element (from each load's `shiftTrace`, `shiftAbove` and `resized`):

- **The price wrapping onto a second line under the name block (wide; fund, index, /?tab=markets).** The header was a
  wrapping flex row whose name block was sized by its content. The verdict line's placeholder is 96 px wide; when the
  verdict landed ("NOT A BUY · Watch · watch: MACD crossed today · why") the name block widened and the price block
  (`div.w-full.sm:w-auto`) dropped under it, so the Signal card, "Marketstack facts" and everything below moved
  ("came onto the screen at y 296 under div.flex.flex-wrap.items-center", 0.10-0.12 of each load). This is also the
  wide /?tab=markets "header grows 90 px". **Fix:** from the small width up the header does not wrap
  (`sm:flex-nowrap`); the name block takes the room left (`sm:flex-1`), the price keeps its own (`sm:shrink-0`).
- **The price line wrapping its "market closed · last trade" stamp (phone fund, 32 to 82 px).** The stamp sat inside
  the 2xl price line and wrapped when the price landed (`p.font-mono.text-2xl` 32→82). **Fix:** the price and its change
  are one line that never wraps; the stamp is a new `QuoteAge` (live-quote.tsx, the same words) on its own one-line row,
  "–" until the price is read.
- **The name row wrapping when the name arrives (phone index, +48 px).** "^GSPC" became "^GSPC S&P 500 index" with the
  board and the row wrapped the "I hold this" button. **Fix:** the name row is one line at every width; a long name is
  cut, whole in the heading's title. Both buttons keep their size.

Left: the "Also $337.39: Marketstack, 15-minute bar" line appearing on a stock's phone page (0.035). It is
marketstack-live.tsx, pipeline5's area this round; not edited.

## Item 2: other pages still jumping

| Load | Before (3b3698d7) | Element that moved, and why | Fix |
|---|---|---|---|
| dividends/all@phone | 0.673 | "Method and sources" (2,842 px) sat under a one-line "Loading…" at y 418, pushed off when the lists landed above it | the loading line holds a screen (`min-h-[100dvh]`) |
| dividends/all@wide | 0.597 | same (0.53 of it) | same |
| dividends/method@phone | 0.642 | same, plus the as-of line and filters landing above | same |
| spikes/all@phone, spikes/today@phone | 0.58, 0.553 | the answer line (303 px on a phone) landed above the list, and the list grew 247→5,436 px in one frame; the list, the research fold and Related moved | the answer line's room is held (`SPIKES_ANSWER_HOLD`, 18rem phone, 12.5rem wider) and the list holds a screen while read |
| equity/catalysts, sentiment, directory @wide | 0.68, 0.76, 0.42 | the server and the first paint drew the default sub-tab (the 79,722 px price table) and the address's sub-tab was swapped in at hydration ("came onto the screen at y 405 under div Stocks 1935 names") | the address's `?v=` is read by the route and drawn from the first paint (`firstView`, src/lib/first-view.ts); this applies to every tab's sub-tab address |
| cheap/price (Under $10) | 0.449, 0.504 | "The business behind today's price flags" (8,764 px) mounted above the price lists about 2.5 s in | the notes are drawn after the price lists (`CheapPriceNotes`) |
| deals/all | 0.415, 0.470 | "How this tab works" under a one-line "Loading…" at y 495 | the loading line holds a screen |

Not fixed this round (each above 0.1 in that run), with the cause where it was read:

- sources/research@phone 0.543: the report card section (learn6's report-card files this round).
- options/chains@wide 0.466: the unusual-calls table (12,490 px) replaced at 4.8 s.
- polymarket/markets@phone 0.53: bets.tsx header line (named in tabs20's audit; the bets builders' file).
- The remaining loads between 0.1 and 0.4 (about 100 of 522) were not traced one by one.

All of item 1 and 2's fixes are measured only by the live check on the deployed site; their numbers after the merge
are the integrator's to read (the end-of-round dispatch is below).

## Item 3: the slowest pages in that run, by cause

From run 50706500491's `waits` (server functions named by their production ids):

1. **Market pages (index 9.1 s wide, stock 8.3-8.5 s).** About 125 server calls per page. The settle is the last of
   a long chain, not one slow call: the index page's last change was the chart's caption at 8.6 s, the stock page's the
   Breakout checklist's heading being redrawn at 7.9 s. The slowest single calls were loadCongressActivity (1.6-3.0 s),
   loadChartCatalystsFn (1.3-1.9 s) and loadSentiment3 (1.6 s). Side finding: BreakoutChecklist re-asks its server
   function when the market's name changes from the symbol to the full name (its effect depends on `name`), so a
   stock page reads the checklist twice.
2. **Options (8.2 s phone, 7.6 s wide).** The last change was the Deribit BTC options card at 7.3 s, behind the page's
   own queue of shared reads (loadEvents, loadContext, loadPlays, loadWeather, loadProps, scanSetups) that started only
   at 6.6 s, one after another.
3. **Live (7.8 s).** The check waited for a coin's price (– to 45,871) that comes from the poll because the check's
   browser never opens the outside streams. A measuring artefact, not a delay a visitor sees.

No change was made for item 3: each cause is a chain of reads on pages other builders own or a measuring artefact.

## Item 4: what's missing, with the owner's eyes

Asked of each most-used tab: what would a person deciding to buy or bet want next? Built (no new source, each tested):

1. **Bets: what a lock-in set is worth for the time the money is tied up.** The Opportunities board's first row read
   "locks in $452 on $87,638 after fees" for a 2028 question: 0.5% over about two years, about a quarter of a percent
   a year, less than Treasury bills. The regular check already kept the days to the last close and its bill estimate
   (mispriced.ts `days`, `cash`; cross pairs `years`, `live.cash`); keptLocks dropped them. Now `lockWorth`
   (bet-value.ts) writes "locks in $452 on $87,638 after fees: 0.52% paid in about 24 months, about 0.25% a year;
   Treasury bills would earn about $… on the same money, more than this", on the board and on each event card.
   Rows kept before this change say "when it pays is not known".
2. **Today, Screener › Best buys, Undervalued: the move since the call.** Each list showed a reading made on a close,
   never the move since. `SinceCall` (since-call.tsx, since-call.ts) adds one fixed line: "Dec 18 close 12.10 · now
   12.40, +2.5%" once the shared stream has a print after that close (stocks after 21:00 UTC of the close's day,
   futures 22:00, coins the end of the UTC day); a move past ±90% is treated as a bad print and not shown. On
   Undervalued it is a compact line under the price. The stream is asked only for rows on screen; the Today holder
   keeps the new row height.
3. (Third candidate, not built) The next earnings date on Best buys rows: the batched source is per-page today (Under
   $10's context view), so it needs a new server read.

NFL was looked at but nfl-desk.tsx is learn6's file this round.

## Item 5: lineage notes

`PanelHeader` (ui/panel.tsx) gains `lineage` and `readAt`: the heading carries `data-lineage` and the note as its
title. Applied to Bets' Today's opportunities and stored-list boards (bet-price, with the list's time), Live's What
matters right now and Every market (live-price), Upcoming catalysts (earnings-date), after-hours movers (live-price),
Best buys, Signals today, Heavy-volume days and Under $10 (stock-close), and Deals (sec-filing). lineage.ts itself was
not edited.

## Item 6

read-clock.ts no longer carries `WPSR_FRED` (unused since commodities4 retired the FRED petroleum feed; it named
WCESTUS1).

## Tests

src/lib/tabs21.test.ts (run from scripts/tabs21-suite.test.mjs): the header classes and QuoteAge; the loading holds;
Under $10's order; `firstView` on real tab definitions and its wiring; `lockWorth` on the board's real lock and on a
short one, and the board's text; `sinceCall` and `closeEndMs` with fixed times; the three list wirings; lineage on
each panel; read-clock. tabs10.test.ts expects the new header classes. Touched tests pass normally and under
scripts/clock-ahead.mjs.

## Skipped as low value

- Tracing every load between 0.1 and 0.4 one by one: the five largest causes above cover the biggest shifts.
- Item 3 changes: no single slow call; a page-wide read queue is a larger change than this round.

## Changelog lines (src/lib/changelog.ts, 2026-12-21)

- fix: Market pages, Stocks' sub-tabs, Dividends, Deals, Heavy-volume days and Under $10 keep what you are reading in
  place while the rest loads: a link to a sub-tab now opens on it instead of drawing the default first, and a price's
  "market closed" stamp no longer wraps the header onto a second line.
- feature: Bets: a set that locks in money now says what that is worth a year and against Treasury bills for the time
  the money is tied up, so you can see when a lock-in earns less than cash.
- feature: Today's calls, Screener › Best buys and Undervalued show the close each reading was made on and, once the
  live stream has a newer price, the move since, so you can see whether a move already happened before you act on a
  call.
- feature: Bets, Live, Every market, catalysts, after hours, Best buys, Signals today, Heavy-volume days, Under $10 and
  Deals say where their main figure comes from, how it is worked out and when it was read, in the heading's hover note.

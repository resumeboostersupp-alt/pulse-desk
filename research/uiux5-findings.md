# UI round 5: enterprise-grade dashboard — findings (2026-12-08)

Owner 2026-12-08 ~20:00 ET: "continue upgrade our ui to be an enterprise grade dashboard". Benchmarks: Koyfin,
TradingView, Bloomberg Launchpad, Linear, Stripe dashboard. What they share and the site lacked: a KPI strip at the top
of every view, a dense card grid the reader can rearrange and that is remembered, one table behaviour everywhere
(sticky header, sort, keyboard rows, hidden empty columns), a personal workspace (watchlists, pinned panels), one dense
page per instrument split into tabs, and a uniform freshness marker on every panel.

## Method

Measured on the live site (https://pulse-desk-kappa-two.vercel.app, build of 6edead7) with headless Chrome
(Playwright, system Chrome), one page at a time, `scratchpad/uiux5/measure.mjs`:

- **First figure (ms)**: from navigation start to the first digit painted in a table cell or `.num` figure inside
  `<main>`, outside skeletons. The first pass ran against a cold cache (1440 dark), the 1920 pass straight after; both
  are shown.
- **Height**: `document.scrollHeight` 6 s after the first figure. **Sections**: `section` + `h2` in main.
- **Tables / blank columns**: every `<table>` in main (closed folds included); a blank column has only "", "–", "—"
  or "-" in every body row.
- **No sort / no sticky / no keys**: tables with no sortable header, whose header cell is not `position: sticky`, and
  with no focusable body row.
- **Formats**: decimals seen in percent cells and in `$` price cells; **hyphen minus**: figures written "-5%" instead of
  the true minus "−5%" that the rest of the site uses.
- Overflow: `scrollWidth − innerWidth` (0 everywhere, before and after).

## Before (live, 6edead7)

| Tab | Width | First figure ms (cold / warm) | Height px | Sections | Tables | Blank cols | No sort | No sticky | No keys | % decimals | $ decimals | Hyphen minus |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Today | 1440 | 3,205 / 1,820 | 5,690 | 44 | 1 | 0 | 1 | 1 | 1 | 1 | – | 0 |
| Stock prices | 1440 | 12,568 / 2,586 | 7,327 | 12 | 3 | 0 | 2 | 3 | 3 | 1/2 | – | 0 |
| Crypto | 1440 | 1,534 / 488 | 5,220 | 19 | 16 | 1 | 15 | 15 | 16 | 0/1/2/3/4 | 0/2/4/5/7/8 | 73 |
| Explosive | 1440 | 2,343 / 662 | 96,790 | 41 | 103 | 9 | 102 | 33 | 103 | 0/1/2 | 2/3 | 658 |
| Kalshi | 1440 | 1,960 / 1,346 | 16,066 | 18 | 44 | 0 | 43 | 9 | 44 | 1 | – | 0 |
| Market page (AAPL) | 1440 | 39,341 / 1,077 | 22,987 | 49 | 14 | 5 | 14 | 13 | 14 | 0/1/2 | 0/2 | 52 |
| Today | 1920 | 1,820 | 5,487 | 44 | | | | | | | | |
| Stock prices | 1920 | 2,586 | 7,087 | | | | | | | | | |
| Explosive | 1920 | 662 | 78,813 | | | 8 | | | | | | 606 |
| Market page | 1920 | 1,077 | 19,622 | | | 5 | | | | | | |
| Today | 375 | 1,030 | 11,505 | | | | | | | | | |
| Stock prices | 375 | 780 | **140,372** | | | 2 | | | | | | |
| Crypto | 375 | 1,497 | 20,011 | | | 1 | | | | | | |
| Explosive | 375 | 1,922 | **118,719** | | | 9 | | | | | | |
| Kalshi | 375 | 506 | 43,460 | | | | | | | | | |
| Market page | 375 | 393 | 42,799 | | | 5 | | | | | | |

Where Explosive's 96,790 px went (1440, live): the "Explosive stocks & assets" card alone was 60,794 px, "Short
squeeze watch" 21,184, "What trips the breakout rules" 9,770. 65 of its 103 tables sit inside closed folds of the
squeeze watch (one per stock's evidence). The 658 hyphen minuses are in the closed research folds ("Six-stage
lifecycle").

Other findings:

1. **No KPI strip outside Today.** Stock prices, Crypto, Futures and Currencies open on a title and a sentence; the
   breadth line is prose ("312 up and 140 down…").
2. **No grid.** Every tab is one column of full-width cards at 1440 and 1920; nothing can be widened, narrowed, folded
   or kept.
3. **DataTable (round 3) is used by nothing**; 262 hand-made tables and 21 WideTable wrappers. Sort exists only where
   a tab built its own (Stock prices' book, the screener).
4. **Keyboard rows**: only the every-instrument screener (screen-all.tsx) moves with j/k.
5. **The 1,384-row stock book draws every row** (140,372 px page on a phone).
6. **No personal workspace**: one star list (shown on Today), no named lists, nothing pinnable.
7. **Market page** is one 23,000 px column of 30+ cards; breadcrumb and browser tab read "AAPL · AAPL" when the name
   is not yet known.
8. **Freshness** is per-card prose in different words ("read 3 min ago", "as of", "checked", "Updated"), and many cards
   have none.
9. **Density** is fixed.
10. Overflow sideways: 0 px on every measured tab and width (round 3's fix holds).

## After (this round) — see the table at the end, measured on the patched build (`npm run dev`, same script)

| Page | Width | Before (live), px | After (dev), px | Sideways overflow after |
|---|---|---|---|---|
| Today | 1440 dark | 5,690 | 4,517 | 0 |
| Stock prices | 1440 dark | 7,327 | 4,296 | 0 |
| Crypto | 1440 dark | 5,220 | 3,940 | 0 |
| Explosive | 1440 dark | 96,790 | 4,745 | 0 |
| Kalshi | 1440 dark | 16,066 | 5,140 (betsvalue also changed this page) | 0 |
| Market page (AAPL) | 1440 dark | 22,987 | 3,960 | 0 |
| Today | 1920 dark | - | 4,329 | 0 |
| Explosive | 1920 dark | - | 4,574 | 0 |
| Market page (AAPL) | 1920 dark | - | 3,578 | 0 |
| Today | 375 light | - | 8,622 | 0 |
| Stock prices | 375 light | 140,372 | 4,992 | 0 |
| Crypto | 375 light | - | 12,130 | 0 |
| Explosive | 375 light | 118,719 | 5,404 | 0 |
| Kalshi | 375 light | - | 8,586 | 0 |
| Market page (AAPL) | 375 light | - | 8,491 | 0 |

Heights after are measured on the local dev server against local data, so row counts differ from live; the drop comes from capped cards, windowed long tables and in-page tabs, not from fewer rows. The "noKeys" column in the raw logs counts tables without their own tabindex; row navigation now comes from one listener on the page, so it no longer reflects keyboard reach. First-figure timings on dev are not comparable with live and are not claimed.

## What changed, per tab

- **Every grid page** (Today, Stock prices, Crypto, Futures, Currencies, Explosive, Under $10, Options): cards on a
  12-column grid from 1280 px (ui/desk-grid.tsx); each card has width (⅓ ½ ⅔ full), fold and pin-to-My-desk buttons
  and one freshness chip; choices kept per tab in this browser, "Reset this page's layout" undoes them. A card whose
  part draws nothing takes no room. Density button in the header (compact / comfortable).
- **Today**: the four lead cards (tested rule, buying windows, since the close, where things stand) and the eight
  "Around the desk" cards are grid cards (the small ones a third wide). The market strip was already the KPI row.
- **Stock prices / Crypto / Futures / Currencies**: a KPI row (yardsticks with the day sparkline, names up/down,
  middle move, biggest rise and fall) from the board the page already loads; the 1,935-row stock book is windowed past
  300 rows (every row stays in the sort, filter and CSV); the cards under the book are on the grid.
- **Explosive**: its eight parts are grid cards; the six very long ones scroll inside their card past
  min(880 px, 75% of the screen) with "Show the whole card". 96,790 → about 4,900 px at 1440 with no row removed.
- **Under $10**: the lists card is never capped (owner rule); drivers, squeeze watch and trials are.
- **Options**: ten cards on the grid; the two sentiment cards and the two sweep cards half width.
- **Market page**: price, chart and key figures stay on top; the rest is in tabs (Signals and tests / Company and
  events or The coin / Flows, options, politicians / Context and news / Everything), all panels mounted, tab in the
  address (?mt=), a search hit inside a closed tab opens it. Breadcrumb, browser tab and title no longer repeat the
  symbol ("AAPL · AAPL").
- **My desk** (new page, Yours group, id `desk`): named watchlists (create, rename, delete, add several symbols at
  once, remove, CSV; local only) beside the starred list, and every pinned card, reorderable, with "from <page>".
- **Every table**: j/k/↑/↓ move between rows, Home/End, Enter opens the row's first link (its market page); a table
  with no link in its rows gets one tab stop. A column blank on every row is hidden from two rows up (was four).
- **Accessibility**: one focus ring; the card controls use the muted text colour (a faded version failed contrast).

## Not done this round, and why

- **Column chooser and click-to-sort on the 262 hand-made tables.** Sorting by moving DOM rows under React would
  scramble on the next stream tick; each table needs its rows moved into DataTable (which already sorts, hides blank
  columns and pins its header). Proposed as the next round: the 10 longest tables first (squeeze watch, explosive
  board, drivers, unusual options, chain, Kalshi board, crypto board, directory, FINRA, screener).
- **KPI rows on Explosive and Kalshi**: their figures load inside their own parts (explosive-v2.tsx, bets.tsx), and
  bets.tsx was being changed by betsvalue in parallel; lifting the loads is a small follow-up.
- **Hyphen minus in the closed research folds** (Explosive "Six-stage lifecycle", 600+ cells): a data/format change in
  exploder-study; left for the math auditors' formatter pass (fmtSigned already exists).
- **Lighthouse itself** is not installed and was not downloaded; accessibility was checked with axe-core (the engine
  Lighthouse's accessibility score runs), rule tags wcag2a, wcag2aa, best-practice.
- **First-figure timings after** are from a local dev server (no production preview: the Vercel/Nitro output needs a
  PGLite data file the local build lacks), so they are not comparable with the live numbers and are not claimed.
- The parallel builds landed before this patch was cut: the "Signals firing" strip (signals2) and the bet event cards
  (betsvalue) are placed by their own code (above each tab's body, inside BetsPage), so the slots reserved for them in
  the grid were removed again.

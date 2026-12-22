# uiux3 audit, 2026-12-22

Owner 12-22: "Let's also continue improving the ui/ux". Base 7044dde0. Measured from the stored live check after tabs31
(research-lc/tabs31-after, build 5163138f, 17:44 UTC, 522 loads: 261 addresses at 375 px and 1440 px) and from the
component source; nothing was loaded in a browser from this Mac. Server-function ids were named with
research/tabs12/fnmap.mjs over this worktree. Layout only: no figure, rule, rating word or evidence line is changed;
every caveat that was on a page is still on it.

## Part a: the first screens

What a visitor sees first, per tab (worst load of each tab in the live check; "Settled" is the live check's data settle,
"Phone px" the page height at 375 px before any fold is opened). "Age" and "Next action" are traced only where this
round read the tab's first screen in the source or a stored screenshot (today, markets, the three bet tabs, screener,
econ); the others are marked not traced rather than guessed.

| Tab | What it answers (first paint; the shell's question or, new, the menu's words) | Age on the first screen | Next action | First content ms | Settled ms | Phone px | What changed (uiux3) |
|---|---|---|---|---|---|---|---|
| markets | One market: its chart, signals, events, flows and news. | "last trade 12:38 PM ET" under the price; the verdict's "why" | star, "I hold this", the chart's spans | 2,093 | 5,798 | 17,730 | closed in-page tabs drawn once idle (speed) |
| polymarket | Event bets and their prices (new) | "Showing the stored prices from <time> UTC while the exchanges are asked" | "Is the market wrong? See the proof" | 1,189 | 3,548 | 16,235 | first paint says what it is for; explainer renamed; favourites start with four on a phone |
| glossary | Every special word on the site, in plain language (new) | not traced (no page load from this Mac) | not traced | 1,120 | 2,132 | 15,686 | first paint: menu words instead of the name again |
| kalshi | Event bets and their prices (new) | "Showing the stored prices from <time> UTC while the exchanges are asked" | "Is the market wrong? See the proof" | 1,625 | 3,188 | 14,848 | first paint says what it is for; the explainer button is named "How these prices are read"; favourites start with four on a phone |
| cheap | Which US stocks from $1 to under $10 tend to jump, and what is moving them? | not traced (no page load from this Mac) | not traced | 552 | 3,341 | 14,024 | – |
| screener | Which stocks match a filter, and has any filter passed a test? | each row's own close day ("nightly scan") | filters; open a row | 1,783 | 4,750 | 13,619 | Screen everything starts with ten rows a page on a phone; pager 44 px |
| sources | Where each figure comes from (new) | not traced (no page load from this Mac) | not traced | 2,467 | 3,532 | 13,359 | first paint: menu words instead of the name again |
| futures | Indexes, rates, energy, metals, crops; positioning (new) | not traced (no page load from this Mac) | not traced | 1,063 | 3,614 | 13,019 | first paint: menu words instead of the name again |
| board | Every rule's flags today, with each rule's scoreboard (new) | not traced (no page load from this Mac) | not traced | 1,583 | 2,756 | 12,973 | first paint: menu words instead of the name again |
| bets | The same bet priced on both exchanges (new) | "Showing the stored prices from <time> UTC while the exchanges are asked" | "Is the market wrong? See the proof" | 1,652 | 3,530 | 12,838 | first paint says what it is for; explainer renamed; favourites start with four on a phone |
| dividends | Which stocks and funds pay the most in dividends, and which have made their holders the most money? | not traced (no page load from this Mac) | not traced | 527 | 2,607 | 12,316 | – |
| today | What moved, what is open, and what the tested rules hold today? | "Signals today · what the site's rules read after the last stored close" and each call's close date | open a name for its record; star a market | 1,976 | 4,497 | 12,304 | the first-visit guide is one closed line (was the whole phone screen, 330 px wide) |
| econ | Releases, the Fed, money markets, banks (new) | each OECD block's "Source · read …" | the source links | 1,695 | 2,199 | 12,174 | World holds its blocks' height while reading |
| report | Every registered test and its verdict; the daily check (new) | not traced (no page load from this Mac) | not traced | 1,313 | 1,995 | 12,128 | first paint: menu words instead of the name again |
| weather | Temperature bets against forecasts (new) | not traced (no page load from this Mac) | not traced | 1,247 | 2,259 | 12,062 | first paint: menu words instead of the name again |
| portfolio | What the model stock rule holds (new) | not traced (no page load from this Mac) | not traced | 741 | 2,754 | 11,597 | first paint: menu words instead of the name again |
| nfl | Games, lines and the model (new) | not traced (no page load from this Mac) | not traced | 1,571 | 2,625 | 11,447 | first paint: menu words instead of the name again |
| strategic | Mines the US government is backing (new) | not traced (no page load from this Mac) | not traced | 1,242 | 2,042 | 11,363 | first paint: menu words instead of the name again |
| commodities | Oil, metals, grains and livestock: cash prices, supply (new) | not traced (no page load from this Mac) | not traced | 1,776 | 2,802 | 10,772 | first paint: menu words instead of the name again |
| works | What has passed a test, and today's reading (new) | not traced (no page load from this Mac) | not traced | 1,083 | 2,090 | 10,669 | first paint: menu words instead of the name again |
| congress | What did House members disclose buying and selling, and when? | not traced (no page load from this Mac) | not traced | 627 | 3,199 | 10,250 | – |
| record | Every call and how it came out; the collector (new) | not traced (no page load from this Mac) | not traced | 1,271 | 2,581 | 9,898 | first paint: menu words instead of the name again |
| exploder | Which stocks, coins and other assets look set for a big move, either way? | not traced (no page load from this Mac) | not traced | 750 | 4,765 | 9,804 | – |
| events | Headlines as they land, by company (new) | not traced (no page load from this Mac) | not traced | 1,123 | 3,027 | 9,787 | first paint: menu words instead of the name again |
| deals | Which small companies priced $0.01 to $5 made strategic deals, and what does each deal give and cost them? | not traced (no page load from this Mac) | not traced | 749 | 2,992 | 9,782 | – |
| macro | Rates and inflation states; tested, nothing held (new) | not traced (no page load from this Mac) | not traced | 1,311 | 1,967 | 9,744 | first paint: menu words instead of the name again |
| picks | What does the one learned score say about every stock this month? | not traced (no page load from this Mac) | not traced | 840 | 2,362 | 9,138 | – |
| windows | Which signals that passed a test are open now, and why? | not traced (no page load from this Mac) | not traced | 1,520 | 3,205 | 8,997 | – |
| plays | Which stocks are this month's strongest tenth by 12-month return? | not traced (no page load from this Mac) | not traced | 531 | 2,066 | 8,887 | – |
| buy | What does the site's best model say to buy and bet on in each market, and has that model passed a test? | not traced (no page load from this Mac) | not traced | 621 | 2,522 | 8,747 | – |
| fx | Currency pairs, live; carry and central-bank days (new) | not traced (no page load from this Mac) | not traced | 1,109 | 4,107 | 8,066 | first paint: menu words instead of the name again |
| politics | Election and policy bets (new) | not traced (no page load from this Mac) | not traced | 1,478 | 1,984 | 7,890 | first paint: menu words instead of the name again |
| equity | Where is every listed stock trading now, and what moved most? | not traced (no page load from this Mac) | not traced | 1,292 | 4,754 | 7,789 | – |
| undervalued | Which US stocks rank cheapest on valuation, quality, momentum and context, and which are a BUY? | not traced (no page load from this Mac) | not traced | 487 | 2,502 | 7,622 | – |
| sports | Every other game the exchanges price (new) | not traced (no page load from this Mac) | not traced | 1,517 | 2,020 | 7,136 | first paint: menu words instead of the name again |
| options | Where are the big and unusual option trades, and what do the chains say? | not traced (no page load from this Mac) | not traced | 1,443 | 3,154 | 6,609 | – |
| spikes | Which stocks traded far more than usual at the last close? | not traced (no page load from this Mac) | not traced | 1,281 | 2,788 | 6,415 | – |
| model | How the model is built, scorecards, accuracy (new) | not traced (no page load from this Mac) | not traced | 1,540 | 2,042 | 6,235 | first paint: menu words instead of the name again |
| props | Player bets and usage (new) | not traced (no page load from this Mac) | not traced | 1,402 | 2,148 | 5,887 | first paint: menu words instead of the name again |
| swing | Which multi-day swing setups fired at the last close, and has any setup family passed a test after costs? | not traced (no page load from this Mac) | not traced | 585 | 2,448 | 5,546 | – |
| live | What is moving right now? | not traced (no page load from this Mac) | not traced | 1,444 | 6,111 | 5,528 | – |
| challenge | $1,000 run only on scored rules (new) | not traced (no page load from this Mac) | not traced | 1,688 | 3,221 | 5,436 | first paint: menu words instead of the name again |
| setups | Which chart patterns are showing, and did any pass a test? | not traced (no page load from this Mac) | not traced | 682 | 2,210 | 5,054 | – |
| cryptodev | Which coins have the most coding work (new) | not traced (no page load from this Mac) | not traced | 626 | 2,538 | 4,054 | first paint: menu words instead of the name again |
| crypto | Coins live, fund flows, derivatives, developers (new) | not traced (no page load from this Mac) | not traced | 1,223 | 2,915 | 3,822 | first paint: menu words instead of the name again |
| changelog | What changed, by day (new) | not traced (no page load from this Mac) | not traced | 1,019 | 1,522 | 2,937 | first paint: menu words instead of the name again |
| holdings | What you own, kept in this browser (new) | not traced (no page load from this Mac) | not traced | 1,132 | 2,023 | 1,936 | first paint: menu words instead of the name again |
| catalysts | Upcoming company events (earnings, trial completions, lock-ups, splits), what history says about each kind, the last 72 hours, past explosions and what came before them (new) | not traced (no page load from this Mac) | not traced | 1,661 | 3,916 | 1,792 | first paint: menu words instead of the name again |
| desk | Your watchlists and the cards you pinned from any page (new) | not traced (no page load from this Mac) | not traced | 957 | 1,459 | 1,251 | first paint: menu words instead of the name again |

Found and fixed:

1. Today: the first-visit guide filled the whole first screen of a phone (the stored screenshot today-now@phone: the five
   steps from y 140 to past 812) and 330 px of a wide one, so the answer ("Signals today") started below the fold for
   every first visit, which is every live check. It is now one closed line ("New here? Start with these five things"),
   drawn by the server at the same height before and after the script runs; the five steps, their links, the advice
   note and "Close this guide" are inside, unchanged. The heading stays an h2 (the site map lists it).
2. First paint (TabShell, drawn by the server on every page): 30 of 49 pages had no shell of their own and painted their
   name twice ("Kalshi" over "Kalshi"). They now say what the page is for in the menu's own words (nav.ts hint, e.g.
   Weather bets: "Temperature bets against forecasts"). Tested: no page's first paint repeats its name.
3. Kalshi, Polymarket, Kalshi vs Polymarket: two controls named "How to read this page" opened different things (the
   strip on every tab and the bet tab's own explainer). The bet tab's button is now "How these prices are read".
4. Seven empty states were a bare "–" with no reason; each now says why in one line (options IV term line, CFTC VIX
   positioning, FDIC industry totals and failures, Polymarket's closed list and its largest trades, NFL props' matchup
   defence).

## Part a: consistency inventory

Counts over src/components (331 TSX files; research/uiux3/tools/consistency.sh outside the repo):

```
ages: ReadAt/Freshness/PriceAt/StoredCopy uses 90 in 48 files
ages, hand-written words: 'min ago' 19 | 'as of' 96 | 'read at' 21 | 'checked ' 105 | 'Updated ' 3 | 'stored list' 46
headers: PageHeader 6 PanelHeader 81 SectionHeading 0
states: Status empty 15 error 17 loading 17 | raw >Loading…< 34 | 'could not be read' 170 | 'did not load' 100 | onRetry= 11 | 'Try again' 22
tables: <table 315 | WideTable 28 DataTable 1 WindowedTable 3 feed Table 91 | aria-sort 19 | sticky header 'sticky top-0' 21 | tabular-nums/num 364
charts: <svg 24 | ChartFrame 0 | chart-kit importers 5
badges/evidence: Pill 228 VerdictBadge 14 TrustLine 16 AnswerLine 21 FamilyBadge 0 RatingEvidence 8 BetEvidence 0
```

| Kind | One style today | Off the style | This round |
|---|---|---|---|
| Evidence lines | AnswerLine (21), TrustLine (16), VerdictBadge with its reason lines (14), ratingEvidence (8) | none found without its line in the files read this round | – (ratings6 and sentiment5 own the rating and sentiment surfaces) |
| Badges | Pill (228 uses), VerdictBadge | – | – |
| Ages | ReadAt / Freshness / PriceAt / StoredCopy (90 uses in 48 files) | hand-written: "checked" 105, "as of" 96, "stored list" 46, "read at" 21, "min ago" 19, "Updated" 3 | inventory only: rewording ages is datacheck1's ("every figure older than its rhythm says so") |
| Empty states | EmptyState / Status kind="empty" (15) and "– reason" lines | 7 bare "–" | fixed: 7 → 0 |
| Failed states | ErrorState / Status kind="error" with Try again (11 onRetry) | "could not be read" 170, "did not load" 100 (mostly FeedBlock's "Could not be read just now.", no retry) | inventory only (FeedBlock's retry needs useFeed to re-read: next round) |
| Loading | Skeleton / Status kind="loading" | raw "Loading…" 34 | inventory only |
| Tables | one global header style (main thead th: sticky, label size) and tabular figures (styles.css); WideTable 28, feed Table 91, WindowedTable 3, DataTable 1 | 315 hand-made tables; sort on 19 | inventory only; header cells on the tables with none: part b |
| Charts | ChartFrame (chart-kit, 5 importers) | 24 recharts charts: 6 of 28 y axes have no unit, label or formatter (open interest by strike in options-flow and options-explorer: contracts; IV rank: 0-100; put/call: puts per call; coin-desk's hidden axis) | inventory only: an axis label changes each chart's drawn width, and it cannot be looked at from this Mac (next round, with a screenshot) |

## Part a: the slow and tall pages

| Page | Before (live check after tabs31) | What it waited on / what was tall | Change | Expected after |
|---|---|---|---|---|
| markets:fund phone | settled 5.8 s; first site request at 2.3 s | the chart's 1-minute bars (loadIntraday) asked at 4.3 s, after the closed in-page tabs' reads (conformal range 3.3-6.9 s, laggard, rating, FINRA, asset context 3.35-4.0 s) and their drawing; ~12 responses landing at the same instant (2,731 ms, 3,982 ms) shows the page's thread was busy, not the server | the closed in-page tabs (Company, Flows, Context) are drawn once the browser is idle (at most 3 s), or at once when opened, asked for by a search, or on "Everything"; nothing on screen changes | the intraday bars asked about a second sooner; settle about 4.5 s; the same reads still run, later |
| markets:index phone, markets:fund wide, markets:coin | 5.2 / 5.4 / 5.8 s | the same pattern; coin: asset context 2.0-5.0 s (sentiment5's surface: not touched) | the same | the same; coin keeps its asset-context wait |
| markets:stock phone | 17,730 px; 15,932 words | the open panel (verdict, evidence, "What people are saying" 2,615 px: sentiment5's) and the top blocks (desk.tsx) | not changed this round; the live check weighs words after the settle, when the closed panels are drawn too, so their words still count | unchanged; for the integrator (below) |
| polymarket/markets phone | 16,235 px | "The likeliest winners by the price" list: 8,171 px (bet-picks.tsx, no phone cut) | a phone starts with the four surest and "Show all N favourites" | about 10,000 px or less |
| kalshi/markets, bets/markets phone | 14,848 / 12,838 px | the same list (6,457 / 6,271 px) | the same | about 10,000 px or less |
| screener/every phone | 13,619 px | 50 rows a page, 11,259 px | a phone starts each page with ten rows, "Show all 50 on this page", then the pager | about 4,500 px |
| econ/world wide | 0.089 shift (0.002 a run before) | the OECD card arrived 235 → 1,305 px from three one-line placeholders at 858 ms | each block holds its height while reading (30 rem, 18 rem, 18 rem) | under 0.03 |
| glossary phone | 15,686 px | a reference page; every dotted word links into it (#term-…) | skipped: a fold would hide the target of every term link | – |
| cheap/price phone | 14,024 px | "Breakout on heavy volume" 8,443 px: the Under $10 flagged-stock cards (cheap-stocks.tsx PhoneList, five first) are tall each | not changed: which part of each card is tall cannot be seen from here | next round, from a screenshot |
| sources/status phone | 13,359 px | Data status 12,440 px | not changed: data-status.tsx is datacheck1's next | for datacheck1 |
| live/monitor wide | 6.1 s | quotes ended 4.3 s; the page "grew" at 5.6 s when "750 of 1,384 markets have a price less than a minute old" became 739: a count that changes with the clock | not changed: the settle measures a live count; tabs31's quote rounds are in this build | the live check's settle rule could treat that line like the ticking ages (smoke-lib): for the integrator |

## Left for the integrator (other builders' files, part a)

- desk.tsx (formulas2 changes it this round; sentiment5's stock-page cards may too): markets:stock's 17,730 px on a
  phone is the open panel plus the top blocks; the Signal card alone is 2,396 px on markets:fund. A phone fold of the
  Signal card's per-rule table (its verdict and evidence line kept on top) is the next height lever.
- live/monitor (wide 6.1 s): the live check's settle counted "N of 1,384 markets have a price less than a minute old"
  changing from 750 to 739 at 5.6 s; that count moves with the clock, like the ticking "s ago" labels smoke-lib already
  ignores (TICK_AGE). Adding it there would make Live's settle measure its prices.
- cheap/price (14,024 px) and sources/status (13,359 px): not traced to a part (above); data-status.tsx is datacheck1's.

## What the live check should show after part a

- today/now (both widths): the guide one line; "Signals today" inside the first screen.
- polymarket/markets, kalshi/markets, bets/markets phone: the favourites list four cards tall, "Show all N favourites".
- screener/every phone: well under 12,000 px; ten rows then "Show all 50 on this page".
- econ/world wide: shift near 0.
- markets:* : loadIntraday asked before the closed panels' reads (loadConformalAssetFor, loadLaggardFor,
  loadFinraWeeksView, loadAssetContextView start after it); settle down by about a second on fund and index pages.
- No page's first paint shows its name twice (the TabShell's line under the title).

## Not verified (part a)

- Nothing ran in a browser: heights and timings above are expected, from the live check's own numbers.
- Whether idle comes early on a busy phone: requestIdleCallback has a 3 s ceiling, so the closed panels are drawn by
  about 3 s after the first paint at the latest; on a page that never idles they wait the 3 s.
- A search typed in the first seconds for a heading inside a closed panel finds it only once the panel is drawn.

## Changelog lines (part a)

- feature: Today's first-visit guide is now one line you open, so the day's signals are on the first screen of a phone. (uiux3-a)
- fix: While a page loads it now says what it is for, instead of showing its name twice. (uiux3-a)
- fix: A market page draws its closed tabs after the open one, so its chart and first figures arrive sooner. (uiux3-a)
- fix: On a phone, the likeliest-winners list on the bet pages starts with four and Screen everything with ten rows a page, each with "Show all". (uiux3-a)
- fix: Economy › World keeps its place while the OECD figures load, so the page no longer jumps. (uiux3-a)
- fix: Seven empty boxes that showed only a dash now say why in one line. (uiux3-a)

## Part a, added: one bet's panel (owner 12-22, a photo: "We also need to improve this ui per bet")

The panel is the event card that opens from a Kalshi, Polymarket or Kalshi vs Polymarket row (bet-value.tsx Card), with
sections 4 and 5 from bet-media-sections.tsx and the outside readings from bet-outside-stored.tsx and
bet-outside-view.tsx. bets13's branch changes none of these files (it touches research/register.json and
test-ledger.ts only); no running builder changes them. mood-line.tsx is sentiment5's: not edited; the card now passes
its existing `compact` flag, which already leaves out its "Test:" and "Also tested:" lines.

| What the photo showed | Change |
|---|---|
| A wall of text; the answer buried | The top is a summary of four cells: 1 · Market's pick (outcome and chance), Cheapest after fees (cents, which exchange), 2 · Our record at this price (the after-fee result per share, settled count, beat / fell short / about even), 3 · Site's pick (or "None"). Then one "No edge:" line with "Do we have an edge?". |
| Price, fee and payout in sentences | A small table for the pick: exchange, price, fee, with fee, what $1 pays back, both exchanges where the same question is on both, "cheaper" marked; one line under it with the break-even chance. |
| The same coverage fact three or four times | One count line: the coverage count when something is counted, the reading's own summary when not. The mood line shows only when there is a mood (its "no matched coverage" line repeated the count); the stance line only when there are stories to weigh. The summary, the usual day, tone and stance notes sit in "How coverage is read". |
| Raw test ids in the text | One chip, "Tested: not judged yet", links the current matcher's test; the five ids are in its title. The site's pick links its test ("passed") instead of printing the id. The mood line's ids are left out through its compact form. |
| "Money on the table: +0.1¢ a pair" on top | Money leads the card only from MONEY_SHOWN = 1¢ a pair: both exchanges quote in whole cents, so a smaller gap is less than one tick and one tick on either side erases it before both orders are in; the stored quote can be minutes old. Lock-in sets from the regular check always lead. Smaller items are listed in the card's fold, with their time and "may be gone". |
| "This event's usual is 0.0 a day", "Tier 2", "Proxies are not counted", "paired by the board, word for word" | "It usually gets almost no stories (0.0 a day on average)"; source badges read Official / Top outlet / Established / Minor source (definitions kept in the title); "Related questions beside it, not counted in the figure"; on the card an outside row is its source, figures and time, and why it is there (including the pairing rule) is in "Why each source is here". |
| Market sentiment as one paragraph | The four figures (open interest, volume against usual, top of the book, price and news) are a small table; each "not known yet" keeps its reason in one line under it. |

Every evidence line stays: the verdict badge with its reason and record (VerdictLines), the record's full sentence
(interval, luck count), the favourite caveat (edge ledger 2026-12-08), the per-dollar line, "read both exchanges' rules"
and the site's pick with its after-fee edge are in "The card in full sentences". No figure changes: the with-fee price is
the pick's break-even, and $1 pays back 1 over it, as the per-dollar line already said.

Height, estimated from the code's blocks for the photo's question (a one-winner field, 6 outcomes, on both exchanges, a
0.1¢ gap, one story in 30 days, one outside source; research tools height.py; not rendered):

| Width | Before | After |
|---|---|---|
| Phone (375 px) | about 2,700 px | about 1,830 px |
| Wide (drawer 736 px) | about 1,810 px | about 1,440 px |

On a phone the first 812 px now hold the question, the summary, the no-edge line and the price table; before, they held
the header, the 0.1¢ money line and the start of the market's pick.

Changelog lines:

- feature: Each bet's panel now opens with a summary: the market's pick, the cheapest price after fees, our record at that price and the site's pick, with one plain "no edge" line. (uiux3-a)
- fix: A bet's price, fee and payout on both exchanges are now one small table instead of sentences. (uiux3-a)
- fix: A bet's news section says its count once and links its test with one chip instead of printing test ids. (uiux3-a)
- fix: Gaps under 1¢ a pair no longer lead a bet's panel; they are smaller than one price tick and are listed in its details. (uiux3-a)

## Part b: accessibility

Measurable checks only. "Scan" is src/lib/a11y-scan.ts (every component's syntax tree; run by uiux3.test.ts, so a new
break fails with its file and line); "before" is the same scan over origin/main's src/components (331 files).

| Check | How measured | Before | After | Left |
|---|---|---|---|---|
| Contrast of the colour tokens | WCAG ratio of each text token on each surface, both themes, with alpha (research tools/contrast.py) | every base token at or above 4.5:1 (lowest: down on surface-3 4.72 dark, up on surface-3 4.54 light) | unchanged | – |
| Faded text (opacity-40..70, text-muted/NN) outside a loading or disabled state | scan | 17 sites, plus drivers-panel's "Context" text-muted/80 held in an object | 0 (desk.tsx's loose-quote rows fixed once formulas2 landed on main) | – |
| | why it matters | muted at 70% is 4.31:1 dark, 3.18:1 light; at 40% 2.15 / 1.83 | the faded rows keep their cue as grayscale in the muted colour (4.5:1 or more) | |
| Click-only rows (a row or box whose click is its action, with no key) | scan | 5 (plus options-unusual's folding rows, which the scan passed for their inner button) | 0 (desk.tsx's other-picks rows fixed once formulas2 landed) | – |
| | fix | | the rows get a tab stop (first row 0, the rest -1: table-keys' arrows move between them), and table-keys' Enter presses a row marked aria-expanded or data-row-click itself; before, Enter pressed the row's first link (the ticker), so "fold open" or "open the card" had no key | |
| Tables with no header cell | scan | 9 | 1 | sentiment-gauges.tsx:151 (sentiment5's surface) |
| | fix | | each label column is a row header (th scope="row"), drawn as before (left, normal weight) | |
| Controls without a name | live check, every load (unnamed) | 0 | 0 | – |
| Icon-only buttons without a label | scan (symbol-only text) | 0 | 0 | – |
| Tap targets under 44 px on a phone | live check, phone loads (layout.taps) | 6,063 of 40,154 (15.1%) | expected under 2,000: min-h-9 and min-h-10 links and buttons (117 uses) are 44 px on a touch screen; the footer's Sources button (49 x 20 on every phone page) is 44 px | inline text links inside sentences (WCAG exempts them); the 13 px native checkboxes |
| Focus visible | source: outline-none sites | 5, each covered by the unlayered focus ring or a focus target (main, drawer, palette input) | unchanged | – |
| Reduced motion | source: animations without motion-safe | 9, all covered by the global prefers-reduced-motion rule (0.01 ms, one iteration) | unchanged | – |

## What the live check should show after part b

- layout.taps.small on phone loads well down from 6,063, and the footer's Sources button gone from every page's examples.
- unnamed still 0.
- Nothing moves on a computer: the 44 px rule is (pointer: coarse) only; the header cells draw as the cells did.

## Not verified (part b)

- The 44 px count is expected, not measured: the live check's phone viewport emulates touch, so the rule should apply,
  but nothing was loaded here.
- Screen-reader output for the new row headers and row tab stops was not heard; the markup follows the ARIA table pattern.
- grayscale on a red or green row (catalysts past days, weather out rows, explosive late rows) keeps the text readable;
  whether it reads as "past" as clearly as the fade did is a judgement for a screenshot.

## Deliberately skipped (low value)

- Glossary fold: every dotted word links into it; a fold would hide the link targets.
- Rewording the 300+ hand-written age phrases into ReadAt: datacheck1's freshness work owns ages, and a mass rename risks guard literals.
- Retry buttons on the 170 "could not be read" lines: needs useFeed to re-read; failures are rare.
- Units on 6 of 28 chart y axes: changes each chart's width, and cannot be looked at from here.
- Checkbox size (13 px native inputs): few, and each sits inside a larger label.

## Changelog lines (part b)

- fix: Faded rows and counts in seventeen places are now drawn in the muted colour, so they stay readable at the site's contrast floor. (uiux3-b)
- fix: Rows that open or fold on a click (unusual options, NFL props, the learned score's list, the stock rule's other picks, screen history, sortable tables) can now be reached and opened from the keyboard. (uiux3-b)
- fix: Eight tables now mark their label column as row headers, so a screen reader names each row. (uiux3-b)
- fix: On a phone, small buttons and links and the footer's Sources button are now 44 px tall, easier to tap. (uiux3-b)

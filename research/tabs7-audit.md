# tabs7 audit (2026-12-14)

Inputs: Live check 49331758125 (build ae254d2a, 508 loads), earlier live checks 49312574573, 49321145684, 49324452306;
Accuracy check 49333717369 (build ae254d2a: 417,706 figures recomputed, 0 wrong, 21 to look at). Failing-first logs are
kept beside the patches. Every test named here is in src/lib/tabs7.test.ts.

## Currencies (the only red on the live check)

Found. `markets:currency` (/?tab=markets&s=EURUSD%3DX&k=fx) still said "Loading history…" at 15 s in three runs after
dataaudit8's 11 s deadline went live, so the deadline was not the cause. Reproduced against the deployed site from a
headless browser with the CPU slowed 8x (a loaded CI runner): the price history for EURUSD=X was asked 16 times in 16 s
(51 times in 25 s) and every answer was thrown away. A React DevTools hook showed `selected` (desk.tsx) becoming a NEW
object on every commit without any setSelected call: the address's own update (queued from the mount effect at an idle
lane) never landed while the page re-rendered every ~0.5 s, so React re-applied the board's first-market updater from
the null base state on every render, and that updater built a new market object (askedMarket(...)) each time. A new
`selected` re-ran the history effect, which cancelled the read in flight, set "Loading" again and asked again: a loop
that kept the main thread busy (long tasks of ~550 ms every ~700 ms), which in turn kept the idle update from landing.
Positive control: the same page with only the two updaters patched (object built once, outside the updater) read its
history 3 times in 25 s and never sat on "Loading history…", at 8x and at 12x slowdown.

Changed. `src/lib/selected-market.ts`: firstMarketUpdate and addressMarketUpdate build their market once, so a re-applied
update returns the same object; desk.tsx uses both, and the history read is keyed on `marketKey(selected)` (kind:id) and
the retry count, never on the object. Tests: 4 (identity under re-application, key, source guards).

Found. fx/context@phone said "Reading a year of closes, central-bank rates and futures positioning…" at 15 s once (live
check 49312574573) and settled at 4.4 s on another run: the panel's one request waited for the closes, the CFTC weeks AND
eight central banks (the ECB's own timeout is 25 s) on a cold server. Changed: the rates get 4 s (RATES_WAIT_MS); past
that the table answers without them, the answer says `late: ["rates"]`, the rate cards say "still being read", the page
asks again in 20 s (at most 3 times, lateRetryMs), and a late re-read never blanks rates already on screen. The memory
keeps the slow read going, so the next ask has it. Tests: 2.

## Crypto

Found (live check, crypto/coins): 40 of 605 cells empty, all on Binance-only rows (20 "24 hours" and 20 "Coinbase
traded" cells): explained by "not on Coinbase" in the same row. The Low, High and "Where in the day's range" cells on
those rows were Binance's figures under no label. Twenty of the top 50 by money traded are Binance's tokenised shares
and pre-listing tokens (NVDAB, SOXLB, GOOGLB, MSTRB, SPCXB, ANTB, …) listed as coins: noted, not changed (no reliable
rule from the data the table has; see owner decisions).
Budget: crypto/all@phone 17,370 px tall (12,000); crypto/all@wide data settled 5.0 s (4.0 s).
Changed. New column "Day's swing" = (24-hour high − low) / low, from the same exchange as the low and high, with a sort
"Widest day's swing"; a Binance-only row's range cells are marked B with a title saying they are Binance's (USDT). The
note under the table states both. Tests: 2 (formula, column/sort/marker).

## Today

Found. Accuracy check: 0 wrong; 1 to look at: the Best bets row "polymarket 7681556 (No side) shows 0.7 but its quote's
middle is 0.690". Not a wrong figure: the row shows the price to buy No (1 − the Yes bid 0.30 = 0.70; cost with fee
0.7021), the checker compares the middle. Left to the bets builder (their area). Live check: no failure, no empty cell
(85 cells); budget ambers only: today/now data settled 5.7 s (phone) and 6.4 s (wide), today/since 5.3-5.8 s. Measured
from this machine on the deployed site with the CPU slowed 4x: "/" settles at 1.5 s and every read answers within 0.8 s,
so the CI figures are the runner, not a slow read. Nothing changed on Today in this stage.

## Politics

Found. "Same names on both venues" said "Pairs and names are ordered by the widest gap first" but listed the Nobel names
−5, −3, −4 pts and the pairs 9, 5, 2, 2, 3 pts (deployed page, 2026-12-14 16:40Z): the order used the raw gap while the
Gap column shows the difference of the rounded percents. The highlight (5 points or more) also used the raw gap.
Changed. Order and highlight follow the gap as shown (byShownGap, widestShownGap in desk-figures.ts; the raw gap only
breaks a tie). New filter: "Every name / Gaps of 5 points or more / Gaps of 10 points or more", with "N of M names shown"
and a plain line when none qualifies (gapsAtLeast). Tests: 2.
Live check: 4 empty cells of 732 (politics/all, politics/record); phone height ambers (37,954 px on politics/all).

## Sports

Found (live check sports/all and sports/fantasy, 48 of 500 cells empty): 47 are the daily-fantasy tables' Injury cells,
blank for a player with no injury listed (NHL 23 of 25, NBA 24 of 25); 1 is a Season avg "–" for a player with no season
figure in DFF's answer. The other "empty" cells the check counts are the NHL exchange-favourite record tables inside a
closed fold (their text is hidden until the fold opens; not blank on screen). Budget: 21,000-23,600 words in the first
render on every sports view (15,000); first content 2.6-2.9 s on three loads (2.5 s).
Changed. Injury reads "none listed" (muted) for a player with none; Season avg "–" has a title saying why. New column
"Last 5 vs season" = average of the last 5 games minus the season average (formGap, dfs.ts; one decimal, coloured by
sign) and a sort "Last 5 over season (hottest first)". Tests: 1 (formula, column, sort, injury words).

## Weather

Found. The lead and the station line named "crowd 52° to 53° 5%" as the crowd's favourite for New York Central Park's
low on 2026-12-15 (deployed page, 2026-12-14 16:40Z): loosely quoted ranges were skipped, and the range the crowd priced
highest ("58° or above", wide quote) was one of them, so a 5% range stood in as "the favourite".
Changed. The lead leaves out a station whose highest-priced range has a loose quote (weatherDisagreements); the station
line names the crowd's top range firm or not and adds "(wide quote: a rough middle)" when it is loose (crowdFavourite),
and says "no range priced" instead of a bare "–". The ladders' own picks keep skipping loose ranges (audit H5). Tests: 2.
Live check "empty" cells on weather/all and weather/record are tables with no header text (charts drawn as tables and
tables inside closed folds) and the bets strategy table's Spread / Round trip / Bid-ask cells on 10 rain markets with no
two-sided quote (bets builder's area). Budget: 16,863-17,016 words in the first render on every weather view (15,000).

## Insiders and Congress (Politicians' trades)

Found. Live check: no failure; the only "empty" cells are the 83-row stock table inside a closed fold (664 cells with no
visible text until opened). Budget: congress@phone 12,659 px tall (12,000), congress@wide data settled 4.1 s (4.0 s).
Spot-checked on the deployed page: each ranked stock's "since the first disclosure" line (stock minus SPY over the same
span) agrees with its two figures; WBD reads "– (the close after it is not stored yet)", explained.
Changed. Under each ranked list (Most bought, Most sold): "Of these N with a price both then and now, X are ahead of the
S&P 500 since the first disclosure; the median is Y points better/worse" (aheadOfSpy in congress-trades.ts: the same
stored close and live price as each row; median of an even count is the mean of the middle two). Test: 1.
Insider (Form 4) figures live on the stock pages (analyst-insider), not on this tab: not changed in this round.

## Dividends

Found (live check dividends/yield, 53 of 413 cells "–"; dividends/safety 2 of 39): "Raises in a row" printed "–" for
a payer with no raise in the last complete year (20 rows; a real 0), Flags printed "–" for a row with no flag (26),
Forward yield "–" for payers whose amounts vary (9, already titled), payout "–" where no SEC dividend figures are stored
(already titled). ORI, DDS and PGR stood near the top of "Highest yield now" on one-off payments (trailing 9.93%, 7.77%,
6.23%; forward 3.33%, 0.26%, 0.18%). The ticker and its structure badge read as one word to a screen reader ("DXREIT").
Changed. streakText writes 0 as "0" (dividends.test.ts updated: it pinned "–" for 0); Flags reads "none"; a space
between ticker and badge. New column "Regular yield" on Highest yield now = (paid in 12 months − specials) / latest
close (regularYield, dividends.ts), amber where a special is in the trailing figure; sortable like the others. Test: 1.

## Explosive

Found (live check exploder/*: 37 "empty" cells on every sub-view come from one table, "What moves stocks most"): six
rows are "too few" (fewer than 30 events; their dashes are explained by that word), one row printed "–" under "Up, of
25%+" with 35 events and no 25% move (0.0%), and the labels read "Earnings miss 2026-2026" and "traded a day under $1M a
day". The other "empty" cells are pictures (the short-interest sparkline) and the ▸ expanders. Budget: exploder/all
109,855 words in the first render and 6.9 s data settle on the wide check; exploder/board 42,121 words (15,000).
Changed. yearSpan writes one year once ("2026"); the bucket reads "traded a day under $1M"; "Up, of 25%+" says "none
moved 25%" when no event moved 25%; the table sorts also by "Held after 20 sessions" and "Moved before the news" (the
held20 and runup figures it already shows). Tests: 2. The page-weight ambers are not changed here (the board and research
sub-views draw everything up front; a lazy fold per sub-view is the fix, as commodities3 did; left for the owner of the
Explosive tab).

## Under $10

Found (live check cheap/*): All stocks under $10 printed "–" in Cash runway (8 of 22 rows on screen), Next quarter vs a
year ago (2), Shares in a year (3) where the filing has no figure; Breakout and Strongest run print "–" under Options
lean and Sentiment for stocks with no stored options or news reading (signals area: not changed); the short-interest
"empty" cells are sparklines. Prices read "$9.24 now no trade yet" on a Sunday probe: that is the realtime cell's
own state, not wrong.
Changed. Missing filing figures read "not on file" (runway, shares) and "no range" (next quarter); a new sortable
column "Under $10 since" shows the list's own record of the first session of the stretch under $10 ("before <first
day>" for stocks already under then) with a "new" mark for the trading week; the CSV already carried it. Test: 1.

## Deals (strategic)

Found (live check strategic/*: no errors, settle 2.4 s, 2,139 words): By material printed bare "–" for uranium's top
producer (the USGS summary the table reads has no uranium figures) and for zinc's and boron's export controls (none in
the sources read). Other dashes on the companies table carry their reason in words already ("no market value", "no
share count stored", "no source read says", "The first action ... is older than the five years of closes").
Checked figures: Money ÷ value = government money / market value (PPTA $2.90B / $2.05B = 141.5%, shown 142%; LAC
$1.98B / $419M = 472.6%, shown 474% with unrounded inputs). Sums by material equal the sum of the listed companies
(antimony: PPTA $2.90B + UAMY $57.8M = $2.96B).
Changed. The two dashes read "not published by USGS" and "none found in the sources read"; a new sort "Today's move"
(the live day change; rows without a price last). Test: 1.

## Sources and Data status

Found (live check sources/*): no errors, settle 1.4-2.1 s; every sub-tab over the 15,000-word budget (16,333 on
Coverage, Every source, Data use, Not used yet; 23,095 on Data status) because Data use, Every source and Not used yet
were built hidden on every sub-tab. The Data status tables' "empty" cells are the status dots (pictures), not missing
figures.
Changed. Data use, Every source and Not used yet mount when first shown (View lazy, as Data status and Marketstack
already did); an src-* address still opens Every source first (viewForAnchor), and a page search mounts them. Expected
first render: Coverage about 1,600 words; Data status about 8,400 (measured on the deployed site after merge). The
Everything sub-tab still draws all (about 23,000 words): left as is, as on other tabs. Test: 1.

## tabs7-b (integrator decisions and dataaudit9 O3-O5, 2026-12-14)

Crypto, tokenised shares. A row counts as a tokenised share when only Binance trades it, its ticker is the stem plus "B",
and the stem is a US listing in EVERY_US_LISTING (NVDAB, GOOGLB, MSTRB, SOXLB, SOXSB, SPCXB, ANTB, CRCLB, EWYB, NBISB,
SKHYB, SNDKB on the 12-14 board). Each one is labelled with the stock it tracks and can be hidden. Tokenised shares are
left out of the board's counts and dollars, its movers, its heat map and Explosive's coins (boardTotals, fromCoins).
GAIB is not one (GAI is not a US listing), and neither are BNB or ARB (both on Coinbase).

Dividends, "Petrobras twice". This was not a duplicate. PBR is the common ADR and PBR-A the preferred ADR: two
listings, $15.56 and $13.81, with 1-year total returns of +39.4% and +31.9%. Petrobras pays both classes the same
amount. The cause is the listing master (Nasdaq Trader): it gives both classes one name. The same happens in the 2 other
ADR pairs (Bradesco BBD/BBDO, Cemig CIG/CIG.C) and in about 35 US share-class pairs (BF.A/B, BRK.A/B, GOOG/GOOGL, FOX/FOXA,
HEI/HEI.A...). Fix at the source (listingsDefault): classNames writes the class into the name. It uses a hand list for
the 3 ADR pairs, else the class letter in the ticker, else the ticker. Removing a row would have dropped a real listing.

Dividends, O3 (split after the read). Confirmed failing first: a 2-for-1 after the read showed 8.0% (4.0% true). The read's
own last close (dividend_profiles.months, last bar) is now compared with the day's close. At a split-like ratio (1.45 or
more either way) the row's yields are blank ("split since the read? re-reading"), and so are Regular yield and the drawer.
No dividend_marks row is written from that row, and the collector reads it again first. A fall of 31% or more between
reads also trips this rule; it only blanks the yields until the next read. 3-for-2 trips it (1.5). Existing marks are not
touched. Not checked: whether any existing dividend_marks row was written on a broken basis (needs the database). Query:
marks whose yield_t is 1.45 times or more the next month's yield_t for the same symbol.

Crypto, O4. writeTally now judges once. It judges when the judge day has come and every hour before 2027-03-07 00:00 UTC
is graded or given up, or 4 days after the judge day at the latest. It judges on those hours only, stores judgedAt with
the verdicts, and later runs return the stored tally. The entry, the verdict rule and the bar are unchanged.

Explosive, O5. v2ForwardTally uses the first 26 graded weeks; weeksGraded still counts them all.

Page weight, measured on the deployed site before the change (words; phone px): exploder/all 110,461; 85,059.
exploder/board 42,125; 77,128. report/all 13,090; 41,945. report/scoreboard 13,055; 20,794. sources/all 24,132; 18,290.

Changes:
- .desk-capped is positioned. Before, sr-only spans escaped the scroll box and stretched the document. Injected on the
  deployed page, this alone took exploder/board from 77,128 to 4,296 px and exploder/all from 85,059 to 15,152 px on a phone.
- In Everything, Explosive, Report and Sources open the default sub-tab and draw the other sub-tabs as "Show …" (View,
  using bets4's defer) or as folded cards (DeskCard), built on open or on a search hit.
- The Explosive board draws 30 rows first (was 150, about 27,000 words).
- Most likely to explode next and Just happened moved into Most likely to move, and What moves stocks most into Research.
  All three were on every sub-tab.
- The Scoreboard scrolls inside its box.

Expected after deploy: exploder/board about 13,000 words; exploder/all and sources/all at about the default sub-tab's
weight. Not measured on a build: the live check after merge is the measure.

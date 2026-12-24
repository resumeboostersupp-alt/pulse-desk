# tabs39 audit, round 8 of the tab and table track (2026-12-24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main with tabs38.
Started from research/tabs38/audit.md's ranked list and the brief's six items, ranked by value (a figure sooner or
more trusted first).

Method. As in rounds 1 to 7: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket and
fetch guard, the browser refusing every host but 127.0.0.1), one dev server, stopped by its pid at the end. Server
functions answer 500 unless a fixture is named; fixtures are made up and labelled "fixture" (four revenue rows, twelve
LEANS UP calls with their rule's record, eighty running price flags). Each "before" was drawn with the base version of
the one changed file put back for one load. Bet tabs and the economy tab were not opened locally. Live figures come from
live-check artifacts (downloaded with gh); the live site was not opened from this machine. Shots, fixtures and walk
records: patches/tabs39-walk/ (outside the repo); tools: keep/tabs39-walk-tools/.

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | setups/revenue ("Revenue jumped, price did not") shows the last figures read in about a second, then checks the SEC for newer filings | the page waited on the full read, which asks the SEC for every company due a re-read (up to 48) inside a 14 s budget: 12.9 to 15.3 s in earlier live checks on the first visit of a day | the page first asks for the stored copy (one database read, no SEC or price request), draws it with "Shown from the site's stored copy; checking the SEC for newer filings…", then the full read replaces it; a stored answer never replaces a newer one, and an empty store shows nothing early | local, 375 px, the full read held 12 s on purpose (walk.mjs SLOWFN): first figures 13.7 s -> 1.7 s (before/after-rev-*.png); tests: the stored read asks no source (a refusing fake for each) and returns exactly what the full read stored, a month later too. Outside requests unchanged: the full read is the same call as before |
| 2 | Today: every LEANS UP call says how far its rule is trusted ("Rule not tested yet · judged by …") on a phone | each call's line read "Reading: Buy signal · Indicator rule · Rul…", cut in one line (key shot today@phone, run 51528287152) | a Buy reading beside its LEANS UP badge no longer repeats "Reading: Buy signal"; the line may take two lines, still clipped inside the card | local, twelve fixture calls carrying the live note's words: 375 px the rule's record now visible on every call (after-today-*-375-el.png), card 1,243 -> 1,454 px; 1440 px unchanged at 613 px |
| 3 | A stock's "Where prices are heading" on a phone leads with the answer ("No tested direction reading") and opens why with one tap | the Direction part drew its three-part says / means / trust (about a third of the 1,038 px block, markets:stock@phone, run 51528287152) | the answer sits on the Direction label's line on a phone, as the market state already does; the three parts open with "Show why, and the test behind it"; a computer is unchanged | source and test (the block reads a server store; the market page was not drawn locally) |
| 4 | The CCL header's earnings chip reads in one line on a phone | "Next earnings: none on the calendar ahead (read Dec 18)" wrapped to two lines inside a round pill (key shot ccl-1d@phone, runs 51513720952 and 51528287152) | "Next earnings: none ahead (read Dec 18)", 39 characters; the chip's corners are rounded-2xl, so a one-line chip still reads as a pill and a long dated line that must wrap gets a box that follows its text | test (the words and the class); the chip itself shows in the next live check's ccl key shots |
| 5 | Under $10 › Price flags: the "Flags still running" table keeps its header in view (table item) | about 200 running flags (live check) in one tall table; scrolled 1,200 px down, the header was 1,200 px above the screen | the table scrolls in its own box (75% of the screen) with a sticky header over the frozen Stock column | local, 80 fixture flags at 1440 px: header offset in its box 0 px after 1,200 px of scroll (before: -1,200 px, off screen) (before/after-flags-1440.png) |
| 6 | Options: "Unusual options" and "Big and unusual calls" (150 rows each in the live check) keep their header in view (table item) | page-long tables, header scrolled away | each scrolls in its own box (75% of the screen) with a sticky header; the plain "how to read a row" lead and the note under it stay outside the box | test; not drawn locally (no options fixture) |
| 7 | Challenge › "Every pretend trade" (up to 400 rows) keeps its header in view (table item) | header scrolled away inside the fold | its own box (70% of the screen), sticky header | test; not drawn locally |
| 8 | The table audit counts what is really pinned | table-audit.py missed the shared `.dt` class (styles.css pins its header), so the swing and Bollinger tables read as unpinned | `.dt` tables count as sticky; a new "boxed" count (a table in its own max-height box) | sticky 69 -> 71 and boxed 25 -> 28 on the new count (58 on last round's count) |
| 9 | Weather › Ladders on a computer: a station whose only day is decided is one short card, not an empty box beside its neighbour | the first live photo of the Weather card (key shot weather-pick@wide, run 51549368103) showed Chicago Midway's card, its one day folded as "all but decided", stretched to the height of Miami's open card (about 600 px of nothing) | the two-column grid aligns cards to their top (items-start); the open card is unchanged | source and test (bet tab: not opened locally); shows in the next weather-pick@wide |
| 10 | The weather-pick key shot photographs a pick on a phone too | the same run's weather-pick@phone showed Chicago Midway's folded line and no pick (the selector found the first pair in the page, inside the closed fold) | the shot scrolls to the first pair that is drawn (`[data-pick-pair="Weather"]:visible`) | a Playwright check on a page with a folded pair then a drawn one: the old selector found the folded pair, the new one the drawn pair; test |
| 11 | Every tabs38 claim the live check could see is confirmed on the deployed build (brief items 1 and 5) | run 51528287152 (b29799d6): moved:record/edge at both widths; markets:stock@phone 16,447 px; dividends/all@phone 12,340; markets:fund and markets@phone 12,357; four loads over the phone budget; Policy reports 49 of 49 | run 51549368103 (e0239900, tabs38 deployed): no "moved" line; markets:stock@phone 13,823 px (tabs38 expected about 13,800); dividends/all@phone 9,604; markets:fund@phone 10,033; markets@phone 10,013; weather/ladders@phone 7,158; one load over the phone budget; Policy reports 0 of 49; the quiet note a strip on the bottom bar (quiet-today@phone); the scorecard's figure named once (track-record-scorecard@phone); Today's twelve calls in two columns (today@wide) | live-check artifacts in patches/tabs39-walk/live-51528287152 and live-51549368103 |

## Tables audited

table-audit.py (keep/tabs39-walk-tools) over src/components: 319 tables in 141 files; 30 WideTable, 280 scroll
sideways, 71 with a sticky header (69 before this round on the corrected count), 28 boxed in their own scroll (25),
7 sort, 237 set figures in mono, 28 with a frozen first column. Tables of 3+ columns with no right-aligned header: 13,
all text tables on reading their cells (model health's states, halts' times and reasons, the analyst and insider board's
words, the board's signal list, the edge page's verdicts, NFL's parts, the bets strategy families, the explosive assets'
kinds, model sources, the squeeze watch's shared class, market-extra's sort header): no figure column to align, so brief
item 6's right-alignment half is honestly done. The long tables the live check counted (rows on the wide pages):
options/activity's forward test 400 and sources/use 400 (both already boxed and pinned), swing/record 400 and 160
(`.dt`, pinned), props/all 313, exploder/research 303, screener/history 300, challenge's trades (item 7), cheap/price's
flags 204 (item 5), options 150 twice (item 6). As-of lines: each changed table already carried one (the flags' nightly
closes, the options read time, the account's "written by the collector as it acts").

## Live checks read

Run 51528287152 (06:51Z, build b29799d6, before tabs38): AMBER, 0 failing, 53 to look at; quiet sweep 49 of 49 clean;
Policy reports 49 of 49 (eval from the index bundle); moved:record/edge at both widths; four phone heights over 12,000.

Run 51549368103 (09:05Z, build e0239900, tabs38 deployed): AMBER, 0 failing, 57 to look at.
- Brief item 1: confirmed, every tabs38 item the check can see (upgrade 11 above). Phone heights over the budget: 4 -> 1.
- Brief item 2, markets:stock@phone 13,823 px: the open sub-tab is 4,431 px (was 7,075), then the chart's Catalysts
  part 2,224 px (price chart files, left alone), What the evidence says 1,876 px (already three families on a phone),
  Key figures 1,530 px (every figure read for a decision; not folded) and Where prices are heading 1,038 px (upgrade 3
  takes its direction part to one line). It stays over 12,000 until the Catalysts part is folded with the chart's owner.
- Brief item 5: Policy reports 0 of 49 pages (49 of 49 before): tabs38's package.json sideEffects fix holds in the
  built bundle, so no bundle search for "jitless" was needed.
- Key shots (20 of 20 photographed): weather-pick is new. Its layout (layout only, as briefed): the card's "Crowd pick" and
  "Our pick" sit side by side at 1440 px with our pick outlined, the price's range beside it, the "Pick with the better
  record" line and the honest live line under them, then the ladder table with right-aligned Crowd and Ours columns:
  readable and balanced. Two faults, both fixed here: the folded neighbour's empty box at 1440 px (upgrade 9) and no pick
  in the phone photo (upgrade 10). CCL 1D/5D: the earnings chip still wraps (upgrade 4 is not deployed yet). Today:
  every call's line is cut at "judged b…" at 1440 px too, so upgrade 2 helps both widths. Kalshi bet panel, site status,
  screener: fine.
- Quiet sweep: 49 of 49 clean at wide; no slow pages.
- Still listed: four "missing-section" lines from the generated site map (record/all's edge section moved to the report
  page; swing/all and undervalued: three headings): see Skipped.

## Tests

tabs39 suite: 7 tests (src/lib/tabs39/tabs.test.ts through scripts/tabs39-suite.test.mjs), each with its own positive
control where it measures (the stored revenue read is checked against a fake that refuses every source; the full read's
asking is checked first). On origin/main e0239900 (tabs38 merged) with the first commit: every test file that reads or
greps a changed file, every scripts/*.test.mjs, test-list, test-figures, the ledger test and the tabs39 file (265
files), in batches of 10 with absolute preload paths: 1,700 pass, 0 fail normally and 1,700 pass, 0 fail with
clock-ahead. After the second commit (desk.tsx, key-shots-lib.mjs, tabs38's test): the 61 files that read desk.tsx or
the key-shots scripts, plus tabs38 and tabs39: 518 pass, 0 fail each way. Before the rebase (the same changes on
tabs38's hand-back): 259 files, 1,672 pass, 0 fail each way. Narrow tsc on the 14 changed .ts/.tsx files: exit 0.
scripts/fetch-guard.test.mjs is in every run. Rebased onto 30f7fa1f (sig4 merged; no shared file): tabs39, tabs38, test-list, test-figures, the ledger test, key-shots-lib, the tabs39 and sig4 suites, fetch-guard and revenue-lag: 54 pass, 0 fail each way. CI on builder/tabs39 (the two code commits, bc62c392): run 51554248102 passed (safety, four test shards, build, check).

## Not verified

- Items 3, 4, 6, 7, 9 and 10 were changed by source and tests only (9 and 10 show in the next live check's
  weather-pick shots, 4 in its ccl shots); item 1's timing is local with a held fixture (the live
  first-visit-of-the-day timing shows in a later live check's settle time for setups/revenue).
- Item 2 adds a second line to each call on a phone (211 px on twelve calls): the rule's record is the part that
  carries trust, so it was judged worth the height.

## Skipped (low value this round, or another builder's)

- The command palette's site map (src/lib/site-map.ts, generated 2026-12-14) still lists "Do we have an edge?" under
  Track record and three other sections no longer on their page (the live check's four missing-section lines): the file
  is generated from rendered pages, and a local build with every source refused would drop data-dependent sections.
- Key figures (1,530 px of markets:stock@phone): every figure there is read for a decision; not folded.
- crypto/sentiment's 34% empty cells (Experts and Change): the empties are honest ("none", "one reading", no earlier
  record yet); hiding them would hide that.

## Next round, ranked

1. Read the next live check after tabs39 deploys: the weather-pick photo shows a pick at both widths and no empty box
   at 1440 px; the CCL chip in one line; Today's lines show "Rule not tested yet · judged by 2027-06-30" whole;
   setups/revenue's settle time on the first visit of a day.
2. markets:stock@phone (13,823 px): the chart's Catalysts part (2,224 px) with the price chart's owner, the last part
   that keeps the page over 12,000.
3. The generated site map (src/lib/site-map.ts, 2026-12-14): re-run scripts/site-map.mjs against the deployed build
   or a preview so the palette stops offering four sections that moved (record/all's edge table first).
4. The options tables' phone layout: the two 150-row tables now scroll in a box both ways on a phone; a card row or a
   frozen Stock column would read better.
5. Tap targets: swing/record@phone has 1,349 controls under 44 px (ticker links in the .dt tables, 17 px tall).

## Changelog lines

- fix: Revenue jumped, price did not shows the figures the site already keeps at once, then checks the SEC for newer filings, instead of a blank wait of up to 15 seconds on the first visit of the day. (tabs39-a)
- fix: Today's LEANS UP calls on a phone show how far each rule is trusted (for example "Rule not tested yet"), which was cut off after three letters. (tabs39-a)
- fix: On a phone, a stock's "Where prices are heading" gives its direction answer in one line, with why one tap away. (tabs39-a)
- fix: A stock's header says "Next earnings: none ahead" in one line on a phone instead of a two-line chip. (tabs39-a)
- fix: The running price flags, the two unusual options tables and the challenge's trade list scroll in their own box with their column names kept in view. (tabs39-a)
- fix: On a computer, Weather's ladders no longer draw a station whose only day is decided as a tall empty box beside the next station. (tabs39-a)

# tabs34 audit, round 3 of 5 of the tab track (2026-12-23)

Owner 2026-12-22: "Upgrade every tab as well"; 2026-12-23: "do that at least 5 times and make sure you get meaningful
upgrades each time". Base: origin/main d4aa0d11 (tabs33-a and its changelog). Started from research/tabs33/audit.md's
ranked list and brief item 0.

Method. As in rounds 1 and 2: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a loader
guard; the browser blocked every host but 127.0.0.1 and counted what it blocked), walked at 1440 and 360 px. Server
functions answer 500 unless a fixture is named: the price board (round 1's made-up quotes labelled "fixture", also served
as the fast lane's /api/quotes?board=all), and two made-up answers for this round, labelled as fixtures in their own
text: a Site status view (30 stores, 20 needing a look, 40 scheduled checks, 3 late) and an empty Track record
scorecard. A second dev server on the base commit (tabs33's tip) drew the "before" shots of the same fixtures. Bet tabs
were not opened locally (RELAUNCH-COMMON). Live figures come from the stored live check of build fdadcb34 (run
51247411556, 2026-12-23 04:42 UTC, 522 loads; its job log). Screenshots and walk records: patches/tabs34-walk/ (outside
the repo), `before-*`, `after-*`.

## Item 0: the grok.com request on every page load

What it was: every HTML page the site serves carried `<script src="https://grok.com/grok-app-builder/extensions.js"
defer>`, the hosting template's "Created with Grok" banner script. It was added by the template's head injector
(scripts/grok-pwa-shared.mjs, `grokExtensionsHeadTags`), run on every document by the Nitro middleware on Vercel
(server/middleware/grok-pwa.ts) and by the Vite plugin in development (scripts/grok-pwa-plugin.mjs). It was on unless an
environment setting (`VITE_GROK_EXTENSIONS=0`) turned it off. Why: the project was scaffolded in Grok's app builder, whose
template adds its own banner to every app. The site never documented or showed the banner (no mention in the pages, the
README or the privacy words), so it is not a deliberate feature; it told an outside host about every visit and fetched a
third-party script on every load (522 of 522 loads in the live check). The earlier guess (backlog B23, "token issuer in
gate-session") was wrong: gate-session only names grok.com as an OAuth issuer string and makes no request on a page load.

What changed: `readGrokExtensionsEnabled()` now always answers false, so the script is never added, and any baked copy is
stripped (the template's own strip path). The setting can no longer turn it on. Same file: the installed app's name
(manifest and the iPhone install page) was "Grok App" on any host that is not a grok.me address, so a phone's home
screen icon read "Grok App"; it is now "Pulse Desk".

Evidence (local, the same page on both servers): before, the served HTML held the script tag and the browser asked
grok.com once per load (walk: `outside: {"grok.com": 1}` on every page); after, no grok.com in the HTML and none asked
(`outside` lists only va.vercel-scripts.com, Vercel Analytics' development script, which in production is served from
the site's own /_vercel/insights path). Manifest: `"name": "Grok App"` → `"name": "Pulse Desk"`.

## Upgrades (before → after)

| # | Tab | What the owner can now do or trust | Before | After |
|---|---|---|---|---|
| 1 | Every page | Open any page without the browser telling an outside host (grok.com) about it or fetching its script | One request to grok.com per load (live check: 522 of 522) | None (local: `outside` has no grok.com on any page walked); item 0 above |
| 2 | Phone home screen | See the site's own name on its icon | Manifest name "Grok App" on the Vercel address | "Pulse Desk" (manifest and the install page) |
| 3 | Live | Read Bitcoin's and Ether's price the moment the page opens | The two coin tiles read "–" / "no price yet" until Coinbase's socket or summary answered (live check: 3.3 s; locally, with outside hosts refused, never) | The tiles take their first price and trade time from the price board every tab already reads (fast lane); a streamed tick or Coinbase's summary replaces it as soon as it is newer. The change figure waits for Coinbase, because the board's change is from Yahoo's previous close and the tile's is over 24 hours. Shots: before-tiles-live-1440-el.png, after-tiles-live-1440-el.png |
| 4 | Cheap stocks, Explosive (Today's 10, the big-move list, the board, this week's list, the closes-only list), Swing (track record), Under $10 (setup parts) | Tell a failed read from a list that is not built yet | A failed read said "Today's 10 is not built yet" with "The database did not answer." under it; "No board has been built yet (…)"; "No candidate written yet."; "Nothing is stored yet" | One shared line, the same words everywhere: "! Today's 10 could not be read just now; reloading the page asks again." The server's own words are in the hover title, not the text. Shots: before/after-failed-tab_cheap_v_today-360, before/after-failed-tab_exploder_v_board-360 |
| 5 | Screener (opportunities, scans, every stock), stock pages (analysts and insiders, What people are saying), Equity and Crypto "What people are saying", Today's sentiment summary, Cheap stocks' lists, the screen history | Read a failed list in plain words instead of a raw server error | The server's error text printed in the page ("The list could not be read: connect ECONNREFUSED …", "Sentiment: not available just now (…)", "Not available here: …") | The same shared line; the error text moves to the hover title |
| 6 | Every page (speed) | Open any page with less code fetched first | Thirteen parts drawn on one tab each were in every page's first chunk: market sentiment gauges, hazards, crypto mood, the listed directory, the entry spread table (with its 42 kB results), analysts and insiders, trading halts, revenue lag, rates, holdings, insider filings, company fundamentals, the screen history | Each is a thin door that fetches its body when its tab draws it, with a same-size placeholder. desk.tsx's first chunk, like-for-like local bundle: **1,342,110 → 1,187,799 bytes (−11.5%)**; shipped first chunk (CI build logs) **5,581.95 → 5,441.40 kB, gzip 1,586.58 → 1,549.47 kB** |
| 7 | Command palette (every page) | Search sections without being offered last week's NFL games and one day's weather stations | The palette offered "MIN at NE", "NO at CARdivision game", "Chicago Midway, daily high" and five other stations from the 2026-12-14 site map | They are left out of what the palette offers (SITE_SECTIONS), and scripts/site-map.mjs leaves them out of the next generated map (datedHeading, the live check's own rule). 1,005 sections offered, none a matchup or station |
| 8 | Crypto › What people are saying | Read the coin list without a column of "none" | Experts said "none" in almost every coin row (the experts' parts are option traders, short sellers, insiders and futures funds; coins have few), which made 33.8% of the page's cells empty in the live check | When no name on the list has an expert reading, the Experts column, its change column and its sort are left out, with one line saying why. Stocks are unchanged (they have readings) |
| 9 | Track record › How good are our predictions? | Get the scorecard's answer before reading the table | A table of eight chances with miss scores "0.189 vs 0.178" and the verdict in the fourth column | One line first, counted from the rows' own standings: "Of the 8 chances the site shows: 2 beat the figure they have to beat, 3 did worse than it, 3 have too few graded rows to tell." The verdict ("the exchange's price has been closer") is the second column; the score header says which number is which ("ours vs that figure"). No figure is new |
| 10 | Sources › Site status | Scan what needs fixing on a phone, and see late scheduled checks at once | Every store needing a look drawn in full, and every scheduled check (late and on time) in one list. Made-up view (30 stores, 20 to look at, 40 checks, 3 late): 9,679 px at 360, 5,395 px at 1440 | A phone starts with the five stores most in need (the list is already worst first) and "Show all 20 stores that need a look"; the late checks are listed alone, the on-time ones behind "On time · 37 checks". Same view: **4,855 px at 360 (−50%)**, 4,629 px at 1440 (−14%). The live check measures the real page (13,722 px at 360 on 04:42) |

### Shipped bundle sizes (CI build logs, `.vercel/output/static/assets/routes-*.js`)

- Before (tabs33's CI build, run 51260417114, the base of this round): **5,581.95 kB, gzip 1,586.58 kB**.
- After (this branch's CI build, run 51269088216 on builder/tabs34): **5,441.40 kB, gzip 1,549.47 kB** (−140.6 kB raw,
  −37.1 kB gzip, −2.3%). The base differs by audit13's merged commits (on main, not on tabs33's tip), which this round
  did not touch; the like-for-like local bundle above (−11.5% of desk.tsx's chunk) is the cleaner measure of this change.
  Most of the shipped chunk is outside desk.tsx's own imports (the router, server-function stubs, packages), which the
  like-for-like measure leaves out.

## Brief items not done, and why

- 6 (buy/record settles at 5.4 s): not reproducible here. The page reads one stored picture (loadTopPicks → the kept
  `picks-view` kv row, rebuilt only when over an hour old); every Buy view uses the same read, and in the same live run
  buy/record took 4.3 s on a phone and 6.5 s wide while buy/stocks and buy/coins took 4.3 s. One sample each; a server
  timing of loadTopPicks (kept vs rebuilt) is needed before changing anything. Ranked below.
- 7 (the phone bottom bar's cut fifth label): the bar is drawn in src/components/desk.tsx, which ownerdec1 changes this
  round (the Weather pick). Not touched. Ranked first below.
- 2, the rest: the bigger first-chunk parts (macro results 80 kB, factor and entry results, the free-sweep cards,
  Today's digest) are imported by desk.tsx itself, so they wait for desk.tsx to be free.
- 4, the rest: cheap/price, screener/unusual and board/all need their data to measure; Site status is done (10).
- 5: the map cannot be re-generated with data from this Mac (it renders pages against a server with data); what the
  re-generation was for (no matchups or stations offered) is done (7), and the script leaves them out next time.
- 8, the rest: board/scoreboard and report/scoreboard (13.9%) already hide their hit-rate and baseline columns when
  every row lacks them; what is left are rows not graded yet, which have no figure to fill. fx/context (13.6%) is the
  shared ExtraTable's positioning column (only the euro and the yen map to a CFTC report); a per-column rule for that
  shared table belongs with its owner. Not changed.
- 9: the Weather pick line is on a bet tab (not opened locally) and in ownerdec1's files; the models8 scorecard was read
  from its results file and drawn as a source check (9). The Track record page itself could not be drawn with fixtures:
  see data faults, 2.

Deliberately skipped as low value: the installed app's splash colours (#000000 in the manifest); restyling the coin
tiles' change while seeded.

## Data faults for the audit track (not changed here)

1. Many server functions return `error.message` raw as `unavailable` (screener-every, analyst-insider, cheap-breakout,
   explosive-*, under10-*, sentiment and more): the pages no longer print it, but the hover title still carries it, and
   a raw database error can name a table or a host. A plain sentence on the server side would be safer.
2. Track record: when the record read (loadRecord) fails, the page says "Loading the record…" for ever (desk.tsx
   RecordPage: `if (!result) return …Loading the record…`; a failed read leaves result null). Needs the shared failed
   line; desk.tsx was off limits this round.
3. The live check's completeness counts "none" in a Flags-like column only when the header matches OPTIONAL_COLUMN;
   the coin list's "none" Experts cells were real empties and are now gone, but the stock list still shows "none" for
   names with no reading (correct, and counted).
4. Round 2's list still stands (insider-trades gate, BGSC coin reads, macro-extra lateness, dividend profiles, Kalshi
   grading backlog, the buy/record timing above).

## Tests

New: src/lib/tabs34/tabs.test.ts (9 tests), run by scripts/tabs34-suite.test.mjs: the failed-read words and every list
that uses the shared line; the coin seed (price and trade time only, never over a held price, no future trade times);
the lane's last whole board and its listeners; the palette's offered sections hold no matchup or station; the thirteen
doors and the desk's unchanged imports; the coin sentiment column rule; the scorecard's lead line and column order; Site
status's phone list and folded on-time checks. Changed: scripts/grok-pwa-plugin.test.mjs (no extensions script, even
when the setting asks; the manifest and install page name "Pulse Desk"); the tests that read the thirteen moved
component files now read the `-body` files (analyst-insider, dataaudit9, plain-read and plain/converted, tabs9, tabs16,
tabs26, tabs27, tabs28, tabs31, uiux3).

Checks: 99 test files (every test that reads a changed file, plus test-list, test-figures, the uiux3 a11y scan and the
tabs34 suite): 902 pass, 0 fail, 4 skipped, normally and under scripts/clock-ahead.mjs. Narrow tsc over all 64 changed
.ts/.tsx files (tests included): exit 0.

## Not verified

- Nothing ran on the deployed server. After deploy the live check should show: no grok.com in "Requests the pages made
  to outside hosts"; Live's settle time without the BTC/ETH tail; the crypto/sentiment empty share; Site status's phone
  height; and layout shift on the thirteen lazily loaded parts (each has a placeholder of about its height).
- The coin seed needs the fast lane (REALTIME_FAST_LANE) on, as it is in production; with the lane off the tiles wait
  for Coinbase as before.
- The Site status and scorecard shots use made-up views; real heights come from the live check.
- Bet tabs and the Weather pick line were not drawn locally.

## Next round (ranked)

1. desk.tsx, once ownerdec1 has merged: the phone bottom bar's cut fifth label; Track record's endless "Loading the
   record…" on a failed read (data faults 2); lazy-load desk's own big imports (macro results 80 kB, factor and entry
   results, the free-sweep cards).
2. buy/record: time loadTopPicks on the server (kept picture vs a rebuild) in the live check before changing anything.
3. Long phone pages with data: cheap/price 13,710, screener/unusual 13,310, board/all 13,377 (top rows + Show all).
4. A plain-words `unavailable` on the server side (data faults 1), so the hover never carries a raw database error.
5. fx/context and the shared ExtraTable: a column with no figure on most rows says so once instead of a dash per row.
6. Re-generate the site map against a preview with data, now that it leaves matchups and stations out.

## Changelog lines

- fix: Pages no longer load a script from grok.com on every visit (the hosting template's banner, never shown or documented): no outside host hears about a page view and every page fetches one script fewer. (tabs34-a)
- fix: Added to a phone's home screen, the site is named Pulse Desk instead of "Grok App". (tabs34-a)
- fix: On Live, Bitcoin's and Ether's tiles show their price the moment the page opens, from the price board every tab already reads, instead of a dash until the coin feed answers. (tabs34-a)
- fix: A list whose read failed says so in one line everywhere ("… could not be read just now; reloading the page asks again.") instead of "not built yet" or a raw server error, on the Cheap, Explosive, Swing, Screener, sentiment and stock pages. (tabs34-a)
- fix: Thirteen parts drawn on one tab each (sentiment gauges, hazards, crypto mood, the listed directory, the entry spread table, analysts and insiders, halts, revenue lag, rates, holdings, insider filings, company figures, the screen history) load when their tab opens, so every other page's first load is lighter. (tabs34-a)
- fix: The command palette no longer offers one week's NFL games or one day's weather stations as sections. (tabs34-a)
- fix: Crypto's "What people are saying" leaves out the Experts column when no coin has an expert reading, instead of "none" in every row. (tabs34-a)
- feature: Track record's "How good are our predictions?" opens with its answer (how many shown chances beat the figure they have to beat, did worse, or have too few graded rows), with the verdict as the second column. (tabs34-a)
- fix: On a phone, Site status starts with the five stores that most need a look, and lists late scheduled checks alone with the on-time ones folded. (tabs34-a)

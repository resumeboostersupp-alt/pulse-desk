# backlog: open findings from earlier studies (2026-12-14)

Owner, verbatim: "Please implement any findings we haven't done yet from previous studies as well".

Swept: every study and hand-back note in the builders' research folder (debug2, debugall, uiux7, tabs1/2/3, watch,
assets2, charts, plainread, dataaudit2/3/4, data-audit-2026-12-12, datafound, insights-2026-12-12, sources2/4, feeds5,
tiingo-terms, advantage-map, betsmedia4, betsread, betsnext, sentiment3/4, u10explode, explode-research, models5/6,
catalysts4/5, smalldeals, dividends-resume, bbsqueeze, shortages, realtime) and this repo's research/ notes (uiux5,
bugsweep3, nav2, audit-markets-tabs, audit-bets-sports-weather, markets-fixes-part2, dataaudit3, feeds4, marketstack,
free-data-sources, unturned-stones, api-audit, backend-plan, unlock-verdicts, owner-keys, betsmedia3, model-audit,
audit-model-tests-plumbing, edge-ledger, signal-catalog, next-tests, explosive4, congress4, picks, swing2, levels,
beat-the-crowd), the run log's open / owner-decision lines and the test ledger's "not yet run" entries.
Status was checked against the code on builder/integrator 1b5e24d8 (everything shipped plus the release in CI), not
taken from the notes. Line numbers are the note's, approximate.

## What most of it came to

Most findings have shipped: dataaudit2 W1-W8/M1-M15, dataaudit3 B1-B7, dataaudit4 M1-M15 (bar M7, M9-M11), the
2026-12-12 data audit W1-W15 and nearly all its M items, datafound stages A-C, bugsweep3 A1-A10 and most of section B,
the markets-tabs and bets/sports/weather audits C/H/M/L, uiux7, tabs2, plainread, assets2, most insights builds, the
free-data top 40. These are not repeated below.

One finding the coordinator should know: at the sweep (1b5e24d8) several delivered rounds were not on
builder/integrator. After the rebase onto 3edb2b4f, betsnext (settle sentence, grading job, migration 0109), catalysts5
and models6-a (F1, F5, F11, Bollinger squeeze results) ARE in; still not in: charts a/b/c (only on builder/charts;
charts-c does not `git am`), sentiment4, dividends2 stage B, realtime-c (/api/bet-quotes). Their notes' "delivered"
items read OPEN in the code until merged.

## Backlog items (no queued round owns them): implemented in this round unless marked

| # | Source | Finding | Status on 1b5e24d8 | This round |
|---|---|---|---|---|
| B1 | data-audit-2026-12-12:88 (C10) | Developer text "npm run universe:update ... backtest:screens" on Find stocks › History | OPEN (desk.tsx) | stage A |
| B2 | data-audit-2026-12-12:87 (C9) | "1 games graded" (NFL), "1 of the top tenth were left out" | OPEN (nfl-desk.tsx, desk.tsx) | stage A |
| B3 | dataaudit2:44 (M5) | Site map still says "stand to benefit from a shortage" after the heading was renamed | PARTIAL (site-map.ts) | stage A |
| B4 | tabs3-completeness:101-116 | Dashes left where a plain word is known: Futures CFTC positioning (not in the report), Crypto dev no package / no repo | PARTIAL (macro-markets.tsx PosCell, crypto-dev.tsx) | stage A |
| B5 | tabs1-review:167 | Stale banner when a feed is past its age rule: only Options has one | PARTIAL | stage A (shared banner) |
| B6 | bugsweep3:59 | net-tally "last hour" spans two clock hours | OPEN (net-tally.server.ts) | stage A |
| B7 | tabs1-review:245-255 | A missing /assets file answered 404 is cached a year | PARTIAL (reload prompt exists, no no-store rule) | stage A |
| B8 | brief (tabs3 12-14) | Scoreboard: ~106 of 116 tests show no count; count estimates rows by detail->>'registerId' with an expression index after a size check | OPEN | stage B |
| B9 | brief (tabs3 12-14) | FX: AMD, AOA, AZN, BAM, CNH, CNHJPY, ERN have no stored daily closes | OPEN | stage B |
| B10 | congress4-design:107-111; register 2026-12-12-congress-lean-forward | Congress lean weekly forward record: the tab says "no rows yet"; writer and grader never built | OPEN | stage C |
| B11 | feeds4:122 | Volume spikes found only on the $1B list | OPEN (volume.functions.ts) | stage D |
| B12 | tabs1-review:170 | Sortable columns on Politicians' trades and Chart patterns | OPEN | stage D |
| B13 | tabs1-review:124 | NFL props: player search, one game open at a time | OPEN (props-week.tsx) | stage D |
| B14 | tabs1-review:84 | Crypto rows: seven unexplained driver chips; one "drivers N of 3" cell | OPEN (coin-drivers.ts) | stage D |
| B15 | audit-bets-sports-weather:101-102 | Economy: "releases this week" filter; ladder as a chance curve | OPEN (econ-calendar.tsx) | stage D (filter) |
| B16 | realtime-design:13 | Three different "live" thresholds (60 s / 90 s) | OPEN (stream-hub.ts, desk.tsx) | stage D |
| B17 | uiux7-bc:29-30 | Top-ranked rows are buttons, no sortable headers or links | PARTIAL | stage D if time |
| B18 | realtime-design:11,74,136 | Live "Now" cells on stored-close pages; board subscribes by viewport; bets live read touches the DB | OPEN | not this round: large; best as a realtime round (revisit 2026-12-21) |
| B19 | congress4-design:66 | Insider Form 4 confirming chip on congress lean rows | OPEN | after B10 if time |
| B20 | shortages-design:198 | Critical-minerals rows: awards, import reliance, controls | PARTIAL | after stage D if time |
| B21 | bugsweep3:62 | Symbol that always fails is retried every run (price adjustments) | OPEN | stage A |
| B22 | levels-and-card:440; plumbing L3 | Dead recommendAsset and unused outside/metaculus.ts | dead code | stage A (delete if nothing imports) |
| B23 | watch-findings:28 | One request per load to grok.com (token issuer in gate-session) | UNCLEAR: intended by the gate's design? | owner/integrator question |
| B24 | explode-research:171 | Citation check and display-rights table | research, not code | nextlevel |

## Routed to the round that owns them (a line was appended to each brief)

- betsnext: halted "most traded" Kalshi lead (debug2:33); one-venue settle sentence, city labels, same layout, v6
  matcher, grading job, Polymarket past-end state, per-card read age, flat grey sparkline (betsread/betsnext notes:
  in builder/betsnext, unmerged); Polymarket day-change basis (dataaudit4 M7); kalshiMarkets read failure shown as
  "none" on the event board (debugall:55); power de-vig shown beside US lines with the untested badge (insights 4a.2,
  model-audit:24; register 2026-12-12-devig-two-way-history not yet run); KPI row on Kalshi (uiux5:123).
- models (models6-9): models6 audit F1-F16 (models6-a unmerged), bb-squeeze tests unrun, swing intercept / split
  universe / squeeze isotonic (model-audit), 17 signal-catalog tests not run, datafound J2/J4/J6/J8/J10, f1 feature
  additions, ranges forward records (insights gap1), drift alarms (unturned #9), Scoreboard stores beyond counts,
  cross-venue consensus entry (dataaudit2 Adv1), advantage-map combos 1/3/5/6/7.
- sentiment4: rule-text queries, one search per story, GNews shared DB counter, 13D/13G in experts, injury/line-up
  items on bet cards, news headlines linked to bets, second stance batch after 2026-12-20, mood gap.
- catalysts5: catalysts5 code not on the integrator; catalyst chips in plain words; Fed blackout calendar
  (sources4 #7); dilution brief.
- weather: ensembleTemps failure read as "none" (debugall:55); mesonet climate history; Tomorrow.io recorder;
  NWS discussions on weather cards; Open-Meteo skill checks; new weather-correction entry (models6 F14).
- filings: SEC fallback User-Agent with an example address (api-audit OD6, market.functions.ts loadGrowth);
  sec-figures index; revgrowth later-quarter writes.
- charts: the whole charts-a/b/c set is unmerged (axis decimals, month+year labels, ChartFigure kit, Fed ticks,
  range bars, 5D previous close, FOMC markers, aria names, hollow candles = owner yes); DataTable migration with
  column chooser (uiux5:119, nav2:664); tap targets; signed zero in chart-catalysts moveText; intraday backfill after
  a socket drop (feeds4:126); deployed screenshots at 375/1440.
- dataaudit (dataaudit5-7): strategic capNow undated (M14); "US venues only" short-interest label (M21); congress
  return across splits (E2/M12); UTC date used as the New York day (holdings.ts, squeeze.server.ts, buy-window.ts);
  pages on paused readers without a stale mark (M32); futures 20-day vol with the unfinished bar (E5b); M6b closed
  market's big %; spikes ratio not re-derivable; signed-zero sweep of local formatters; tabs1 futures/currency count
  mismatch; tabs3 Economy/World/CPI blanks.
- u10explode2: squeeze v3 +25% on screen (owner yes), closes-only explosive model, warrants on the wide list,
  exponent notation on Squeeze (squeeze-watch.tsx toExponential), Explosive hyphen minus (exploder-study.tsx),
  drawers built on open, Under $10 main list plain words, KPI row on Explosive, "Being tested forward" blanks.
- infra: Google News resume check after 2026-12-15, survivorship directory copy, forward archives (halts, news
  counts, coin OI), polymarket-history cadence rule, bets (venue, closes_at) index check, House roll calls, FINRA OTC
  daily list, Deribit expired futures, Philly Fed SPF/ADS, Chicago Fed unemployment, EIA spot vs futures check, shared
  quotes job, ranges readers download full history hourly (api-audit:126), BRIN indexes and daily rollups
  (backend-plan), total-return basis, Tiingo vs Yahoo close comparison, Marketstack "US listings" note and stored
  indexes/bonds/ETF holdings, per-store size projection, three fetch wrappers.
- dividends: safety score, dividend_marks, REIT/BDC/MLP labels (dividends2 B unmerged).
- smalldeals: company-page Deals block, stage D record.

## Owner decisions (one-line options)

1. Yahoo company-feed rotation over the full stock list (sentiment3): keep top 150 / rotate 30 a run / 60 a run.
2. Senate trades (eFD needs an accepted agreement): no / yes, accept the terms.
3. ProPublica, The Conversation, VOA feeds (built, off): keep off / switch on.
4. Becker archive download for the Kalshi longshot test: no / yes (one download, size stated before).
5. Swing drawer's "8 in 10" interval replaced by the conformal range (already shown beside): keep both / swap.
6. Colour of a rise in short interest: red (bearish) / neutral.
7. macro.yml reads fredgraph.csv (a refused host): keep the snapshot off / move it to the keyed FRED API on the server.
8. Neon compute for a database-writing 5-minute job: no / yes with its cost.
9. Tiingo survivor-free plan ($30 a month): no / yes.
10. The grok.com token request on each load: intended / remove.
11. Plain-reading defaults (seven trust phrases, Simple by default) shipped but never confirmed: keep / change.

Declined by the owner and not reopened: GNews/Guardian/NYT keys, Claude reading news, Marketstack Business, FTD and
SEC backfill switches stay off, no bet hourly rollup, Event Registry and paid odds history.

## Test ledger "not yet run" entries

40 entries read "not yet run". All belong to queued rounds: weather (sig-01, sig-13, s4-weather-observed,
s4-nbm-percentiles, s4-extra-forecasts, weather-forward-nbm, unlock-tomorrow), models (sig-06/07/10/11/12/14/16/18/
21/24, survivor-free x3, commodity-producer-next-day, index-yield-range-coverage, bb-squeeze x2, options-unusual,
mortgage-treasury, gas-weekly), betsnext (sig-05/08/20/22/23, devig-two-way, live-scorecard-tier, our-pick-rule,
s4-cfb-reference, s4-eia-retail-gasoline, s4-global-temperature). None is run here.

## Findings table (end of the round, on builder/backlog over 3edb2b4f)

Implemented and verified = a failing-first test (or a source guard) now passes locally; CI result in the hand-back.

| # | Finding | Result | How checked | Not verified |
|---|---|---|---|---|
| B1 | Build commands on Find stocks | implemented: plain sentence | backlog-a.test.ts | deployed page |
| B2 | "1 games graded", "1 ... were left out" | implemented: singular forms | backlog-a.test.ts | deployed page |
| B3 | Site map "stand to benefit" | blocked: site-map.ts is generated from the rendered pages; the component already says the new words, so the next `scripts/site-map.mjs` run fixes it (integrator, next regeneration) | - | - |
| B4 | Dashes in Futures positioning and Crypto dev kit downloads | implemented: "not in the CFTC report" / "report not read" / "not in the report read" / "report of <date>, too old"; "no kit published" / "not read yet" | backlog-a.test.ts | deployed page |
| B5 | Stale banner beyond Options | implemented: shared StaleBanner (past 3 read cycles) on the NHL schedule and the developer table; Screener and Tests health carry no read stamp to judge, left | backlog-a.test.ts | a real stale state on the site |
| B6 | net-tally "last hour" | already done: labelled by graderfix (HOUR_WINDOW_NOTE) | code read | - |
| B7 | /assets 404 cached a year | blocked: cannot be verified from here (CDN headers); routed to infra with the check to run; revisit with infra | - | - |
| B8 | Scoreboard counts | implemented: counts by detail->>'registerId' (partial expression index, migration 0113; estimates was 43 MB / ~49k rows on 12-14, so the size check is fine) plus nine kinds their register entries name; "graded elsewhere" for the three graded into another store | backlog-b.server.test.ts (PGlite, all migrations) | how many of the 116 rows fill on the live board: read /api/health or the board after deploy |
| B9 | FX daily closes for 7 currencies | routed to infra (collector coverage; cause needs a deployed-server read) | - | revisit with infra |
| B10 | Congress lean forward record | implemented: steps "congress lean record" and "grade congress lean" (store only), tally on the tab, ledger reads "running" | backlog-c.test.ts, backlog-c.server.test.ts | the first live week row: written on the first collector run after deploy (week of 2026-12-14) |
| B11 | Spikes only on the $1B list | routed: needs volume in the wide scan (collector), infra / u10explode2; revisit 2026-12-21 | - | - |
| B12 | Sortable columns | implemented for the Politicians' trades stock table (7 columns, shared SortTh with aria-sort); chart patterns left (no table there, thumbnails) | backlog-d.test.ts | eye check |
| B13 | NFL props search | implemented: player/team/game search; "one game open at a time" already true (one open row) | backlog-d.test.ts | eye check |
| B14 | Crypto driver chips | routed to charts (a design change, not a defect) | - | - |
| B15 | Economy "This week" | implemented: toggle, New York week end incl. DST; the ladder chance curve left for charts | backlog-d.test.ts | eye check |
| B16 | Live thresholds | implemented: board count and age line use STREAM_LIVE_MS (60 s) | backlog-d.test.ts | - |
| B17 | Top-ranked rows as buttons | left: desk.tsx PlaysPage is shared with models/u10explode rounds; revisit 2026-12-21 | - | - |
| B18 | Realtime ("Now" cells, viewport subscription, bets read off the DB) | left: large, best as its own realtime round; revisit 2026-12-21 | - | - |
| B19-B20 | Congress insider chip; critical-minerals rows | left: time; revisit 2026-12-21 | - | - |
| B21 | Price adjustments retry a dead symbol forever | implemented: gives up after 3 failed reads, says so in kv | backlog-a.server.test.ts (failing first: 4 asks, now 3) | - |
| B22 | Dead code | left: recommend.ts is still imported (recommendEvent); metaculus.ts harmless | - | - |
| B23 | grok.com request per load | owner/integrator question: the request comes from the platform's sign-in gate (server/middleware, gate-session); not changed | - | - |

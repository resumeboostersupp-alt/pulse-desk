# src7: sources, round 7 of 20 — audit (2026-12-27)

Focus G1 (beat the price) and G4 (figures correct end to end). Owner levers 2 (grow graded samples) and 6 (the
owner-unlock list). Not advice: nothing here places, sizes or recommends anything.

## What is new since src6

- New data: the scoreboard's graded totals and bp4-check's btc15 counts read 01:00:24-25Z 12-27; bp5-check read
  01:30:30Z 12-27 (bp5's bulletin reader still off; 42 Weather rows a write, nbm-centre-v1 0 rows).
- New code on main since src6: bp7's sequential design (owner lever 1), weak9's timing fixes, and bp6's whole-block
  bulletin reader (on main 01:40Z; src7's sources4 fix imports its wholeBlock and BLOCK_BYTES).
- New weakness: bp6 found the cut-block bug in bp5's reader and inferred the same bug in sources4's research reader.
- New check no earlier round ran: graded rows per group per day as a standing counts route (mode=src7-check), and an
  inventory of which Kalshi temperature and NFL series the bets board's stored snaps hold.

## 1. Graded rows per group per day (lever 2)

Read 01:00:24Z 12-27 (`mode=bp-scoreboard`: the first crowd row per contract, graded, 0 < price < 1, ours a number)
and 01:00:25Z (`mode=bp4-check`, btc15 rows by write day). Rows a day = graded rows over due days.

| Group | Graded rows | Due days | Rows a due day now | Waiting | Cheapest multiplier found | Rows a day after | Built? |
|---|---|---|---|---|---|---|---|
| Weather | 1,057 | 27 | 39 | 90 | nine Kalshi temperature series the page does not show, same rule, own record kind | 39 + about 45 (if all nine list; 25-35 of them with nbm-centre-v1) | yes, off until its dry read |
| Props | 3,596 | 15 | 240 (game weeks only) | 926 | passing yards / anytime touchdown (KXNFLPASSYDS, KXNFLTD) | not built | no: the season record holds no passing lines, no touchdown model exists, the regular season ends 01-03, and every Props cell waits for the props gate (after 2027-02-16) anyway (bp7) |
| Economy | 0 | 0 | 0 | 17 | none cheap: most rows carry no own chance (bp5) | 0 | no |
| Climate | 30 | 2 | ~0 (2 days only, 11-30 and 12-01) | 0 | none: the temperature contracts are Weather rows by design (bp4) | ~0 | no |
| btc15 | written 46-51 a day since 12-14 | 14 | 48 (the ceiling) | | none: the database is awake only at :00-:08 and :30-:38, so only the windows closing at :15 and :45 can be written; a window's line is unknown before it opens | 48 | no (nothing cheaper exists) |

Days to proof bought, at the register's bars:

- **Weather, new entry 2026-12-27-src7-weather-more-stations-nbm-forward (sequential).** At 25-35 nbm-speaking
  units a day from the first write after switch-on (about 12-29): 300 units by about 01-08 (checkpoint 01-18 can be
  read), 700 by about 01-21 (checkpoint 02-08), 1,500-2,000 by the final look 03-01. A true gain of bp5's expected
  size can now pass on 02-08 or 03-01, against bp5's own fixed judgement on 2027-03-15: two to five weeks earlier for
  the same frozen rule, on rows bp5's entry never sees. Pooled with bp5's cell (reported only) the rule has about 70
  units a day instead of 42.
- **Weather, existing entries (nbm-centre-v1, wx-nws-v1, wx-ens-v1, wx-sday-v1, wx-obs-v1): no change.** Their
  universes name the board's stations, so the new rows are their own kind and are never added to them; their judge
  dates are fixed.
- **G1 diagnosis:** ours against the price on nine more series (reported in the new entry) roughly doubles the rows
  for the question "is our Weather gap the centre, everywhere?", and gives the learning engine (algo1) more station
  cells that clear its 150 + 100 row floor.
- **btc15:** unchanged. 2026-12-12-m5-btc15-forward (1,000 graded rows) and 2026-12-26-bp4-btc15-exchange-quote-forward
  (500 paired rows; 9 of 10 quoted on 12-26, one 429) fill at the 48-a-day ceiling: the 500 pairs about 11 days after
  bp4's deploy (about 01-07).
- **Props, Economy, Climate:** none this round (see the table).

## 2. Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | data | G1 | the more-stations Weather record (kind wx-more): KXHIGHNY, KXHIGHDEN, KXHIGHPHIL highs and KXLOWTCHI, KXLOWTMIA, KXLOWTAUS, KXLOWTLAX, KXLOWTDEN, KXLOWTPHIL lows, through the Weather page's own reader (weather.functions.ts readWeatherFor, its own kept copies), our rule's chance beside the price | 7 series, about 39 graded rows a day | up to 16 series, about 84 a day once on; the page, the crowd record and every existing entry unchanged |
| 2 | model (record) | G1 | nbm-centre-v1 written on those rows from bp5's kept bulletin copy (no new request: the copy's KNYC, KMDW, KMIA, KAUS and KLAX blocks carry both the high and the low) | the rule could speak on 42 rows a day, judged 03-15 | 25-35 more a day, judged by a sequential design from 01-18 |
| 3 | fix | G2 | the crowd grader takes wx-more tickers only after every crowd ticker of the run (same lists of 60, same cap of 300) | no grader for a new Kalshi record without a new grading step | graded from Kalshi's settlement in the existing step; a crowd grade is never delayed; the step's 20 s bound unchanged |
| 4 | data | G4 | KDEN and KPHL climate records (climate-days.ts) so the new series get the 21-day station shift and spread | not kept | kept from the same CLI lists and NCEI as the board's stations |
| 5 | check | G2, G4 | `mode=src7-check`: graded first rows per kind, group and due day; btc15 graded, missing and open by due day; wx-more rows by day and series and nbm-centre-v1's silent reasons; the research NBM series per station; Kalshi temperature and NFL series held in the bets board's snaps | rows a day had to be worked out from totals | one counts-only read, no outcome value selected (tested) |
| 6 | fix | G4 | sources4's research NBM reader keeps a whole station block: the search moves into an exported nbpBlocks; both found-in-range paths keep the block only through bp6's wholeBlock; a located header with no whole block gets one BLOCK_BYTES (8,000) read from the header, counted against the 80-range cap (registered amendment, input only) | a header found in the last ~3.7 KB of a range kept a cut block, so a station could never be stored (bp6 inferred KMDW); the binary search's found path read only 4,000 bytes | on 24 fake bulletins of shifted sizes (bp6's published layout) all nine research stations are kept whole, seedless and seeded, under the cap; the three mutants (cut on the search path, cut on the seeded path, no completion read) each fail a test |
| 7 | research | G1 | research/unlocks.md: five priced sources | none | ranked by the weakness each targets; no action |

## 3. Registrations (src7-a, alone in its commit with their test-ledger rows, before any code)

- **2026-12-27-src7-s4-nbm-percentiles-input-amendment.** Forward-only amendment of 2026-12-08-s4-nbm-percentiles'
  data path. EXPECTED: KMDW gains rows (from none to one per series per day, six series); of KLGA, KORD, KDEN and
  KPHL at most two gain the same way (most likely KMDW alone); none loses; at most 4 more ranges a run. No cell, bar
  or judge date moves; rows already stored stay as written and are reported beside its result.
- **2026-12-27-src7-weather-more-stations-nbm-forward** (the register's first sequential entry). nbm-centre-v1 on
  the wx-more rows against our rule's chance on the same rows; d = (ours - y)^2 - (oursNbm - y)^2; clustered t by due
  day; O'Brien-Fleming spending, one-sided 0.025, planned 1,200 units, minimum 300, checkpoints 2027-01-18 (300),
  02-08 (700), final 03-01; hash b2581ccafd0128d5. EXPECTED: PASSES at the final look, mean d +0.002 to +0.010, z
  2.0-3.5 on 900-1,500 units; DID NOT PASS next; against the price (reported only): THE PRICE BETTER.

## 4. Check routes and switches (integrator, inside a window, cron secret)

1. `GET /api/jobs?mode=src7-check` (any time after deploy; counts only). Before switch-on: `switchOn: false`,
   `gradedPerDay` with crowd Weather about 39 a graded day, Props about 240, `more.byDay: []`, `btc` about 48 rows a
   due day with `missing` small, `nbp.byStation` the stations sources4 has kept (expected: no KMDW), `snaps` the
   temperature and NFL series the board's stored snaps hold (expected KXHIGHNY, KXHIGHDEN, KXHIGHPHIL among them, and
   the KXLOWT* series if Kalshi lists them).
2. `GET /api/jobs?mode=src7-wx-more-dry&dry=1` (once): `ok: true`, `stored: "nothing (no wx-more row, no kept board
   copy)"`, `wouldWrite` about 30-55, `withOurs` = wouldWrite, `withNbm` 0 while bp5's reader is off (`nbmWhy` "off
   until the dry read and mode=bp5-nbm-on"), 25-35 once it is on; `series`: 9 lines, each with `days: 1`, rows 4-8 and
   `why: null`, or `why: "no open event listed"` for a series Kalshi does not list. A refusal or `board read failed`
   on every series: leave it off.
3. If clean: `GET /api/jobs?mode=src7-wx-more-on` prints `{ok: true, on: true, key: "src7-wx-more-mode"}`. The next
   collector run's note reads `weather more N (M open, K of 9 series with rows)`. `mode=src7-wx-more-off` reverts.
4. bp5's reader (bp6's fix on main): `mode=bp5-nbm-dry&dry=1` then `mode=bp5-nbm-on`, as bp6's audit says; the wx-more
   rows' oursNbm needs it.

## 5. Owner questions

1. Kalshi's low-temperature series for Chicago, Miami, Austin, Los Angeles, Denver and Philadelphia are named here
   from the exchange's naming of the New York low (KXLOWTNYC); this machine cannot ask Kalshi. The dry read says which
   list events; a series that does not list costs one events request an hour and writes nothing. Keep them in, or
   drop any the dry read shows empty? (Default: keep; the next round can drop empties as a new version.)
2. research/unlocks.md rank 1: The Odds API START 20K ($30 a month) is the only priced source with a short path to a
   judged gain (Props book lines near kickoff). Yes or no; no action has been taken.

## 6. Not verified

- Nothing ran on the deployed server: no wx-more row, no dry read, no src7-check answer exists.
- The series tickers KXHIGHNY, KXHIGHDEN, KXHIGHPHIL and the six KXLOWT* lows, their settlement stations and the
  GHCN ids of KDEN (USW00003017) and KPHL (USW00013739) are from general knowledge, not from a page read this round.
- The share of loose quotes on the new series (they are not written) is unknown; the rows-a-day figures assume about
  the board's rate (39 written of about 42 a day).
- The Odds API's NFL player-prop market keys beyond player_anytime_td were not on the page read.
- The rows-a-day figures are totals over due days, not a day-by-day count; src7-check gives the day-by-day count.

## 7. Deliberately skipped as low value

- Props passing yards and anytime touchdowns: needs a new season-record field and a new model, for at most two
  regular-season weeks and 13 playoff games, and every Props cell waits for the props gate until after 2027-02-16.
- btc15 extra windows: impossible inside the database windows (a window's line is set when it opens).
- Grading btc15 from the exchange's own result as well: bp4's entry already reads it from kxPast; a second outcome
  field adds nothing to any bar.
- Loose Weather quotes as rows: not an agreed price; every Weather entry's cell excludes them.

## 8. Ranked next round (src8)

1. Read src7-check before and after switch-on; drop the series the dry read shows empty (new version, expected answer first).
2. If bp5's reader is on and clean: extend bp5's kept copy to KDEN and KPHL (two more blocks, same daily read) as a
   registered version, so Denver and Philadelphia rows speak.
3. src7's amendment: read `nbp.byStation` a day after deploy against the expected answer.
4. Sleeper injury status as a second Props injury source (src6's carried item; sleeper-props-v1's first graded week
   after 12-29).
5. The Odds API near-kickoff reads, if the owner says yes to unlocks rank 1.

## Changelog lines

- data: The site now keeps its own Weather chance and the price for nine Kalshi temperature series the Weather page does not show (New York, Denver and Philadelphia highs; six city lows), graded from Kalshi's settlement, so the Weather questions get about twice the graded rows a day; nothing on any page changes.
- model: The blend-centred Weather challenger is written on those new rows too, under the register's first sequential test, so if it really is better than our Weather chance that can show as early as February 8 instead of March 15.
- fix: The research NBM percentile reader now keeps a station's whole bulletin block, so stations whose block was cut (most likely Chicago Midway) start being stored; rows already stored are unchanged.

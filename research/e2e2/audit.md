# e2e2: data and formulas end to end, round 2 of 40 (2026-12-24)

Owner, 2026-12-24: "upgrade our data and formulas 20 times from end to end and implement any upgrades and fixes focusing
on the weaknesses each time." This round started from research/e2e1/audit.md's ranked list, plus uiux8's finding 14.
It traced:
- prices (the BTC check and the Live poll);
- the nightly scan and the every-stock rows;
- the Volume spikes step;
- the Kalshi and Polymarket close date;
- pipelines 5 to 8: the directory and wide scan, Under $10 and explosive, SEC figures, and buying windows with Today's
  signals and the board.

How it was checked:
- Code was read hop by hop. Two read-only tracing passes covered pipelines 5 to 7, and pipeline 8 with the Today and
  Buying windows question.
- Pure functions and PGlite were replayed with fixed NYSE sessions.
- Three live reads were made inside the database window, through cron-secret routes (all read-only):
  - `/api/health?detail=1` at 23:01Z;
  - `/api/feeds` at 23:04Z;
  - `/api/collect?only=pipeline7&step=e2e` at 23:30Z (the page check, read only).
- No outside host was asked from this machine. Every test ran with scripts/no-real-fetch.mjs loaded.
- No model, pass bar, verdict or scored entry was changed, and nothing was re-scored.
- No register entry was needed. Every change here is a display figure, a health check, or a reading with no registered
  record behind it. I checked the register for screener_rows z, high63, low63 and rel_vol: none of the 544 entries
  grades them. The spikes kv has no register entry, and volume.ts spikeAt, which the scoring reads, is unchanged.

What the owner can now trust:
- The BTC cross-check runs every time, and it says when it could not compare.
- A stock outside the nightly scan reads its "× usual move", its 3-month high or low and its "Volume × usual" the same way
  the scan does: in market sessions.
- The Volume × usual column is one formula from top to bottom.
- The Volume spikes list never counts across a missing session (once the separate ledger patch is applied).
- After the session ends, a future's tile on Live shows its real day move.
- Today's buying-window card no longer reads as a best play.
- A far close date on a bet is the day the question names.

## 0. The agree:btc finding, and the Fed H.10 noon check (the brief's first item)

- **Why e2e1 did not find agree:btc on /api/health: health lists amber findings only.**
  - `src/routes/api/health.ts` line 60 filters the feed monitors to `level === "amber"`.
  - The BTC check was green, so it never appears there.
  - `/api/feeds` lists every finding. At 23:04Z it held `agree:btc green "BTC: the site's stored price (Yahoo) and
    Kraken's perpetual mark within 0.0%."`, written at 22:38Z. The e2e1 fix works on the deployed build b105324d.
  - e2e1's dry-run line said "green or amber" on /api/health. That expectation was wrong: a green finding is read on
    /api/feeds.
- **A real weakness behind it (fixed, upgrade 1).**
  - The check compared the NEWEST stored BTC price with Kraken's hourly copy, and dropped itself without a word when the
    two were more than an hour apart.
  - The prices lane and Kraken's hourly read run on separate clocks, so the check could go missing on some runs.
  - Now it reads the stored price nearest in time to Kraken's read.
  - When none is within the hour, it writes a green "not compared this time" line saying how far apart the two were. A
    stopped feed is already the freshness checks' finding.
  - "within 0.0%" now reads to two decimals.
- **The Fed H.10 noon check (tab-fx).** The page check run at 23:30Z on the deployed build printed `tab-fx compared 42,
  apart 0` ("Currencies 42" sampled).
  - The check's answer does not list its subjects, so the 42 cannot be split into week changes, Treasury quarters and noon
    rates from this read.
  - The H.10 copy's newest date is 2026-12-18 (feed monitors: "Fed noon exchange rates (H.10): newest figure
    2026-12-18").
  - Nothing was apart at the 0.6% tolerance.
  - The nightly reconcile (06:33Z) keeps the same kind on Data status. See "Read-only checks".

## Hops traced, and where values broke

### Prices: the Live poll's futures base (e2e1 next-round item 1)

- **Path:** live-monitor.functions.ts readSpark (Yahoo v7 spark, 1d/1m; chartPreviousClose), then snapshotFor and
  answersFor, then the client (live-bridge.ts, which since e2e1 keeps the poll's previous close for a future).
- **Where it broke:** after a future's session ends, Yahoo's chartPreviousClose is that session's own last trade.
  - The Futures board fixed this in accuracy2 and tabs13 (market.functions.ts futuresPriors): a store of each future's
    previous close, noted while the session trades (futures-session-prev.server.ts), and the daily bars.
  - The Live poll used none of it, so a settled future read about 0% on Live, by its own base.
- **Fixed (upgrade 6) without a new request.**
  - The poll notes each trading future's previous close in the same shared store (memory, plus the kv copy, synced
    inside the window).
  - Once the session is over, the kept settlement is the base.
  - No daily bars are asked from the poll. Without a kept entry, Yahoo's figure stands as before.
- **Not fixed:** `change ?? 0` in desk.tsx (e2e1 item 1, second half). desk.tsx is uiux8's file this round. Next round.

### Nightly scan and every-stock rows (pipeline 4 and 5; e2e1 items 2 and 3)

Path: universe_bars packs, then packParts (badRunDays, cleanBars, spikeDaysOut), then measurePack, then
screener-every.server.ts rowOf, then screener_rows, then screener-every.tsx.

Where values broke:
- **z and the 3-month high and low (fixed, upgrade 2).**
  - Every-stock rows outside the scan used screens.ts metricsAt, which counts by array index. One missing session made one
    of the 20 "day" moves a two-session move, and stretched the 63-day high and low window to 64 sessions or more.
  - Only z was blanked, and only when the session right before the newest was missing.
  - Now measurePack uses sessionMetrics, the scan's own NYSE-session rule since pipeline7. A complete series reads exactly
    as before; sessionMetrics' own test proves the equality.
- **Volume × usual: two formulas in one column (fixed, upgrades 3 and 4).**
  - A scan row took the heavy-volume list's figure (volume.ts spikeAt: 20 stored bars, zeros counted, all 20 needed).
  - A row outside the scan took the pack's figure (20 stored bars, zeros dropped, at least 15).
  - Both counted stored bars, not sessions.
  - Now there is one function, screener-every.ts relVolOf: the 20 NYSE sessions before, zero prints left out, at least 15
    of them. The column takes it for every row, and the heavy-volume list's figure only when the stock's own volumes
    cannot give one.
  - The page's own words already said "volume × usual (20 sessions of stored volume)"; now that is what it is.
  - screen-all's "Volume × usual" field keeps the heavy-volume list's figure. Its hover says so: "Only stocks on the
    heavy-volume list have it".
- **The spikes step (fixed, upgrade 5).**
  - ledger.server.ts collectSpikes dropped a whole bar when any one field was null, then windowed by index. A dropped bar
    pulled a 21st session into the usual volume and the usual move.
  - Now e2e2/spike-bars.ts keeps a bar that has a close and a volume but is missing its high or low. Those two are read
    only for the spike day's own close-in-range, and the spike day still needs both.
  - When a session is missing inside the 21 sessions the reading needs, that stock gets no reading, never one counted
    across the gap.
  - It finds the day by its New York date, not the UTC date (the same for Yahoo's 09:30 ET daily stamps).
  - spikeAt is unchanged.
- **Not fixed:**
  - parseSparkSeries' nyDay uses a fixed minus 5 hours (screener-every.ts line 56), so the day boundary moves an hour in
    summer. Low impact: it only decides which day a volume belongs to.
  - The three 52-week windows (252 rows, 364 days, 366 days). They agree on full series.

### Pipeline 6: Under $10 and explosive

- The squeeze score's above20At and up5At (squeeze.ts 193-216) count by index over the digest's closes, so "5 sessions"
  can be 6 across a gap. **Not fixed:** squeeze-v2 and v3 are registered forward records (2026-12-07-squeeze-v2-forward,
  2026-12-08-squeeze-v3-forward). Changing their inputs needs a new registered version first. Next round, with that
  registration.
- cheap-screen.ts gives volumeMultiple 0 when the average dollar volume is 0, so it reads "0.0x". **Not fixed (low
  value):**
  - a stock with no traded dollars in 20 sessions fails `inGroup` (the $ floor), so it is never on the list where the
    figure shows;
  - the figure is also stored in the cheap forward record's compact stats.
- The coin usual volume (explosive-history.ts) averages the last 30 bars including the newest. **Not fixed:** whether the
  newest coin bar is a full day depends on the source's cut (the field says "last 30 full days"). That needs a stored
  answer to confirm (corpus first).

### Pipeline 7: SEC figures

These are read only; nothing changed this round.
- TTM is built from four quarters keyed by period end, with gaps of 80 to 100 days.
- One quarter missing one field nulls that TTM field rather than falling back to the filed year (outside/sec-facts.ts
  445-458). A company can then drop off the value rankings with "no revenue in the last twelve months".
- The share count is carried to the price day through splits only, so issuance and buybacks after the count's date are
  ignored.
- cheap-growth.ts filters quarters by period end, not by filing date. That is a look-ahead risk for past-day reads.
- **Not fixed:** each one changes a registered value input (value/score.ts feeds registered value and picks records). Each
  needs its own registration and a stored corpus of companyfacts. Ranked for next round.

### Pipeline 8: buying windows, Today's signals and the board (uiux8 finding 14)

- **Why the two cards disagreed: two gates, by design.**
  - Best plays ("Nothing has earned a place yet", best-plays.ts line 88) needs a signal to survive the whole-register
    false-discovery correction AND pass a survivor-free test.
  - Today's "Open buying windows" lists kv buying-windows cards whose registered test passed after costs
    (buying-windows.ts ranks()).
  - ABTC's window is open on a passed test. No signal has yet earned a place.
  - Today's eyebrow said "Tested signals only", and its lead line said only "A signal fired for ABTC … its buying window
    is open". Neither said the signal had not earned a place.
- **Fixed by the words, not the list (upgrade 7).**
  - Making Today use the Best plays gate would empty a registered list.
  - Today's card reads the same Best plays state the tab reads.
  - While nothing has earned a place, the eyebrow reads "Test passed, not yet a best play · not advice", and the lead
    line adds "Its test passed after costs, but it has not earned a place in Best plays (no signal has yet)."
  - The card's header now carries the windows' as-of session ("· as of Dec 23 close"). Before, a stale row looked
    current, and the "… left" counts are measured from it.
- **Not fixed:**
  - The board's day is the UTC date (board.server.ts lines 554 and 632), so from 7 pm New York in winter the board,
    scoreboard and alerts are labelled tomorrow, while buying-windows uses the New York session. The day feeds scoreRows
    and the alerts' day, so the change needs a careful read of the scoreboard's records. Next round.
  - "signals today" runs before "board" in the stocks lane. It reads the previous run's board-today, and re-reads only
    when the board's UTC date changes, so board firings added later in the same UTC day never reach signals1-today.
    lanes.ts is audit21's file this round. Next round.
  - A Yahoo failure in collectBuyingWindows shows on Today as "No tested signal has an open window right now". The reason
    goes only into the stored notes. Next round, with the stored notes shown on Today.
  - Four "tested" gates (board qualify, windows ranks, alerts isPick, Best plays) compute the same idea differently. This
    round's change says which one each card uses. Merging them is an owner question, because the gates are registered
    per list.

### Bets: the four suspected parse issues (e2e1 item 6, the brief's item 4)

- **A corpus of exchange answers cannot be built from stored rows.**
  - The bets table keeps parsed fields only: price, bid, ask, volumes, closes_at, seen_at (migrations 0004 to 0027).
  - No kv copy keeps Kalshi's or Polymarket's market answers.
  - So "no fallback to the integer-cent fields" and "the live Polymarket quote drops the outcomePrices fallback" cannot be
    checked against stored answers without new requests. Corpus first: they wait.
  - "cleanBet keeps the sizes of a crossed book" needs sizes, which are not stored either.
- **The far close date: confirmed in the code and fixed (upgrade 8).**
  - closesText printed `iso.slice(0, 10)`, the UTC date.
  - Kalshi's "end of the day" questions close at 11:59 PM Eastern, stored as 03:59 or 04:59 UTC the next day.
  - bet-format.test.ts already pinned "2027-04-19T03:59:00Z" to read "Closes 2027-04-19", which is April 18 in New York,
    so the existing test carried the bug. It now reads "Closes 2027-04-18".

## Upgrades, with before and after

All new tests are in src/lib/e2e2/e2e2.test.ts, run by scripts/e2e2-suite.test.mjs. On refs/remotes/origin/main
(b105324d), 8 of the first 8 failed:
- the BTC, high63 and × usual tests failed on the value (the "before" figures below are their failure messages);
- the other five failed on a missing function, or on a source line that is not there yet.
The 9th test, the close date, was added after that run. Its "before" is the old bet-format.test.ts expectation. All 9
pass on this branch.

1. **Data: the BTC agreement check compares the stored price nearest Kraken's read** (feed-monitors.server.ts,
   feed-monitors.ts).
   - Before: Kraken read 2 hours ago, a stored price 3 minutes after that read (90,000) and a newer one (95,100) gave no
     agree:btc finding at all.
   - After: an amber "$90000 vs Kraken perpetual mark $95000 … (read 3 min apart)".
   - A comparison that cannot be made is written as a green "not compared this time; the nearest stored price is 180 min
     from Kraken's read".
   - Live, 22:38Z, before: "within 0.0%". After: two decimals, for example "within 0.03% (read 1 min apart)".
2. **Formulas: an every-stock row's z and 3-month high and low are counted in NYSE sessions** (screener-every.ts
   measurePack uses screens.ts sessionMetrics).
   - Before: 70 sessions with one missing, a 150 close exactly 63 sessions back and a 110 newest close gave high63 =
     false.
   - After: true, as the scan's rule gives. A complete series reads exactly as before.
3. **Formulas: "Volume × usual" averages the 20 sessions before, not 20 stored bars** (screener-every.ts relVolOf).
   - Before: with one session missing and a 9M volume 21 sessions back, a 3M day read 2.14× usual.
   - After: 3.00×.
   - Fewer than 15 stored volumes in the 20 sessions gives no figure, and a zero print is left out.
4. **Data: one Volume × usual formula down the Screener's column** (screener-every.server.ts).
   - Before: a scan row showed the heavy-volume list's figure. With 20 prior volumes of 1M, one of them a 0 print, and 3M
     today, that is 3.16×. The same stock outside the scan showed 3.00×.
   - After: 3.00× on both, with the list's figure only when the stock's own volumes cannot give one.
   - These figures are worked by hand. The test pins the source line that now picks the stock's own figure.
5. **Data: the Volume spikes step never counts across a missing session** (e2e2/spike-bars.ts on this branch; its use in
   ledger.server.ts collectSpikes is a SEPARATE PATCH, ~/.config/pulse-desk/patches/e2e2-spikes-ledger.patch, because
   models2 changes ledger.server.ts this round. `git apply --check` passes on models2's worktree and on main. Apply it
   after models2, and run src/lib/e2e2/e2e2.test.ts plus ledger.server.ts's related tests. Until it is applied, the
   step reads as before).
   - Before: a bar missing only its high was dropped, and the 20-session window took an older bar.
   - After: the bar is kept (25 of 25 bars).
   - A session missing inside the 21 needed gives no reading, with the reason ("the session … is missing inside the 20
     before …").
6. **Formulas: Live tiles show a finished future's day move from its settlement** (futures-prior.ts pollFuturesBase;
   live-monitor.functions.ts withFuturesBases).
   - Before: with ES=F at 6,060 after its session, the base was Yahoo's 6,058 (the session's own last trade): +0.03%.
   - After: the kept settlement, 6,000: +1.00%.
   - No new request. A stock, a trading future, and a future with nothing kept are unchanged.
7. **Data: Today's open-windows card says what its list is** (plain/say.ts plainWindow and windowsTodayEyebrow;
   buying-windows.tsx BuyingWindowsToday).
   - Before: "Tested signals only" and "A signal fired for ABTC … window is open", beside the tab's "Nothing has earned a
     place yet".
   - After: "Test passed, not yet a best play" and "… Its test passed after costs, but it has not earned a place in Best
     plays (no signal has yet)", plus "· as of <session> close" in the header.
8. **Data: a far close date is the New York day** (components/ui/bet-format.ts closesText).
   - Before: 2027-04-19T03:59Z read "Closes 2027-04-19".
   - After: "Closes 2027-04-18", the day the question names. A 15:00Z close keeps its date.

That is eight upgrades, not ten. The brief's bar is ten or honestly fewer. The other candidates found this round either
touch registered records (squeeze inputs, SEC TTM, the board's day) or another builder's files (desk.tsx, lanes.ts, the
bets files of audit21). See below.

Parts:
- data: 1, 4, 5, 7, 8;
- formulas: 2, 3, 6.

## Weaknesses found and not fixed (why)

- desk.tsx `change ?? 0`: uiux8's file this round.
- The board's UTC day, and "signals today" running before "board": they feed the scoreboard, and lanes.ts is audit21's
  file. Next round.
- A Yahoo failure in the buying-windows step shows as "no open window" on Today: next round, with the stored notes.
- Squeeze above20/up5 by index: a registered forward record's input. It needs a new registered version.
- SEC TTM nulls on one missing field; share count date; period-end look-ahead in cheap-growth: registered value inputs.
  Each needs a registration and a companyfacts corpus.
- cheap-screen 0× on a zero denominator: never shown (the row fails the list's $ floor). Low value.
- The coin usual volume includes the newest bar: needs a stored answer to know whether that bar is full.
- parseSparkSeries' fixed minus 5 hours: an hour's drift in summer, on which day a volume is filed. Low impact.
- The three 52-week windows: they agree on full series.
- Bets: the integer-cent fallback, the outcomePrices fallback and crossed-book sizes. No stored answers or sizes exist; a
  corpus needs new requests (not allowed here).
- The bets board's 20,000-row cut by raw volume_day: the owner's question (an index).
- One coin, two day-change bases: the owner's question.

## Read-only checks for the integrator (after the deploy, inside the database window)

- `/api/feeds` (cron secret), `monitors.findings`:
  - should show an `agree:btc` finding on every run;
  - its text should be either "BTC: the site's stored price (Yahoo) and Kraken's perpetual mark within 0.0x% (read N min
    apart)." or "BTC: not compared this time; …";
  - it is never missing;
  - `/api/health?detail=1` still shows it only when amber.
- `/api/collect?only=pipeline7&step=e2e` (read only):
  - should print `tab-fx` with `compared` at least 42 and `apart` 0;
  - the `notes` should not contain "Currencies gave no figure".
- `/api/collect?only=reconcile` is the nightly 06:33Z job, which writes kv reconcile:v1. Do not run it by hand. Read
  Data status's tab-fx row after 06:33Z.
- The Screener (Screen everything):
  - after the next build (`/api/jobs?screener=build`, the universe workflow's own run), a stock outside the scan with a
    gap in its last 63 sessions shows its × usual move and 3-month flag as the scan would;
  - Volume × usual on a scan row equals the stock's own 20-session figure.
  - Read-only SQL, if a SQL console is at hand: `select count(*) from screener_rows where in_scan and rel_vol is not
    null` should be about the same as before. It falls only for scan stocks whose packs hold no volumes, which take the
    list's figure as before.
- The spikes step, via `/api/health?detail=1` `dailyCloses` / the daily check's "spikes" row: the next session's list is
  written as usual. A stock with a missing session inside its 21 is simply left off; expect 0 to 3 a night.
- Live tab, a future after its session (for example ES=F after 17:00 ET): the tile's day move should match the Futures
  board's "vs prior settlement".
- Today: the Open buying windows card's eyebrow should read "Test passed, not yet a best play · not advice", and its
  header "N open · as of <date> close".
- A Kalshi question closing more than two months out at 11:59 PM ET: its row should read the New York date.

## Owner questions

1. (Still open from e2e1) The bets board's cut by dollars a day, with an additive index.
2. (Still open from e2e1) One coin day-change basis: 24 hours or since 00:00 UTC.
3. (New) Four "tested" gates decide four lists: the board's qualify, the windows' passed-after-costs, the alerts' edge
   ledger, and Best plays' correction plus survivor-free test. Should Today's lead card show only Best plays (empty
   today), or keep the windows list with the new wording?

## Not verified

- The fixes are not live, and no page was seen.
- The 42 tab-fx subjects were not split by type: the page check's answer does not list them.
- How many every-stock rows change their z, 3-month flag or × usual. Counting needs a read of universe_bars packs, which
  no read-only route gives.
- How often the spikes step meets a partial bar or a missing session.
- The Live poll's futures base on a real Sunday. It depends on the shared store being filled by a trading session; the
  kv sync runs only inside the window.

## Skipped (low value)

- cheap-screen 0× (never shown), the 52-week windows (agree on full series), and nyDay's summer hour.

## Ranked next-round list

1. Board day on New York's session, and "signals today" after "board" (pipeline 8), with a read of the scoreboard rows
   first.
2. desk.tsx `change ?? 0` once uiux8 merges (prices).
3. Squeeze above20/up5 in sessions, as a new registered version (pipeline 6).
4. SEC TTM: fall back to the filed year when one quarter lacks a field, with a companyfacts corpus and a registration
   (pipeline 7).
5. Buying windows: a Yahoo failure shown as a failure on Today, and a stale close labelled.
6. Bets: if the owner allows a one-time stored sample of the existing reads (no new requests: keep the answers the
   collector already receives for one run), test the three parse suspicions.
7. Pipeline 9 (options) end to end.
8. Re-trace prices and the scan after uiux8, sig8, audit21 and models2 merge, with a live read in the window.

## Changelog lines

The Volume spikes line belongs only with ~/.config/pulse-desk/patches/e2e2-spikes-ledger.patch. Leave it out until that
patch is applied.

- data: The daily Bitcoin cross-check with Kraken now compares the two prices read closest in time, and says so when it could not compare, instead of quietly skipping a run.
- fix: On Screen everything, a stock outside the nightly scan now counts its usual move and its 3-month high and low in market sessions, so a missing day no longer stretches the window.
- fix: Volume × usual on the Screener is now one figure for every stock, the day's volume against the 20 sessions before it.
- data: The Volume spikes list no longer counts a stock's usual volume across a missing session, and keeps a day that lacks only its high or low.
- fix: After a future's session ends, its Live tile shows the day's move from the settlement, as the Futures board does.
- fix: Today's Open buying windows card now says its signals passed their tests but have not yet earned a place in Best plays, and shows which close it is as of.
- fix: A bet closing more than two months out now shows the day it closes in New York, not the next day.

# sig3: buy signals and indicators audit, round 3 of 20 (2026-12-23)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 3 of the signals
track. Brief: sig3-brief.md, from sig2's ranked list. Branch `builder/sig3`, rebased onto refs/remotes/origin/main
4fbff2b3 (sig2, tabs36 and audit16 merged). Not advice: no orders, no sizing.

Reads: two windows, 2026-12-23 14:00Z and 2026-12-24 04:00Z, through read-only routes with the cron secret: `/api/jobs?mode=sig2-dv-coverage` (14:00:20Z)
and `/api/collect?show=squeeze-watch-day&limit=30` (14:00:36Z); then `/api/collect?show=<kind>&limit=5` for the five
graded kinds of the three stock buy records (04:00:14Z to 04:00:34Z). The answers are kept outside the repo. No refused host was
asked, no browser was opened, nothing was written to the store, and no workflow was started. Every test here replaces
`fetch` with one that throws, and the new suite also runs under scripts/no-real-fetch.mjs.

## The answer

**K, the likely-laggard list's eligible count, is 1,312 against the 300 it needs** (dv-coverage, 14:00:20Z, session
2026-12-22, 2,453 stocks with a close). All 1,312 come from Marketstack's stored rows. The other 1,126 stocks hold 5 to
9 stored pack sessions and reach 10 about 2027-01-02. **No laggard amendment is needed**; the prepared text (section 6)
stays unregistered.

**Still no stock buy signal has a graded live session.** The first is the 5-session Best buys grade, about 12-30.

This round's as-of audit (brief item 5) found two look-aheads and two latent ones, each fixed under an amendment
registered first (commit "sig3 registration"):

1. **Squeeze records read short interest the market did not have.** The squeeze watch, v2 and v3 forward records of
   session D are written about 23:03Z (two hours after the close), from the newest fully read FINRA report. FINRA
   publishes after the close of its publication day, so on each publication day the record of D can read a report
   first seen after D's close, while every outcome is measured from D's close. The history tests waited 8 sessions
   after settlement; the forward records did not. Records now read only a report first seen by D's close, and each
   names the report it read (the old records name none, so affected days cannot be named from them; the new read-only
   route gives an upper bound from the index's first-seen times).
2. **The options list counted for the session before it was public.** Under sig2's tier A rule the options top-fifth
   list for OCC day D counted for a BUY graded from D's close. OCC's file for D is out only after that close, and the
   list's own history test entered on the next session. It now counts for the next session. Latent: no board rule
   passes, so tier A is empty.
3. **The earnings-record list named the UTC day, not a session** (sig2's item 6). From 19:00 ET to the next close it
   named tomorrow, and on weekends no session at all; its 14-day window also dropped a company reporting that New York
   day. Now it is read for the last closed session, and its window starts at the New York day. Latent, as above.
4. **The likely-laggard list was the newest, not the one in force.** Opportunities, Best buys and the formula read the
   newest list whatever the session. A session recorded after next month's list was built would take it. Now a
   session reads the newest list dated on or before it. Latent: the first list is for January.

The liquidity basis is now stored in each recorded row (brief item 2), and four display lines that read a history
pass as clean are corrected (brief item 4), plus the explosive board's two tables (tabs36's hand-off).

New ideas (brief item 6): **neither can be scored on stored data**, so neither is registered. What collecting each
would need is in section 4.

**Owner decisions of 2026-12-24 ("yes to everything else"), done this round:**
- **STRONG** stays an ordering word. The only change: its hover on the Signal card now says "An ordering word only; it
  has no tested edge of its own." No STRONG text found claims an edge (the history lines say "no edge shown" when
  learn8's gap is not clear).
- **The re-read at the site's own costs** (2% a round trip under $5) is registered first (2026-12-24-sig3-own-cost-reread,
  expected answer written first: lower means for names under $10, no verdict change), built as a read-only route, and
  scored once at the 04:00Z window: **no graded session exists in any of the three records**, so there is nothing to
  re-cost yet (section 4).
- **The family placebo fix** is registered as an amendment for the 16 unscored signals-2026-12-08 entries only
  (2026-12-24-sig3-family-placebo-gross-one-sided): placebo on the gross statistic with paths counted in the claimed
  direction, and one-sided primaries for the family BH. The 9 scored entries and their verdicts are untouched.

## 1. Inventory (sig1's table, as updated by sig2; rows changed this round)

| Signal shown | What changed this round | Live record | Display vs verdict now |
|---|---|---|---|
| Likely laggard (learn2), the Opportunities/Best laggard part, the formula's veto | the list in force on the session (amendment 3) | no list before January; **K = 1,312 eligible of 2,453** (14:00:20Z, need 300) | as sig1 |
| Opportunities, Best buys, learn5 formula | each recorded name now stores its dollar volume and basis (descriptive entry) | screener3-opps-day and screener4-best-day: no graded session (sig2's counts) | matches |
| Best buys tier A | options list counts from the session after its OCC day; earnings list by New York session (amendment 2) | tier A empty: every board rule reads no edge, edge before costs only or not tested yet in the edge ledger | matches |
| Squeeze watch, v2, v3 records | short interest known by the close; the report named in each record (amendment 4) | squeeze-watch-day: 12 written (12-04 to 12-22), written 23:02-23:03Z each session from 12-09, 0 graded | rows right (sig1) |
| Sentiment column note (Under $10 tables) | | n/a | **"Options top fifth passed on history"**: it passed before costs only, failed after costs and does not survive the correction (fixed, upgrade 7) |
| Chart rules on Under $10 rows (cheap-breakout) | | n/a | **pill "passed on history"** and the setups line carried no correction (adjusted p 0.2769) (fixed, upgrades 8 and 9) |
| Trend template line (Explosive assets, futures) | | n/a | **"passed a registered test"** (fixed, upgrade 10) |
| Explosive board main table and band table | figures right-aligned | n/a | n/a (layout) |

All other rows read as sig1 and sig2 left them. Re-checked and found matching: the board's context line ("passed a
test ... each with what it showed after costs"), the Bollinger breakout line (verdict-driven), buying windows, the
options lean, the commodity chip, breakout pills on the radar (sig1).

## 2. Break-it checks (the as-of audit of every input not yet checked, brief item 5)

| Input | Decision time vs data time | Status |
|---|---|---|
| Short interest (squeeze v1, v2, v3 records) | the record of D (written ~23:03Z) reads the newest fully read report, which on a publication day was first seen after D's close | **fixed** (amendment 4, upgrades 4-5) |
| Short interest (history tests) | scripts/backtest-squeeze*.mjs use a report from settlement + 8 sessions | fine |
| Options (OCC call share) in tier A | list of OCC day D counted for the BUY of D; OCC's file is out after D's close; the test entered on D+1 | **fixed** (amendment 2, upgrade 2). Latent |
| Options (history test) | scripts/backtest-options-lean.mjs enters on nextSession(day) | fine |
| Earnings record in tier A | asOf = UTC calendar day | **fixed** (amendment 2, upgrade 1). Latent |
| Likely-laggard list | newest list read whatever the session | **fixed** (amendment 3, upgrade 3). Latent |
| Undervalued list (value_rows) | read whatever its day; the value facts use what was filed by the read day. A record written the morning after a monthly rebuild could take filings from that evening | **left**: value_rows keeps only the current list, so a "day on or before the session" rule would drop the evidence for late records. Next round: keep each month's list in estimates, then amend |
| Insider buys | known-session rule (sig1) | fine |
| Analyst forecasts and targets | not an input of any buy record or rule; display only, dated "as Nasdaq showed it on ..." (stopped 12-08, refused host) | fine |
| Momentum and the indicator rule | read at the close of D from closes through D; graded from that same close (a close-to-close record, the usual convention) | fine; stated |
| Screener columns (sector, 52-week range, earnings, shorts, insiders) | each carries its as-of day; display only, none is in a rule | fine |
| Breakout radar, Under $10 radar | radar.day = the session of its bars | fine |
| Rule sweep in tier A | monthly flags dated the month-end; sig2's same-session rule counts them only on that session | reported (next round). Not tested yet, so tier A is unaffected |
| K for the laggard list | 1,312 eligible of 2,453 (Marketstack 1,327, packs 0 at 10+, neither 1,126 with 5-9 pack sessions) | reported; no amendment needed |

## 3. Upgrades (12), before and after

"Before" evidence is research/sig3/failing-first.log: the new tests run against the registration commit (main plus the
entries, without this round's code). "After" is the same tests passing (src/lib/sig3/sig3.test.ts, 8 tests).

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The earnings-record list is read for a real session, and a company reporting today (New York) stays on it after 19:00 ET | asOf = `now.toISOString().slice(0, 10)`: at 02:00Z after D's close it named D+1 (calendar), and the window started at D+1 | `earningsWindow`: asOf D, window from D through D+14; an hour before the close, the previous session |
| 2 | A BUY is never lifted into tier A by an options list made public after its close | `boardFiringSession is not a function`; under sig2's rule OCC day D counted for D | the options list of D counts for nextSession(D); other lists unchanged |
| 3 | A late-written record cannot use next month's likely-laggard list | the session 2027-01-29 read the 2027-02-01 list (laggardAsOf 2027-02-01) | it reads 2027-01-04; 2027-02-01 reads its own; 2026-12-31 reads none |
| 4 | The squeeze records judge only a FINRA report the market had at the close | the record of D read the report first seen two hours after D's close (siDate = newest) | `recordViewOf` rebuilds from the reports seen by the close (siDate = the one before); the page still shows the newest |
| 5 | Each squeeze record says which FINRA report it read | records stored no report | every v1, v2 and v3 record stores siDate and siFirstSeen |
| 6 | "Liquid" in the three records can be checked after the fact | the rows kept the label only (`[symbol, evidence, parts, close, liquidity]`) | each recorded name also stores the dollar volume and basis (usual, session, marketstack): `["AAA", 1, "r", 20, "liquid", 2345678, "usual"]`; graders read the old columns only |
| 7 | The Under $10 sentiment note no longer calls the options reading a pass | "Options top fifth passed on history (20 sessions, calls side only)" | "the calls side passed a 20-session history test before costs only; it failed after costs and does not survive the site-wide check for chance passes" |
| 8 | A chart-rule pill on an Under $10 row says its pass may be chance | "passed on history" | "passed, not after correction (on history)" (passWord, adjusted p 0.2769) |
| 9 | The Under $10 setups line carries the correction | "... came before sharp rises more often ... it did not beat the average return. The rest did not pass." | adds "It does not survive the whole-register correction for the 500 parts tested across the site (adjusted p 0.2769), so it could be a chance pass." |
| 10 | The futures trend-template line is not a clean pass | "Trend template (futures): passed a registered test" | "passed, not after correction (a registered history test)" |
| 11 | The explosive board's two tables can be read down a column | figures left-aligned in both tables (tabs36 left them) | Price, Day, Gap, Volume vs usual and the band table's eight rate cells right-aligned; text columns stay left |
| 12 | The squeeze look-ahead, the board sessions and the laggard lists can be counted live without a write | no route read the short-interest index's first-seen times | `GET /api/jobs?mode=sig3-asof-check`, read-only, window only |

| 13 | The STRONG word on the Signal card says what it is | "strong" with no explanation | hover: "strong: every buy condition holds by a margin. An ordering word only; it has no tested edge of its own." |
| 14 | The three stock buy records can be read at the site's own costs, beside their registered figures | no re-read (owner question since sig1) | `GET /api/jobs?mode=sig3-own-cost`: per graded session, the recorded mean and the mean at 2% / 1% / 0.5%; in the test, a $3 name's +5% reads +4%, a $40 name's is unchanged |
| 15 | A costed family entry can no longer be VOID by its cost alone, and a wrong-signed result can no longer "survive" the family BH | sig-12: 200 of 200 placebo paths void; two-sided p 0 for a wrong-signed spread | registered for the 16 unscored entries: gross placebo, one-sided paths and primaries (applies when each is scored) |

Also (not counted): K read and reported (1,312 of 2,453 against 300).

## 4. Registrations and scored results

Registered first, in commit "sig3 registration" (research/register.json and their test-ledger rows; patch sig3-a.mbox),
before any code that uses them and before any outcome was read:
- **2026-12-23-sig3-record-liquidity-basis.** Descriptive: the dollar volume and its basis in each recorded name.
- **2026-12-23-sig3-tier-a-board-sessions.** Amendment to Best buys' tier A (with sig2's): the earnings list by New
  York session, the options list from the session after its OCC day. Tier A was empty.
- **2026-12-23-sig3-laggard-list-in-force.** Amendment to Opportunities, Best buys and the formula. No list existed.
- **2026-12-23-sig3-squeeze-si-known-by-close.** Amendment to the three squeeze forward records. Recorded sessions stay
  as written.

Registered second, in commit "sig3 registration (owner decisions 2026-12-24)", before any outcome was read:
- **2026-12-24-sig3-own-cost-reread.** Descriptive, with the expected answer first (lower means for names under $10).
- **2026-12-24-sig3-family-placebo-gross-one-sided.** Amendment for the 16 unscored entries of signals-2026-12-08
  (sig-01, 05, 06, 07, 08, 10, 11, 13, 14, 16, 18, 20, 21, 22, 23, 24). sig-02, 03, 04, 09, 12, 15, 17, 19 and 25 stay
  as scored.

**Scored: the own-cost re-read, once, at 2026-12-24T04:00:14Z to 04:00:34Z** through the read-only collect routes (the new route is not
deployed yet): **0 graded sessions in all three records** (screener4-best-5 and -20: 0 rows; screener2-wide-day: 2 sessions written, 12-21
and 12-22, neither graded; screener3-wide-60: 0 rows; screener3-opps-day: 2 written, neither graded). So the re-read
has nothing to re-cost: the expected lower means cannot be seen until the first grade (Best at 5 sessions about
12-30; the other two at 20 sessions in January). It is read again through `mode=sig3-own-cost`, never re-scored as a
verdict (it has none). Nothing else is scored: the rest are amendments and a descriptive addition. **BH: unchanged**: they add no tested part, so m
stays 501 (sig2's count) and no surviving part changes.

**New ideas: none registered**, because neither can be scored on stored data (the brief's rule: stored data through the
site's routes only; nothing fetched from this Mac).
- **FINRA weekly ATS share.** Stored: only the newest 4 weeks per tier, the kept keyless read behind the Under $10
  context column (outside/finra-ats.ts, keyed-sources.server.ts loadFinraAts). A history test needs about 2 years of
  weekly ATS_W_SMBL rows for both tiers: host api.finra.org (POST /data/group/otcMarket/name/weeklySummary, keyless,
  at most 5,000 rows a request, Tier 1 published 2 weeks after the week, Tier 2 4 weeks), about 104 weeks x 2 tiers x
  1-3 pages, so about 400 requests once at one a second, run by the deployed collector, not this Mac. Terms: FINRA
  named as the source, no fee, no onward redistribution. Not on the refused list. The denominator needs each stock's
  weekly volume, which closes_daily does not store (Marketstack's rows hold about 1,300 names; packs only from 12-18),
  so a volume history is also needed.
- **Short-interest change against stocks that swing as much.** Stored: 6 settlement dates in kv (KEEP_DATES 6, about
  3 months), too few for a history test. It needs about 50 settlement dates (2 years) of FINRA consolidated short
  interest for the site's stocks: host api.finra.org (the collector's own reader, one request a second, at most 8 a
  run), about 5 pages a date, so about 250 requests over a few days at the current pace; terms as above. The squeeze
  history tests' cache on this Mac does not count as stored data under the brief. A forward record over the stored
  dates is the cheaper path; it would need its own registration.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

**The two new routes are not mounted in this branch.** src/routes/api/jobs.ts is changed by weak3 this round, so per
the overlap rule sig3 leaves it alone. The read-only functions (src/lib/sig3/asof-check.server.ts sig3AsofCheck,
src/lib/sig3/own-cost.server.ts sig3OwnCost) are in the branch and tested; the integrator applies
~/.config/pulse-desk/patches/sig3-jobs-routes.patch (two `mode=` branches behind tickWindowOpen, plus two header
comment lines) after weak3 merges.

- `GET /api/jobs?mode=sig3-asof-check` (new, read-only). Returns `squeeze.dates` (the index's reports: date, first
  seen, fully read), `squeeze.records` (each stored v1/v2/v3 record: the report it names, or the newest first seen by
  its write time, and `afterClose`), `squeeze.afterCloseDays`, `board.lists` (each list's asOf and the session tier A
  now counts it for: the earnings list should give the last closed session, the options list the session after its
  OCC day) and `laggard` (stored list slots). **Report `afterCloseDays`**: the sessions whose squeeze record read (or
  could have read) a report first seen after the close. After the deploy, new records name their report and should
  show `afterClose: false`.
- `GET /api/jobs?mode=sig3-own-cost` (new, read-only). Returns `best` (each graded session and horizon: n, names under
  $10, recorded mean, mean at the site's own costs), `wide` (the liquid-BUY arm at 20 and 60 sessions) and `opps` (AGREE,
  ALONE and their difference, with `exact`). Run it after the first Best grade (about 12-30) and report the figures
  beside the recorded ones. Showing them on the record cards waits for 10 graded sessions (the cards' own gate): next
  round.
- `GET /api/jobs?mode=sig2-dv-coverage`: K was 1,312 at 14:00:20Z. Report `eligible` on 2027-01-02 again; nothing to
  do while it is 300 or more.
- `GET /api/collect?show=screener3-opps-day&limit=1` after the next build: rows have 7 columns, the last two the
  dollar volume and basis; every `liquid` row should have basis `usual`.
- `GET /api/collect?show=squeeze-watch-day&limit=2` after the next close: the newest record carries `siDate` and
  `siFirstSeen`, with `siFirstSeen` before that session's close.

## 6. Owner questions

The three pending questions were answered on 2026-12-24 and are done (see "The answer"). Nothing new needs the owner.

**Prepared, not registered** (K was 1,312, so it is not needed): if K is under 300 on 2027-01-02,
> id 2027-01-0x-sig-laggard-five-of-ten; amends 2026-12-20-learn2-laggard-forward as amended by
> 2026-12-23-sig1-laggard-dollar-volume: for the January 2027 list only, a name is eligible with 5 or more of the 20
> sessions stored (the median of those) and $1M a day, while the packs fill; from February the registered 10 of 20.
> Entered before the January list is built. Expected: the list's K reaches 300; no outcome predicted.

## 7. Not verified

- Nothing was deployed. Every "after" comes from tests on in-memory Postgres or pure code.
- No page was seen rendered.
- How many stored squeeze sessions read a report first seen after the close is not counted: the records name no report,
  and no deployed route reads the short-interest index's first-seen times. The new route gives an upper bound after
  the deploy. The records are written about 23:03Z, two hours after the close; FINRA's publication-day timing against
  that is not measured here.
- K is one read; its 1,126 pack-only stocks are expected to reach 10 sessions about 2027-01-02, not checked.
- The earnings-record and options lists have never fired for tier A (no board rule passes), so amendment 2 has no live
  case.

## 8. For the integrator

- Files audit16 and weak3 change were not edited (checked against origin/builder/audit16 and weak3's worktree before
  each commit). The price chart files were not touched.
- research/register.json, src/lib/test-ledger.ts take appends only. No results file and no package.json change.
- src/lib/changelog.ts: the lines are below.
- The value-list as-of point (section 2) is for a later round.

## 9. Ranked next-round list

1. **Run `sig3-asof-check` after the deploy** and report `afterCloseDays`: the stored squeeze sessions that could have
   read a report published after their close. If any, say so beside the squeeze records' figures (descriptive).
2. **The first Best buys grade (about 12-30)**: check sig2's splitUnlabelled, unlabelledLast, the 95% readiness, and
   this round's basis columns on live rows.
3. **The Undervalued list in force on the session**: keep each month's value list in estimates, then amend the
   Opportunities and Best buys value part to read the list dated on or before the session.
4. **Monthly rule-sweep flags in tier A**: decide (and register) whether a month-end flag counts for the month it holds;
   under sig2's rule it counts only on the month-end session.
5. **The own-cost figures on the record cards** beside each registered figure, once 10 sessions are graded (the route
   exists; the display waits for the cards' gate).
6. **The family BH file** (models4-signals-results.ts familyBh) to take one-sided p for the 16 amended entries as each
   is scored (integrator's regeneration).
7. **A forward record of short-interest change against same-volatility stocks**, from the stored reports (registered
   first, expected no edge), since no history is stored.
8. **STRONG**: done (ordering word, hover added).

## Skipped as low value

- Registering either new idea without data: it would add register cells nobody can score.
- The laggard 5-of-10 amendment: K is 1,312.
- A per-row liquidity-basis badge on the Screener: the record now holds it, and sig2's rule already removes one-session "liquid".

## Checks

See the hand-back for exit codes.

## Changelog lines

- fix: The short squeeze records now use only a short-interest report that was public at that day's close. On FINRA's publication days they used to read a report that came out after the close.
- fix: Best buys can no longer lift a stock with an options reading that was published after the day's close; it now counts from the next session, as its history test did.
- fix: The earnings-record list on Today's board is dated by the last market session and its 14-day window starts on the New York day, so a company reporting today stays on it in the evening.
- fix: Opportunities, Best buys and the best-buy formula use the likely-laggard list in force on each day, never a later month's list.
- data: The Opportunities, Best buys and best-buy formula records now keep each stock's dollar volume and whether it came from five or more stored sessions, so "liquid" can be checked later.
- fix: The Under $10 sentiment note and chart-rule labels, and the futures trend-template line, no longer read as clean passes: the options reading passed before costs only, and the chart rules do not survive the site-wide check for chance passes.
- fix: The explosive board's main table and band table line up their figures on the right.
- fix: The "strong" word on a stock's BUY now says on hover that it is an ordering word with no tested edge of its own.
- model: The Best buys, Opportunities and every-stock records can now be read at the site's own trading costs (2% a round trip under $5, 1% from $5 to $10) beside their registered figures. Nothing is graded yet, so there are no figures to show.
- model: The 16 signal ideas registered on 2026-12-08 and not yet tested will be checked against chance before trading costs and in the direction each one claims, so a cost alone no longer voids a test. The nine already tested keep their results.

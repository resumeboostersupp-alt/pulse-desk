# datacheck1: every table and chart correct, every figure real time

Owner 2026-12-22: "Let's also make sure all of our data doesn't have any bugs and is showing in real time and all tables
and charts are correct" and "Please continue upgrading everything". Base: refs/remotes/origin/main (rebased onto
formulas2's merge, f9072700). Reads, all read-only and inside the database window, copies in research-lc/datacheck1-reads
(outside the repo): 19:30Z `/api/health`, `/api/feeds`, `/api/collect?only=bets12-pairs`, `?only=db-audit`; 20:00Z
`?only=audit1&family=formulas|prices|bets|screener&n=50`, `/api/jobs?timing=calendar`, `/api/health`; plus the Watch
run 51118664345's log (one `gh run view`). No outside host was asked from this Mac, no page was opened, no register
entry, verdict or pass bar was touched (nothing here scores).

## Value order (done in this order)

1. The Kalshi-Polymarket pairs (a wrong pair puts two different bets side by side as one, with a "gap" that is no gap).
2. Health that says the wrong thing: five Macro sections called "never read", a known Nasdaq refusal shown as a new red
   break, and three empty page answers with no cause.
3. A quiet Polymarket question's two-day-old price shown with no reason.
4. The standing half-hourly check (part b), so the next broken table goes red by itself.

## 1. Inventory

**About 465: 406 tables and 59 charts** (research/datacheck1/inventory.md, one row each: component, data path, source,
rhythm, as-of shown). Of them: about 120 tables and 20 charts draw committed research results (static, dated in their
text or not at all), the rest stored rows, kept kv copies or live reads. Rows that show no as-of time at all although
their data move: models5-scorecard and model-health, catalyst-study, exploder-forward (×3), options-lean (day only),
props-book (×6), senate-trades, sentiment-board, slo-panel, tab-opens, spike-follow, weather-forward-record (span only),
screen-history (counts only), nfl-team (×2 + chart), patterns-extra spark, ladder-curve (parent only), DaySpark (hover
only). Not changed this round: most are uiux3's shared-table look or ratings files; listed for the integrator.

## 2. Correct: recomputed from the stored rows by independent code

| Table / figure | Recompute (independent code) | Rows compared | Disagree | Verdict |
|---|---|---|---|---|
| Dividends: trailing and forward yield, the close's day, the close against the day's quotes | audit1 formulas | 1,994 / 1,749 / 2,068 / 2,068 | 0 | right |
| Dividends: 5- and 10-year price return a year, one-year total return | audit1 formulas from month bars | 1,935 / 1,715 / 2,046 | 0 | right |
| Undervalued: yield judged, P/E sign, close against the day's quotes | audit1 formulas | 1,079 / 1,620 / 2,305 | 0 | right |
| Best bets: leg cost, row cost | audit1 formulas | 200 / 200 | 0 | right |
| Best bets: leg fee | audit1 formulas | 93 | 4 | 3 are a kept set's single leg whose fee is inside its outlay (best-bets.ts line ~602, `fee: 0` by design): the check, not the table, is wrong; 1 is an outside-view Kalshi No at 60.5¢ (KXETHY-27JAN0100-B1375) with fee 0 where 100 contracts cost 1.68¢ a share at 7%: either a fee-free series or a stored row from an older rule. best-bets.ts is sentiment5's file: for the integrator |
| Screener presets (9): members recomputed from the stored closes | ratings2 screener audit, 12 each | 108 | 0 wrong (13 cannot be judged: no earnings or insider input stored) | right |
| Every price store: closes, scan returns, gaps, steps | audit1 prices, 14 checks | 5,347,238 | 26 | all already in pipeline8/ratings4's audits: MGRT and AIIR two-copy days (no third store), SENEB's 4 missing sessions, 16 old steps with a cause, TON-USD one crypto tick |
| Bets: stored rows, prices in 0-1, bid under ask, settlements | audit1 bets, 4 checks | 805,928 | 0 | right |
| Kalshi-Polymarket pairs | the 50-pair hand check below | 50 | 4 | **bug 1, fixed** |
| /api/feeds' judgement of the Macro sections | the sections' own read times (timing=calendar) | 14 | 5 | **bug 2, fixed** |

Sort order, units, rounding, sign, percent against points, the date axis's time zone, the newest point and gap filling
of the charts were not recomputed point by point: no read-only route serves a chart's points beside its rows, and the
page server functions answer 403 from here. The standing check (part b) covers the tables above every two hours.

### Bugs found and fixed (each with a failing-first test on real rows: research/datacheck1/failing-first.log)

**Bug 1. Different questions paired across the exchanges.** bets.ts matchKey drops "in", "before" and "by" as filler,
so the year a question ends in did not count. In the fixed 50-pair sample of bets12-pairs (19:30Z, 316 pairs):
- "Who will Trump pardon in 2027? (Grants before Jan 1, 2028)" / Jensen Huang on Kalshi (9.5¢) was paired with
  Polymarket's "Who will Trump pardon before 2027?" (0.8¢): 2027 against 2026.
- "Where will Putin and Zelenskyy next meet? (Before Dec 31, 2028)" on Kalshi was paired with Polymarket's question that
  ends on 31 December 2027, for Hungary, Finland and the United States (4.0¢ vs 0.45¢, 2.5¢ vs 0.8¢, 7.0¢ vs 2.25¢).
- Wrong: 4 of 50 (8%), not half. The other 46 are one question each, though 22 of them "close more than 3 days apart":
  Kalshi's close is the latest date its rules allow (French election to 2028-05-30, Nobel 2027-12-31 against 2028-04-01),
  so that flag is mostly not a wrong pair. All 316: 159 flagged "closes apart"; scaled from the sample, about 25 wrong.
- Fix: the key ends with the year the question's window ends in (bets.ts periodYear: the last stated "before/by <date>",
  its last covered day; else the year the words name, "2026-27 season" as 2027; else the close's year in New York).
  The pairs read flags "periods differ". Every consumer (the both-exchanges board, the gap scanner, best bets, bet
  detail) reads bets.match_key, so they all follow as each row is re-read: Kalshi within its lap (about 3.5 h),
  Polymarket's 600 most traded each half hour; until then an old-key row simply has no partner (no wrong pair is made).
- Test: src/lib/datacheck1/pairs.test.ts on the 50 stored pairs (pairs-sample.json): on main 4 wrong pairs keep one key;
  now 0, and none of the 46 is lost. bets.test.ts's Kalshi key now ends "| y2098" ("Before 2099").

**Bug 2. Macro sections called "never read".** /api/feeds at 19:30Z: macro-extra:bls, releases, claims, eia and stocks
"never read successfully". Each had been read (bls 13:32, claims 12-20 23:05, eia 12-18 18:29, stocks 12-18 14:31): their
copies were kept before tabs30 taught the Macro store to write `at`, and carry only `readAt`. bls and releases were
re-read at 19:38 and came right; claims, eia and stocks stay on their old copies while their hosts refuse, so health
would have said "never read" until the hosts answer. Fix: feed-cadence.ts reads `readAt` when `at` is missing
(FEED_ROWS_SQL selects it). 5 rows. Test: src/lib/datacheck1/feed-readat.test.ts.

**Bug 3. A known refusal shown as a new red break.** /api/health: "analyst-insider: newest row 14 days old (should be
under 4 days)", red. Its only source, api.nasdaq.com, refused the server on 2026-12-08 and is gated. Fix (health-daily.ts
KIND_SOURCE_HOST): a record whose source host is gated is amber for its age, and the line says "its source
api.nasdaq.com refused this site on 2026-12-08 and is not asked again until the owner clears it: a known refusal, not a
new break". A backlog or voids still go red. 1 row. Test: src/lib/datacheck1/health-refusal.test.ts.

**Bug 4. The 17:08Z empty page answers had no cause.** The Watch run 51118664345 at 17:08Z (94 s, ok:false): "page
answers: … weather empty (old copy kept), economy empty (old copy kept), … props empty (old copy kept)". **Cause:
Kalshi had refused and was paused.** The same run says "crowd 0; Kalshi could not be read for: Rates, Inflation, Jobs,
Fuel, NBA, NFL", "crowd graded 0; stopped: Kalshi did not answer" and "props-book grading failed: Kalshi is cooling off
after a refusal". Weather, economy and props are the three boards priced from Kalshi alone in that step (politics
was stored); every Kalshi ask threw "Kalshi is cooling off after a refusal" at once (odds.functions.ts kalshi), each
board caught it per item and came back empty, and keep() refused to store an empty board, so the old copy stayed: the
right outcome with no reason given. The run's ok:false came from the crowd and props-book notes, not from the page
answers (those were "ok" by their words). Fix: a priced answer read as empty while an exchange is paused says
"weather empty: Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC (old copy kept)", a step cut short
(degraded), not a silent empty (stored-answer.server.ts exchangePauseWords). Test:
src/lib/datacheck1/page-answer-why.test.ts. Not changed: a visitor who meets a priced copy past its ten minutes during
the pause gets the empty inline read (the owner's rule: live prices are never served stale); the board's own empty
line does not yet say Kalshi is paused (weather/economy/props components: next round or uiux3).

**Bug 5. A two-day-old Polymarket price with no reason.** bets12 18:30Z: Polymarket's oldest open row 2,877 minutes;
19:30Z health: 2,907 minutes, 3,968 Polymarket rows not read in two hours. Every bet row already showed its read time
(BetFacts ReadAt), but its tooltip said "the stored list is re-read every half hour", untrue for a quiet Polymarket
question. Fix: a row more than two hours old says why, beside its age: "quiet: not re-read" on Polymarket (tooltip: the
site re-reads only Polymarket's 600 most traded events each half hour), "waiting for its part of the list" on Kalshi
(bet-card.ts quietWords, ui/bet-card-line.tsx, the one facts line of the question list, the board and the event cards).
Test: src/lib/datacheck1/quiet-row.test.ts.

## 3. Real time (19:30Z and 20:00Z, US market hours)

| Figure | As-of shown | Newest stored | Promised rhythm | Verdict |
|---|---|---|---|---|
| Kalshi list (every open market) | per row ReadAt | newest 29 min, oldest 207 min | half hour, a lap of about 3.5 h | on time; old rows now say why |
| Polymarket list | per row ReadAt | newest 29 min, oldest 2,907 min | half hour for the 600 most traded | the rest is by rule; now said on each row |
| 162 warmed feeds | ReadAt per block | all within twice their cadence | their own | on time |
| macro-extra nowcast, yields, banks, boe, mortgage, tsa, bls, releases, energyFred | card ReadAt | read 19:38 | 30 min / 3-6 h | on time (collector since tabs30) |
| macro-extra claims | card says paused | 2026-12-20 23:05 (newest week 11-21) | 3 h | late: oui.doleta.gov refusing, paused to 12-23 06:23 |
| macro-extra eia, stocks; feed:eia-weekly, s4-eia-retail, sweep-eia930 | card says refused | 2026-12-18 | 3-12 h | late: api.eia.gov refusing since 12-18 |
| feed:commod-eia-days / -petroleum | paused | 12-20 / never | 6 h | www.eia.gov refused |
| feed:coin-history:ETH, feed:news-moves | paused | 12-21 / 12-22 13:29 | 30 min | OKX / quote host pause |
| Weather airport reports (METAR) | SourceLine | 60 min | 30 min | amber in tabFreshness: one lap late |
| Page answers (kv page:*) | readAt | warmed each half hour | 5-30 min | standing check part b watches them |
| Tab freshness | 34 of 35 tabs fresh | | | weather amber (METAR) |
| Senate trades | none on the table | 173 h | daily | owner hold since 12-15: left as it is |
| analyst-insider record | — | 14 days | 4 days | Nasdaq refusal: now amber and named (bug 3) |

Outside market hours: not read this round (the round's reads fell in 19:30-20:00Z, market hours); the standing check's
answers part reads every half hour, day and night, once deployed.

### Page-view-only writers left (a page view is the only thing that reads them)

None of these is stale by design: each is read live when viewed and kept only in one server's memory, so no other view
and no collector shares its copy. Left as they are (live prices, owner rule), listed so none is mistaken for a kept copy:
loadSeries and useIntraday (the price chart, Congress' stock chart, Live's SPY/QQQ), loadDaySparks (DaySpark, Live
tiles), exchange-board.ts (Coinbase/Binance stock tokens), bet detail and market extras (opened market), loadLiveQuotes
(question list), tab-extras.server (futures and FX extras: Yahoo 5 min, CFTC a day, Treasury an hour, in memory: the one
that could be a kept copy), loadLines (holdings at a glance, today's readings: Yahoo, 12 h in memory), loadPortfolio
(Yahoo two years daily, in memory: action board, portfolio page, works, proof, challenge). Kept in kv but read inline
when stale on a view: earnings-outlook (Nasdaq: gated, so it answers its kept copy), options-chain (Alpaca, 15 s while
open), the priced page answers when the collector has not warmed them. tabs30 and pipeline13 moved Macro and crypto mood
to the collector; both confirmed collector-written at 20:00Z (timing=calendar: Macro sections read 19:38).

## Part b: the standing check

`GET /api/collect?only=datacheck` (cron secret, database window only, else 409). Each half hour it runs the page answers'
ages (every kept `page:*` older than twice its refresh, at least an hour) and two checks of a rotation of seven
(audit1 formulas, prices, bets, listings, dividends; the Screener audit, 20 a preset; the pairs read's "periods differ"),
so each runs at least every two hours; `&checks=a,b` runs named ones. Each sub-check's count is kept with the count
before it. Dry run (no `apply`) prints `{ ok, wrote: false, ran, standing: { at, ran, errors, tallies: { "<check>:<sub>":
{ bad, checked, at, prevBad, prevAt, text, examples (3) } } }, verdict: { level, text, at, ageMin, items } }` and writes
nothing; `&apply=1` writes one kv row, `datacheck1:standing`. `/api/health` gains a `dataCheck` block: **red** when a
sampled table's disagreements rose since its last reading (a table just broke) or the check has not run for six hours;
amber for standing disagreements (already in an audit), a check that errored, or no run for two hours; green when every
sample agreed. Never part of "ok". Schedule: .github/workflows/datacheck.yml at :04 and :34 (its own commit; it waits for
the window and fails only on an answer other than 200 or 409, never on a disagreement).

What the integrator's first dry run should print (window, after deploy):
`curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/collect?only=datacheck&checks=answers,formulas,prices,pairs" | jq '{wrote, verdict}'`
Expected: `wrote: false`; amber with items for formulas:best-leg-fee (4 of about 93, first reading), prices:closes-vs-screen
(4), screen-ret1 (4), closes-step-no-cause (16), closes-gaps (1), points-step (1) and pairs:periods-differ (about 25
until both lists are re-read under the new key, then 0); answers:page-answer-age 0 or a few. Then `&apply=1` once; the
next run's rises are the red ones.

## Not verified

- Nothing ran on the deployed server: the new key, the readAt fallback, the amber refusal, the pause note, the row
  reason and the standing check are verified by tests only (6 test files, 16 tests in scripts/datacheck1-suite.test.mjs;
  with the 15 files that read the changed sources, 170 passing, normally and under the clock-ahead runner).
- The pairs fix is checked on the 50-pair sample only; the other 266 pairs are judged by the new flag on the next read.
- Whether some true pairs are lost: a pair whose two sides name no year and whose closes fall in different New York
  years now has two keys (none in the 50).
- The row reason's look on a phone (no browser here).
- The charts' points (no route serves them beside their rows).
- Outside-hours reads.

## Left, and why

- best-bets' fee check: skip a kept set's leg (fee inside the outlay) in audit1/formulas.ts bestBetFigures, and look at
  the KXETHY outside-view leg's fee (best-bets.ts is sentiment5's this round).
- The weather, economy and props boards' empty line could name Kalshi's pause (their components).
- Tables with no as-of (section 1 list): uiux3's shared look or ratings files.
- ratings5-survivor's missing SPY series in the Tiingo and Marketstack stores: a ratings item, not a table; not touched.
- A site-health rule (site-health.ts) that turns `dataCheck` red into the Health alert's issue: one line for cicd.

## Deliberately skipped (lower value)

- Re-keying stored rows by hand: they re-key themselves on their next read; a write is the integrator's, and nothing
  wrong is shown meanwhile.
- Moving tab-extras and loadLines to kept copies: they are live reads, fresh when viewed; the gain is shared speed, not
  correctness.

## Changelog lines (for the integrator; English)

- fix: A question on Kalshi and one on Polymarket are paired only when they cover the same year, so "Who will Trump pardon in 2027?" is no longer set against "before 2027", and you can trust a both-exchanges gap to be the same bet. (fix)
- fix: The health page no longer calls five Macro sections "never read": it gives the time each was last read, so a late one shows how late. (fix)
- fix: The analyst and insider record shows amber with Nasdaq's refusal named instead of red, so a red health check means a new break. (fix)
- data: When Kalshi pauses the site after a refusal, the collector's note says the weather, economy and props boards are empty for that reason and until when. (data)
- fix: A Kalshi or Polymarket price more than two hours old now says why on its row (a quiet Polymarket question is not re-read each half hour), so you know an old price is old. (fix)
- feature: A standing check recomputes a sample of the site's tables from their stored rows every half hour and turns the health page red when one starts to disagree, instead of waiting for the next audit. (feature)

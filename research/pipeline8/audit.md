# pipeline8: every tab's figures worked out again (2026-12-21)

Owner: "Can we keep going thru our data and make sure there are no errors", "audit our formulas", "We must ensure no staleness".
Read on the live site at 10:04-10:05Z and 10:30-10:31Z, and from the CI accuracy run's kept answers of 2026-12-20 20:01Z.
**No write was made to live data. The new nightly checks have not yet run on the live database.**

## Per tab

Worked out again with separate arithmetic from the kept copies of 2026-12-20 20:01Z:

| Tab | Figures compared | Wrong | What is worked out again each night |
|---|---:|---:|---|
| Macro and economy | 66 | 0 | yield changes, claims average, inflation and job changes, release-to-release moves, central bank rates against BIS |
| Crypto | 11 | 0 | fund flows from their funds, daily changes, funding |
| Currencies | 35 | 0 | the Fed's noon rates against the stored market price, cross rates, changes |
| Futures and commodities | 221 | 0 | day, week, month and year moves, curve gaps, roll yield, the Fed path |
| Sports | 23, not judged | - | favourites' record from stored finals. The kept answer holds 10 of 91 finals, so it cannot be judged from there |
| Weather | 0 | - | city chances from the stored forecast and its spread. The kept answers do not hold it |
| Politics | 0 | - | poll averages from stored polls; market totals |
| Move since a call | 0 | - | 14 kinds of graded call, each from its own stored entry and exit |

333 figures were compared and none was wrong. Weather, politics, sports and the calls are tested only on a test database;
their first real check is the nightly pass, or `?only=reconcile`, after the deploy.
Each has its own kind on Data status and one GitHub issue when it is newly apart. A central bank's move can raise a
one-off notice for up to three days, because BIS publishes later than the bank.

Not covered under "move since a call": why-picks, exploder weeks, the under-$10 setup and best bets.

## The check was wrong, not the data

| Check | Flagged | Cause |
|---|---:|---|
| short-days-to-cover | 41,270 of 112,055 | FINRA never prints less than 1 day to cover. The check now uses the same floor |
| closes-vs-screen, screen-ret1 | 6 and 2 | SITM's 3-for-1 split: two share counts were compared |
| f-breakout-63 | 2 (RCI, TEVA) | It counted stored rows, not sessions. Confirmed for RCI; TEVA is expected to clear with it |
| closes-step-no-cause | 16 | The cause read "onto no volume", which that store never holds. It now says whether a split is listed and whether the new price held |

## Errors found and fixed

| Fault | Figures | Fix |
|---|---:|---|
| A source that answers on time with an old figure passed every freshness check. Weekly jobless claims ended on 21 November and Treasury auction results on 15 October, both marked fresh | 2 of 27 sources checked | The feed monitors now read the date inside 27 kept answers and name one older than its source's normal cycle (`src/lib/pipeline8/content-age.ts`). The two cards already show their dates; a newer source is a choice, below |
| Commodities: the headline price and the first month of the curve under it are different contracts (Brent 87.80 is March; the curve starts at February's 90.02) | about 12 of 30 markets | Both prices are right. The card now names the contract |
| Analysts' average target showed no date | every stock page with one | It says the day it was read |
| OKX's long and short account ratio showed no read time | BTC and ETH pages | Source and read time added |
| Scan rows still holding a price read before the close | 4 (AHG 11-30 and 12-03, CDZIP 12-04, VCRE 12-03) | Marketstack holds exactly the official close. Amendment `2026-12-21-pipeline8-early-read-second-source`; by hand, dry run first. **Not applied yet** |

The tests for these fail without the change, except the corrected checks: their tests were first run after the change, so no failing run of the old checks is on record.

## Leftovers after the 10:01Z repair, by cause

- **529 missing sessions.** In 36 of 40 sampled stocks Marketstack's stored bars start on 2026-11-27 or 2026-12-07 (the read did not reach the start for the other four), and the sessions named are mostly August to early December: not collected yet, rather than dropped on the way. The gap run now counts each cause (before the first bar, after the newest, skipped, no bars). For some (BY 12-04, AMC 12-01, ADT 12-03 and 12-04) the scan holds a price, but it may be from before the close, so it does not fill the gap.
- **352 rows not measured.** A one-day move above 45% inside the window. The stored rows are kept as they are.
- **screen-ret1, 13.** 2 are SITM. The others have a wrong previous close (rows above) or a missing session: BY 12-07 reads -2.75%, the move over two sessions; one session was -2.09%. No second source holds BY's 12-04 close.
- **closes-vs-screen, 15.** 6 are SITM; 4 are proved and repairable. FRMEP 12-01 is proved wrong too (25.4; both other stores hold 25.185), but it is under 2% apart, so the new rule does not concern it. The 10:01Z repair left it, probably as one of the 30 rows with no close stored 5 or 20 sessions back; not confirmed. MGRT 12-03 and 12-04 and AIIR 11-30 and 12-01 have no Marketstack bar.
- **closes-step-no-cause, 16.** No second stored source reaches back to those days. JBIO's day matches a split Marketstack lists. DMRA (3.71 to 17.92 on 2025-10-07, then 4.95 to 17.25 on 2025-11-10) looks odd and is not settled.
- **short-previous, 20.** Nearly all are the 30 October report against 13 November; most likely FINRA corrected the earlier one. Not confirmed.
- **TON-USD, 1.** Proved: until commit 267de066 (20:13Z that day) the price came from another coin with the same symbol on Yahoo. Rows before then are that coin's and are still stored. No later step was found.
- **CBSH.** Closes before 2026-12-01 are 5% too high for today's share count. Only one list holds the stock dividend, so it is not applied; its 5 and 20-session moves across that day are about 5 points too low.
- **SITM's scan row of 2026-11-25** may already be on the new share count and be divided twice. The corrected check names it if so.

## Asian and Pacific closes

**The date is not proved.** What was read:

- The store holds no Tokyo, Seoul, Sydney, Hong Kong or Taipei close. The last fix covers Shenzhen (3,166), Shanghai (2,786), Bangkok (31), Jakarta (25), Mumbai (14 and 4) and Singapore (1).
- No second stored source holds any of them; Marketstack's bars are collected for US stocks.
- Six large Shanghai and Shenzhen stocks are dated 2026-12-17. Whether that is Friday's close dated a day early depends on when they were read, which no route showed.

`?only=pipeline7&step=foreign-days` now also sets each row against its exchange's clock when it was read. A read with most rows one weekday behind, or any on a weekend, proves the old fault; most on the last finished session shows the fix works.

## Dates on screen

163 feeds have a freshness rule; 18 are named by a tab's own check. The other 145 were traced to the components that show them:

- 108 reach a component that prints a read time. That was checked by component, not figure by figure.
- 36 have no read-time label. Read by hand: they print the source's own date, or are listed only in the Sources page's Data use table.
- 1 (`feed:commod-petroleum-fred`) could not be traced.

Also searched: 211 components that load data (20 had no date of any kind; one, the analysts' target, was a real gap) and 44 feeds used directly (5 without a read time; one, OKX's ratio, was a real gap).
Left: 143 of the 163 have no check on the date inside. On some lists (the risk strip, style chips) the date shows only on hover, which a phone does not have.

## Needs another file or a decision

- **Jobless claims and Treasury auctions:** neither card is wrong: both show their own dates, and the auction card lists sales whose result is not in the data yet. Both sources publish weeks behind. Newer auction results (to 2026-12-17, TreasuryDirect) are already kept in `rates-extra:td-auctioned`; using them on the card is a small change. Newer claims need another source, such as FRED's ICSA series, which this site does not read.
- **CFTC positions:** the newest report is dated Wednesday 2026-12-16 and the one before Monday 2026-12-14, so "change on the week" may cover two days. Not settled.
- **BLS release dates:** FRED answers with no date still to come, so the list is empty. The page falls back to its note.

## After the deploy, in minutes 00-09 or 30-39

1. `?only=reconcile`: the first real run of the new kinds.
2. `?only=pipeline7&step=remeasure&second=1`: a dry run; expect the four rows above under `second`. Then the same with `&apply=1`.
3. `?only=pipeline7&step=foreign-days`: read `dated`.
4. `?only=audit1&family=prices`: the split and step causes.

## Changelog lines

- A nightly check now works out figures on the weather, politics, sports, macro, crypto, currency and futures tabs again from stored data, and most graded calls' moves.
- The Sources page now names a source that answers on time with an old figure.
- Commodities: the headline price names its contract when it is not the first month of the curve.
- The analysts' average target shows the day it was read. The coin page shows when OKX's account ratio was read.

One line already published is wrong for what is stored: "Closes in Tokyo, Seoul, Sydney and other Asia-Pacific markets carry their own trading day." Better: "Closes in Shanghai, Shenzhen, Bangkok, Jakarta and Mumbai are dated by their own exchange's day."

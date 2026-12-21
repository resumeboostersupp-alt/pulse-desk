# pipeline9 audit

Owner 2026-12-21: "Can we keep going thru our data and make sure there are no errors to make sure we're achieving maximum accuracy" and "We must ensure no staleness".

## Part a: the day change that skipped a session

**What was wrong.** The nightly scans keep each stock's close and previous close from one Yahoo answer (kv `day-quotes`). The previous close was "the last bar before it that has a close". When the answer has no close for the session just before, that is an older session's close, and a two-session move is shown as the day change. Session 2026-12-18:

| stock | 12-16 | 12-17 | 12-18 | shown | true |
|---|---|---|---|---|---|
| TK | 12.55 | 12.96 | 13.37 | +6.5% | +3.2% |
| HL | 11.36 | 11.53 | 11.70 | +3.0% | +1.5% |
| NWL | 5.17 | 5.21 | 5.25 | +1.5% | +0.8% |

TK's wrong change crossed the board's 5% line, so it held one pre-score point it should not have had. HL's and NWL's did not.

**What is not proved.** That Yahoo's answer lacked 12-17 is an inference: it is the only way the old code gives these three numbers, but the answer itself is not kept. The 12-17 closes of TK and NWL have one source (Yahoo's own later answer, in `closes_daily`): Marketstack's stored bars for them stop at 12-11. HL's 11.53 agrees with Marketstack's bar.

**Where the same fault was.** Every reader that took "the bar before" by position:

| reader | shown on | now |
|---|---|---|
| `day-listing.ts` sparkDayQuotes | Explosive board, Under $10, Screen everything's day move for scan stocks, stock search | the session before, else the stored close, else empty with the reason |
| `universe-wide.ts` parseSparkDaily | every stock outside the scans (US exchanges, OTC, abroad) | the same; abroad, empty when the answer lists a day in between with no close |
| `explosive-board.ts` barRead | the board's day change and opening gap | both empty when the chart lacks the session before; the listing's change is shown |
| `symbol-master.ts` measureOn | the wider scan's flags (Stocks, Screener) | counted by session, as the nightly scan is since pipeline7 |
| `live-now.ts` parseSpark | sector funds' "today" and "five days" | counted by session, and the time is that of the last price, not of an empty bar |

**The rule** (amendment `2026-12-21-pipeline9-previous-session-close`, in its own commit before the code). The previous close counts only when its bar is the NYSE session just before. Otherwise the site's stored close of that session is used: `closes_daily` first, then the every-stock store. It is used only when the store and the answer agree within 0.2% on the older day the answer does have, so a split or another listing cannot become a day change. The page says "stored close" beside the change and names the store on hover. When no store can stand in, the change is empty and says "no prior close", with the reason on hover.

The split and 20% step guards read only the price, not the previous close, and work as before.

**Registered tests.** Forward records that read the day change: explosive-board-forward-v2, catalyst-window, squeeze-watch, squeeze-v2, squeeze-v3, after-hours, drivers-ensemble, drivers-readings, explosive4, picks-movers, explosive-top10, explosive-fuel-spark, screener2-wide-indicator, screener3-opportunities, screener4-best-buys. Nothing scored is changed, no bar or verdict is changed, and a board already built keeps its rows.

**Stored copies.** `GET /api/collect?only=pipeline7&step=prev-close` lists each stored previous close that equals a stored close of an older session while a store holds the right one. It writes nothing. With `&apply=1` it corrects `day-quotes` and `universe_names`, only in minutes 00-09 and 30-39. A previous close that differs in any other way, or that no store can check, is counted and left. `alsoShown` lists where the old change stays until the next session's build. The number of rows is known only from this dry run: the reconcile found three among 5,236 compared, but only about 2,480 of those had an independent copy, so more may turn up.

**Halfway closes.** All three 12-17 closes are exactly halfway between their neighbours. `GET /api/collect?only=audit1&family=midpoints` counts such closes over 60 sessions, by day and source, against closes 1 to 3 cents off halfway (chance) and against Marketstack's bar. Read only. The result goes in part b.

**Failing first.** The code before this change reads 12.55, 11.36 and 5.17 as previous closes from an answer without 12-17. `src/lib/prev-close.test.ts` holds the three rows.

### Left out of part a
- Stock page charts (`market.functions.ts`, `tab-extras.ts`) also take the bar before by position; they cover futures, coins and intraday ranges too, so each needs its own calendar. Part b.
- A scan stock whose answer lacks the session before gets no scan row that night, since pipeline7; it is filled in after the next session. Not changed here.

### Changelog lines
- A stock's day change is now always measured from the session before, so a two-day move can no longer show as one day's.
- When the price source leaves out a session, the day change uses the site's own stored close and says so, or stays empty and says why.
- The sector funds' "today" and "five days" now count trading sessions, so you can compare them with each other.

## Part b: stale macro cards, the nine dividend pairs, Vishay's 20-session move, stock charts

**Claims and auctions.** Both readers worked; their sources run behind. The Labor Department's database ended on the week of 2026-11-21 while the site already held the two later weeks in FRED's copy of the same series (181,000 and 193,000, `macro-readings`). The Treasury's dataset had no result after 2026-10-15 while the Rates part already kept TreasuryDirect's last two weeks of sales. The Macro cards now add those rows and mark each with its source; a row the first source holds is never replaced. pipeline8 said the site does not read FRED's claims series: that was wrong. If the Labor Department refuses the request, nothing is filled in from elsewhere. Auctions held between 2026-10-15 and TreasuryDirect's two weeks stay in "Held, result not in the data yet", because no store holds them.

**The nine dividend pairs** (stored rows, 2026-12-21 12:30Z):

| stock | page | Marketstack | decision |
|---|---|---|---|
| SCCO | 1.076238 | 1.10 | Ours right. A 1.2% stock dividend on the same day and a 1% one since: 1.10 / 1.012 / 1.01 |
| CBSH | 0.262 | 0.275 | Ours right. A 5% stock dividend on the same day: 0.275 / 1.05 |
| EMBJ | 0.04125 | 0.17 | Ours right. 0.165 before a 4-for-1 split, rounded to the cent |
| BAP | 14.276 | 1.46 | Ours right. Marketstack's figure is ten times too small, as in 2024 and 2023 |
| GRFS, RCI, HMC | 0.162, 0.351, 0.712 | 0.17, 0.36, 0.70 | Within 6%, amounts that are no round cents: companies that pay in euros, Canadian dollars and yen. That the gap is the exchange rate is an inference |
| AU | 0.71 | 1.30 | Not settled. 2026-08-21 shows the same ratio (0.72 against 1.32); the two payments before agree. Only the company's filing can say |
| ELPC | 0.199 | 0.11 | Not settled |

The comparison now knows the first seven; AU and ELPC stay "unexplained". CBSH is left with one fault: Yahoo has not restated its earlier 2026 payments for the 5% stock dividend, so its trailing yield is up to 4% (of itself) too high until Yahoo does.

**Two faults on our own page, found on the way.**
- Yahoo lists one payment on two sessions in a row (BAP 2020-04-08 and 04-09, AU 2024-03-13 and 03-14). Both were counted in that year's dividends, growth, years without a cut and total return. On the stored rows BAP's 2020 falls from 17.606 to 8.803 a share. It is now one payment, on the later day. For BAP Marketstack holds only 04-09. For AU Marketstack lists both days too, so reading them as one payment rests on the company's half-yearly rhythm, not on a second source. Weekly payers are left alone.
- Yahoo's list lacks payments Marketstack holds: SCCO 2026-11-03, HMC 2026-03-30 and 09-30, ELPC 2025-12-24 and early January. The row now carries a "payment missing" flag that names the ex-days and says the yield may be too low, and is no longer called overdue when the newest payment is the missing one. No figure is filled in: Marketstack's dividends have not passed their own comparison. The dividend safety score still counts such a payer as late, because it is a registered input.

**Vishay (VSH).** (Refuted by pipeline10 b, research/pipeline10/audit-b.md: the pack holds one close and is not what the page read.) The Screener keeps its own packed closes, and the nightly step only ever added the newest session. The page's +5.76% is the move from 11-18 (25.19); the 20th session back is 11-19 (25.05), which gives +6.35%. So VSH's pack lacks 11-19. That is an inference from the two figures; `step=pack-holes&s=VSH` prints the pack and settles it. It survived every night because nothing filled a hole, and `family=screener` recomputes from the same pack. Now the nightly step fills any missing session of the last 30 from `closes_daily`, only when the closes on both sides agree with it within 0.2%.

**Stock page charts.** On a US stock's daily chart a bar whose session before is missing now has no day change, and the read-out names the missing session. The Claude and ChatGPT tool `get_stock` does the same. Past weekdays when the exchange shut outside its own rules (2025-01-09, 2018-12-05 and earlier) are known. A new closure of that kind would be named as missing until it is added. Futures, coins and intraday are as they were. The price and change at the top of the page come from the live quote, not from the chart.

**Registered tests.** Amendment `2026-12-21-pipeline9-holes-and-repeats`, alone in its commit before the code. It covers screener2-wide-indicator, screener3-opportunities, screener4-best-buys, dividend-safety-cut and dividend-portfolios. No scored row, verdict or bar changes.

**Dry runs, for the database window.**
- `?only=pipeline7&step=pack-holes&s=VSH`: `filled: 1`, 2026-11-19, and the pack under `shown`.
- `?only=pipeline7&step=pack-holes`: how many stocks and sessions, and `apart`: days where the pack and `closes_daily` differ by more than 0.2%, with Marketstack's close. Those are counted, never changed. `&apply=1` writes, minutes 00-09 and 30-39 only.
- `?only=audit1&family=dividend-gaps`: how many payers have a repeated or a missing payment.
- `?only=audit1&family=dividend-pairs`: "unexplained" should hold only AU and ELPC of the nine.

**Failing first.** `src/lib/pipeline9/pipeline9-b.test.ts` holds the real rows above; without the change VSH's hole stays, BAP counts twice, seven pairs are unexplained and the claims card ends on 11-21.

### Left out of part b
- The count of halfway closes (`family=midpoints`): it reads the live store and part a was not deployed when this was written.
- AU's and ELPC's true amounts: no stored row settles them; it needs the companies' filings.
- Treasury auctions between 2026-10-15 and TreasuryDirect's two weeks: no approved store holds them.
- Payments missing from Yahoo's list are named, not added to the yield.

### Changelog lines
- The weekly jobless claims card now shows the newest published weeks, with the source named beside each one.
- US Treasury auctions of the last two weeks now show their results, marked TreasuryDirect when the main dataset is behind.
- A dividend that Yahoo lists twice is now counted once, so a payer's yearly dividends and growth are right.
- The Dividends tab now flags a payer when a payment seems to be missing, so you know its yield may be too low.
- On Screen everything, 5- and 20-session moves now start from the right day, because missing closes are filled in every night.
- A US stock's chart now says when a session is missing instead of showing a two-day move as one day's.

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

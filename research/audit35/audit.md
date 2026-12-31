# audit35: a closed market day, nine tests without a judge, and the outside view's answer

2026-12-31. No judge was run, no outcome of an open test or later price was read, and nothing outside this machine was asked. All tests use made-up rows.

## 1. The closed day

The exchange was shut on 2025-01-09, a day of mourning. `src/lib/nyse-calendar.ts` works from yearly rules, so it counts that day as a session.

**One page showed a figure that can be wrong: the Catalysts page, "its past reports".** A report filed on 2025-01-08 or 2025-01-10 looked for a close on the 9th, found none and was left out. An older report took its place, or the list was one short. Mended. It is shown only and no record keeps it.

**No due day is off.** Every record that writes rows day by day started in December 2026.

The calendar itself is not changed: open tests were registered on its count. It now also holds the list of unplanned closed days and three helpers (`traded`, `tradedBefore`, `tradedAfter`) for code that looks up a close beside a past day.

### Places that count sessions

| Place | Off by one? | Done |
|---|---|---|
| Catalysts page, past report moves (`catalysts6/calendar6.ts`, `view.server.ts`) | Yes, for reports filed 2025-01-08 and 2025-01-10 | Mended |
| Data check "closes on a day the market was shut" (`audit1/checks.ts`) | It did not flag a close dated on an unplanned closed day | Mended. It may now name some; none was counted here |
| `2026-12-07-sec-fundamentals-history` (`sec-history.ts` sessionsAfter) | Yes, one sample: for 2024-12-31 "20 sessions later" is 2025-01-29, truly 2025-01-30. "5 later" is right | Left. The test is open, and a mend would change its rows |
| Filing reactions (`history/digest.ts`, `keep.server.ts`, `j1-right.server.ts`) | A filing placed on 2025-01-09 or 2025-01-10 gets no move and is left out. No wrong figure | Left. It would change the rows of `2026-12-30-earn6-filing-reaction-right-clock`, read again on 2027-02-20 |
| Dividends counted once (`pipeline9/dividend-lists.ts`) | One payment listed on both 2025-01-08 and 2025-01-10 would count twice. Not known to happen | Left. It feeds the safety score that `2026-12-12-dividend-safety-cut-forward` keeps |
| Previous close, holes in price packs, history fills, sharp-rise bars, second checks | No. They already knew the day | The list now has one home |
| Charts, scans, options, short interest, Congress trades, last results, records, judges | No. They read recent sessions, or the first price on or after a day | Nothing |
| Filing clock, bar gaps, volume checks | A note for us only, on recent days | Nothing |

Finished studies that used the calendar over January 2025. Named only; no figure or verdict changes:
the backtests congress-lean, congress-self-directed, congress-signals, congress-trades, drivers, explosive (v1 to v4), sig12-shortvol, squeeze (v1 to v3 and rebuilt), swing2, after-hours; earn4-moved, earn7-made, cause2-made, explosive-fetch, fetch-finra-shortvol-history, congress-history-build, filings-features, rise7-causes; the catalysts5 export; J1 (`history/studies.server.ts`). Whether each really read a price beside that day was not checked one by one.

### 2027 and 2028

**No copy of the exchange's own list is stored**, so this is not a check against it. The four calendars in the code were compared day by day and agree on every day they cover: the rules (all), `tests2/known.ts` (2024 to 2027, closing times too), `rise/bars.ts` (2024 to 2028) and `exploder-forward.ts` (2026 to 2028). The second and fourth say they were typed from the published list.

| Year | Shut | Closes at 13:00 |
|---|---|---|
| 2027 | 01-01, 01-18, 02-15, 03-26, 05-31, 06-18, 07-05, 09-06, 11-25, 12-24 | 11-26 |
| 2028 | 01-17, 02-21, 04-14, 05-29, 06-19, 07-04, 09-04, 11-23, 12-25 | 07-03, 11-24 |

### Any other unplanned closed day in a record's window?

No. In stored prices of 117 stocks from 2024-01-01 to 2026-12-24, the weekdays on which fewer than five of them have a price are the calendar's own plus 2025-01-09. Records that write day by day hold no unplanned closed day. Two open tests look back over 2025-01-09: the SEC figures test and the filing reactions test, both above.

A future one is not covered. The next day of mourning has to be typed into `SPECIAL_CLOSURES`, and the calendar's own count will still not know it.

## 2. The outside view

Scored once at 14:32Z: three questions, all too few to tell. The table is in research/audit34/audit.md. The ledger and the reading list say so. The day list (mode=test-days) named nothing as passed.
The league table of stock ideas (buys12) now names the entry among those it leaves out, as a test about bets. No row or figure of the table moved.

## 3. The calendar of looks

Two open tests named a day that it could not read. It now can:

- `2026-12-31-card8-nfl-before-start-forward`: 2029-02-20 (winner, spread) and 2031-02-20 (total).
- `2026-12-05-breakout-rules-forward`: 2028-01-31 or sooner, at its count.

**What follows: football bets are held until 2031-02-21, not 2028-07-09**, and so are games whose league the name does not tell (they stood at 2028-11-21). The map of where BUYs go wrong cannot read those before then. No day of any judge moved.

Two more entries now read "by" their day and not "on" it, as their words say: `src2-cflmi-unemployment-chance-forward` and `src4-sleeper-props-pre-kickoff-forward`.

131 open entries still name no day. Most change or describe another entry and follow its day. The ones that hold bets and end at a count or a point in the season:

| Entry | Ends |
|---|---|
| 2026-12-05-nfl-game-model-forward | 400 games, or the end of the 2027 regular season |
| 2026-12-07-nfl-role-news-forward | 150 events, or week 8 of 2027 |
| 2026-12-07-props-usage-matchup-forward | 400 units, or week 8 of 2027 |
| 2026-12-12-m5-btc15-forward | 1,000 rows |
| 2026-12-13-m5-btc15-vs-exchange-forward | 500 paired rows |

None names a date, so none was given one.

## 4. Nine tests get a judge

All nine are read once on 2027-06-30 by mode=looks: the six `bet-media-forward` entries, `sentiment4-bet-leadlag`, `-bet-gap` and `-mood-calibration`. The list of tests nobody judges goes from 58 to 49.

**Do they hold rows?** The mood marks do: 13,749 rows on games alone, with an outcome named, in the stored answer of mode=starts. The calibration reads those same marks, so it holds rows too; the old reason said it might hold none. The headline marks (`bet_media_marks`) were not in any stored answer. The counts after the release say it (section 5). Versions 1 to 5 of the matcher ran for days only, so expect "too few to tell" for them.

Each judge counts until its day. On the day two programs work out every cell; where they differ it names the cell and keeps nothing.

Choices where the words leave room, the harder one each time:

- "By 2 standard errors overall and in each half": each half needs its own 2, not only a mean above zero.
- Halves: split at the middle mark's day; that day belongs to the earlier half.
- A cell with too few rows counts as p = 1 in the correction. Lead and gap share one correction over seven cells.
- Fee: Kalshi 7% on 100 contracts; Polymarket the stored rate, 5% where none is stored.
- Later quote with no bid: the side fetches nothing. It is not dropped as missing.
- Entry quote: the newest of three stored ones, two-sided, at most 24 hours old. Older: no trade, and counted.
- First quote after the wait: however late. A bet that ended before then is in no trade of that length, and counted.
- "Over the last 7 marks": against the seventh mark back, for the same outcome. "7 days earlier": that very day, same matcher version.
- More stories than usual, headlines: against other marks of the same day and subject. Mood: against the same event's quiet marks.
- Two readers of the headlines are never pooled: each gets its own cells, all in one correction.
- Results known by 2027-06-30.

**Two gaps in the records:**

1. The mood test asks for each mark's entry quote with its age. The marks never kept it, and the list of bets keeps only its last quote. From the release on a mark keeps it. Marks before that use the tracked quotes or the day's own price when it came before the mark; the answer says how many each.
2. The headline entries describe an event's usual as "mean daily count over its earlier marked days". The code that writes the marks uses stories a day over the 13 days before the last. The judge uses the stored figure, and the answer says so.

## 5. After the release, in this order

1. `/api/jobs?mode=looks&dry=1&id=2026-12-14-bet-media-forward-v6` (then the other five). Expect: counts only until 2027-06-30, `look` null. 0 units for version 6 = its record is not being written: find that first.
2. `/api/jobs?mode=looks&dry=1&id=2026-12-14-sentiment4-bet-leadlag`, then `-bet-gap` and `-mood-calibration`. Expect 13,749 units or more.
3. `/api/jobs?mode=test-days`. Expect: the two outside view lines gone from `waiting`, `passed` empty.
4. The data check of prices (audit1). `closes-not-session` may name closes dated 2018-12-05 or 2025-01-09. If so, look at them before anything is removed.
5. The Catalysts page, a company that filed results on 2025-01-10: its past reports now hold that day.

None of these reads an outcome.

## 6. Not verified

- The live site was not opened. No count of headline marks was seen.
- The time the mood reading takes on half a year of marks. It reads twenty days at a time. Working the cells out took under two seconds and about half a gigabyte of memory on 165,000 made-up rows (900 a day to June); the database part was not timed.
- The published holiday list (no copy).

## 7. Skipped

Items 2, 3, 4 and 7 of the brief wait for their days or the owner.

## Changelog lines

- fix: The Catalysts page no longer skips a company's report from 8 or 10 January 2025, beside a day the market was shut for mourning.
- data: We scored one combined outside view of bets against the market. There were 17 bets to judge it on and it needs 300, so it is too few to tell.
- data: Nine tests of whether news moves bets now each get one final answer on 30 June 2027.
- data: Each daily news mood for a bet now keeps the price of that moment, so we can later say what you would have paid.

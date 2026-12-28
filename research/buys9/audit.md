# buys9: the BUY word through the hours after a close (2026-12-28)

Answer: buys6 left every session with a gap in which no stock was called a BUY. It ran from 15 minutes after the close until the first Screener lap that had half of each group of stocks read, about 81 minutes. A stock's word is now settled as soon as its own rows are stored. Until then it keeps the last finished session's word with that session's date beside it, and a stock that already fails at the new close is not a BUY on any page.

Nothing is registered: no threshold, record, schedule or outside host changed. The rule is still strict-v1, frozen.

## 1. How long the gap was

From the logs of 400 universe runs, 2026-12-20 06:02 to 2026-12-27 22:32 New York. The code measured is the one live then; buys6 was not deployed, so the length of its gap is worked out from when its stored inputs were in, not watched.

- **Laps finish.** 400 of 400 Screener laps ended in the same call they began in. Median 17 seconds, longest 34. An unfinished lap was not the cause.
- **What was waited for.** buys6 wrote no answer until half of the $1B+ stocks and half of the rest were read at the new close. The $1B+ readings come from the collector's own step, after the 17:01 Screener run, so the first run that saw both was the one at 17:31.

| Session | First new closes in rows | Most small stocks read | Both groups read |
|---|---|---|---|
| 2026-12-21 | 16:32 | 17:06 | 17:36 |
| 2026-12-22 | 17:06 | 17:06 | 17:36 |
| 2026-12-23 | 17:06 | 17:06 | 17:36 |
| 2026-12-24 (early close) | 14:06 | 14:06 | 14:36 |

- The pages move to the new session 15 minutes after the close (16:15, or 13:15), so the lists had no BUY for about 81 minutes on each of the four sessions. New closes stood on the pages without an answer for about 30 minutes, 64 on 2026-12-21.
- "Both groups read" is inferred from the counts in the logs. The collector's exact minute is not in them.

## 2. What changed

- **Settled stock by stock.** The answer is written after every Screener call, and by the collector just before it stores the nightly view. Until half of each group is read it is marked open. Its half-read test is the one the records already use.
- **One word, with its date.** `wordOf` in `src/lib/buys6/shown.ts` gives a stock's word and the session it is for. A page draws "at the 2026-12-22 close" beside a word that is for another session than the price it stands by. The old word lasts one session only.
- **A stock that fails is settled first.** Before a slice of rows is written, any BUY of the session before whose new close already fails a condition is settled, so the middle of a lap cannot show it. SPY falling to or under its average ends every BUY at once.
- **Lists.** Every stock, Best buys, Opportunities, Undervalued, Scans, Today, the shared list cells and the stock tools draw on the last finished session while the new one is open, and say so in one line. The Every stock download has a last column, `reading_close_day`.
- **Kept copies.** While a session is open a server copy lasts 15 seconds in place of 5 minutes, and a browser's copy lasts one minute.

No new schedule or outside host. A page load reads the one stored answer it read before; Best buys and Opportunities add the kept names to a query they already ran.

## 3. The proof

`src/lib/buys9/changeover.test.ts` walks 11 made-up stocks from one session to the next: before the new close, before and after each row of a lap, after the first call, after the view's answer, after the view, after the next lap, and at the end. At each step it reads the server answers of Every stock (rows, filter, count, download), the list cells, Today, Best buys, Opportunities, Undervalued, Scans and the stock tools, and the function the Signal card calls. It fails if one stock is a BUY and not a BUY for the same close, if a word for another close lacks its date, or if a failing stock is a BUY anywhere. A second test does the same in the middle of the real Screener call.

buys6's test that the records write the same rows with and without the stored answer still passes unchanged.

## 4. Stocks that miss by one condition

Counted by code, not yet read: this repository's Actions have no database address. `mode=buys6-check` now returns `oneMiss`: of the stocks the older rule reads BUY, how many miss no condition, exactly one (by condition), and more. Every condition is worked out for every stock, where the page names only the first. No return is read. No line was added to the pages, since there is no count to state yet.

## 5. `mode=buys4-map`

`names`, `laggards`, `share` and `examples` now count the BUYs each page shows. The count under the older rule, which the records grade, is beside them as `older`, with the rule's name.

## Check after the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/jobs?mode=buys6-check`: `disagree` 0. Outside the changeover, `changeover.open` is false and `changeover.keptWord` is 0. Read `oneMiss`.
2. On a trading day between 16:30 and 17:40 New York, the same call: `changeover.listedOn` is the session before while `open` is true, then today's. `changeover.answerAt` should be no later than `changeover.viewAt` when the collector was the last to write.
3. In the same window open Every stock's BUY list: it is not empty (unless SPY is not above its average), says the new close is still being checked, and any row at the new close with an older word says "at the ... close".
4. The collector's "signals today" note ends with "stricter BUYs shown for ...".
5. `/api/jobs?mode=buys4-map`: each surface has `older`, and `names` is far below `older.names`.

## Not verified

- Nothing was read from the live store or the live pages.
- The collector's minute, so how much sooner the answer lands. Expected: the small stocks at the 17:01 run and the $1B+ stocks at the collector's next step.
- From the close until the first run that stores new closes, a list shows the last finished session with its date. A stock's own page can have the new close earlier; it then says no if that close already fails, while a list still shows the older word with the older close.
- Two writers finishing in the same instant could still overwrite one another. An open answer keeps what the stored one had settled, and the next call works it out again.
- A page left open keeps the words it loaded, as before.

## Next rounds

- Read `oneMiss` over a few sessions; add one plain line if one condition explains most near misses.
- After January's laggard list, compare the shown names with the shadow record's on the live store.

## Changelog lines

- fix: Stock lists no longer go empty of LEANS UP after the close. Until a stock's new close is checked it keeps its last word, with that close's date beside it.
- fix: A stock that already fails the rule at the new close loses LEANS UP on every page at the same time, even while the rest are still being checked.

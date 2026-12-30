# Round 8c: a stock's big one-day rises, to the newest session (2026-12-30)

**Short answer.** "Its big one-day rises" on a stock's page now reaches the newest full session. Before, it ended where that stock's long price history ends, so a stock could be on the Spikes list for a day its own page did not know. The study of round 7, its counts, its files and the register are unchanged.

## What was wrong

- The part read the long history only. The sessions after it are in the stores the site fills every night, where nothing looked.
- The study's own list says "to 24 December", but it holds no rise of any stock after 18 December. A rise from 21 to 24 December was in neither place. The page now looks up every day after 18 December itself.

## What it does now

- Newer sessions are added to the long history from the nightly closes and the price packs, only while they agree with it within 1% on the newest days both hold. Where they do not, nothing is joined, the list ends where it did, and the page says so.
- The joined series goes through the same reader as before, with the same checks for data errors. A step without trading behind it, or the size of a split we have stored, is not shown as a rise; its day is named as "the price needs a second look". A new day that would make the reader cut or rescale older days is not added.
- Newer rises are found when the part is opened, by the study's rules, and are not in the study's counts. The page says that.
- Under a newer rise stands what has not been looked up for that day: the company's filings, purchases by insiders and activist holders' filings, the market's moves, the stocks that usually move like it, or, for makers of drugs and devices, the FDA's decisions and trial results (looked up for rises to 1 December 2026). Where a filing or market part is missing, "nothing found" reads "Nothing found in what we could look up", and the day is not counted as one with nothing beside it.
- "The stocks that usually move like it" is answered from the same moves, with the same SPY figure, as "Which stocks?" and the Spikes list.

## What one page read costs

On a made-up store with a week of packs for about 3,900 stocks and 22 years of history for the stock and SPY, on a Mac:

| One read of the part | Before | Now |
|---|---|---|
| No newer rise, first read | 4 queries, 35 KB, 72 ms | 10 queries, 36 KB, 239 ms |
| No newer rise, next read | 2 queries, 17 KB, 45 ms | 5 queries, 18 KB, 51 ms |
| A newer rise, first read | not found | 26 queries, 718 KB, 261 ms |
| A newer rise, next read | not found | 14 queries, 18 KB, 51 ms |

The 718 KB are the market's moves, read once in ten minutes for all stocks and days. SPY is kept for half an hour (three hours before), so a new session shows sooner. One run each, before the line on past results days was added to the part, which costs one query more in every row; on the site the way to the database is added to every query.

## Checked

On made-up stores shaped like the site's: the list and the Spikes list give the same day, the same gain and the same answer about like movers; a rise in the last sessions of the study's window is found; a step without trading and a split are left out and named; two share bases are not joined; the parts on FDA news and on the day before a rise still work.

Not checked: the page on the real site.

## Changelog lines

- fix: A stock's list of big one-day rises now reaches the newest trading day, so it agrees with the Spikes list. Rises after December 18 are looked up when you open it and are not in the study's counts.
- feature: Under a newer rise, the page says what we have not looked up for that day yet, such as filings or FDA decisions.

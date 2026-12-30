# Kalshi and Polymarket tabs, round 2: prices right and fresh

## Part a: every shown price carries its own read time (kpm2-a, 2026-12-30)

What was wrong. Kalshi's list is read in parts over several hours, so two rows on one page can be hours apart. Round 1
fixed the event cards and boards. The rest of the two tabs, and Best bets, still put one time beside many prices.

| Where | Before | After |
|---|---|---|
| Questions, each row | The newest read in the whole list | The shown outcome's own read; the runners-up say theirs when it is over 5 minutes apart |
| Questions, "stored price" mark and the live check's line | "the stored one from" the newest read | A stored price, with its own age on the row |
| An opened question | The first outcome's time stood for all of them | Each stored outcome its own; the header gives the oldest and the newest when they differ |
| An opened question, the other exchange | No time; the chart said it "costs X now" | Its own age; the prediction does not compare it past 45 minutes and says why |
| Best bets | Ages fixed when the list was worked out: "3 min ago" for as long as the list was kept | Worked out from each quote's own time while the page is open |
| Best bets, pair lock-ins and price savings | Ranked whatever the two ages, marked stale after 60 minutes | Not ranked once either price is over 45 minutes old; the row is named with both ages |
| Event card, table of outcomes | One time for all the prices in it | A price read at another time says so under it |
| Market lists | The list's day move beside a newer price it was not measured to | Left off once the newer price is a point or more away, as Questions already did |
| "Closing near even" | Closing time only | Also when the price was read |
| Page headers and the figure row | "stored list" and the newest read | "newest price read" |
| Live quotes kept up to a minute | Dated now | Dated when the exchange gave them |

Count from stored rows, one moment (2026-12-30 06:32 UTC), the most traded markets of each exchange:

| | Kalshi | Polymarket |
|---|---|---|
| First 30: read over 5 minutes before the time the page gave them | 29 | 4 |
| First 100 | 91 | 7 |
| First 600 | 529 | 47 |
| First 600: over 45 minutes before it | 480 | 42 |

These counts are of market rows in the boards' order, not of Questions rows, which group a field's outcomes.

The test that holds it: src/lib/own-read-time.test.ts draws the components and reads the words a visitor would see. Each
surface gets prices read at different times, and the test fails when one is drawn with another's.

Shown marks only. The stored Best bets list and the daily record written from it are unchanged: the test compares the
record's rows before and after. No registered test, verdict or grader reads the new functions.

The two base rates on the strategy view. "About −20% a contract" and "3 in 100 accounts show lasting skill" have no source
in this repository, so both are gone, with the sentence that rested on them. In their place is the figure the repository
already records with its source (research/signal-catalog-2026-12-08.md): on Kalshi, takers lost about 32% on average and
makers about 10%, over more than 300,000 contracts (Bürgi, Deng and Whelan, CESifo Working Paper 12122, 2025).

Requests to an exchange added: none. Queries added: none; two existing ones return one column more.

Left as it is:

- The line under a Best bets row saying what it was ranked on keeps the figures of the moment it was ranked, and says so.
- The day's move is not recomputed against the newer price: the exchange's own day has moved on too.

## Not verified

- None of the new screens has been seen in a browser. They need the live check after release.

## Changelog lines

- fix: In Questions on Kalshi and Polymarket, each row now shows when its own price was read. Before, every row showed the newest time in the whole list, so a price hours old could say it was minutes old.
- fix: In an opened Kalshi or Polymarket question, each stored outcome shows its own time, and the other exchange's price shows its age instead of saying "now". The two are not compared when either is over 45 minutes old.
- fix: Best bets works out how old each quote is while you look, not when the list was made. A row that only compares two exchanges is left out of the ranking once either price is over 45 minutes old, and the page names it with both ages.
- fix: On the Kalshi and Polymarket market lists, a day's move is no longer shown beside a newer price it was not measured to.
- data: The strategy view no longer quotes two average results that had no source. It now gives the published figure for Kalshi buyers and sellers, with a link to the study.

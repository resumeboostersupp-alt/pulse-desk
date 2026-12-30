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

## Part b: what each price is, and markets that no longer trade (kpm2-b, 2026-12-30)

**Two words, two units.** A chance is a percentage. A price is in cents and is only ever what a share costs to buy now:
Yes at the best ask, No at one dollar less the best bid. The middle of the bid and ask is a chance, never a price. Before,
lists wrote the middle as "45¢", which nobody could buy at: on the stored rows the ask was higher by 1.36¢ on average on
Kalshi and 0.80¢ on Polymarket.

| Book | Kalshi (870 stored rows) | Polymarket (809) | What the page says |
|---|---|---|---|
| Bid and ask within 20¢ | 714 | 661 | Chance from the middle; what Yes and No cost |
| Both, further apart | 6 | 5 | Chance from the last trade, held inside the two offers and marked |
| No seller of Yes | 129 | 27 | "nobody is selling Yes", and what No costs |
| No buyer of Yes | 21 | 116 | What Yes costs, "nobody is selling No" |
| Neither, or bid above ask | 0 | 0 | No price is given |

All 1,679 rows were run through the new code: what Yes and No cost matched the stored bid and ask on every one, and every
chance called "the middle" was the middle. The last two states did not occur in them, so they are checked by hand-worked
cases in src/lib/shut-markets.test.ts.

**Markets that no longer trade.** Kalshi answers when asked about a market that is paused, closed or settled. The site
counted those answers and threw them away, so finished games kept their last price at the top. Asked at 07:01 UTC about
the 200 stored Kalshi rows with the oldest prices, it said 157 were not trading: 154 of the 192 rows over 45 minutes old,
and 23 of the first 30 rows of the board. The answers and Kalshi's reason are now kept. Such a market leaves every list, gets no
verdict, gap or "cheaper" mark, and is named apart under "Not trading now". A later read that finds it trading brings it
back. No BUY was shown on any of them, and all 161 legs of the matched questions and shown pairs asked were trading.

How many were paused, waiting for a result or settled is not known: that check kept only "not trading".

Registered tests keep reading the stored rows as before. Four read the board as shown and can have logged rows on markets
that no longer traded; their results were not read and no row was changed: 2026-12-14-bets5-verdict-forward,
2026-12-19-bets6-ladder-forward, 2026-12-20-bets8-history-v2-forward, 2026-12-20-bets8-time-decay-forward.

Requests to an exchange added: none. One small stored row more is read, at most once every two minutes per server.

Left as it is: a re-read brings the price but not the number of shares on offer, so that number can be older than the price.

## Part c: a reading plan for Kalshi (kpm2-c, 2026-12-30). Off until its switch is on

**How old the prices are.** Stored rows at 06:32 UTC, minutes since each price was read:

| | Kalshi, over 45 minutes old | Polymarket |
|---|---|---|
| First 30 rows of the board | 63% | 13% |
| Rows 31 to 100 | 67% | 4% |
| Rows 101 to 300 | 88% | 10% |
| Rows 301 to 600 | 82% | 6% |
| Closing within 3 hours | 65% | |
| Closing in 3 to 24 hours | 100% | |
| Moved 2 points or more in the day | 83% | |
| Median age, all rows read | 114 min | 23 min |

Polymarket needs no plan. Kalshi's list takes several hours to walk, so only the half-hourly re-read of the 200 most
traded keeps a price fresh, and 75 of those 200 were games already over.

**The plan.** A market Kalshi last said is over is asked again after six hours instead of every half hour. Its place goes
to the open market where a fresh price is worth most: minutes since it was read, times place on the board, times nearness
of the close, times the day's move, times two when it is matched with Polymarket (src/lib/reading-plan.ts).

**Before and after, worked out on stored rows.** 870 stored Kalshi rows, 152 of them known not to be trading and taken
out of both columns. Six half-hourly re-reads were run forward twice with the real code, the list itself standing still.
Markets with a price over 45 minutes old, five minutes after a re-read:

| Open markets | First re-read, before | after | Sixth, before | after |
|---|---|---|---|---|
| First 30 | 1 of 30 | 0 | 2 of 30 | 1 |
| 31 to 100 | 41 of 70 | 18 | 48 of 67 | 25 |
| 101 to 300 | 162 of 200 | 127 | 180 of 199 | 145 |
| Closing in 3 to 24 hours | 250 of 271 | 220 | 250 of 271 | 145 |
| Moved 2 points or more | 163 of 234 | 100 | 184 of 227 | 121 |
| All | 552 of 718 | 477 | 593 of 689 | 443 |

Requests to Kalshi: 12 before and 12 after over the six runs. The plan fills only the hundreds the old picks would have
used, so the day's total of about 7,600 does not rise.

**Registered tests.** The note was entered before the code (2026-12-30-kpm2-reading-plan). The added quotes are kept
apart: not in the stored list, not in the re-reads other tests use, not in the board four forward records choose from. A
test in src/lib/reading-plan.test.ts holds that. Those records could lose a re-read only if a market Kalshi called over
trades again within six hours.

**The switch.** In the database window: `/api/jobs?mode=reading-plan-on`, `-off`, and with no suffix it says which. Off
removes the added quotes at once. The re-read's own note then says how many were passed over and how many filled in.

Left as it is: about two in three of the open Kalshi rows counted here would still be over 45 minutes old. Reading them all needs more requests.

## Part d: what a page may promise (kpm2-d, 2026-12-30)

- **Bets against every outcome, Polymarket.** The check reads the bids but not how many shares stand behind them. The page
  still gave dollars or cents in green. It now says "size not known", gives no money figure, lists the set last and leaves
  it out of the total. Kalshi's answers carry the size and are unchanged. The gap record is written as before.
- **"One of n listed outcomes must win"** under an event card's even split now reads "if one of the listed outcomes wins".
  The 1-in-n figure of the registered record (2026-12-22-outside1-ladder-forward) is the same. Two help texts that said
  one outcome "must win" now say only one can.
- **Real sets lost to wording.** `/api/jobs?mode=catch-all-rules`, in the database window, counts Kalshi's catch-all
  outcomes whose stored rule the lock-in test accepts and refuses, and lists the refused wordings. It reads stored rows
  and asks nobody. Stored rules are the first 400 characters, kept for matched outcomes and ones traded in the last day.
  The count needs the deploy, so it has not been run.

## Not verified

- None of the new screens has been seen in a browser. They need the live check after release.
- The plan has not run against Kalshi. The figures above are worked out, and take the 152 markets as over for all six runs.
- Whether markets Kalshi calls closed ever trade again within six hours was not measured.

## Changelog lines

- fix: In Questions on Kalshi and Polymarket, each row now shows when its own price was read. Before, every row showed the newest time in the whole list, so a price hours old could say it was minutes old.
- fix: In an opened Kalshi or Polymarket question, each stored outcome shows its own time, and the other exchange's price shows its age instead of saying "now". The two are not compared when either is over 45 minutes old.
- fix: Best bets works out how old each quote is while you look, not when the list was made. A row that only compares two exchanges is left out of the ranking once either price is over 45 minutes old, and the page names it with both ages.
- fix: On the Kalshi and Polymarket market lists, a day's move is no longer shown beside a newer price it was not measured to.
- data: The strategy view no longer quotes two average results that had no source. It now gives the published figure for Kalshi buyers and sellers, with a link to the study.
- fix: Kalshi and Polymarket markets that have closed, settled or paused no longer sit in the lists with an old price and a verdict once the exchange says they are not trading. They are named apart with the reason, and return when they trade again.
- feature: On the Kalshi and Polymarket tabs a chance is now always a percentage, and a price in cents is always what a share costs to buy: Yes at the asking price, No at one dollar less the bid. Where nobody is selling a side, the page says so.
- fix: A Polymarket question whose bids add to more than $1 no longer shows a dollar gain, because the number of shares on offer is not read. The page says the size is not known.

For when the reading plan is switched on, not before:

- ops: Kalshi prices near the top of the lists, closing soon or moving are read again more often. The site no longer spends half-hourly reads on games that are over, and asks Kalshi no more often than before.

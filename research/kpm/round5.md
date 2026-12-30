# kpm round 5: two bets are one bet only when they pay on the same thing, and every time says what it is (2026-12-30)

Part A (pairs wrongly called lock-ins) is in round5-a.md and ships first. This is the rest.

What a visitor can now see or trust:

- two listings that pay on different things are never set side by side as one bet, and never called cheaper;
- a warning on Best bets, event cards and the Questions list where a bet's name and its rule disagree;
- a game's start is no longer called its close, a passed close says so, and every time on both tabs is New York time.

## 1. Every place that uses a pair or a set as one bet

"Stops": a pair that pays on different things is not used. "Marks": the difference stands beside it. Unlisted difference
kinds: a different source or part payout ("rules") and a different stated close only ("close") are marked, not stopped,
except for a lock-in, which any of them stops.

| Place | Before | Now | File |
|---|---|---|---|
| Best bets, pairs it finds itself | source and close checked; last day, edge and paid fact unseen | stops | src/lib/best-bets.ts `comparable` |
| Best bets, pairs kept by the regular check | unseen | stops (part A) | src/lib/pair-check.ts, pair-check.server.ts |
| Best bets, "cheaper here" (price savings) | as its own pairs | stops | src/lib/best-bets.ts `comparable` |
| Today's opportunities, lock-in sets | unseen | stops (part A) | src/lib/bet-value.ts `opportunities` |
| Event card, "Cheapest after fees" | unseen | no "cheaper" for such a pair; the difference named | src/lib/bet-value.ts `compareVenues`, src/components/bet-value.tsx |
| Event card, the other exchange's price | unseen | stops; for an unconfirmed pair the reason stands beside it | src/lib/bet-value.server.ts |
| Market boards, call on a "locked gap" | unseen | stops (part A), now by what they pay on too | src/lib/bets-board.server.ts `pairCheckOf` |
| Market boards, "their rules differ" | one mark for every difference | three marks: not the same bet, rules differ, closes on another day | src/lib/bets-board.server.ts `attachRules`, src/components/bet-terms.tsx |
| Opened question, price elsewhere | unseen | dropped for such a pair | src/lib/bet-detail.server.ts |
| Mispriced panel, gaps across exchanges | unseen | the reason named beside it | src/lib/bet-models/reference.server.ts `CrossGap.unsure` |
| "Provably wrong right now", gaps list | marks part of it | stops or marks (part A) | src/lib/mispriced.ts, src/components/bet-gaps.tsx |
| Prediction box | said "the same question" | "matched question" | src/components/bet-prediction.tsx |
| Two headings promising "the same bet", "locked in" | a promise for all | reworded | src/components/action-board.tsx, bets-strategy.tsx |
| Pair-quotes reader | no claim: it only re-reads prices | unchanged | src/lib/pair-quotes.server.ts `PAIR_LEGS_SQL` |
| Which market is read next | no claim | unchanged | src/lib/reading-plan.server.ts:51 |
| Tabs' lead line | already conditional | unchanged | src/lib/tab-leads.ts |
| Risk strip | marks different sources | unchanged | src/lib/risk-strip.ts:141 |
| What to buy, other exchange's price as one opinion | unseen | unchanged: read for the frozen picks record; see below | src/lib/top-picks.server.ts:112 |

### Records and tests on pairs: frozen, not changed

| Record | How it can hold such a pair | File |
|---|---|---|
| 2026-12-12-bestbets-lockin-forward | kept pairs, never gradable; corrected from the deploy (part A) | src/lib/best-bets-record.ts |
| 2026-12-12-bet-outside-view-forward | the other exchange counts as a same-question source with no rule check | src/lib/bet-outside/outside.server.ts:166 |
| 2026-12-06-h10-gap-sightings, and gap_log | skips only pairs with a stored "differs" note | src/lib/bets.server.ts:1649, bets-strategy.server.ts:62 |
| 2026-12-19 bets5 and bets6 cross verdicts | same matched pair, no rule check | src/lib/bets-board.server.ts `recordVerdicts` |
| Top picks | other exchange's price as an opinion | src/lib/top-picks.server.ts:112 |

**How many rows** cannot be read from this machine. After the deploy, `/api/jobs?mode=rule-terms&pairs=1` answers it: the
pairs in gap_log, arb_sightings and bet_verdicts by kind of difference. It reads the pair's ids only, never a result. Call
it once, in a database window (minutes 00-09 or 30-39 UTC).

Proposed dated note for each of the three records, to be entered with the count and not before:

> 2026-12-30. This record chose its pairs by matching names. Its rows hold N pairs whose two listings pay on different
> things and M whose rules differ in source or part payout, by the difference finder of kpm5 (research/kpm/round5.md). No
> row, bar or date changes and no outcome was read for this note. The verdict is given on all rows as registered, and
> beside it on the rows without those N.

Best bets' stricter pair check also changes which future rows its record writes. That is said in the part A entry.

## 2. Is the difference finder right?

410 real pairs of stored rules, labelled by one reader from the two rules alone. Labels were saved before the finder was run
on them. A different stated close alone is not a different bet. The file is data/fixtures/kpm5-pair-labels.json, and a test
fails if the finder gets worse.

| Set | Pairs | Same bets called different in what they pay | Real differences in terms found |
|---|---|---|---|
| Used to mend the finder, before | 51 same, 28 different | 0 of 51, but 41 of 51 flagged for the close date alone | 11 of 28 |
| The same set, after | | 0 of 51 | 26 of 28 |
| Labelled after the mend (the fair test), old finder | 17 same, 22 different | 0 of 17 | 7 of 22 |
| The same, new finder | | 0 of 17 | 20 of 22 |

- The other 172 pairs of those two sets ask different questions. The matcher had joined none of the ones that differ.
- 120 pairs the site had itself matched: all 120 are the same bet. 39 were flagged, each for its stated close alone.
- **Of the 69 that "differ", 39 could be judged here and none is a real difference in what pays.** The other 30 or so could
  not be read from this machine; `rule-terms&pairs=1` lists every one with both rules.
- So the old single mark was wrong in kind: it said "their rules differ" where only the stated close did.

Causes mended, not wordings: a last day is read in any of its forms ("by", "before", "in 2027", "between … and …"); an edge
("above" against "at least"); the hour a price is read; who announces; winning against taking office. A game's "scheduled
for" is not a last day.

Still missed: "final" nuclear deal against "a deal", and "leaves" against "officially announced". One reader made the
labels, a language model, with no second reader.

## 3. The marks on the lists that lacked them

Best bets, the event cards and the Questions list show "Name and rule differ" and the sentence (src/lib/rule-marks.server.ts).
No order changes.

## 4. Times

Checked on stored rows of 2026-12-30 13:35 UTC (6,000 Kalshi and 4,373 Polymarket).

| Fault | Rows | Now |
|---|---|---|
| Kalshi questions that are not games read as games: "Game on Jan 3; settles after the result" for canal traffic, monthly sales, state elections | 639 of 2,927 read as games | their close |
| of those, dated day first (03JAN27 read as 27 January 2003), so "Played …; waiting for the official result", and sunk to the end of the list | 270 | their close, their place |
| "Played" said of a game from its date alone | all past ones | "Game was on Dec 12; no result stored yet" |
| a start time in the ticker not shown | games that carry one | "Game today (Dec 30, 3:05 PM ET)" |
| Polymarket games: "Closes in 5 hours" for the hour the game starts, and "has not resolved it yet" during play | 1,023 head-to-head rows | "Starts in …" where the rules state the start; else "Stated end in 5 hours (may be the game's start)" |
| The mispriced list, What to buy and an opened question gave a Kalshi game's close, days after the game | all games there | the game's day |
| times on the visitor's own clock with no zone, beside New York times | 8 components | New York time, "ET" |
| a graded pick's old close said "closes" | outside ledger, picks | "stated close" |

One function says it everywhere: `whenText` (src/lib/plain/say-b.ts), and one writes every stamp: `stampET`
(src/components/ui/bet-format.ts). A test fails if a bet component writes a time on the visitor's own clock.

After the change 2,287 of the 2,294 rows read as games name two sides. Six of the seven others are "Next Club" questions,
caught wherever the title is known. Postgres reads the day by the same rule, tested on the same tickers.

## 5. Best bets: cheap Yes bets go lower (the owner's decision of 2026-12-30)

Register entry `2026-12-30-kpm5-cheap-yes-below`, committed alone before the code. It amends
`2026-12-12-bestbets-outside-forward` and gives the other four records of the same list their date.

- **What moves:** one Yes at 2 to 20 cents goes after the other bets listed for the same reason. Both ends are in: 2.0 and
  20.0 move, 1.9 and 20.1 do not. The price is the asking price the row prints, before the fee.
- **What does not:** a pair or a kept set; the order of the reasons; a weaker model lean stays under every flag; the scores;
  which rows are listed (the list is cut first, then put in order).
- **One order for both:** `orderCheapYes` (src/lib/best-bets.ts) runs once, when the list is built. The page and the daily
  record read that list. A test fails if either draws or writes another order; it was checked by breaking each on purpose.
- Rows are drawn under their question's heading, so a cheap Yes would have been lifted to its question's first row. It now
  keeps its own lower place, under the heading again.
- **The record:** each row written says `order: 2`. Rows without it are from the first order. The record's line gives both
  parts and says when a figure pools them. No old row is touched and no bar moves.
- **What to expect:** fewer cheap Yes bets in the top 20 on long days. A better average after the change would mostly show
  what the list holds, not that the outside view works.
- **On the page:** one line says why, with the figures of the finished test. A list built before the deploy does not carry
  the line until the next run replaces it.

## Speed

No page was opened, so page speed on the live site is not measured. What was added, on 7 timed runs on the Mac (middle one):
the marks of 600 listings 4.8 ms, the check of 120 pairs 2.4 ms, a game's day for 10,000 rows 2.6 ms. Database reads added:
one read by key for the marks (event cards, Questions list, and the Best bets build), and one read of the matched pairs per
server every five minutes.

## Requests

To an exchange: none added, by any page or job. Counts before, from the site's own health page at 13:34 UTC on 2026-12-30:
Kalshi 7,568 requests in the day and 198 in the hour, 6 refusals in the day and 13 skipped;
Polymarket 11,085 in the day, no refusal, 473 skipped. At 15:00 UTC, with none of this deployed: Kalshi 7,586 and 285, 6 refusals
and 17 skipped; Polymarket 11,311, no refusal, 506 skipped. The same counts should be read again after the deploy.

## Not verified

- Nothing was seen in a browser, on a phone or a desktop; the Mac may not run the bet tabs. Rendered parts were tested.
- Page speed on the live site.
- About 30 of the 69 differing pairs, and how many rows of each record hold a pair that differs.
- How many of the 1,023 Polymarket games have a start in their stored rules. The rest say "may be the game's start".
- The subject counts and the "closing today" lists still go by the stated close, so a Kalshi game played today is not in them.
- A mispriced or What to buy row for a Polymarket game does not know a start stated in the rules; it says "may be the game's start".

## Left out

- Best bets' own rule lines still give a Kalshi game's stated close, labelled as a close.
- Times on the visitor's clock on other tabs (holdings, cheap stocks, model portfolio): not these two tabs.

## Changelog lines

- feature: Two listings that look alike on Kalshi and Polymarket but pay on different things, such as another last day or another edge, are no longer set side by side as one bet or called cheaper. The difference is named.
- fix: "Their rules differ" was shown for matched bets whose rules agree and only the stated closing date differs. The mark now says which of the two it is.
- feature: Best bets, the event cards and the Questions list now warn when a bet's name and its rule disagree, with the sentence that says how.
- fix: Many Kalshi questions that are not games, such as canal traffic and monthly sales, were shown as "Game on" a date, and some as already played. They now show when they close.
- fix: A game's start is no longer called its close. Where we cannot tell whether a listed end is the start, the page says so, and a Kalshi game with a known start time now shows it.
- feature: In Best bets, "yes" bets priced 2¢ to 20¢ now come after the other bets listed for the same reason. In our test of 300 on each exchange, asked about 12¢, 6% came true on Kalshi and 7% on Polymarket. Nothing is removed, and the test record marks which order each bet was listed under.
- fix: Every time on the Kalshi and Polymarket tabs is now New York time and says so. Some were on your own clock with no zone.

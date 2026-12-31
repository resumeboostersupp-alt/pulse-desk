# audit34: the five readings that had no program

2026-12-31. Written before any figure existed: no result, outcome or later price was read, no judge was run, and no outside request was made. All tests use made-up rows.

What you can now do: every reading the register names has one call, and each call says by itself whether it may be used yet.

## The answer

| Reading | Call | Can it be scored in its time? |
|---|---|---|
| 2026-12-22-outside3-combination and 2026-12-22-outside2-view-history-age-split | `/api/jobs?mode=outside-history-rest` | Yes, once the outside view's history has judged itself (from today) |
| 2026-12-25-models4-props-current-record-read | `/api/jobs?mode=models4-props-read` | **No.** Its last day is 2027-02-15; open tests hold those bets until at least 2028-02-17 |
| 2026-12-25-models4-weather-obs-trail-read | `/api/jobs?mode=models4-weather-read` | Part 1 yes, from 2027-01-20. **Part 2 no:** last day 2027-02-15; held until at least 2028-01-09 |
| 2026-12-30-kpm151-where-buys-go-wrong | `/api/jobs?mode=buys-map` | **Not on 2027-02-17, 2027-03-31 or 2027-06-30.** Nothing is free before 2028-01-01 |

Without `&go=1` a call gives counts and what is missing. With it, it scores once, keeps the answer and refuses a second time. Two programs work each score out; where they differ, the call names what differs, shows no figure and keeps no answer.

One more thing was found and mended. The map of BUYs needs the price one could get in the hour after a BUY. The site dropped its price path after 30 hours, so by the reading day nearly every BUY would have had no such price. It is now kept (migration 0420).

## 1. The outside view's two other readings

The words: "one figure from the outside view and the base rate", weight from the earlier half, scored on the later half against the price; and V1 of the history told apart by the age of its newest source.

It may be read: this is the history's own judge on its own look, and the age split is a part of the same report.

Choices, each fixed before a figure could be seen, the less kind one taken:

- Halves: the median day of all of the history's V1 events. That day belongs to the earlier half.
- Best rung on a tie: the outside view. If both were never wrong, the weight is a half. With no earlier event that has both figures there is no weight, nothing is scored and every p is 1.
- Base rate: from bets that closed before 00:00 UTC of the mark's day. A bet with no stored category gets one from its own series only.
- Fee: Kalshi's 7% schedule. Polymarket: the dearer of the stored rate and 5%, on 100 contracts.
- Correction: every later register entry counts once at p = 1, except this reading's own round; outside1's 18, outside2's 32 and the edge check's 12 at their stored values; this reading's own four. That is more tests than the older count takes, so it is harder to pass.
- Age: the newest source of the mark, against the time its own row was written. Up to 6 hours; over 6 to 72; over 72; "age not stored" is said apart.
- The weight is kept before the later half is scored.

The call refuses if the events are not the ones the history's judge counted.

### The answer, scored once on 2026-12-31 at 14:32Z

| Question | Needed | Had | Word |
|---|---|---|---|
| C1: does the combined view match or beat the market? | 300 later events | 17 | too few to tell |
| C2: does it beat the best single view? | 300 later events | 17 | too few to tell |
| C3: does trading on its gap pay after fees? | 150 trades on 30 events | 12 | too few to tell |

- 44 events, the same 44 the history's judge counted: 25 up to 2026-12-10, 19 after. 41 had both views.
- Weight, from the earlier 24: 0.521 for the outside view, the better of the two there.
- Corrected for 1,084 tries, every p is 1.
- Age of the newest source: at most 6 hours for all 44. The other groups are empty, so this says nothing about old sources.
- What follows: nothing. The views stay shown one by one, and this is not scored again.

## 2. Who holds which bets

Rule: 2026-12-29-algo20-open-test-contracts-rule. "When it is not clear whether a contract is held, it is." "Where two readings of this rule are possible, the stricter one wins." `src/lib/audit34/held.ts` lists the holders by sort of bet. A holder drops out when its verdict is written down. A test registered later joins by its name.

| Sort | Held by, among others | Free at the earliest |
|---|---|---|
| Any bet on either exchange | 2026-12-08-sig-08-longshot-by-category-horizon, 2026-12-07-pm-source-vs-mid-forward, 2026-12-08-kalshi-dear-maker-tapes-forward | 2028-01-01 |
| Weather | 2026-12-31-card13-weather-high-forward and -cards-forward | 2028-01-09 |
| Coins | 2026-12-31-card1-coin-cards-forward | 2028-01-09 |
| Player props | 2026-12-28-algo6-props-shape-forward, 2026-12-28-bp13-props-after-fees-forward | 2028-02-17, sooner if both pass at an earlier look |
| Games | 2026-12-31-card2-line-cards-forward | 2028-07-09 |
| Baseball | 2026-12-31-card10-mlb-before-start-forward | 2028-11-21 |

Some open tests name no day the calendar can read. The call lists them under `noDay`: 2026-12-07-props-usage-matchup-forward (props), two 15-minute Bitcoin tests (coins), and for NFL 2026-12-05-nfl-game-model-forward, 2026-12-07-nfl-role-news-forward and 2026-12-31-card8-nfl-before-start-forward (its own words: 2029 and 2031). Those bets stay held until the verdicts are written, whatever day the call prints. A game whose league its name does not tell counts as held by the tests of every league.

kpm151's own table took fewer tests as holders and gave 2027-06-30. Later entries (card2 among them) name the three tests in the first row as holders of the same bets. The stricter reading was taken.

## 3. Player props from a current season record

The words: the first made Props crowd row per contract, with `throughWeek` stored and `seasonMissing` 0, due by the read date. Brier of ours and of the price; the gap with t by due day; the Murphy split; the slope of a logistic refit for receptions (`KXNFLREC`) alone.

- "First made row": the first row of the contract of any kind. If that one was not written from a current record, the contract is left out; a later row does not stand in.
- "The week 16 and 17 contracts settled": bets due 24 to 30 December and 31 December to 6 January are both there, and none due by 12 January still waits. Otherwise it reads what is due by 2027-02-15.
- A bet called off is no case. Ours is held to 0..1, and to 0.0001..0.9999 for the refit, as the house scoreboard does.
- "Receptions": tickers that start `KXNFLREC-`, so receiving yards are not among them.

## 4. The evening's temperature trend

- Part 1, are the readings on the rows: rows with a trail, rows with reports and temperatures, rows with none by reason, and any time stamped after the write. It needs no ending. The call gives it without `&go=1` from 2027-01-20.
- Part 2: "about 00Z" is a row written from 00:00 to 02:59 UTC on the day it is about. Trend: least-squares slope over the three hours before the read, at least three reports. Centre: our chances times the middle of each range, open ends one degree past the bound. Miss: the settled reading less that centre. Given: r, the slope, t by date, r in each half by date, and how many station-days had chances that add to under 0.9.
- "At least 14 dates" counts dates with such a row that carries a trail. Fewer on the last day: TOO FEW TO TELL, with no figure.

## 5. Where BUYs go wrong

- Rows: the board's BUYs (`bet_verdicts`), our own chance after fees (the first row a contract was flagged), Best bets' first 20 and the ranked picks, each at its first writing. The later leans of `bet_shown` are not used: kpm151's table does not name them, and their own entry says no row is pooled.
- One question on both exchanges is one unit: a pair ties its two events together.
- The price one could get: the first bid and ask stored 1 to 60 minutes after the BUY, with the fee. A pair needs both legs. No such price: left out of the main figure and counted.
- History BUYs come by the thousand and are shown to nobody, so the later price is kept for one event in eight, chosen by its name alone.
- BUYs written before this release have no later price, except those of its last hours.
- Each kind is read once. So a kind is read when nothing of it is held any more, or sooner only when its free BUYs already fill the entry's floors (60 units on 20 closing days in the first part, 30 on 8 in the part kept aside). A handful of free bets never uses up the one reading.
- `KINDS`, cuts, bars and both map programs are kpm151's and unchanged.

## 6. Two news tests got a judge

2026-12-14-sentiment4-asset-ic and 2026-12-14-sentiment4-event-study. The list of tests nobody judges goes from 60 to 58. They are read by `mode=looks`, once, on 2027-06-30, from records written by 2027-05-31. The cells are the ones their own code already works out. The main cell is worked out a second time, and the bar is held to the unrounded t: the tally's own word rounds t to two places first, so 2.395 would have passed.

Their running tallies are still shown as before, as their entries allow.

## 7. Who starts what

`READINGS` in `src/lib/audit33/dated.ts` names a call for every line. A line may now say `heldUntil`: the Data status page does not call a reading late while another test holds its bets.

## 8. The calls, in order

All inside the database window.

| From | Call | Expect |
|---|---|---|
| after the release, once the history has judged itself | `/api/jobs?mode=outside-history-rest` | `sameEvents: true`. Refused with "has not judged itself yet" until the next bets run has done it |
| straight after, once | the same with `&go=1` | A stored answer. Under 300 later events with both figures: "too few to tell", which is likely |
| any day after the release | `/api/jobs?mode=buys-map` | "No kind is due"; every kind waits |
| 2027-01-12 | `/api/jobs?mode=models4-props-read` | Counts, and "Do not score yet" |
| 2027-01-20 | `/api/jobs?mode=models4-weather-read` | Part 1. Save the answer and write it into this file |
| 2027-02-17 | `/api/jobs?mode=buys-map` | Counts for our own chance; all of it held |
| 2027-06-30 | `/api/jobs?mode=looks` (the night step does it too) | The two news tests |
| 2028-01-01 | `/api/jobs?mode=buys-map` | The first kinds that may be free, if the tests above have a written verdict |
| 2028-01-09 | `/api/jobs?mode=models4-weather-read`, then `&go=1` | Part 2, marked as read after its last day |
| 2028-02-17 | `/api/jobs?mode=models4-props-read`, then `&go=1` | The same |

After each answer: write it down and set `written` on its line in `READINGS`.

Left for the live site, as asked:

- From about 2027-01-07, `/api/jobs?clock=closes` in minutes :00 to :09 or :30 to :39 UTC; the answer goes into `research/audit32/audit.md`, section 1. Expected: currencies nearest at hour 0, end of day at 24, coins at 23 or 24, futures 18 to 22. If futures or coins differ, that comes first.
- After the release, `/api/jobs?mode=test-days`: is a test named as passed? Then write its word into the ledger, or say who must.

## 9. Not verified

- Nothing was run against the live store: not the counts, not how long the calls take, not whether every stored row has the shape its writer gives today.
- The first count of `mode=buys-map` asks for every BUY since 8 December. It may be slow; it runs only for kinds that are due.
- How many BUYs will have a later price. Only the 1,500 most traded bets of each exchange get a price path, so a BUY on a quiet bet has none.
- The program that puts the BUYs' rows together has no twin. It is held to made-up BUYs written into a store and read back. The map itself has two programs.
- The second programs were written apart from the first, from the entries' words, but by the same builder and in the same language.

## 10. For the owner

1. The props reading and part 2 of the weather reading cannot be scored by their last day under the strict rule. Leave them until 2028 (as built), or register a new entry that says why it does not wait. The rule allows that for whole families (its item 4). Nothing was decided here.
2. The map of BUYs has the same choice. As built, the first kind can be read in January 2028. A new entry could name the three long tests and say why it does not wait for them, as 2026-12-31-kpm157-shown-buys-forward did.

## Changelog lines

- feature: Every test that a person has to start now has one button-press call. It shows counts first, scores once, and refuses while another test still needs the same bets.
- data: We now keep the first price seen in the hour after each BUY, so we can later say what you could really have paid.
- fix: Two news tests due on 30 June 2027 now get one final answer on that day, not a word that changes as days come in.
- fix: The Data status page no longer calls a test late while another test still holds its bets.

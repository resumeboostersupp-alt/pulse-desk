# kpm round 197: why hockey cards stopped, and the faults the second look found (2 January 2027, UTC)

One migration, 0428 (a new table, under 1 MB in all). One switch, off. One register entry: `2027-01-02-kpm197-grading-room-for-game-bets`. Not one request more to anyone. No bar, range, price age or card rule moved. Nothing here has run live. No ending of any bet was read.

## 1. Result

- **Hockey:** at 11:33 and 12:03 no fresh price was asked for because there was no empty place to ask in. The grading job's three Kalshi requests were full to the last name. The step of round 188 may only use empty places, so it did what its entry says; the entry's guess about how often places are empty was wrong.
- **The mend, off until switched on:** up to 30 closed bets that Kalshi has already said are not settled wait one call, seconds, and the hockey names take their places. Same number of requests.
- **The second look:** 9 of the 10 faults on the live site were the row's own. The price had been read again after the list was made, while the sentence kept the older cost, and one row still said "Our lean" at a cost above its chance. One fault, the fee, was the check's.
- **The check now names the row and the figure, runs each half hour and can turn Data status red.**

## 2. Hockey: the cause

| Half hour | Kalshi bets in the three grading calls | Empty places | Hockey prices asked for |
|---|---|---|---|
| 11:03 | 300, 300, 267 | 33 in the last call | 20 |
| 11:33 | 300, 300, 300 | 0 | 0 |
| 12:03 | 300, 300, 300 | 0 | 0 |
| 12:33 | | 5 | 5 |
| 13:03 | not read from the log | | 0 (the last request was still the one of 12:33) |

- The logs count both exchanges together (11:03: 288 in the last call, which fits the status: 33 places empty, 20 asked). The split is worked out from the limit of 300 an exchange.
- 2,346 closed Kalshi bets wait to be settled, against 732 on Polymarket. Round 188 took the smaller queue to be Kalshi's.
- The other source of fresh prices failed too. The regular gap check of 11:38 was told by Kalshi to wait, and the pair quotes of 12:03 gave way for the same reason. Those pauses were kept, and still are.
- **Could the 12:06 cards have used a price asked for at 12:03? Yes.** After the 11:03 request the cards made at 11:06 held 20 hockey bets with a price of five minutes or less.
- The status hid it: a call without an empty place leaves "last request" as it was. It now has a line for the last call, whatever it did.

Polymarket's hockey bets are not helped: this job asks Kalshi.

## 3. Hockey: the mend

Only in the grading job's calls in minutes 0 to 5 of a half hour, only when hockey names lack a place, at most 30. Never a bet that was never asked about, never one we are late with. They are not written down as asked, so they stand first in the next call. Cards will mostly go from "price too old" to "too dear"; expect 0 to 1 more cards a week.

On a made-up queue of 940 bets and 20 games: three calls sent the same number of requests with and without it. Without it no game was asked for; with it all 20, once, and the 20 that waited were asked in the next call.

## 4. The three faults, old beside new

Live counts, before this round's code: 1 January 17:00, 36 of 42 clean. 2 January 12:30, 32 of 41. 2 January 13:05, minutes after the list was made again, 21 of 23. The faults grow with the age of the list, which is what the cause below predicts.

| Fault | Whose | Old | New |
|---|---|---|---|
| Outside view, words (8) | the row | "against 45.0¢ here with the fee", beside a price of 52¢ | "against 52.0¢ now with the fee. When the list was made, 100 shares cost 45.0¢ each: ..." |
| Outside view, no lead (1) | the row | "Our lean: Yes (untested)" at a cost of 56¢ and a chance of 55% | "No lean at this price"; the row stays and is not counted as a gap beyond cost |
| News and price on Kalshi, fee (1) | the check | allowed one cent of rounding for one share or more | also for a part of a share, 0.05 on offer for example, where a cent is much of the price |

- Made-up figures; each fault was made again in a test from the stored shape of a row.
- **The fee:** the site's fee was tried on 4 rates, 99 prices and 11 sizes. The older check is wrong only under one share, and never from one share up. That this is what the live row had was not seen; the new answer will show it.
- The same words fault was open on model flags and on "cheaper here" rows. Both are mended.
- Where few shares are on offer, the sentence named two costs. It now names one, for what is there.
- Where our own newer coin chance took an old figure's place, the lead is now held against that chance.
- A row whose cost is above its chance can no longer say that the price is low enough.

**Rows that change, by kind, going by the live counts:** outside view, words: 8 at 12:30, 5 on 1 January, 1 at 13:05. Outside view, lean gone: 1, 2 and 0. News and price, model flags, savings, sets, and every BUY on the boards: 0. No row is added, dropped or moved. The stored lists and every record are as they were.

Two sentences of a pair of bets still name the cost of the moment the list was made; the row says beside it that the price was read again. Left as it is.

## 5. The check from now on

- `/api/jobs?mode=buys-traced` (with the secret) has a new part `rows`: each BUY with a fault, its name and listing, and for each fault the figure, what the row says (`said`) and what is held (`held`). `noLean` counts rows that say they have no lean. No result is in it. No public log may call it.
- `/api/jobs?mode=buys-traced-keep` runs last in the half-hourly job of the verdicts, after the boards and hockey cards. Counts only, in the table `buy_traces`, for 30 days. If a part cannot be read, nothing is kept.
- **Data status, "Second look at every BUY":** red after one run for a wrong side, the other side's price, both sides of one bet, the wrong direction, or a rule about another number, person, place, day or hour. Red for any other fault found in two runs in a row. Late after 3 hours without a look. Data status itself looks about once an hour, so "at once" means at its next look.

## 6. The opened event's list

Point 5 of the older list of next steps says that the outcomes inside an opened event show BUYs without the line on two bets. They do not show a BUY at all: only the name, the prices and the chance. Nothing was changed.

## 7. For the integrator

1. Apply migration 0428 with the release. Until it is there the new step answers with an error and a warning in its log.
2. After the first half hour: `mode=buys-traced-keep` must say "N of M BUYs with no fault"; then read `mode=buys-traced`, parts `faults` and `rows`. Words and no lead should be gone. If a fee fault stays, `rows` shows its price, fee and number of shares.
3. To turn the hockey mend on: `mode=grading-room-on` (off: `grading-room-off`), inside the database window. It needs `grading-places` and `game-places` on; both are.
4. Then `mode=grading-places`, part `room`: `lastCall` says Kalshi bets due, empty places, names asked and bets that waited; `days` has the sums. Expect names asked in one call nearly every half hour while a hockey game is within a day and Kalshi answers.
5. Rebuild the strategy map files if your release step does that: the register has one new entry.
6. Files shared with others: `package.json` (test list), `src/routes/api/jobs.ts`, `src/lib/bets.server.ts`, `src/lib/data-status/registry.ts`, `.github/workflows/bets5-verdicts.yml`.

## 8. Not verified

- Nothing was seen on the live site or on a page.
- Which live rows had the faults. The causes come from the code, from made-up copies and from how the counts move with the list's age.
- The time the kept look takes on the live database. It has 45 seconds.
- How often Kalshi will refuse the grading job itself. While it does, hockey prices stay old.

## 9. For the owner to decide

Whether to turn on the hockey mend. The price: a few closed bets may be graded some minutes later, 30 at most.

## 10. In plain words

Hockey cards stopped because we only asked for fresh hockey prices when there was a spare seat in a request we already send, and the seats were full. We can now let a few finished bets wait a moment so the hockey games get a seat. We send no more requests than before. This is off until you say yes, and it will bring few new cards, because most of these bets cost too much anyway. We also found rows in Best bets that showed a new price next to a sentence about the old one. They now give the cost of now first. And a row that has become too dear says so and no longer says "our lean".

## Changelog lines

- fix: Best bets: when a price was read again after the list was made, the reason now gives the cost of now first, and then the older one.
- fix: Best bets: a row whose chance no longer beats its cost says "No lean at this price" and is no longer counted as a gap beyond cost. It stays in the list.
- feature: Data status has a new line, "Second look at every BUY": twice an hour a second program checks that each BUY speaks of the bet, the side, the price and the cost it names.
- data: (HELD) Prices of Kalshi's hockey bets are read again minutes before the cards are made, also when many finished bets wait. No more requests than before.

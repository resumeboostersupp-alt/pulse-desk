# kpm round 195: sixty BUYs followed from source to page (1 January 2027, UTC)

No migration. No switch. No register entry. No new request to anyone. No BUY appears, goes or moves. Nothing here has run live.
No ending of any bet was looked up for this round, with one slip that is told in section 8.

## 1. Result

- **60 BUYs and leans were followed from the contract's own rule to the words on the page. None had its sides swapped, and none used the chance of another bet.** One was a model lean on a game that had begun, set against a line from before it. Round algo26 had already mended that.
- **31 agreed on every point the program reads; 29 did not.** One is that model lean. The other 28 had a fault in their words or in what they left out. The commonest: a set of bets that did not say which side to buy (16), and a No whose chance stood beside the market's figure for Yes (9).
- **Mended, all where the page is shown:** five kinds of wording. **Left, with the reason:** one input, PredictIt's lowest price read as a 1% chance (2 of 60), because an open record is written from it.
- **The check stays.** A second small program reads every kind of BUY; a new kind does not compile until it has a line there. `/api/jobs?mode=buys-traced` counts by kind and fault.

## 2. The sample

The rule was written and committed before any BUY was followed: `research/kpm195/sample-rule.md`. It says openly that the builder had already seen 40 rows of one list.
Pool: 84 BUYs and leans from the four stored lists of Best bets of 30 December and the stored board of that day. Kinds by exchange, all of a kind with fewer than five, then one from each in turn to 60, in the order of a hash.

At 13:00 UTC on 1 January the boards showed **no BUY at all**: 953 history edges and 7 pairs stood behind rules already in force. So the board kinds with no stored BUY (history, fair value, ladder, our own chance) could only be followed on made-up rows.

## 3. The table

| Kind | Exchange | Looked at | Agreed | Faults found | Mended | Left, and why |
|---|---|---|---|---|---|---|
| Board: two exchanges, under $1 together | Kalshi | 2 | 2 | one line by eye: "thin" was said of the side not bought | yes, on the page | the record of BUYs shown keeps its words |
| Board: fair value, history, ladder, own chance | both | 0 stored | on made-up rows | none | | none to look at |
| Best bets: outside view | Polymarket | 15 | 9 | 3 No beside the Yes figure, one of them with one figure said two ways; 2 at a source's lowest price; 1 rule that runs a year past the listed end | the words of all 6 | the chance at a source's lowest price: an open record |
| Best bets: outside view | Kalshi | 15 | 9 | 6 No beside the Yes figure | 6 | |
| Best bets: sets held together | Kalshi | 16 | 0 | 16 did not name the side of each bet | from the next regular check on | a set kept without its sides reads as before |
| Model leans, list A | Polymarket | 1 | 0 | 1 line from before the game beside a price from during it | before this round (algo26) | |
| Model leans, list B | Polymarket | 11 | 11 | | | |
| **All** | | **60** | **31** | **29 by the program** | | |

In the whole pool of 84, the program passes 39 as stored. With the mended words it passes 57. Of the other 27, 21 are the sets, whose stored copies cannot show the new words; 4 rest on a lowest price and 1 on a rule that runs on, both now said; 1 is the old model lean.

Best bets' other kinds (cheaper on one exchange, news against price, two-exchange pairs) had no row in the stored lists. They are followed on made-up rows, as the boards' are.

## 4. What was looked at by eye, and what came of it

1. **The question against the rule.** Name and rule were read for each row. All speak of the same person, number and day. Kalshi writes "or above" in the name of 17 stored questions whose rule says "above"; the site already says so.
2. **A rule that runs on.** One Polymarket question lists its end as 31 December 2026; its rule runs to 31 December 2027. Nine listings of that one question have it. The page now says it, and counts the money as tied up until the rule's last day.
3. **Is it the chance of that bet?** Outside questions are joined by wording. 25 look-alikes were tried: a first round for an election, one year for the next, a nominee for a primary. Only true matches were joined.
4. **An old figure beside a fresh price.** One Bitcoin row in version 1 of the list fits a chance about 11 hours older than its price. Version 2, which visitors see, already uses fresh readings. Version 1 is left alone: its record is open.
5. **Sides, prices, fees.** Worked out again for each row: price plus fee is the cost, No is one minus the bid, and the fee follows the exchange's rate. All agree. One Kalshi series has a stored fee of zero; that was not checked with Kalshi.
6. **Two that cannot both be right.** None in any one list.

## 5. What was mended

| What | Where | Gain for the owner |
|---|---|---|
| A No now reads "from the market's 94% for No", not "6%" | Best bets | the two numbers can be compared at a glance |
| One source's figure is said one way, not 52% and 51% | Best bets | no doubt which number counts |
| A Yes at PredictIt's lowest price, 1¢, says that the real chance may be lower | Best bets | a long shot is not mistaken for a measured 1% |
| A rule that runs on past the listed end is said, and the money counted until then | Best bets, question pages | no surprise a year later |
| "Thin" speaks of the side you buy; few buyers on the other side is said as "little to sell to" | the bet tabs | a BUY with $155,000 on offer is no longer called thin |
| Each bet of a set says Yes or No | Best bets | the set can be bought as written |

**Which BUYs follow differently now: none.** No chance, price, fee, lead or order changed, only words. The rows that say "thin" or "for No" are the same rows.

The mends stand where the page is made, not in the shared reader. Tests show that the stored list and the rows of the Best bets record come out the same to the letter.

## 6. What the check finds, and what it does not

**Planted and found, 31:** 27 in single BUYs and 4 in lists. Another number, direction, day, hour, town, person or team; "at least" for "above"; a rule that runs on; a chance for midnight where the bet is for noon; an old chance, an old price, a line from before the game; the words naming the other side; the price or the chance of the wrong side; a price nobody asks; no fee; too many shares; a wrong lead, in one bet and in a pair; a limit above the chance; another chance in the words; one figure said two ways; the Yes figure beside a No; a set without sides; both sides of one bet; one bet twice; two winners; steps out of order.

**Planted and missed, 5:** a wrong chance used the same way everywhere; a rule that is not stored; a call-off our chance does not price; overtime left out; a time zone the name does not give.

One more was missed at first: a swapped person passed, because the name "Ann" is inside "announced". The check now reads whole words.

It also cannot see an outside source's own small print (only its question is stored), a rule past its first 400 letters, or whether a chance is right.

**False alarms:** over 10,834 stored questions with a rule, the name reading speaks up for 82. 26 are real (the 17 and the 9 above). The other 56, about 1 in 190, are nicknames and other ways to say the same.

## 7. Left, because a record would change

1. **PredictIt's lowest price as a chance.** A price of 1¢ there means "1% or less". 4 of the 49 outside-view rows in the pool lean Yes on it. The right input is "at most 1%", which cannot support a Yes. That would change what the open records of the outside view write (versions 1 and 2). It needs an entry of its own, with a new version and a start day. Until then the words say it.
2. **The words in the record of BUYs shown.** It keeps the old "thin" line. Changing it needs an entry too; nothing is judged by it.

## 8. A slip, told openly

While printing the heading of a stored copy of Best bets, the builder also printed a field that says how part of the earlier rows had ended. It was not sought, is not repeated here, and nothing in this round rests on it. The sample rule was already written. All later reading used copies with those fields cut out.

The new route has no such field. It reads the boards through the site's own reader, which may renew the same three kept copies that any view of a bet tab renews.

## 9. Not verified

- Nothing was seen on the live site. The new route has not run there.
- PredictIt's own wording is not in the stored copies, so its match to each row could not be read.
- The zero fee of one Kalshi series.
- Rules past their first 400 letters.
- Board kinds with no BUY that day, other than on made-up rows.

## 10. Steps for the integrator

1. Merge. No migration, no switch, no schedule.
2. After the deploy, in minutes :00 to :09 or :30 to :39: `GET /api/jobs?mode=buys-traced`. Expect `read` true three times. `floor` and `late` may be there; `noSides` should go after the next regular check of sets. `swapped`, `side`, `opposite`, `number`, `direction` or `unchecked` above nought needs a look.
3. `looked` at 0 with `read` true means no BUY is shown, not that all is well.

**For the owner to decide:** whether the PredictIt mend (7.1) should be entered as a new version of the outside view. Advice: yes.

## 11. For the owner, in plain words

We took 60 of the site's bet tips and followed each one back to the exchange's own rule. Every tip was about the right bet and the right side, and the prices and fees added up. What was wrong was mostly the wording: some tips did not say which side to buy, and some put two numbers side by side that could not be compared. Those are fixed. One weak input is left: when a small betting site shows its lowest possible price, we read it as a 1% chance, though it may be less. We now say so beside the tip, and ask you whether to change it. This does not show that the tips win; that is what the open tests are for.

## Changelog lines

- fix: Best bets: where the tip is No, the market's chance is now given for No too, so the two numbers can be compared.
- fix: Best bets: each bet in a set now says whether to buy Yes or No.
- fix: Bets: "thin" now speaks of the side you would buy. If few shares are wanted on the other side, it says there is little to sell to.
- data: Bets: where a question's rule runs on long after the end date the exchange lists, the page says so and counts your money as tied up until then.
- data: Best bets: a tip that rests on a source's lowest possible price now says that the real chance may be lower.

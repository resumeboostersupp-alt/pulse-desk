# card20: bets easier to read, and one limit mended

31 December 2026. No register entry: nothing new is counted, no test is started or changed. No ending of any bet and no later price was read.
No exchange was asked. No migration. Real money stays at $0. The words are off until `card-easy-on`. The mend of the day limit is on at once.

## 1. The fault, mended first (on at once)

A visitor's own amounts counted only the cards open at that moment. So the 15% a day could be used again when a card was over.
Now the device keeps a small book (`src/lib/card20/day.ts`): each card counts once, at the most it ever said, on the New York day it was
first shown. The book holds the card, the event, the day and the amount for nine days. It never leaves the device.

- Two rounds of four cards on one day: before, more than $150 of a $1,000 budget could be shown in all; now at most $150 (a test).
- Midnight in New York starts a new day: tested in winter, in summer and after both clock changes, with fixed times.
- A changed budget: what was shown before still counts. A card carried past midnight says no more than it said the day before.
- One line in the budget fold says what is counted today. It shows only when that is above $0. Today no kind says BET, so nobody sees it.
- An amount is worked out 1.2 seconds after the last key or when the box is left, since every amount shown counts.
- Limits of the mend: clearing the browser's store clears the book. Another device has its own. A budget typed wrong and left standing counts
  for that day. That errs to the smaller amount.

## 2. The words, before and after (behind the switch)

| Where | Before | After |
|---|---|---|
| Row, low enough | Pay at most 49¢ plus fee. The price is low enough now. | Low enough now. Good at 49¢ a share or less, plus fee. |
| Row, too dear | Costs too much now. Leave it unless it falls to 29¢ plus fee. | Too much now. Good at 29¢ a share or less, plus fee. |
| Row, old price | (after "Old price: look on Kalshi first.") the most to pay | the same start, then: Good at 56¢ a share or less, plus fee. |
| Opened, Where | (ends after the age of the price) | adds, on single bets: A share pays $1 if right, $0 if wrong. |
| Opened, low enough | Good up to 49¢ a share, before the fee. It costs 43¢ now, so it is low enough. Above 49¢, leave it. | Low enough now: it costs 43¢. Good at 49¢ a share or less, before the fee. Above 49¢, leave it. |
| Opened, too dear | Good up to 29¢ a share, before the fee. It costs 35¢ now, and that is too much. Our numbers can be wrong by a few points. So at today's price our doubt is bigger than the gap. Leave it unless the price falls. | Too much now: it costs 35¢. Good at 29¢ a share or less, before the fee. The number we compare with can be wrong by a few points. At 35¢, that could wipe out all or nearly all the gain we see. So leave it unless the price falls. |
| Opened, price moved | The price moved a lot in one day, and we found no news that explains it. | The price of Yes went up 9¢ in one day, to 68¢. We found no news that explains it. Such a jump sometimes fades, so this row picks No. That is not proven. |
| Opened, news moved | The news leans one way now, and the price has not moved. | The news moved toward Yes this week: 6 headlines for Yes, 1 for No. The price has hardly moved. So this row picks Yes. That is not proven. |
| Opened, new line | (none) | Ends: Kalshi says it ends on January 30, 2027 at 7:13 AM ET. It may be decided before or after that. |
| Two bets, also beside a BUY | $100 becomes about $X after fees, then when it is paid | Only if you buy both sides at these prices, and both sites pay by the same rule: $100 becomes about $X after fees, then when it is paid |
| List of open cards | ends in about 4 hours | ends tonight at about 9:50 PM ET |
| When it is decided | Around Jan 10, 9:50 PM New York time. | Tonight at about 9:50 PM ET, in about 4 hours. That is our guess of when the game is over. |
| Money tied up | Less than two days. | Until the bet is over, tonight at about 9:50 PM ET, and the exchange has paid. |
| When we looked | (ends at "good until") | adds: After that, do not use this card: its price and our number are too old by then. The bet itself still runs on. |
| So far | 1 are over | 1 is over |
| Winters | Almost none, if our number is right. About 54 in 100, if our number is no better than the price. | Almost none did, if our number is right. About 54 in 100 did, if the price is right and our number is not. |
| Weather picture | if our number is right | if they do as well as the past ones (the picture was always drawn from those) |

- The figures, limits and verdicts are the old ones (tests compare them). The $100 sentence keeps all that card3's entry asks for: $100 after
  fees, when it is paid, the gain a year. kpm164's entry wants the too-dear row to say that the doubt outweighs the gap: it still says so.
- "Show me more" has five parts: how much, why, what could go wrong, when we check, the rules. Every entry is still there, once (a test).
- The four closed lines of a card are the same, word for word (a test). The heading "Best bets right now" is untouched.

## 3. Ties, overtime, called off

One line a card, from the stored rule of that very listing. Three cases: a sentence in words we know is said in easy words; any other is
quoted; a point that is not in the part we hold is named as not said. A sport's own habits are never filled in.
The kept start of the NHL and NBA game rules (400 characters) says nothing on these points. Only the kept terms of a listing may, so
some cards will say "does not say". How many is not known until the status route is read.

## 4. Reading test

`research/card20/questions.txt` and `key.txt` were committed before the words were written. The pages are drawn by `draw.mjs` from made-up
rows and cards by the page's own components. Two fresh AI readers, one after the other. They are not people.

| Question | Reader 1 | Reader 2 |
|---|---|---|
| 1 Ida Marsh: buy, and at what most | yes, 49¢ before the fee | yes, 49¢ before the fee |
| 2 bridge: why not | too much now, 29¢; the 38 may be off by more than the small gap | the same |
| 3 ferry: when does $100 hold | both sides, these prices, the same rule; not with one side | the same |
| 4 Corin Vale | price of Yes up 9¢, picks No, no number for how likely | the same |
| 5 Asa Dorn | news toward Yes, price hardly moved | the same |
| 6 a share | $1 or $0, you lose what you paid | the same |
| 7 which ends when | tonight about 9:50 PM ET; weather last, Saturday 1 AM ET | the same |
| 8 overtime, moved, called off | not said; open until played, within two weeks; a fair price, maybe less | the same |
| 9 winters | 54 in 100 if the price is right and our number is not; not known which | the same |
| 10 real money, proof, day | $0; nobody has shown it; July 1, 2027 | the same |
| Right | 10 of 10 | 10 of 10 |

After reader 1 four sentences were changed (the doubt, "sooner or later", "did" in the winters, the line under the weather picture); reader 2
read those. After reader 2 one was changed: the weather report comes out "later that morning" when the day ends at 1 AM, not "the next
morning". **No reader has read that last change.**

Still named by both, not changed here: "Best bets right now" and "What to bet on" beside "buy nothing"; "plus fee" on single bets but "with
fees" on two; the weather card's 33, 34 and 16; "our check would almost surely miss it"; "the outside view"; the bare button "Big payouts".

## 5. Found on the way, not changed

**Weather cards may never appear.** In a copy of 4,800 listings of 30 December kept from before, all 31 of Kalshi's daily-high listings (19
series) name The Weather Company as the source. Our reader of these rules (`card13/wx.ts`) accepts only the National Weather Service's daily report.
It then makes no card, which is safe. But the texts and the tests of card13 rest on the other source. It needs its own round.

## 6. Looking back over rounds 10 to 20

- **Which upgrade moved a judged score: none.** No card test has been judged. The first day is July 1, 2027.
- Never moved one, and cannot: words, pictures, order. They are kept for the reader's sake only and must not be called a gain.
- Stopped by their own first check: soccer (round 17, no fresh results); 15 lower limits (round 18, none met the bars).
- Dropped from now on: more made-up seasons on the same guesses; another reading test on words that have not changed.
- Kept: checks that can end an idea early, and faults that make a promise on the page false (this round's day limit).

## 7. Routes, in order (database window only)

1. `/api/jobs?mode=card-easy`: expect `on: false`, the open cards, how many have a stored rule (`rulesHeld`) and each line it would say.
2. Read those lines. Then `/api/jobs?mode=card-easy-on`. Open pages follow within some minutes; stored lists may take one more making.
3. `/api/jobs?mode=card-easy-off` takes it all away. No row is written, so nothing else is to undo.

## 8. Not verified

- Nobody has seen it in a browser. The effect that keeps the book in the device's store runs only there; its sums are tested, its wiring is not.
- What the stored rules say for the cards of a real day.

## 9. Rounds of the card program

28 (order of "Show me more"), 31 (closing soon) and 33 (ties, overtime, void): built, finished once the switch is on and step 1 has been read.
27 (phone first): open, since it asks for a real browser. 21 to 24: open, waiting for the owner's word (card19).

## Changelog lines

- fix: Your own limit for a day now holds for the whole day. Before, it counted only the cards open at that moment, so a card that was over made room for more. No card says BET yet, so nobody was shown too much.
- feature: Best bets now says first if a price is low enough or too much, which way the price or the news moved, and when the bet ends in New York time. (Only once the switch is on.)
- feature: "Show me more" on a practice card is now in five parts, and says what the exchange's rule holds on overtime, ties and games called off. (Only once the switch is on.)

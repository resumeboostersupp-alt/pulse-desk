# card33 (with card32): how a bet ends, in plain words

31 December 2026. No register entry: no test is started or changed, nothing new is counted. No migration. One switch, off.

## 1. The measure, fixed before any code

`research/card33/ends.mjs`, `questions.txt` and `key.txt` were committed before the new words. Ten made-up ends, drawn by the page's own component: won, lost, tie,
overtime counts, overtime does not count, put off, called off, money back, settled late, price gone before you could act. Page 11 is an open card, page 12 the list of card29.
A reader must say: did it win, what happens to the made-up money, is anything left to do. Bar: 10 of 10 with the last two readers, on the words as delivered.

## 2. What limits this

The registered card rules say that no result of a card is shown before its kind's day (first: July 1, 2027). So until then a DONE card **cannot** say if it won. It says so, gives both sums,
and names the exchange that shows the end. The words for right and wrong are ready and use the result the site's own rule already hands over after that day. No new read of a result was added.

## 3. What changes (behind the switch)

- **Open:** "Show me more" begins with what happens next: write it down or leave it, then wait; when it ends; that the card then says DONE for a day or so.
- **Time is up, no result told:** "It should be over by now. We have not looked yet if the pick was right. Kalshi shows that, once it is decided." A game's end is our guess from the planned start, so the sentence does not claim that it was played.
- **Result may be told:** "The pick was right. The practice bet won $2.89 of made-up money, after the fee." Or: "The pick was wrong. The practice bet lost all $3.11 of its made-up money, fee included."
- **On a DONE card** the lines about picking and waiting are gone from "Show me more". In their place: what happened to the practice bet, what is left to do, why there is no answer yet, what if the game was not played.
- **Ties, overtime, put off, called off:** card20's line from the stored rule, now also without card20's switch. Where the rule pays 50 cents a share, the card works out what this practice bet gets back. Where we hold no rule, it says so.
- **The list (needs card29's switch too):** "The most a share may cost: 54¢. Only practice, so buy nothing: write down $3.11 of a made-up $100." Beside PASS: "Leave this one".

The four lines of a card are the same in every state (a test). No chance, limit, amount, BUY or stored row is changed.

## 4. Mended at once, without this switch

- **A wrong line:** a rule on a game "canceled entirely, with no make-up game" was told as a call-off and then quoted again under "Moved to another day". Now only under the call-off. Seen only where card20's switch is on.
- "1 are over" is now "1 is over".

## 5. Reading test

Five fresh AI readers, none twice. They are not people. Marked by the builder against the key, not by a third person.

| Reader | Words | Ends right | Page 11 | Page 12 |
|---|---|---|---|---|
| A | old | 4 of 10 (1, 2, 5, 10) | no | the button not known |
| B | old, page 12 only | - | - | the button not known |
| 1 | new, first version | 10 of 10 | right | right |
| 2 | new | 10 of 10 | right | right |
| 3 | new | 10 of 10 | right | right |

**After readers 2 and 3 one thing was changed back:** the button on page 12, see below. Nothing else.
Pages 1 to 4, 7 and 11 were read without card20's easier words, the others with them. Part of the gain on pages 4, 7 and 11 is card20's rule line, which reader A did not get there.

The stumbles of card29. Rule set before: a new word stays only if fewer readers stop at it than at the old one.

| Word | Stopped at, old (2 readers) | Stopped at, new (last 2) | Kept |
|---|---|---|---|
| "PASS" alone; new: "Leave this one" beside it | 1 | 0 | yes |
| "Pay up to" beside "buy nothing" | 1 | 0 | yes |
| "Big payouts"; new: "Could pay 3 times the cost, but loses more often" | 2 | 2 | **no** |

One reader fewer out of two is little. For the button: with the old words neither reader could say what it shows; with the new ones both could, but both found them tempting.

## 6. Waiting for the owner

**All four readers of these cards named the same worst fault, and it stands in the agreed lines:** "It is over, so you can lose $0 more" and "The game is over, so there is nothing left to pick". We only guess that from the planned start.
For a game that was put off both are false. Offered, not built and not tested: "$0 of real money. The practice bet was $3.11 out of a made-up $100." and "Our time for this card is up, so there is nothing left to pick."

Also still named: "what the exchange calls a fair price" (no sum is known), "within two weeks" (the rule says no more), "stops at a lucky moment", "Other tests hold the same bets", "What to bet on" above "We place no bets".

## 7. Routes, in order (database window only)

1. `/api/jobs?mode=card-ends`: expect `on: false`, the number of cards by state, and for each what it would say. Until July 2027 no `end` may read "right" or "wrong".
2. Read the `rule` lines by eye. Then `/api/jobs?mode=card-ends-on`. Open pages follow within some minutes.
3. `/api/jobs?mode=card-ends-off` takes it all away. Nothing is stored but the switch.

It needs neither `card-easy` nor `card-look`; all may be on together.

## 8. Not verified

The live page, a real day's cards and rules, people as readers, a phone in the hand, a screen reader. Whether a game was in fact played is not checked by the site. What a real-money card says at its end is only one added sentence, since no kind may say BET yet.

## 9. Rounds of the card program

32 and 33: built, finished once step 2 is done and the owner has answered section 6.

## Changelog lines

- feature: A practice card whose time is up now says what happened to the made-up money, or both sums if the result may not be told yet, and what is left to do. (Only once the switch is on.)
- feature: An open card now says what happens next, and what a tie or a game called off would pay where the exchange's rule says so. (Only once the switch is on.)
- feature: The list of today's bets now says "Leave this one" beside PASS, and "The most a share may cost" in place of "Pay up to". (Only once the switch is on.)
- fix: A rule about a game called off for good is no longer shown a second time as a rule about a moved game.

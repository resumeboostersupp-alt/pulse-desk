# card47 (with card48): cards followed from the chance to the face, and fresh eyes

1 January 2027. No register entry: no test is started or changed. No migration (0 MB). No new switch. No BUY, no stored row, no chance, limit or amount is changed. No ending was read. Every game, price and card below is made up.

## 1. The trace

31 cards made by the site's own code from made-up rows, and 12 rows just outside a limit. Hockey before (10) and during (8), basketball with made-up results (7), coins (6);
both exchanges, both sides; at the limit and a cent over it, half a cent under it, at 20 cents, just inside and just outside the ages of price and score, the 10 cent gap, the $25 size, 10 and 11 minutes before a start, 24 hours before, over New Year, on the night the clocks change, at midnight.
A second program (`research/card47/second.mjs`) was written by another agent from `spec.md` and the rows alone; it was not shown the site's code. `compare.mjs` sets side by side: chance, near end, price, pay up to, shares, cost, win, ends, the coin line,
and reads the sentences themselves: who wins at each of 72 (hockey), 1,560 (basketball) or 400 (coin) ends, the amounts, the times, the day.

| | Result |
|---|---|
| Figures (near end, pay up to, size, cost, win, times) | 31 of 31 cards the same |
| Rows just outside a limit | 12 of 12 give no card in both |
| Sentences | the same, but for three cards near one half (fault 8) and the midnight sentence (fault 4), both mended |
| Faults put into the site's code on purpose | 11 of 11 found |

The chance formulas were given to the second program in words by the builder, who had read the code. So a fault in the formulas themselves would not show here; their own tests cover that.
The trace starts from a given expected score for a game. How that is made from past results is not part of it. The trace is now a test (`src/lib/card47/trace.test.ts`).

## 2. Fresh eyes

One agent that had seen nothing got 21 drawn pages, the facts beside each and the agreed rules. Eight pages held a fault put in on purpose: **8 of 8 found**. It then read the code of the steps. It is a model, not a person.

## 3. Faults by weight

| # | Weight | Fault, and the sentence that misled | State |
|---|---|---|---|
| 1 | heavy | A hockey card whose chance went away, or whose game another card took, vanished without a word, and never said PASS or DONE. "After that, this card says DONE for a day or so" was then untrue. | mended |
| 2 | heavy | A hockey card first shown over 36 hours before was forgotten: no PASS at the start, no DONE. The same promise. | mended: told of until a day after its end |
| 3 | heavy | A game put off to another day reads "The game is over, so there is nothing left to pick" and "It is over, so you can lose $0 more." | **left**, owner's words (section 5) |
| 3b | middle | A game that starts later the same day was called "Too late: the game is starting or has begun" and then over, at its old times, though the newer times were held. | mended |
| 4 | middle | "at midnight New York time on Tuesday, January 1": many take that for the night after Tuesday. | mended: "at midnight New York time, as Tuesday, January 1, starts" |
| 5 | middle | "Another card took its place." on basketball and coin cards when no other card had; and "The price we hold is too old." when a new price was held. | mended: "We could not check it again." where that is so |
| 6 | middle | A card keeps its first amount beside a new price. First 8 shares for $0.94 at 11¢, now 60¢: "write down $0.94", while 8 shares cost about $4.94. The other way round it can stand over the $1 limit for long shots. | **left**: the registered rule says "A card keeps the practice size of its first showing" |
| 7 | middle now, heavy once a kind says BET | A loss limit that could not be read ("50 dollars", "-5") counted as no limit, without a word; "12,50" was read as 1,250. | mended: no amount is given, and the page says it cannot read it |
| 8 | light | 46 in 100 was "5 times in 10", without "more likely wrong than right". | mended: "9 times in 20", with the sentence |
| 9 | light | The top of "could be anywhere from 6 to 9 times in 20" was always rounded up, so our number looked better. | mended: nearest at both ends |
| 10 | light | A card stayed open when a newer price showed nobody selling that side. | mended: PASS |
| 11 | light | Two cards from the bookmakers' odds could stand on one game for up to 40 minutes. | mended |
| 12 | light | Basketball, coin and bookmaker cards past the tenth dropped out of "Shown earlier". | mended: 40 |
| 13 | light | One failed read emptied the whole part until the next. | mended where the page has the clock of card29; else as before |
| 14 | light | "Big payout, small chance" also stands where the chance is over one half. | left |
| 15 | light | A coin card that holds for any move within 5% names the 5% ends as if they were a limit ("must be between $2,911 and $3,216"). | left: part of the registered coin rule |
| 16 | light | Kalshi's two-letter clubs (LA, NJ, SJ, TB) are not read, so those games have no card. | left: another builder's files |

Nothing wrong was found in: team, side, sign and line on both exchanges; fee and limit; the price between two cents; the day at New Year and at both clock changes; a budget of $0; a page open over night (with the clock of card29).

## 4. Reading test

Two fresh readers (models, one asked to read as somebody with English as a second language), ten questions on a card with the midnight sentence and one with "We could not check it again.": 10 of 10 both.
The new line under a box that cannot be read ("We cannot read this number. Write it like this: 50") was checked for hard words only, not by readers.

## 5. For the owner

- Fault 3: in place of "The game is over" say "Our time for this card is up, so there is nothing left to pick", and leave out "you can lose $0 more" for games. These stand in the four agreed lines, so they were not touched. Offered before by card33.
- Fault 6: say beside the amount "We first showed this at 11¢." That changes no rule; a new amount at today's price would need a new register entry.

## 6. Not verified

The live site and its data; any real game put off. No card in a real browser: the pages were drawn as text. The box for the loss limit was tested in its sums, not by typing. A full type check and the full tests run in CI only.

## Changelog lines

- fix: A practice card for hockey no longer disappears without a word. It now says PASS with the reason, and DONE for a day after the game.
- fix: A card that we could not check again now says so, in place of saying that another card took its place.
- fix: A bet that ends at midnight now says which day is starting.
- fix: A game that starts later the same day is no longer called begun or over at its old time.
- fix: A loss limit that cannot be read now gives no amount and says so. Before, it counted as no limit.
- fix: A card turns to PASS when a newer price shows that nobody is selling that side any more.
- fix: Chances just under one half are no longer shown as one half, and the top of our range is no longer rounded up.

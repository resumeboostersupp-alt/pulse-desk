# card11: today's cards in one look, and the words people stumble on

31 December 2026. No register entry: nothing is scored, no chance is new. No ending of any bet was read.

## 1. The measure, written before any word was changed

- **Ten made-up days** (`research/card11/days.mjs`): three with no open card, three with one, three with three, one with eight; all four state words;
  hockey before and during a game, NBA, coins, bookmakers' odds; one exchange's page with cards only on the other; two days with a BUY row on the same event.
  `research/card11/draw.mjs` draws them with the page's own component and writes the words of the closed page, in order. The same days before and after.
- **Questions** (`research/card11/questions.txt`): what can I do now, what does it cost at most, which ends first, is any of it proven, and one more a page:
  nothing on offer, or one of the older words. Two pages also ask what a BUY is beside a card. 52 answers a reader.
- **Readers:** two before, two others after. They are AI readers, not people, get the words and the questions only, and are told not to look at anything else.
- **An answer is right** only when every part of it is right. "The page does not say" is right only where the page does not say it and the key says so.
  Where the page leaves a visitor without the answer (when a game ends, at what minute a price was seen), it counts as **not answered**, not as right.
- **Key, by page.** Open: 1, 2, 3 none (2: two on Polymarket); 4 Bears YES; 5 Bitcoin NO; 6 Kings YES, real money, the only BET; 7 Hawks YES, Kings YES, Ether NO;
  8 Crows YES, Bitcoin YES, Lynx YES; 9 Bears YES and Bitcoin YES for practice, Kings YES as a BET; 10 all eight. Ends first: 4 Bears, under 4 hours; 5 Bitcoin, about
  22 hours; 6 Kings, 6 hours; 7 Hawks, under 4 hours; 8 Crows, under 2 hours; 9 Bears, under 4 hours; 10 Crows, under 2 hours. Costs as on that card. Proven: none, but
  the kind marked BET on 6 and 9 has passed its test. Question 5: 3 PASS is skip, $0, results shown on that day; 4 write it down, buy nothing, the fee; 5 wrong at that
  price, still good, because it is cheap; 6 the budget box below; 7 7:07 p.m.; 8 no, skip it; 9 results shown, the bet itself is over; 10 wrong, because it is cheap.
  Question 6: BUY says our chance is above the price, not proven; the card is a practice bet.
- **Also counted:** words on the closed page (what is folded is left out). No request and no query may be added to the page.
- **Bar:** more right answers than before, none of the four main questions worse, and every wrong answer reported.

## 2. What changed

- **One look** (`src/lib/card11/look.ts`) stands above the cards: one sentence for a first visit, how many are open, then a line a card: state word, pick, most to
  pay, when it ends. BET first, in each group the soonest to end; never by payout. The cards below stand in the same order. A tap goes to the card.
- **One card** gets no list, only "1 open now. It ends in about 4 hours.": the card stands right below, and the line would say it twice.
- **No card:** the words of card3 only. The two buttons "All cards" and "Big payouts" are gone there, since they had nothing to sort.
- **A BUY on the same event** is named in one sentence under the list, not on the card: "The boards also have a BUY on Foxes at Bears: it only says that our chance is
  higher than the price, and that is not proven." Hockey: any BUY on the game. NBA and bookmakers' odds: a BUY on a bet of that game that the step itself checked. Coins: a BUY on
  the same coin and minute, from the BUYs written down in the last 75 minutes. The mark is made in the half-hourly steps. No board, BUY or record is touched.

| Before | Now | Why |
|---|---|---|
| We will show how these cards did on January 8, 2028. | On January 8, 2028 we will show how these cards did. | read as the day of the bets |
| For practice: $3.11 out of a made-up $100. | For practice, buy nothing: write down $3.11 out of a made-up $100. | nobody knew how to practise |
| That means we do not know yet if cards like this one make money. (on every card) | said once, on top; "Show me more" still explains it | shorter card |
| It was 50¢ when we looked. | It was 50¢ at 7:07 p.m. (New York). | no minute |
| At this price it must be right about 11 times in 20 | At 50¢ plus the fee, it must be right about 11 times in 20 | the fee was not named |
| (nothing) | It is more likely wrong than right, but the price is low. | a cheap pick on the losing side; only where our chance is under half |
| PASS The price is now too high. | PASS Skip this one. The price is now too high. | read as "passed a test" |
| you can still lose all $3.11 of it | you can still lose all $3.11 of that made-up money | sounded like real money |
| Type your budget above to see an amount. | This kind made money in its test, so it may be real money. It can still lose. To see an amount, open "Your budget and loss limit" below. | the box is below; BET was not explained. No visitor sees it until a kind has passed |
| We do not know that, and the price may. | Our chance leaves that out. If a main player is out, leave this one. | "may what?" |
| A new score ends this card. | This card is good only at this score. | "does my bet end?" |
| coin bets | Bitcoin and Ether bets | read as a coin toss |

The four short lines, the state words and the made-up $100 stay. What is written down about a card is unchanged but for these words.

## 3. Before and after

Right answers out of 52 a reader; six readers, two at each stage, none twice. Marked by the builder against the key above, not by a third person.

| Question | Before | After the first change | As delivered |
|---|---|---|---|
| 1 What can I do now | 16 of 20 | 20 | 20 |
| 2 What does it cost at most | 16 of 20 | 20 | 20 |
| 3 Which ends first, and when | 8 of 20 | 20 | 20 |
| 4 Is any of it proven | 16 of 20 | 20 | 20 |
| 5 One more a page | 16 of 20 | 20 | 20 |
| 6 A BUY beside a card | 0 of 4 | 4 | 4 |
| **All** | **72 of 104** | **104** | **104** |

**The 32 before that were not right**, the same 16 with both readers:

- Pages 6 and 9, questions 1 and 4: the BET card did not say that it means real money, or that anything was tested.
- Pages 7 and 9, question 2: they took Ether and Bitcoin for the first to end, as no game had an end. In truth it was a hockey game.
- Page 7 and 9, question 3: the same. Pages 4, 6, 8 and 10: "the page does not say when it ends".
- Page 4, question 5: no reason for 11 instead of 10, and not sure that nothing is bought. Page 7, question 5: no minute.
- Pages 5 and 9, question 6: what BUY means and whether it is proven, "the page does not say".

After the first change nothing was wrong, but both readers still stopped at some words, so these were changed once more and read by two new readers.

**What this does not show.** The readers are AI readers of one kind, not people. The questions were written by the builder, who knew the weak spots; all 104 right means that the test
has no room left, not that every visitor will understand. They read words, not the drawn page. After the last reading the end of each line in the list moved in front of the pick; the words are the same.

**Still named as confusing, not mended:** BUY sounds stronger than BET, yet is the unproven one (BUYs are not renamed); PASS alone; "so it may be real money"; the first
sentence above a BET card; two coin prices close together ("must be below $50,350" for a line at $50,000); "our other checks"; how big the fee is; what Kalshi and Polymarket are; why
the results come years later.

## 4. Longer or shorter

| Closed page | Words before | Words now | Height at 390 pixels before | now | All picks seen within |
|---|---|---|---|---|---|
| no card (page 1) | 144 | 142 | under one screen | same | |
| 1 card (page 4) | 176 | 198 | 844 | 849 | |
| 1 card with a BUY and a low price (page 5) | 201 | 262 | 849 | 1,037 | |
| 3 cards (page 9) | 431 | 560 | 1,763 | 2,301 | 503 pixels, before about 1,100 |
| 8 cards (page 10) | 1,106 | 1,244 | 4,262 | 5,087 | 870 pixels, before about 3,600 |

**So the page did get longer: in height by a fifth (8 cards) to a third (3 cards), and one card with every extra sentence by a fifth.** What a visitor needs first now stands in one screen; the rest is below it. To make the page shorter as well, the cards below
the list would have to be folded where there are four or more. That changes the card the owner liked, so it is left to the owner.

Drawn at 390 and 1280 pixels, light and dark: nothing runs off the side; each line is at least 44 pixels high; a tap puts the card at the top and leaves the address as it was.

**Speed:** no request and no query added to the page. The coin step, twice an hour, asks its own table one more question.

## 5. Not done

- No reading by people. No look at the live site; the BUY sentence has only been seen on made-up rows.
- A BUY on a player or a total that the NBA and bookmakers' steps do not check themselves is not named.

## Changelog lines

- feature: "What to bet on" now starts with one line for each open card: what to pick, the most to pay and when it ends, the soonest first. A tap takes you to the card.
- fix: Practice cards now say that you buy nothing, at what minute we saw the price, and that the fee is why a 50¢ share must be right more than half the time.
- fix: PASS now says "Skip this one", and a cheap pick that will more often be wrong than right says so.
- fix: When the boards have a BUY on the same game as a card, one sentence says that the BUY is not proven.

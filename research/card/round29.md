# card29 and card31: today's bets in one look, and what ends soon

31 December 2026. No register entry: no test is started or changed, nothing new is counted. No migration. One switch, off.

## 1. The measure, fixed before any code

What a visitor must be able to say: (a) what there is to bet on now, (b) the most to pay, (c) how much, (d) real money or practice, (e) which ends first.

- **Ten made-up evenings** (`research/card29/days.mjs`), drawn by the page's own component with the switch off and on.
- **Reading test:** `questions.txt` and `key.txt` in the same folder were committed before the words. A reader gets only the first look: from the title to the
  end of the list; with one card, to the end of its four lines. A page is right only when every answer to it is right. New readers, two, one after the other.
  **Bar: 10 of 10 pages with the last two readers, on the words as delivered; else it does not ship.**
- **Seconds:** nobody can time an AI reader, so seconds are worked out: the words from the top of the part to the place where all five answers have been
  read, at 200 words a minute. **Taps:** how many a visitor needs for the five answers.
- **Bar:** with three or more open cards at most half the words of before; with one card or none no more than before; no tap.
- A pixel count at 390 wide goes beside it, without a bar.

## 2. What there is now (behind the switch)

The list of card11 stood on top already: state word, pick, most to pay, "ends in". It left out how much, and it could not say that a card had gone bad.

- **A row a card, in the order the bets end:** state word, when it ends, pick and exchange, "Pay up to", the made-up amount. Every figure is the card's own.
- **"Ends soon"** marks what ends within three hours (card31). It is a mark in the same list, not a second list. From two to four hours the time is said in half hours, so "about 3 hours"
  never stands on both sides of the mark.
- **What the card holds on:** "Only while the score is Crows 2, Seals 1.", "Only while Bitcoin is above $50,310."
- **No fresh look in time:** "Look at the price yourself: the game may start before we look again." It shows when 30 minutes or less are left (we look twice an hour).
- **Gone bad:** a card shown before whose price is past its limit, or whose price or score is too old, stands below the open ones as PASS: "Do not pick it now: a share costs more than
  54¢, the most to pay." At most three; the rest are counted. All stay under "Shown earlier" as before.
- **A tap** opens the card that exists. If it stands in a fold, the fold opens first.
- **One card:** no row, since the card stands right below. One sentence says when it ends.
- **None:** "Nothing to bet on right now. We look again at about 7:30 p.m. New York time, and then every half hour." The reasons are one tap away.
- **A page left open:** the time counts on by itself, and a card that has run out ends there as well. Before, that waited for the next read, up to three minutes after coming back to the page. The page can only end a card, never open one. A device whose clock is over three minutes off is set right by the site's clock.

The four lines on a card are the same, word for word (a test). No chance, limit, amount, BUY or stored row is changed. No exchange is asked.

## 3. Reading test

Four fresh AI readers, none twice. They are not people. Marked by the builder against the key, not by a third person.

| Reader | Words | Pages right |
|---|---|---|
| 1 | first version | 10 of 10 |
| 2 | after changes | 10 of 10 |
| 3 | as delivered | 10 of 10 |
| 4 | as delivered | 10 of 10 |

All right does not mean clear. After reader 1: the exchange was added, "buy nothing" too, and the first sentence no longer clashes with a card that says BET.
After reader 2: "see its page" became "on our Polymarket page", and "3 and a half hours" for 3 hours 15 minutes became "a little over 3 hours". The builder added the coin's price line.

**Still named by the last two, not changed:** "BET means that this kind made money in its test" is the nearest thing to a promise (nobody sees it until a kind has passed); "Pay up to" beside
"buy nothing"; what to do if the score changes after a pick; why the start of a game matters; "PASS" alone; "ends" (the game or the payout?); how long "soon" is; "Big payouts" with no word on it.

## 4. Seconds and taps

Words from the top to the place where all five answers have been read; seconds at 200 words a minute. These are sums, not timed readers. No tap, before or after.

| Page | Open cards | Words before | Words now | Seconds before | Seconds now |
|---|---|---|---|---|---|
| 1 and 7 | 0 | 91 | 33 | 27 | 10 |
| 2 | 0 here, 1 on the other exchange | 46 | 34 | 14 | 10 |
| 3 | 1 | 109 | 108 | 33 | 32 |
| 4 | 3 | 417 | 154 | 125 | 46 |
| 5 | 2, and 2 to leave | 284 | 194 | 85 | 58 |
| 6 | 2 | 305 | 115 | 92 | 35 |
| 8 | 2 | 265 | 124 | 80 | 37 |
| 9 | 3, one says BET | 436 | 157 | 131 | 47 |
| 10 | 8, and 1 to leave | 1,137 | 408 | 341 | 122 |

Both bars are met. **What got worse:** the list itself is taller, since a row says more. At 390 pixels wide, three cards: it ends at 667 pixels, before at 435. Eight cards: 1,685, before 870,
which is two screens. The amount on the last card used to stand below 1,401 and 4,267 pixels. Nothing runs off the side at 390 or 1,280 pixels, and each row is over 44 pixels high.

## 5. Waiting for the owner, each one line to change

- Cards folded where four or more are open: `FOLD_FROM` in `src/lib/card29/owner.ts` (now never). Drawn with 4: eight cards take 2,046 pixels in place of 5,854.
- The heading "Best bets right now": `BEST_BETS_NAME` in the same file. Two quoted uses, in `tab-shell.ts` and `site-map.ts`, follow by hand.
- The practice size: `RULE` in `kpm157/kinds.ts`, only with a new register entry. The list reads each card's own amount and follows.

## 6. Routes, in order (database window only)

1. `/api/jobs?mode=card-look`: expect `on: false`, `cardsOn: true`, the number of open cards and of those to leave, and `says`: the rows as they would read, or the one sentence.
2. Read the rows beside the cards on the page. Then `/api/jobs?mode=card-look-on`. Open pages follow within some minutes.
3. `/api/jobs?mode=card-look-off` takes it all away. Nothing is stored but the switch.

It does not need `card-easy`; both may be on together.

## 7. Checked, and not

- With the switch off the part is the same to the letter as before this round: 60 of 60 drawings (ten evenings, three pages, with and without the easier words).
- A tap on the first and the last row, also into both folds, was tried in a browser on a static file of made-up cards.
- **Not verified:** the live page, a real day's cards, people as readers, a phone in the hand, a screen reader. The clock that counts on in an open page: its rule is tested, its wiring is not.
- Cards of real days are few: most days this shows one card or the one sentence, so the gain is mostly on days with two cards or more.

## 8. Rounds of the card program

29 and 31: built, finished once step 2 is done.

## Changelog lines

- feature: "What to bet on" now shows each open card in one row, the soonest to end first: what to pick and where, the most to pay, the made-up amount and when it ends. What ends within three hours is marked. (Only once the switch is on.)
- feature: A card whose price has gone past its limit, or is too old to use, now says so in the list, and a row says when we may not look at the price again in time. (Only once the switch is on.)
- fix: On a page left open, a card that has run out now ends by itself, and "ends in" counts on. (Only once the switch is on.)

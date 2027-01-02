# card45, with card46: a card seen in time

2 January 2027. No migration, 0 MB a month. No register entry. No new request to anyone outside. One switch, off. Nobody read how a bet ended or any sum.

## 1. The map: from a chance and a price to a visitor

Run times are from the public list of our own workflow runs, 1 January 09:38 to 2 January 08:08 UTC (45 and 48 runs; `research/card45/runs.json`). Waits on the page are worked out from its own rules over every opening moment (`node research/card45/waits.mjs`). They are not measured on visitors.

| Step | Hockey, NBA, weather | Coins, bookmakers' odds |
|---|---|---|
| The half-hourly run starts, prices and chances are read, the card is made | 6.3 minutes past the half hour in the middle, 6.6 for nine in ten | 10.7 in the middle, 11.7 for nine in ten. 2.5 of them are five collector steps before it |
| Kept answer on the server | up to 1 minute | up to 1 minute |
| Until an open page with the cards asks: before | 1.5 in the middle, 3.0 at most | the same |
| Until it asks: after | 0.8 in the middle, 1.0 for nine in ten, 2.2 at most | 1.1 in the middle, 1.8 for nine in ten, 3.0 at most |
| Until a visitor on any other page knows: before | never | never |
| Until they know: after | 0.9 in the middle, 1.1 for nine in ten, 2.2 at most | 1.6 in the middle, 2.1 for nine in ten, 8.6 once |

The server's kept answer is not in the page rows: it can add up to a minute if somebody else asked just before the card was made.

**Of the card's life.** A hockey card is good for about 45 minutes after its price, a coin card for 15 to 20 minutes after it is made. The page's own wait took up to 3 minutes of those 15 to 20, and now 1.1 in the middle. Who was on another page lost all of it, and now loses 1.6 minutes in the middle.

**Left as it is, and counted only.** Each would change when a registered record reads, or need a new request or a database wake-up:

- The coin step waits for all five collector steps: 2.5 minutes in the middle, 3.3 for nine in ten.
- A hockey price can be about 26 minutes old when the card is made.
- A card made after minute 12 (1 of 48 runs) is told at the next half hour's first question, unless a page is opened before.

## 2. The line (card45)

> **PRACTICE ONLY** A practice bet card is open: Will the Bears beat the Foxes by 2 goals or more? The card is up to date until 9:49 p.m. New York time. No real money is used ($0). 1 more card is open.
>
> Go to the card · Hide until a new card · Stop all these notes

- It stands under the top bar on every page and moves the page down a little; it covers nothing by itself. It waits for 1.5 seconds without a touch or a key (20 seconds at most), so nothing moves from under a finger.
- Only open PRACTICE ONLY cards. Never PASS. Never BET either: "no real money" would be untrue there. Those words would be a decision of the owner.
- No line begins with under five minutes left. One that stands goes at the card's last minute, without a question.
- Hidden, tapped, or its card seen on the page: that card brings no line again on that device. Another open tab hears of it.
- "Stop all these notes" ends them for good. Then the page asks nothing. The tick box under the cards brings them back.
- A screen reader hears it once, politely, per card and device. After "Hide" the keyboard stands on the page; after "Go to the card" on the card.
- No sound, no red, no countdown, no price, no pick, no count of cards missed. No mail, no browser notice. What a visitor hid stays on the device.

**When it asks.** About 4 seconds after a page opens, beside that page's own first reads; then at minutes 7, 9 and 12 past each half hour, spread over 20 seconds, while the page is in view. The database is awake then for the site's own steps. At any other time a question is answered from what the server still holds, or "not known", and the line stays as it was. Off costs one small read for each page opened.

## 3. From the tap to the card (card46)

On a made-up page in a headless browser: the page's code takes 1.5 seconds to arrive, the cards 2.5 and the ranked lists 6. These waits are chosen, not measured on a phone; they show what waits for what.

| On a 390-pixel page | The card is drawn after |
|---|---|
| The page opened by hand, before this round | 10.3 seconds |
| The same now, switch off | 7.8 |
| The same now, switch on | 4.4 |
| From the line, tapped at once | 2.3 |
| From the line, tapped six seconds later | 0.4 |

The browser asked for the cards once in every case.

- Before, the cards were asked for only once the ranked lists had come. Now both are asked for at once, also while the switch is off. The cards are drawn early only while it is on.
- While the line stands, the page's code and the cards are fetched ahead, so a tap waits for neither.
- If the ranked lists cannot be read, the cards now stay (switch on).
- On the server the cards needed 23 waits for the database one after another, now 13, with one question more (the new switch): `node research/card45/waves.mjs`. The picture is the same to the letter, and a test gives the answers back in three mixed orders.
- The line's own code is about 2 KB, compressed.

## 4. Readers

Four pairs, each fresh, one larger and one smaller model. The questions stood in `research/card45/readers.md` before the first answer.

| Pair | What went wrong | Changed |
|---|---|---|
| 1 | Nobody could say what "See the card" or "Close" does, or how to get the lines back | New names, and the setting says how |
| 2 | Nobody knew how long "Hide this note" lasts | "Hide it for this card" |
| 3 | "Its price and chance are good until" can be read as a good chance to win. And the button hid both cards, not one | "The card is up to date until", "Hide until a new card" |
| 4 | Both right on the facts: what, $0, until when, no push to bet, how to stop and get back, no messages, two cards. On the two buttons (questions 5 and 6) both guessed right but said they were not sure | Nothing |

So the mark set beforehand, both right on all nine without doubt, was **not** fully reached. Both of the last pair also said an end time can feel a little like a deadline. The brief asks for it, so it stays. After the last pair only ", with made-up money" was taken out, as "No real money is used ($0)" says it.

## 5. Checked, and not

Checked on made-up cards: 320, 390 and 1280 pixels, dark, and letters at 200%: nothing is cut off and the page does not scroll sideways. On a 390-pixel phone the line is 141 pixels high, at 320 it is 204. With letters at 200% it fills at most 40% of the screen and scrolls inside. Every button is at least 44 pixels high.

The first run of the full checks failed on one type in `desk.tsx` (the empty stand-in when the line's code cannot be loaded). All its tests passed. Corrected.

Not checked: the live site, a real phone, a real screen reader, and how many people would use the line. Since cards are rare, most days it will not show.

## For the owner

Bet cards are good for a short time, and until now you only saw one if you were on the right page. With the switch on, one short note at the top of any page says that a practice card is open, what it is about and until when. One tap takes you there, and the card is drawn faster than before. You can hide the note or stop all notes for good. It sends nothing to anybody, and it says each time that no real money is used. It does not make the cards better or more frequent.

## Changelog lines

- fix: Bet cards now load at the same time as the ranked lists. Before, they waited until the lists were done.
- feature: A short note at the top of every page says when a practice bet card is open, what it is about and until when. You can hide it or stop all such notes. We send no messages. (Only once the switch is on.)
- feature: Bet cards appear on their page before the ranked lists do, and stay if the lists cannot be read. (Only once the switch is on.)

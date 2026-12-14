# Bets readability and media: measured on the deployed site (betsread, part 1)

Owner, 2026-12-14: "we need each kalshi and poly market bet to be easy to read - we also need media per bet - these
are popular bets so they have news articles - make sure they are accurate" and "lets upgrade our kalshi and polymarket
tabs and make sure all of our data is being displayed correctly without any errors".

Everything below was read from the deployed site (build 4348cac) by its own Events board function, and a headless
browser with every outside request blocked and outside sockets held, one load at a time. No 429 and no challenge was
met. Read at 2026-12-14T01:38:51Z (cards) and 02:00-03:10Z (tab walk).

## 1. Coverage now

The 200 most traded open events across both exchanges (dollars a day, $5.66M down to $39K), from the first 480 cards
of each venue's Events board. "Articles" are what the card's media count shows: relevant, at least acceptable quality,
in the card's own window (14 days, 30 when the close is over 30 days out).

| group | events | 0 | 1-2 | 3-5 | 6+ | 3 or more | median age of newest (h) |
|---|---:|---:|---:|---:|---:|---:|---:|
| all 200 | 200 | 142 | 21 | 4 | 33 | 18.5% | 37 |
| Polymarket | 109 | 88 | 12 | 2 | 7 | 8.3% | 83 |
| Kalshi | 91 | 54 | 9 | 2 | 26 | 30.8% | 37 |
| Sports | 114 | 76 | 10 | 3 | 25 | 24.6% | 37 |
| Politics | 26 | 24 | 1 | 1 | 0 | 3.8% | 317 |
| Economy | 25 | 24 | 1 | 0 | 0 | 0.0% | 83 |
| Crypto | 18 | 2 | 8 | 0 | 8 | 44.4% | 59 |
| Culture | 15 | 15 | 0 | 0 | 0 | 0.0% | – |
| Weather | 2 | 1 | 1 | 0 | 0 | 0.0% | 92 |

The target (each popular bet has at least 3 accurate articles) is met for 37 of 200 (18.5%). Card states: no reading
127, coverage 58, "not news" 15.

Why the popular bets have none:
- The search queue (kv bet-media-queue, 200 long) is filled with no-story events first, then thin ones, in board
  order with Kalshi before Polymarket, so Polymarket's popular events rarely reach it (8.3% covered against 30.8%).
- Kalshi's game side markets (spread, totals, touchdowns, half lines) are separate events that share one story; each
  takes its own queue place.
- Wrongly "not news": "Venezuela leader end of 2026?", "Iran leader end of 2026?", "Next General Secretary of the
  Chinese Communist Party", "PGL Major Singapore 2026: Winner".
- "Fed Decision in January?" has 0 because a rate decision reads stories only in its last 35 days.
- Clippers vs Spurs ($3.4M a day) has 0 although its profile is right: no source returned a story for it.

The kv summary's .coverage and .queue fields were not read from this machine (keyed); the integrator reads them on the
deployed server (see the hand-back).

## 2. Accuracy

A random 100 of the 200 (seeded, mulberry32 20261214) were hand-labelled: every article each card showed, judged
relevant only when it is about THIS question (right event, right date, right people or teams). 22 of the 100 showed
articles; 174 article-showings in all.

- Precision as deployed: **136 of 174 = 0.782** (mean per bet 0.727). 10 of 22 bets showed at least one wrong article.
- Wrong-article patterns (count):
  - a price story too old for a one-day price question: 12
  - NBA Cup stories on the NBA title question: 9
  - "top priority" read as a price word: 4
  - a company's coin sale (an amount of coins, not the price): 4
  - a relegation fight on the Premier League title question: 3
  - a season story not about the question (an award push, a feud): 2
  - "Forest" in "Wake Forest" on Nottingham Forest: 1
  - a Champions League story on the Premier League question: 1
  - the Miami Hurricanes (football) on a rain question: 1
  - "Satoshi-Era Bitcoin" on "Will Satoshi move any Bitcoin": 1

The other 100 (the fresh set) were labelled only after matcher version 5 was fixed: 287 article-showings on 36 bets,
226 relevant, **0.787 as deployed**. Its extra patterns: volleyball and football "NCAA Tournament" stories on the men's
college basketball title (5); a school's ticket story on the football title (1).

Matcher version 5 (stage a) on both sets: see `research/betsread-a-handback.md`.

## 3. Readability: 30 popular bets across subjects

What a newcomer reads on the card line and the drawer (10 sports, 6 politics, 5 economy, 4 crypto, 3 culture, 2 weather):

| bet | what it says | where it confuses |
|---|---|---|
| Buffalo vs Green Bay (BUF vs GB (Dec 13)) | Buffalo 50.5%, closes in 2 days | The game was being played that night; "closes in 2 days" is the market's settle window. Title repeats the teams. |
| Los Angeles C vs San Antonio | Los Angeles C 53.5% | "Los Angeles C" is the Clippers; "C" is meaningless to a newcomer. |
| Buffalo vs Green Bay: Spread | No · Buffalo wins by over 2.5 points · 56.5% | A "No" on a "wins by over" line is a double negative; nothing says what a $1 pays. |
| Buffalo vs Green Bay: Total Points | Yes Over 51.5 points 52.5% | Fine once read; "Yes Over" stacks two sides. |
| Guadalajara vs Cruz Azul | Cruz Azul advances 62.5% | Fine. |
| Buffalo vs Green Bay: Touchdowns | Yes James Cook III: 1+ | "1+" means "scores at least one touchdown"; not said. |
| Copenhagen: Arthur Cazaux vs Johannus Monday | Arthur Cazaux, Arthur Cazaux, Arthur Cazaux | Polymarket side markets (set winner, totals) lose their kind: three identical labels. |
| Blumenau: Joao Hinsching vs Ignacio Carou | No · Ignacio Carou 90.5% | Same; the pick is the other player, named as "No". |
| La Paz 2: Vitor Cunha vs Brandon Perez | Brandon Perez 99.9% | Decided match still listed as open and popular. |
| PGL Major Singapore 2026: Winner | FURIA 99.9%, no ask | Decided; listed as open; called "not news". |
| Next French Presidential Election | Marine Le Pen 42.4% | Fine; "money on the table" chips need the drawer to make sense. |
| Democratic Presidential Nominee 2028 | Jon Ossoff 22.7%, closes 2028-11-07 | Date written as an ISO date here, "in 18 days" elsewhere. |
| Venezuela leader end of 2026? | Nicolás Maduro 93.4% | "Not news" although it is a news story. |
| Presidential Election Winner 2028 | Jon Ossoff 17.4% | Fine. |
| Will the Iranian regime fall before 2027? | No 99.2%; outcome label repeats the question | Outcome label is the whole question cut at 22 characters. |
| Israel x Iran ceasefire continues through...? | Yes December 31 89.5% | "Yes December 31" is not a sentence; the question needs the date in it. |
| Fed Decision in January? | 25 bps increase 77.5% | "bps" is jargon; no articles (35-day rule). |
| Jensen Huang out as NVIDIA CEO again by...? | No December 31, 2026 95.2% | Same "No <date>" shape. |
| H100 average rental price in January 2027? | No Above $3.00 58.5% | "No Above" stacks two sides. |
| Will Anthropic (ANT) 2027 revenue be above __? | Yes $100B 88.5% | The blank in the title stays blank. |
| US gas prices tomorrow (On Dec 14, 2026) | Yes Above 3.4150 96.5% | No "$"; four decimals. |
| What price will Bitcoin hit in 2026? | No ↓ 35,000 90.2% | "No ↓ 35,000" needs decoding: "Bitcoin does not fall to $35,000". |
| What price will Bitcoin hit December 7-13? | No ↓ 46,000 98.4% | Its week ended; still listed open. |
| What price will Bitcoin hit on December 13? | No ↓ 46,000 98.7% | Same shape. |
| BTC price on Dec 13, 2026 at 9pm EST? | Yes $47,300 or above 91.5% | Clear. |
| Elon Musk # tweets December 8 - 15 | 300-319 31.5% | "#" in the title; the range needs "posts". |
| Highest grossing movie in 2026? | Spider-Man: Brand New Day 50.5% | Fine. |
| Elon Musk # tweets December 12 - 14 | 65-89 60.5% | Same. |
| Where will it rain on Dec 13, 2026? | Yes West Palm Beach 99.0% | Day has passed (New York) and still listed. |
| Will 2026 be the hottest year ever? | Yes Hottest 92.8% | "Yes Hottest" for a yes-or-no question. |

Across the 30: no card says what Yes or No pays per $1 after fees; the settlement rule is in the drawer only for bets
matched on both exchanges (bet_rules is kept for those alone); percent figures mix "94.0%" and "23%"; the default
order puts tiny "money on the table" events (a few hundred dollars a day) before the most traded.

## 4. Every Kalshi and Polymarket tab at 1440 and 375 px

33 views (Kalshi, Polymarket and both: Opportunities, Events, Markets, Mismatches, Questions, Record; Politics: Same,
Busiest, Questions, Money, Record; Weather: Stations, Ladders, Record, More; Sports: NHL, Slate, Fantasy, Record;
Best bets: Bets, Record), each at 1440 and 375 px: 66 loads, all status 200, **0 console errors, 0 page errors, 0
failed same-site requests**. The newest GitHub "Live check" (run 49191550178, build 4348cac) agrees: the bet tabs had
no errors; its red marks were the Sources and Data status pages only.

Text scanned for NaN, undefined, Invalid Date, blank figures, past closes, cents over 100 and percents over 100:

- No NaN, undefined, Invalid Date, or blank price.
- "Hakeem Jeffries 100%" (Politics, Questions): a rounding of 99.5% and up to "100%" on an open question.
- "5,372 bets on Polymarket closed over a day ago but are still listed" (Record tabs): the store keeps Polymarket
  questions past their stated end until they settle; they are not shown as open on the Events board (buildCards drops
  past closes), but the count reads as an error.
- Politics, Same: prices "stale: last read 35 hours ago" are labelled with their age (correct behaviour).
- **Every open question** (Kalshi and both): Buffalo vs Green Bay leads with "Closes in 2 days" while the game was being
  played; a game played on an earlier day can lead the list until its result settles about three days later (debug2
  B3). The "sure ≥ 98.5%" filter catches a decided game only once its price reaches 98.5.
- Events board: the chip said "1-2 article" for one article; "closes 2028-11-07" and "closes in 18 days" side by side.
- Wrong scale: none found (no cents over 100, no dollars shown as cents).
- Fees, checked by hand on 10 opened drawers at 375 px (6 Kalshi, 4 Polymarket, 0 console errors): every Kalshi fee
  is ceil(0.07 x 100 x c x (1 - c)) cents on 100 contracts, per contract (23.0c -> 1.2c, 32.0c -> 1.5c, 44.0c -> 1.7c,
  66.0c -> 1.6c, 55.0c -> 1.7c); the Polymarket fees read are 5% x c x (1 - c) (42.5c -> 1.2c, 22.7c -> 0.9c,
  34.2c -> 1.1c), the stated ceiling where no rate is listed. Break-evens match price plus fee.
- Chances that do not sum: none on one-winner events with every outcome stored; partial fields already say so.

Each is fixed or answered in stage a (see the stage a hand-back) with a failing-first test.

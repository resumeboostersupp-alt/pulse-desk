# algo18: our own college basketball rating, from who won alone (2026-12-29)

Not advice. No page, shown chance, stored forecast or running test changes, and nothing is switched on.

## The answer

**Against the price: too few to tell.** The store holds 536 college games with a usable price before 10:00 US Eastern on game day. Every
one belongs to a test that is still open, so none may be compared with its result yet. The same is true of every other league counted.

**On its own the rating knows a little.** It beat "who is at home" by 0.014 in log loss over 243 later games on 10 days (t 2.3, one-sided
p 0.023), so the registered bar is met. We had expected it to miss. It is a small gain:

- it named the winner in the same share of games as always picking the home side (67.1%), so it only made the chance a little sharper;
- 10 days are few, and one such p among hundreds of tests in the register is weak evidence.

**A forward test is drafted below and not registered.** It can cost nothing to run, but it cannot be read before 2027-07-01, and we
expect it to say the price is better.

## 1. Asked before

| Entry | What it asked |
|---|---|
| `2026-12-05-nfl-game-model-history`, `2026-12-06-nfl-game-anchored-forward` | an Elo rating among other inputs, for the NFL |
| `2026-12-28-algo13-college-elo-curve-fit-history`, and algo13's draft forward entry | college basketball from an outside publisher's Elo |
| `2026-12-08-s4-cfb-reference` | college football, bookmakers' lines and an outside rating |
| `2026-12-08-sig-05-sportsbook-consensus-vs-exchange`, `2026-12-08-bm-flags-sports-forward` | bookmakers' lines against the exchanges |
| `2026-12-07-sports-exchange-favourites-forward` | the exchanges' NHL favourites; no forecast of ours |

New here: a rating of our own, from stored results only.

## 2. The counts (Actions run 52378384131, 2026-12-28 20:31Z, no outcome kept)

Expected, written before any row was counted: about 700 men's college games, 500 women's, 140 each for the NBA and NHL, under 60 in a
soccer league; nearly all with a price before the start; almost none outside the open tests.

| League | Settled games, 11-30 on | Of past games seen | Team codes, median games each | Usable price before 10:00 Eastern | Those outside every open test |
|---|---|---|---|---|---|
| **Men's college basketball** | **760** | 91% | 370, 4 | 536 | **0** |
| Women's college basketball | 488 | 76% | 354, 3 | 246 | 0 |
| NHL | 170 | 90% | 32, 11 | 142 | 0 |
| NBA | 163 | 90% | 30, 11 | 137 | 0 |
| Largest soccer league (English second tier) | 53 | 88% | 24, 4 | 52 | 0 |
| Premier League | 46 | 92% | 20, 5 | 37 | 0 |

- **We do not store final scores,** apart from a week of the NHL. We store which side of a Kalshi game was settled: who won, not by how much.
- **Chosen: men's college basketball,** for its 200 or so games a week, before any winner was read. The NHL and NBA lists are more whole
  but bring about 50 games a week.
- **Wrong in what we expected:** a price before the start is there for 70% of the college games, not nearly all.
- **The list has holes.** Kalshi did not list every game, or we did not mark it.

## 3. The rule, registered first

`2026-12-29-algo18-own-college-rating-history`, commit "algo18-a", before the study's code and before any winner was read.

- Every team starts at 1500. Chance of the home side = 1 / (1 + 10^(-(home - away + H) / 400)). After a game both ratings move by K times
  the miss.
- A game uses only earlier days whose result we had stored by 10:00 Eastern on its day, as it would be live. Results arrive about
  two days late.
- K and H are chosen on the first 60% of the days. The later days are read once.
- Rest days are held but not used: a missing game would look like rest. A neutral floor is not stored, so H is added there too.
- Part A, against the price: 300 games on 30 days that no open test holds. There are 0, so it ended there. No price was read.
- Part B, against a flat home chance: at least 150 games on 8 days, mean gain above 0, p under 0.05 by day.

## 4. The one reading (Actions run 52566674549, 2026-12-29 17:00Z; `study.json`)

760 games on 24 days to 12-23. 77 more were left out because only one side had been settled. No later game had both sides stored yet.
Settings chosen: K 20, H 125, neither at the end of its list. Flat home chance 67.8%.

| | Games, days | Log loss: ours, flat | Brier: ours, flat | Gain, t |
|---|---|---|---|---|
| **Later days, both teams with 2 or more known games** | **243, 10** | **0.6199, 0.6337** | 0.2148, 0.2209 | **0.0139, 2.3** |
| All games of the later days | 313, 10 | 0.6077, 0.6194 | 0.2089, 0.2140 | 0.0117, 2.3 |
| First days (settings chosen here) | 447, 14 | 0.6275, 0.6285 | 0.2179, 0.2184 | 0.0010, 0.9 |

**Against what was expected:** part A as expected. Part B was expected to go the right way but miss its bar (t under 1.8); it met it. The size,
0.014, is inside the expected 0.00 to 0.03.

This says nothing about the price. A price also knows who is at home, who is hurt and how much teams won by.

## 5. The forward test: a draft, not registered

The registered decision was: draft it if part B holds. It is a draft because nothing yet shows how the rating stands against the price, and
the brief asks for that before a forward test is started.

- **Rating:** `own-elo-v1` with K 20 and H 125, frozen, started from the stored results of 2026-11-30 on.
- **No writer and no switch.** Everything it needs is stored already: results with the time they arrived, and the daily mark with bid and ask.
  The chance can be worked out afterwards exactly as it would have been that morning. Only the registration must come before the games.
- **Unit:** one game on a day after the registration, by the contract on the home side, at the last mark before 10:00 Eastern of the game's
  day, two-sided and 10 cents wide or less; both teams with 2 or more known games.
- **Measure:** log loss of the middle of that quote less ours, t by game day, both halves of the days above 0. Beside it the after-fee
  record at the asking price (`own-fees-v1`).
- **One look, 2027-07-01.** Not sooner: the open tests that hold these contracts are read on 2027-06-30. **Floor:** 1,000 games on 60 days.
- **Power:** about 220 games a week to early April, 70% of them priced, gives about 2,100. A forecast rightly 4.75 points away from the price
  (bp13's yardstick) then passes about 61% of the time; with 1,500 games 47%; a useless one 2.5%. This assumes games are independent.
- **Expected:** DID NOT PASS, our log loss the larger by 0.02 to 0.06.

**Our advice:** register it only if a dated "no" is worth one more test in the register. Each week of waiting loses about 150 priced games.

## 6. Found on the way, not changed

**algo13's draft forward entry has its looks on 2027-02-16 and 2027-04-13.** Its games are the same Kalshi contracts, and nearly all of them
sit in tests read on 2027-06-30. Comparing price and result on them in February would show part of those tests early. It is not registered
yet, so its look dates can still be moved, or the overlap allowed in writing.

## Runs

- Counts: 52378384131. Study: 52566674549. Both read only, inside the database window.

## After-deploy checks

1. The Tests list shows this entry as "too few to tell".
2. Nothing else: no route, table, job, host or page was added.

## Not verified

- How the rating does against any price.
- That a team has one code all season. 370 codes for about 365 schools suggests a few have two, or are from below Division I.
- That the second code is the home side: read from the titles of 14 of 646 older games, all "away at home" in that order. A neutral floor is
  written the same way.
- Whether the gain lasts beyond 10 days in December. Later in the season teams have more games behind them, so it may grow; it may also have been luck.

## Skipped as low value

A second rating, margins from spread contracts, other sports: the round allows one design.

## Changelog lines

- model: We built our own college basketball rating from who won alone. On 243 later games it did slightly better than just knowing who was at home. We cannot yet say how it compares with the market price, so it is not shown anywhere.

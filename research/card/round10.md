# card10: our own chance for MLB games before the start

31 December 2026. Register: 2026-12-31-card10-mlb-before-start-history, -mlb-before-start-forward, -mlb-cards-rule (entered alone, before any
code, fit or reading). Programs: research/card10/. No ending of any bet was read. Off when deployed. No card is shown. Real money stays at $0.

## 1. What this round shows

**One kind of three passes on past seasons: winning by two runs or more. Who wins does not pass. The runs in all do not pass.** All three beat the plain
share of recent games clearly. The two that fail do so on honesty, in one tenth each. The bars were written first and are not moved. And the
chance is **no cleverer than plain Elo** for the winner and the margin. It says nothing about beating a price, and we expect the price to be better: it knows who pitches.

## 2. Sources, on paper

- **Retrosheet** (www.retrosheet.org), past scores. Its notice: recipients "are free to make any desired use of the information", selling included. One
  condition, a prominent credit line: *The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may
  contact Retrosheet at "www.retrosheet.org".* It stands in the results file and on the sources page. Retrosheet compiled the games itself.
  robots.txt closes /gamelogs/ and /boxesetc/ to every robot, so **the game logs the brief named were not read**. The publisher's page /downloads/ is open: one
  file, gameinfo.zip, 7,462,174 bytes, taken once, kept out of this repository.
- **mlb.com and its statistics service**: the terms of use forbid automated scripts that collect information, and any use but private, non-commercial. Not used.
- **The Odds API**, scores and coming games of the season. Its terms (31 August 2026) allow keeping the data, showing what is worked out from it and training
  models; they forbid passing it on as a feed. They name no origin beyond "publicly accessible sources" and feeds with permission.
- **What was there before**: src/lib/outside/baseball-model.ts shows the win chance of another site (DRatings) beside a question, as context only. It is no chance of our own, it
  sets no chance on the site, and nothing of it is used here.
- **Starting pitchers.** No permitted source we can use without a new account names them before a game. So the card says: "We do not know who pitches."

## 3. The chance, 'mlb-v1'

Two ratings a team from final scores (margin, runs in all), home, the park, who played the day before, part of the ratings kept over the winter. The
chance of a margin or a total comes from how often real games ended so, leaned toward what is expected. All games of a day are answered from what was
known before that day. Games played in 2023 and 2024 were dropped as the file was read.

Fitted once on 17,255 games of 2010 to 2016: K 0.008, S 0.7, C 6, B 0.2, J 0.003, T 0.5, Q 0.008, A 0.001, a 1.1, b 1. **B stands at the end of its row**: a wider search might
have chosen more. Read once on 12,213 games of 2017, 2018, 2019, 2021 and 2022. Two programs written apart (TypeScript, Python) agree on the fit, on all
102,030 answers and on the state at the end of the file.

| Kind | our loss | plain share | t | worst tenth (at most 5) | mean gap | how sure (0.75 to 1.25) | against Elo or the park | |
|---|---|---|---|---|---|---|---|---|
| winner | 0.6746 | 0.6910 | 12.5 | **5.1** (said 37.2, came 32.1, 455 games) | 1.6 | 1.245 | t 1.3, not beaten | **does not pass** |
| by 2 or more | 0.6416 | 0.6551 | 12.2 | 1.9 | 1.1 | 1.159 | t 1.7, not beaten | passes |
| runs in all | 0.6740 | 0.6808 | 5.9 | **5.7** (said 28.6, came 34.3, 577 rows) | 0.4 | 0.872 | t 3.7, beaten | **does not pass** |

The winner is too careful, close to the edge of that bar too. The total is a little too sure at its low end.

**Beside it, in no bar** (bets on these seasons were read before): 2025 gains t 4.0, 3.7, 1.9; 2026 t 3.7, 3.4, 2.5. The gains are about half of those of 2017 to
2022. The total of 2025 was too sure (0.77). Expect less from the live record than from the table.

**Against what was expected:** the winner was given 80%, the margin 75%, the total 65%, all three 50%. The gains came out one and a half to three times as large
as expected; a miss in one tenth was not foreseen.

## 4. How many games, and the day

On made-up games, before the fit: how often does an honest chance pass every live bar, and one that is 1.4 times too sure?

| | one season (2,400) | two seasons (4,900) |
|---|---|---|
| winner | 59% / 47% | 84% / 63% |
| by 2 or more | 67% / 34% | 92% / 38% |
| runs in all | 62% / 30% | 93% / 33% |

**A verdict within months is not possible.** Baseball games are too close to even. The day is after two seasons: **20 November 2028**, once for each kind, on at
least 3,600 games and 200 days, or the word is "too few to tell". A pass is no proof of a perfect number: a too sure chance passes one time in three or more.

## 5. The live step (off)

`/api/jobs?mode=mlb-chance-make`, called twice an hour by bets5-verdicts.yml. From 3 hours before the start it writes six fixed questions a game (home wins;
home by 2 or more; away by 2 or more; over 7.5, 8.5, 9.5). These are the test. Beside them, not tested, one stored bet of each kind on each exchange, the one priced nearest 50 cents.

- **The Odds API:** the list of games is free, at most four reads a day. Scores cost 2 credits every second day, **at most 32 of the site's 400 a month**, none without games.
  The basketball record may take 32 too, in the months both seasons run (April to June).
- Two games of the same teams on one day are two games here. A bet is set beside one only when the ticker's own start tells which.
- A game without rows is counted once with its reason.
- Table own_game_chances (0402), no migration. At most 260 rows a New York day and 70,000 in all, counted for this version alone.
- Counts: `mlb-chance-status`. A row on /api/health while on, amber at worst.

**The season may start late.** The owners locked the players out on 2 December 2026; opening day is planned for 24 March 2027. If the first game comes over 200 days
after 28 October 2026 (from 17 May 2027), every team first needs 10 new results. The day of the judge does not move.

## 6. Cards: ready and closed

mlb-winner, mlb-spread, mlb-total and their long shots stand by name in kinds.ts (MLB_KINDS), with their words and the step from a bet to a card; openKind() turns
each away. Only mlb-spread may be opened, by a new entry that names the range (8 points either way), the switch and the money test. **Not built on purpose:** those
three. All 30 teams stand in the check that one game never shows two cards, by nickname, city and both; two games of a day count as one there.

## 7. Limits

- Who pitches, who is hurt, weather, travel and a game moved to another park are not known.
- Live scores can be two days late. On the fit seasons that cost 0.0001 to 0.0002 of the loss.
- The shares for the live record (2022, 2025, 2026) are not counted again for 2028.
- It has run on made-up data only, never on the site's database or against the source. How the exchanges will write their baseball bets in 2027 is taken from
  older tickers and from how they write basketball bets. We believe the source lists spring games apart from the season; if it did not, they would enter the ratings.

## Changelog lines

- model: Our first chance of our own for MLB games, from past scores, home and the park. On five past seasons it passed for one kind of bet only: winning by two runs or more. Who wins and the total runs did not pass. We do not know who pitches, so no page shows it yet.
- data: Our MLB chances can now be written down before each game and checked against the final score. They are judged once, on November 20, 2028, after two seasons. Off for now.
- data: Past baseball scores come from Retrosheet, which is now named with its credit line on the sources page.

# algo29: a BUY on a game that knows the score (30 December 2026)

Register: 2026-12-30-algo29-score-chance-history, -score-buys-nhl-forward, -score-buys-nfl-forward. Entered first, in a commit of their own (f1b061507), before a play-by-play file was read. The two programs were committed (62fa278c7) before the one run on the seasons kept aside.

## What was asked, and the answer

Is a chance worked out from the score, the time left and our own price-free view of the game better than (a) that view left as it was before the game and (b) the pace so far carried on? Is it honest: of the times it says 70%, do about 70 in 100 come true?

Seasons kept aside, read once: NFL 2022 to 2025 (1,139 games), NHL ending 2023 to 2026 (5,592 games). Log loss, lower is better.

| League, bet | With the score | Before the game | Pace carried on | t against each | Mean gap, worst tenth | Answer |
| --- | --- | --- | --- | --- | --- | --- |
| NFL winner | 0.483 | 0.631 | 0.675 | 14.6, 13.6 | 2.0, 3.7 points | passes |
| NFL spread | 0.361 | 0.523 | 0.542 | 29.1, 22.1 | 2.9, 7.9 points | does not pass: better, but not honest enough |
| NFL total | 0.496 | 0.648 | 0.741 | 20.4, 18.3 | 0.7, 1.4 points | passes |
| NHL winner | 0.480 | 0.672 | 0.652 | 42.9, 27.1 | 0.9, 1.7 points | passes |
| NHL spread | 0.368 | 0.542 | 0.561 | 58.2, 49.1 | 1.9, 7.8 points | does not pass: better, but not honest enough |
| NHL total | 0.467 | 0.638 | 0.785 | 48.0, 48.3 | 1.1, 2.3 points | passes |

Every gain is above zero in each of the four seasons. The bars were t of 3 against both, no tenth off by more than 6 points, a mean gap of 2.5 points at most.

The spread misses in opposite ways. In the NFL, a team said to win by over a line did so less often than said (said 65%, came 57%). In the NHL more often (said 65%, came 73%). Likely reasons, not tested: teams far ahead in the NFL play for the clock; in the NHL the team behind takes its goalkeeper off and concedes again.

Against what was expected: the NHL spread was expected to pass and did not; the NFL total was thought likely to fail and passed.

This says nothing about beating a price. The exchanges see the same score, sooner.

## What an old score costs

Described only, not part of a pass rule; added to the first program after registration and before any real result was seen. From minute 15 on, the share of what the score tells us that is lost when the score is old. Minutes of real time were turned into minutes of play at about 0.32 (NFL) and 0.4 (NHL); those two rates are assumed, not measured.

| Age of the score | NFL winner, spread, total | NHL winner, spread, total |
| --- | --- | --- |
| 5 minutes | 7%, 9%, 8% | 8%, 8%, 8% |
| 10 minutes | 13%, 14%, 16% | 15%, 15%, 17% |
| 30 minutes | 36%, 35%, 38% | 41%, 41%, 44% |

So the line under a BUY gives the chance for 10 minutes after the score was read, then says that the BUY does not know the score. A row in the record may use a score up to 20 minutes old, as registered; each row keeps the age.

## Checks

- Two programs written apart (TypeScript and Python) gave the same pass or fail on all six kinds, on the choose seasons and on the seasons kept aside; the largest difference in a gain was 0.000005.
- Both were tried first on made-up games. The first found the made-up numbers again; the second agreed.
- Our view before an NFL game differs by up to 0.008 points between the programs in six games, and by less than 0.0002 in the rest: they put games that start at the same time in a different order.
- A reading fault was found on the choose seasons and mended before the kept-aside run: plays of NFL overtime were put before the end of regulation, and 138 games fell out as not adding up. After the mend one game falls out. The fitted numbers changed with it.
- On the choose seasons the NFL winner failed the calibration bar (worst tenth 11.5 points, 552 games). On the seasons kept aside it passed. The registered answer is the second; the first is a reason to watch it.
- A slip found late: agree.py adds up every part file in its folder, so an old part counts twice. The final folder held no such file (game counts match).

## The live part, off until switched on

- `bets5-verdicts` (twice an hour) gets a last step. For every open Kalshi or Polymarket bet on the winner, spread or total of a running game it writes the chance, both opponents' chances, the score, the clock, when the score was read and when the price was read (`score_chances`), and keeps the state itself (`game_states`).
- A BUY of 'score-v1' is written only for the winner and the total, and only inside the registered limits. The present BUY, its call and its records are not touched.
- NHL score: the league's own answer, one request a run and only while an NHL game with an open bet is on: at most 2 an hour, about 12 to 14 on a game night, beside the at most 2 an hour the schedule takes from that host now. Once: up to 15 schedule weeks, one a run with no game on, for this season's results.
- NFL score: from Polymarket answers the site already reads. No new request. Used only once five finals show which side comes first and five clocks show which way they run, all alike.
- Kalshi and Polymarket: no more requests than now.
- A fresher line (a new score every 10 minutes) would take 6 requests an hour in place of 2, and writes outside the database's window. Not built.
- A refusal pauses the NHL read for a day.

## Which BUYs this reaches

algo28's stored count of 30 December (22:30 UTC, times and ids only): 6,039 BUY rows on Kalshi games were made after a known start; 3,463 are NFL (1,667 in the first hour, 1,450 in the second, 254 in the third, 92 in the fourth) and 317 are NHL. So the NFL comes first. That count does not say which kind of bet, nor how many games. `/api/jobs?mode=algo29-status&what=late` does, by series: only winner, spread and total bets get a chance from the score, and only winner and total may become a BUY of the new version. A BUY on a player gets the line that it does not know the score.

The NFL chance is proven on past games. What it still waits for live is a score: Polymarket's answers must carry one, and five finished games must show how it is written. With the switch on before a full Sunday, one Sunday can be enough.

Names in algo28's list that are not games, reported and not mended here: the ones ending in EVENT (rates, currencies, coins, silver), ETHABOVE2500BY, BTCHITBY, BTCHIT60K, GRAMMYCOUNT and CCCOUNT.

## The questions from the coordinator

- ESPN: the reader is switched off (`espnReader` returns nothing) because ESPN refused this site, and its hosts are on the refused list. The site gets no scoreboard answer from it, so there is no NFL score to take from there.
- BALLDONTLIE: no key, not used.

## Not verified

- That Polymarket's answers carry `score`, `period`, `elapsed`, `live` and `ended`: known only from a third party's page. The names are read defensively; `algo29-status` shows the last three as written. If they are missing, no NFL chance is written and the BUY says it does not know the score.
- The wording of Polymarket's spread listings. One that does not name the team is skipped.
- The step has run on made-up games and on one stored NHL answer, never on a live game.

## Left for the next round

- Hockey players: who scored and who assisted is now kept with each NHL state. Missing is each player's own rate before the game. Goals and points can be next.
- Football players: no live count of yards or receptions is held anywhere on the site.
- NBA: no live score is held.
- The spread: a new version with its own entry, tested on seasons not used here (the running ones).
- Overtime has no chance.

## Skipped as low value

- The score as a third opponent from the market's own price: prices during past games are not stored finely enough.
- Who has the ball in the NFL: no live source.

## Credits

Hockey games and goals: SportsDataverse (sportsdataverse-data), CC BY 4.0, repackaged from the NHL's public answers. Football: nflverse.

## Changelog lines

- model: On past seasons, a chance that knows the score and the time left was far better than our view from before the game, for the winner and the total of NFL and NHL games. For the spread it was better too, but not honest enough to use.
- feature: Built and switched off: a line under a BUY on a running NFL or NHL game that gives the chance with the score, or says that the BUY does not know the score. No BUY is changed or hidden.
- data: Built and switched off: the score of running NFL and NHL games is kept with the time it was read, so a BUY can be judged against what could be known.

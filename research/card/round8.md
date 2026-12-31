# card8: our own chance for NFL games before the start, version two

31 December 2026. Register: 2026-12-31-card8-nfl-v2-fit, -nfl-before-start-forward, -nfl-cards-rule (entered alone, before any code, fit
or reading). Programs: research/card8/. No ending of any bet was read. Off when deployed. No card is shown. Real money stays at $0.

## 1. What this round proves

**Nothing yet, and it cannot.** Every past season was read by algo29 (2022 to 2025) or used for the fit. So there is no pass on past seasons as
the NBA had. The figures below stand on the games the numbers were chosen on and are flattered. Only the live record can judge.

## 2. The chance, 'nfl-v2'

Two ratings a team from final scores (margin, points in all), home, part of the rating kept over the summer. No price, no bookmaker's line, nothing
of the older game model. Three things differ from algo29's first version:

- **How sure.** One fitted number pulls the ratings' view toward the middle.
- **Real margins, not a bell curve.** The shares of the margins of 2,136 games (2012 to 2019): 3 points 13.9%, 7 points 9.2%, 6 points 6.7%, 14 points 5.3%,
  10 points 5.2%, level 0.4%. They are leaned toward the expected margin, so 3 and 7 stay common. Points in all the same way.
- **By week.** All games of a week are answered from what was known before it.

Fitted once on 781 games of 2020 to 2022: margin step 0.1, 60% kept over a summer, a miss capped at 14 points; total step 0.04, 50% kept, level step
0.01; pull 0.95 for the margin and 1.1 for the total; narrowing 0.0008 and 0. Two of them stand at the end of their row (cap 14, narrowing of the
total 0): a wider search might have chosen others. Games of 2023 and 2024 were dropped as the file was read.
Two programs written apart (TypeScript, Python) agree on the fit, on all 10,934 answers to nine decimals and on the state at the end of the file.

| Kind (fit seasons, flattered) | our loss | plain share | bell curve | pull at 1 | mean gap |
|---|---|---|---|---|---|
| winner | 0.6362 | 0.6954 | 0.6364 | 0.6360 | 4.1 points |
| spread | 0.5197 | 0.5629 | 0.5206 | 0.5198 | 1.3 |
| total | 0.6393 | 0.6536 | 0.6412 | 0.6394 | 0.8 |

**Against what was expected:**
- As expected: the winner's loss; the real shares beat a bell curve by a little (0.0008 spread, 0.002 total). At "home by over 3.5" ours said
  40.8, the bell 42.9, and 40.2 came. At "over 44.5" ours said 53.2, the bell 55.8, and 52.2 came.
- **Wrong:** the total's pull came out at 1.1, not 0.4 to 0.9. The gains of the spread and the total are larger than expected.
- **The first mend is worth almost nothing here.** With a pull of 0.95 the winner is a hair worse than with none. These ratings are not much
  too sure on the fit seasons, but the winner's mean gap there is still 4.1 points against a bar of 6. The live record may fail on it.

## 3. How many games, and the day

Worked out on made-up games before the fit: how often does a perfectly honest chance pass every bar?

| | one season (285) | two (570) | four (1,140) |
|---|---|---|---|
| winner | 41% | 87% | |
| spread | 79% | 95% | |
| total | 18% | 56% | 87% |

**February 2028 is too early.** 205 games give the winner 17%. The day is the first February with 80%: **20 February 2029** for the winner and the
spread, **20 February 2031** for the total. A chance 1.4 times too sure would still pass 25 to 35% of the time on those days, so a pass is no proof of
a perfect number. At least 450 games (total 900) on 60 days, or the word is "too few to tell".

## 4. The live step (off)

`/api/jobs?mode=nfl-chance-make`, called by bets5-verdicts.yml before the basketball step, twice an hour. It asks nobody: games, starts and scores
come from what the NFL page keeps of nflverse's files. **The Odds API: 0 credits.** From 3 hours before the start it writes 14 fixed questions a game
(the winner, 8 spreads, 5 totals): these are the test, so no game is lost because an exchange lists no bet. Beside them, not tested, the stored bets with their price.

- A game without rows is counted once with its reason: neutral floor, start not known, an earlier score missing, or its week not listed in time.
- What was expected of each game is kept in kv (card8-nfl-kept), since the third bar (how sure) needs it. A game that lost it stops a pass; the
  entry does not say this, and it can only make a pass harder.
- Table own_game_chances (0402), no migration. At most 500 rows a New York day and 40,000 in all for this version alone. The NBA's ceiling is
  now counted for the NBA alone too, as registered: football rows never take a basketball row's place.
- The NFL page's store now marks finished games on a neutral floor. Without it the ratings would count such a game as a home game.
- Counts: `nfl-chance-status`. A row on /api/health while on, amber at worst.

**Switch it on before the season's last weeks leave the store.** The ratings start after week 16 of 2026. If the record is first switched on when
the 2027 season has replaced 2026 in the NFL page's store, last season's end is missing and no chance is written until the numbers are made again.

## 5. Cards: ready and closed

Every kind that has a card today passed on past seasons first. Football has not and cannot. So nfl-winner, nfl-spread, nfl-total and their long
shots stand by name in kinds.ts (NFL_KINDS), with their words, their step from a bet to a card and a group of their own in the counts, and openKind()
turns each away. A new entry opens a kind after its part has passed. **Not built on purpose:** the switch, the writer and the money test. The width of
the range comes from the live record and cannot be known before 2029.
All 32 teams stand in the check that one game never shows two cards.

## 6. Limits

- Injuries, a change of quarterback, rest, travel and weather are not known. The price knows them; expect it to be better.
- The overtime rule changed in 2025 and the kick after a touchdown in 2015; the shares are from 2012 to 2019.
- A postponed game holds the listed week, and the next week's games then have no chance until it is played; they are counted.
- Football's stored starts can be up to 6 hours old.
- The live step has run on made-up data only, never on the site's database.

## 7. College basketball: a source on paper

CollegeBasketballData.com. Its terms (12 August 2026, shared with CollegeFootballData.com) allow scheduled reads, private storing, keeping what was read
after an account ends, training a model and showing what is worked out; they forbid passing the raw data on. robots.txt allows everything. The site
already holds a key. It lists past and coming games with scores and neutral floors. **Open:** its games carry an outside number that a
third party's manual calls ESPN's game number, and the terms name no origin. Whether that makes it a copy of ESPN, which this site does
not use by any route, is for the owner to say. Nothing was built or downloaded.

## Changelog lines

- model: A second version of our own chance for NFL games, from past scores only. It uses the margins games really end with, such as 3 and 7 points. It is not tested yet, so no page shows it.
- data: Our NFL chances can now be written down before each game and checked against the final score. The winner and the spread are judged on February 20, 2029, points in all on February 20, 2031. One season has too few games. Off for now.
- fix: The limits on our stored basketball chances now count basketball only, so football rows can never push them out.

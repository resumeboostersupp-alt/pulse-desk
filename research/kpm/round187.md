# kpm round 187: the hockey tests read Kalshi's bets on all 32 clubs (1 January 2027, UTC)

No migration, no new switch, no new request. No BUY, bar, date, count or verdict changes. Nothing here has run live.

## 1. Result

- **Kalshi writes four hockey clubs with two letters**: Los Angeles (LA), New Jersey (NJ), San Jose (SJ), Tampa Bay (TB). Our tests looked for LAK, NJD, SJS and TBL, so they read none of Kalshi's bets on those clubs' games. **Now they do.**
- **There is no fifth club.** All 32 were checked by the letters and the name in the same bet.
- **No hockey record held a row that will be judged** when the counts were read (04:30 UTC, 1 January). So nothing judged is touched, and no record had to be left out.
- **It must be live before 8 January 2027, 00:00 UTC**, and for the practice cards **before the first hockey card is written**. The switch that lets hockey cards come is on since this evening, so the sooner the better. If it is too late for a record, the code leaves that record as it was and says so.

Register: `2026-12-31-kpm187-four-hockey-clubs-read`, entered alone, before the code.

## 2. Every club code, from stored copies of listings

| League | Bets in the copies | Clubs seen | Written otherwise than by us | Missed by our readers |
|---|---|---|---|---|
| hockey | 381 | 32 of 32 | LA, NJ, SJ, TB | these four, until now |
| basketball (NBA) | 1,559 | 30 of 30 | none | 0 of 329 winners, spreads and totals |
| football (NFL) | 825 | 32 of 32 | JAC for Jacksonville, known to our readers | 0 of 281 |
| baseball (MLB) | 0 | 0 of 30 | not known | not known: no listing is stored in winter |

Baseball: our reader already knows that Kalshi writes Arizona as AZ or ARI. The other 29 can only be checked when the first listings come in spring.

**Two codes without a space.** All 992 ordered pairs of the 32 clubs give 992 different rows of letters; every mix of two and three letters gives 1,252. None can be read two ways. If one ever could, its bets would be left out and counted. The same holds for football and basketball.

## 3. Which records

| Record | Rows that will be judged, 04:30 UTC | Reads the four clubs |
|---|---|---|
| `2026-12-30-algo29-score-buys-nhl-forward` | 0 | yes |
| `2026-12-30-algo29-before-start-nhl-forward` | 0 | yes |
| `2026-12-31-kpm159-practice-cards-forward` | 0 hockey cards | yes |
| `2026-12-07-sports-exchange-favourites-forward` | not looked at | not touched: it goes by names and never missed them |

The two algo29 records hold 769 rows, all of games before 8 January, which are never judged. At its first run each record looks whether it holds a row that will be judged, and the answer is written down once (as in round 185).

## 4. How a bet is read, and the checks

Letters first: they must stand for one pair of clubs. Then the names in the bet's own text must say the same two clubs in the same order, and for a winner or a spread the same club as the ending. Otherwise the bet is left out and counted. Home and away come from the league's schedule, as for every game.

| Check | Result |
|---|---|
| hockey winners, spreads and totals in the copies | 106 of 131 read before, 131 now |
| of them on the four clubs | 0 of 25 before, 25 now, on 8 games |
| bets read before that read differently now | 0 of 381, also against the old file itself |
| rows the step writes in a test store for other games | the same to the last character |
| planted: a wrong club in the letters, the text, the ending, or our own table | left out each time |
| home and away against the league's stored schedule (12 to 19 December) | 10 of 10 games the same |
| of those, games of the four clubs | 3: Tampa Bay at St. Louis, Vancouver at San Jose, New Jersey at Boston |
| Kalshi's names for the clubs against the names in the league's stored list | all 32 find the right club |

`research/kpm187/replay.mjs` makes these. Los Angeles has no game in that stored week that is also in the copies; its home side rests on the letters, the names and the live schedule.

## 5. What it adds

- **About 11 games and 120 Kalshi bets a week** from before the start. One game in four (24%) has one of these clubs; a game had 10 to 15 such bets in the copies shortly before its start.
- **Power**, from 400 made-up seasons with the real judge (`research/kpm187/power.mjs`, no stored row read):

| | Before | Now |
|---|---|---|
| games counted for the chance | 650, or 495 if Polymarket lacked these games | 650 |
| chance: passes with nothing in it | 0.3% | 0.3% |
| chance: passes with a small gain | 100% | 100% |
| BUYs counted | 473 (417) | 547 |
| BUYs: passes with nothing in it | 0.5% (0.3%) | 0.3% |
| BUYs: passes with a small gain | 11.8% (9.8%) | 12.5% |

- **So the answers on accuracy stay as sharp as they were, and the BUY parts hardly gain.** No test gets easier to pass by luck.
- **Practice cards:** yes, more can come, because Kalshi tells how many shares are for sale. At most one a game, so up to 11 more a week. Practice only, real money $0. In the last run 18 of 19 hockey questions fell out because the price held was too old and one because it was too dear, so few cards should be expected.
- Storage: one small stored value and about 1 MB a month in tables that exist. An estimate.

## 6. For the integrator

Nothing to switch on and no migration. Counts only, with the cron secret, in the first minutes of a half hour:

| When | Read | Expect |
|---|---|---|
| after the deploy, within an hour | `/api/jobs?mode=algo29-status` | `kalshiFourClubs.from.nhl.takes` true, `at` before 2027-01-08T00:00Z |
| the same | the same | `from.nhlCards.takes` true. If false with "it held a row that will be judged", a hockey card came before the deploy; that is as registered and nothing needs fixing |
| an evening with a game of the four clubs (2 January: Toronto at San Jose, Buffalo at Tampa Bay) | the same | `lastRun.bets` above 0 and `lastRun.read` close to it; `rows` has lines after the game's last 35 minutes before the start |
| the same | the same | `lastRun.otherOrder` 0, and no "its names do not fit its letters" or "its letters are no two clubs we know". If there are any, tell the builder before 8 January |
| **7 January, before 22:00 UTC** | the same | both true. If one is null or false, the deploy came too late for it |

"no such game to come or under way in the stored week" is normal: Kalshi lists games further ahead, and over ones stay a while.

If the gap check's places for games are on (round 186), bets on these clubs can take empty places there. Its most of 40 names an exchange stays, and no request is added.

The maps in `research/sig21` and `research/strat1` carry counts of entries. They are not rebuilt here. One entry is new.

## 7. Not verified

- Anything on the live database. The league's names for the clubs were seen in one stored week only.
- Baseball's letters.
- The storage estimate, and the bets a week, which rest on one evening's copies.
- The full suite with the clock moved ahead: the branch run skips it. The tests of the files touched here were run that way and passed.

## 8. Owner's decision

**The list of known game starts misses the same four clubs.** That list tells the boards whether a game has begun. For a Kalshi bet on these clubs it does not get the start from the league's schedule; it knows it only if another source gives it. Mending it can change calls on the boards during such a game, and the yes was for the tests only, so it is not changed.

- Recommendation: yes, mend it, in its own round and entry. There is no date.
- If not: BUYs on these clubs' games may stay without the note that the game has begun.

## 9. Left out

- The same in the count of round 184: it is a count beside the tests and it is done.
- Any change for basketball, football or baseball: nothing is missed in the first two.

## 10. For the owner, in plain words

Kalshi shortens four hockey clubs to two letters, and our tests looked for three. So they never saw Kalshi's bets on Los Angeles, New Jersey, San Jose and Tampa Bay, which play in one game out of four. Now they see them, and a bet is used only if its letters and the club names in it agree. We checked all 32 clubs: there is no fifth. Nothing already judged changes, and no test gets easier to pass by luck. A few more practice cards can come. It has to go live before 8 January, and better tonight. Basketball and football miss nothing; baseball can be checked in spring.

## Changelog lines

- fix: Our hockey tests now also read Kalshi's bets on Los Angeles, New Jersey, San Jose and Tampa Bay. Kalshi shortens these clubs differently, so we had missed them. If the letters and the names in a bet do not agree, we leave it out.

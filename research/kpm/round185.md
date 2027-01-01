# kpm round 185: the running sports records count Polymarket's point spreads (1 January 2027, UTC)

No migration, no new switch, no new request. No BUY, bar, date, count or verdict changes. Nothing here has run live.

## 1. Result

- **All seven records the owner named now count Polymarket's point spreads**, as their own texts always said. None had to be left out.
- **No record held a row that will be judged** when the counts were read (03:00 UTC, 1 January). So nothing judged is touched.
- **Accuracy does not get more proof from it.** These spreads add bets, not games, and accuracy is counted in games.
- **No card comes from it yet.** Polymarket's list gives no number of shares for sale, and a card needs that.
- It must be **live before 8 January 2027, 00:00 UTC**. If it is later, hockey and football never take these spreads; the code sees to that itself.
- Part 2: when the exchange shuts without warning, two stock records now count real sessions. No stored row moves.

## 2. Which records, and why

| Record | Its text | Rows that will be judged, 03:00 UTC | Counts them |
|---|---|---|---|
| `2026-12-30-algo29-score-buys-nhl-forward` | every open Kalshi or Polymarket winner, spread or total | 0 | yes |
| `2026-12-30-algo29-score-buys-nfl-forward` | the same | 0 | yes |
| `2026-12-30-algo29-before-start-nhl-forward` | the same, before the start | 0 | yes |
| `2026-12-30-algo29-before-start-nfl-forward` | the same | 0 | yes |
| `2026-12-31-card7-nba-before-start-forward` | the three spreads nearest 50 cents on each exchange | 0 | yes |
| `2026-12-31-card7-nba-cards-forward` | all spreads on both exchanges | 0 cards | yes, but none can become a card without a size |
| `2026-12-31-kpm159-practice-cards-forward` | hockey spreads before the start, either exchange | 0 hockey cards | the same |
| `2026-12-31-card8-nfl-before-start-forward` | stored bets stand beside the test | not looked at | no: they are no part of the test |
| `2026-12-31-card10-mlb-before-start-forward` | the same | not looked at | no: the same, and the owner's yes does not name baseball |

The four algo29 records hold 754 rows. All are of games before 8 January, which are never judged.

Register: `2026-12-31-kpm185-polymarket-spreads-counted`, entered alone, before the code.

**The moment.** At its first run each record looks whether it holds a row that will be judged. If not, it takes the spreads from then on, and the moment is written down once. If it does, it never takes them. The NHL and the NFL are asked apart.

## 3. How it works, and the checks

The bet's stored rule says which team gives the points (round 184). The bet is then handed to the older readers in the wording they know. They are not changed. If the rule is missing or unclear, or our two programs differ, the bet is left out and counted with the reason.

| Check | Result |
|---|---|
| Kalshi bets in stored copies (379), before and now | 0 differ |
| Polymarket winners and totals in the copies (205), before and now | 0 differ |
| Polymarket spreads in the copies | 0 of 195 read before, 195 now (NBA 143, NFL 35, NHL 17) |
| games with a readable bet in the copies | 65 before, 65 now |
| rows written by the hockey and basketball jobs in a test store, other than these spreads | the same to the last character |
| planted: a second program with the wrong sign | caught, the bet is left out |
| planted: a rule that names the second side | the priced side gets the points |
| the stored rules cannot be read | these spreads are left out of that run; the rest is written |

`research/kpm185/replay.mjs` makes the counts. The copies lack a bet's address and second side, so it rebuilds both.

**Basketball's ceiling.** That record writes at most 200 rows a day. On days with 14 or more games three more rows a game would have pushed others out. So these spreads get only what is left: three a game up to 13 games, two at 14, one at 15.

## 4. Is the same line on both exchanges one game?

| Part | Unit | Same line on both exchanges |
|---|---|---|
| accuracy, all records | the game | one game |
| cards, both records | the game, one card each | one game |
| BUYs, the two hockey and two football records | the bet and its side, grouped by day | **two bets, one day** |

The BUY parts always counted winners and totals that way, and their texts say so. It is not changed here. What it does, from 400 made-up hockey seasons (`research/kpm185/power.mjs`, no stored row read):

| | Cases counted | Passes with nothing in it | Passes with a small gain |
|---|---|---|---|
| chance, Kalshi only | 650 games | 0% | 100% |
| chance, both | 650 games | 0% | 100% |
| BUYs, Kalshi only | 313 bets | 0.8% | 14.5% |
| BUYs, both | 547 bets | 0.8% | 11.3% |

- **Chance parts:** power as before.
- **BUY parts:** no easier to pass by luck, and no more power. But the 100 BUYs they need can be reached sooner through copies. In practice this touches hockey before the start only. The other three parts make no BUY on spreads.
- **Basketball:** the count of games is as before. The gap by tenths, which is part of its bar, is taken over rows, so these rows weigh in it.
- **Cards:** no change until a size is known.

Beside each verdict the judges now also print the figures without Polymarket's spreads. For BUYs they also print each question counted once. Neither has a verdict.

## 5. Part 2: days the exchange shuts without warning

Register: `2026-12-31-kpm185-real-sessions-around-a-closed-day`, entered alone, before its code.

- **The strict BUY's record with stopped companies left in:** if its planned last day was shut, it takes the next real session, like the strict record itself.
- **The weekly stock ranges:** the 5 and 20 sessions are days with real trading. Before, one closed day in the middle dropped every stock of that week.
- **If nobody has typed the closed day in yet**, the weekly row waits and the job's note names the day. It waits 10 sessions at most; then it is graded as before.

| Check | Result |
|---|---|
| two programs on 3,000 made-up calendars | agree |
| an ordinary month, against the code before | the same to the last character |
| only the last day shut | the same day as audit37's rule |
| one closed day in the middle, two in a row, or one in the middle and the last | 510 of 510 stocks graded; before, 0 |
| a second run | nothing graded is graded again |

## 6. For the integrator

Nothing to switch on and no migration. Counts only, with the cron secret, in the first minutes of a half hour:

| When | Read | Expect |
|---|---|---|
| after the deploy, within an hour, with an NHL game near | `/api/jobs?mode=algo29-status` | `polymarketSpreads.from.nhl.takes` and `.nfl.takes` both true, `at` before 2027-01-08T00:00Z |
| the same evening | the same | `lastRun.named` close to `lastRun.spreads`; `rows` has NHL lines after a game's last 35 minutes before the start |
| the same | the same | no reason "our two programs do not agree". If there is one, tell the builder before 8 January |
| after the deploy | `/api/jobs?mode=nba-chance-status` | `polymarketSpreads.from.nba.takes` true |
| once the card step has run | both | `from.nbaCards` stays null while the NBA card switch is off; `from.nhlCards` true |
| **7 January, before 22:00 UTC** | `algo29-status` | both true. If either is null or false, the deploy came too late for that league |
| late January, first NBA rows | `nba-chance-status` | Polymarket spreads, at most 3 a game; Kalshi's rows as many as without |

"no rule is stored for it" is the likely reason for spreads left out: we keep a rule only for a bet traded in the last day.

`from` says false with "it held a row that will be judged" if a card or row came in before the deploy. That is as registered; nothing needs fixing.

Also: the maps in `research/sig21` and `research/strat1` carry counts of entries. They are not rebuilt here. Two entries are new.

**When the exchange shuts without warning:** add the day to `SPECIAL_CLOSURES` in `src/lib/nyse-calendar.ts` the same day.

Storage: one small stored value. About 1.5 to 2 MB a month more for hockey and football, under 1 MB for a whole NBA season. This is an estimate, not a measurement.

## 7. Not verified

- Anything on the live database. The round 184 route was not live yet either, so the live share of spreads without a stored rule is not known.
- The replay takes the second side from the title. The live job uses the stored one.
- The storage estimate.
- The full suite with the clock moved ahead: the branch run skips it. The tests of the files touched here were run that way and passed.
- How New York's two hockey clubs are written in the live list of games. If the place is not "New York", their Polymarket bets are left out, now as before.

## 8. Owner's decision, with the same date

**Kalshi writes four hockey clubs with two letters** (LA, NJ, SJ, TB). The hockey records look for three (LAK, NJD, SJS, TBL). So **Kalshi's bets on those clubs' games are not read at all**: 13 of 57 hockey bets in the copies. The records' texts say every open Kalshi bet. It was so before this round, and the owner's yes does not cover it, so it is not changed.

- Recommendation: yes, fix it, in its own entry, live before 8 January 2027, 00:00 UTC. After that it would mix two ways of reading in one record.
- If not: the hockey records run without Kalshi's bets on those games.

## 9. Left out

- Sizes for Polymarket's spreads, which cards need: that would be new requests to an exchange.
- Counting a question once in the BUY parts: that would change what a registered record counts.
- College and baseball spreads.
- A closed day in the middle for the strict BUY and its twin. They go by their planned day.

## 10. For the owner, in plain words

Our hockey, football and basketball tests said they would count Polymarket's point spreads, but could not tell which team a spread belonged to. Now they can, from the bet's own rule, and all seven will count them. Nothing already judged changes, and no test gets easier to pass by luck. It does not give us more games, so we will not know sooner whether our chances are good. It will not make cards yet, because Polymarket does not tell us how many shares are for sale. It has to go live before 8 January. We also fixed two stock records for days when the exchange closes without warning.

## Changelog lines

- data: Our hockey, football and basketball tests now count Polymarket's point spreads too. The bet's own rule tells us which team it is about. If that is not clear, we leave the bet out.
- fix: If the stock exchange closes without warning, our weekly price ranges now count only the days it was really open. Before, one such day would have dropped a whole week of results.

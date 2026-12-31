# card7: our own chance for NBA games before the start, and their practice cards

31 December 2026. Register: 2026-12-31-card7-nba-before-start-history, -nba-before-start-forward, -nba-cards-forward (entered alone,
before any code). Programs: research/card7/. No ending of any bet was read. Off when deployed. Real money stays at $0.

## 1. The source

**Past games:** "NBA Elo 2025 - nba_elo.csv" by Neil Paine (github.com/Neil-Paine-1/NBA-elo), MIT licence, one download, read as data only.
It carries on FiveThirtyEight's file (CC BY 4.0), which names Basketball-Reference.com as the origin of the games. The credit stands in the
site's list of sources, beside the kept numbers (src/lib/card7/fit.ts) and in research/card7/LICENCE-NBA-elo.txt. It holds date, teams, scores,
home and neutral floor. It holds no minutes and no injuries; rest is worked out from the dates.

**This season:** The Odds API, with the key the site already has. Its terms allow keeping the data and showing what is worked out from it, not
passing it on as a feed; a credit is welcome, not required. Coming games cost nothing; finished scores cost 2 credits a read, every second day,
at most 32 a month of the site's 400. Its bookmakers' lines are not used.

**Not used:** the league's site and every open set copied from it, ESPN and every copy of it, Wikipedia (this site does not ask them, by any
route); BALLDONTLIE (terms fine, needs a free key the owner would have to sign up for); TheSportsDB (its free key is for testing only);
OpenLigaDB (share-alike). No new host refused a request.

## 2. The chance, 'nba-v1'

Two ratings a team, one for the margin and one for the points in all, that move after every game; home; who played the day before; part of the
rating kept over the summer. A bell curve as wide as the usual miss turns them into chances. No price and no bookmaker's line is in it.
Fitted on 11,570 games of 2008-09 to 2016-17: margin step 0.03, 70% kept over a summer, 1.5 points for having played yesterday, no cap that
mattered (100 points); total step 0.04, 50% kept, level step 0.006.

**Read once** on six parts kept aside: 2017-18 to 2021-22, and October to December 2022 with January to 13 April 2025. Every game of the
calendar years 2023 and 2024 was dropped as the file was read. Left: 7,209 games counted; 186 on neutral floors and 158 with a team under ten
games were left out.

| Kind | our loss | plain share | t | plain opponent | t | worst tenth | mean gap | |
|---|---|---|---|---|---|---|---|---|
| winner | 0.6260 | 0.6842 | 16.1 | Elo 0.6404 | 6.3 | 2.6 points | 1.6 | **passes** |
| spread | 0.5786 | 0.6268 | 17.0 | Elo 0.5878 | 7.3 | 3.6 points | 1.0 | **passes** |
| total | 0.5513 | 0.5869 | 13.9 | last ten games 0.5611 | 6.4 | 1.7 points | 0.5 | **passes** |

A gain above zero in each of the six parts against both opponents, for all three kinds. The expected answer gave all three passing 50%.
Two programs written apart (TypeScript, Python) agree on the fit, on all 79,299 kept-aside rows and on every pass.

**When it says 60 (winner):** said 64.8, came 67.4 (1,557 games); said 55.2, came 55.9; said 74.4, came 76.8; said 83.9, came 84.2.
**The newest part alone is rougher** (1,129 games): the winner's worst tenth is 6.8 points off (said 64.9, came 71.6) and its mean gap is 4.2; spread 4.6
and 2.1; total 5.0 and 2.0. The rule judges all six parts together, so this is no fail, but it is the reason to wait for the live record.

A first run on the fit seasons, before the kept-aside ones were read, showed the programs apart in the plain opponent for totals: one game was
played again on 7 March 2008, so two teams stand twice on that day. Mended in the first program; no number of ours moved.

## 3. What not knowing the injuries costs

**It cannot be measured from this file.** It names no player. The registered stand-in, the last two weeks of a season, when teams rest players,
shows no loss of quality: winner 0.599 against 0.625 in the rest of the season. That is no proof that injuries do not matter: weak teams that
have given up are easier to tell at that time. The price does know who is out. Where we and the price are far apart, expect the price to be
right more often. The cards say so, and the expected answer of their own test is DID NOT PASS.

Two more costs, measured:
- **After a long hole in the results** (10 to 20 games a team): winner 0.646 on 149 games, against 0.594 on the 435 later ones. This is where the
  live record starts, since the file ends in April 2025.
- **Results up to two days late** (fit seasons, no test): winner 0.59551 against 0.59527, total 0.62826 against 0.62620. Small.

## 4. The live step (off)

`/api/jobs?mode=nba-chance-make`, called by bets5-verdicts.yml after the cards' step, twice an hour. While the record is on it reads the coming
games (at most 4 a day, free) and the scores (every second day), works out games of the next 48 hours, finds them on Kalshi and Polymarket with
the site's own matchers (gameKeys, teamsFor), and from 3 hours before the start writes one row a bet: our chance, the plain share, the bid and ask
and their time. A row is never changed but for the final score. kpm166's matcher is on its own branch, not in this base, so it is not called.

- Table own_game_chances (migration 0402, additive, for any league). At most 200 rows a New York day, 40,000 in all; about 100 a day expected,
  under 1 MB a month (worked out, not measured); cleared 90 days after its judge's day.
- Counts: `nba-chance-status`. A row on /api/health while on, amber at worst. A line on Data status.
- **Judged once on 1 July 2027** by final scores, each kind alone: 200 games on 40 days, better than the plain share with t 2, above zero in both
  halves, mean gap at most 5 points.
- **Power:** at the kept-aside gains, 225 games (winner), 201 (spread) and 302 (total) give an 80% chance of t 2. Switched on in the first days of
  January, teams have their ten results near 20 to 25 January; 300 games are in by about the second week of March. The day stays 1 July.

## 5. The practice cards (off)

Parts of their own on the older card rule: who wins, winning by how much, points in all, and long shots (2 to 20 cents). From 24 hours to 10
minutes before the start; one card a game over all kinds and both exchanges; our chance and 8 points either way; their own made-up $100 and at
most 20 a day; no card on a bet the boards call a BUY, and none at all when that cannot be read. Judged on 1 July 2028. Hockey's and the coins'
counts, caps and judges do not see them, and the BUY record is not touched.

Two made-up examples:

> **PRACTICE ONLY** Check first: who is hurt or resting. We do not know that, and the price may.
> What: Will the Bears beat the Foxes by 4 points or more? Pick YES on Kalshi.
> Pay up to: 52¢ a share. It was 50¢ when we looked. A share pays $1 if you are right and $0 if you are wrong.
> How much: $0 of real money: not proven yet. For practice: $2.07 out of a made-up $100. You can lose all $2.07.
> Why: We think this pick is right about 13 times in 20. At this price it must be right about 11 times in 20 just to get your money back.

> **PRACTICE ONLY** Check first: who is hurt or resting. We do not know that, and the price may.
> What: Will the Foxes and the Bears score 224 points or fewer in all? Pick "Under" on Polymarket.
> Pay up to: 55¢ a share. It was 53¢ when we looked. A share pays $1 if you are right and $0 if you are wrong.
> How much: $0 of real money: not proven yet. For practice: $2.17 out of a made-up $100. You can lose all $2.17.
> Why: We think this pick is right about 13 times in 20. At this price it must be right about 11 times in 20 just to get your money back.

The new note was held to the written rule for easy words by a test. It has not had a reading test with fresh readers.

## 6. Counts to expect

- **Games:** about 7 a day in the regular season (1,230 games in about 165 days), none on some days, 1 to 4 a day in the playoffs.
- **Cards:** none for about three weeks after the switch. Then about 2 to 4 a day. This is a guess with two assumptions, not a count: our margin
  differs from the price's by about 4 points and our total by about 6. The dry run gives the real count.
- **Why the rest have none:** our number and the price must differ by about 12 points in 100 (8 for the range, 2 of room, about 2 of fee); one card a
  game; $15 of the made-up $100 a day; a price over 45 minutes old; a team with under ten results.

## 7. Limits

Trades, a new coach, travel and altitude are not known. The live list does not mark neutral floors. The fit is from 2008 to 2017; scoring and home have
changed since, which the slow levels follow (at the end of the file: home 1.8 points, 225.6 points a game).

## Changelog lines

- model: Our own chance for NBA games before they start, from past scores only. On six parts of past seasons kept aside it beat two plain chances for the winner, the spread and the total, and a stated 60 came true about 60 times in 100. It does not know who is hurt. Off for now.
- feature: Practice cards for NBA games are ready, one a game, before the start only. Each says to look up who is hurt or resting first. Untested against prices, so real money reads $0. Off for now.
- data: Our NBA chances will be written down before each game with the price at that time, and judged once on July 1, 2027. The cards are judged on July 1, 2028.

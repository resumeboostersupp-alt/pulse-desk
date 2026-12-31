# card17: our own chance for soccer matches: not worth building

31 December 2026. Stopped at item 1, as the brief says. No register entry, no migration (0418 is unused), no switch, no code of the site changed.
No match result was used to work out a chance, no ending of a bet and no later price was read, and no exchange was asked for anything.

**Short answer: no.** The free source has no result after 20 September 2026 in any of its eight leagues (one round of the Premier League, played 10 to 12
October, was added by hand on 1 December). The brief's limit is two days. And even with results in time, a true gain of 4 cents a share could
first be shown on 27 November 2030, not in March 2028 as round15 guessed.

## 1. How late the results come

openfootball on GitHub, licence CC0 1.0 (public domain). Its own page says that the text files, from which all else is made, have no automatic daily update.

| Season (Premier League file) | Matches counted | In the file within 2 days, at best | Within 7 days, at best | Middle delay, at best | Longest wait |
|---|---|---|---|---|---|
| 2024-25 | 380 | 40% | 75% | 2.9 days | 34 days |
| 2025-26 | 380 | 17% | 44% | 9.6 days | 81 days |
| 2026-27, to 28 December | 170 | 15% | 35% | 31 days | no change since 1 December |

"At best": every result is taken to stand in the first change of the file after 22:00 UTC on the match day. The truth is later: the change of 1 December added
10 results, while 120 were missing.

| League, 2026-27 | Matches dated to 28 December | With a result (daily JSON file) | Last result |
|---|---|---|---|
| Premier League | 170 | 50 (60 in the text file) | 20 Sep (12 Oct) |
| English second tier | 276 | 95 | 20 Sep |
| Bundesliga | 126 | 36 | 20 Sep |
| La Liga | 170 | 69 | 20 Sep |
| Serie A | 160 | 50 | 20 Sep |
| Ligue 1 | 126 | 45 | 20 Sep |
| Eredivisie | 152 | 63 | 20 Sep |
| Liga Portugal | 144 | 62 | 20 Sep |

Matches put off to a later date may still stand under their old day, so "dated to 28 December" is a little too high. For the Champions League the source had no change since July; for MLS it has no 2026 file.

## 2. What the exchanges hold, and matches a week

From answers already stored on this Mac; nothing new was asked for.

- **Kalshi**: all eight leagues, with who wins (win, draw, lose), goals in all, winning margin and both teams to score; the exact score in five of them.
  Rows of daily prices since 30 November (a bet counts once a day): who wins 742 (Premier League), 493 (La Liga), 295 (English second tier), 255 (Serie A),
  142 (Portugal), 119 (Bundesliga), 69 (Ligue 1), 66 (Eredivisie). Many other leagues are listed too, for which the source is no better.
- **Polymarket**: who wins with the draw, exact score, goals in all, both teams to score and margin, seen in the list of 13 December. That stored list is only a part, so its
  matches a week by league are not counted.
- **Matches a week**: 2,916 a season in the eight leagues; 71 a week on average over 41 weeks, 78 in the middle week. The limit of 20 a week is met.
  This is what the leagues play. That Kalshi lists every one of them is assumed: an earlier count (algo18) found 88 to 92 in 100 for two of the leagues.

## 3. First honest day, if results did come in time

Round15's sum, not changed: a pass 80 times in 100, t at least 2.5, start 1 March 2027, prices of 21 to 80 cents, nothing read before 8 January 2028. One match is one case.

| Guess | Cards a day in season | 2c | 4c | 6c | Would pass on 8 Jan 2028 at 4c |
|---|---|---|---|---|---|
| 15 in 100 matches give a card (round15's guess) | 1.5 | after 2036 | 27 Nov 2030 | 17 Nov 2028 | 16% |
| Half of that | 0.8 | after 2036 | 6 Apr 2034 | 27 Apr 2030 | 8% |
| Twice that | 3.0 | 27 Nov 2034 | 17 Feb 2029 | 27 Jan 2028 | 34% |

**Round15 is corrected here:** it guessed 36 matches a day and gave March 2028 at 4 cents. The eight leagues with an open source play about 10 a day in season. So soccer is not
"the kind with the most separate results a week" that we could prove early. It comes after weather long shots (November 2028).

## 4. What was not built, and why

- **The chance (item 2).** Past seasons are there and would do for a fit. But a chance whose ratings stopped in September cannot be used on a match in January, and
  a fit that nobody can use would only spend the seasons kept aside.
- **The forward record and cards (items 3 and 4).** They need the chance.

## 5. What could change the answer

None of these was tried. Each needs a yes from the owner, and section 3 still holds: proof late in 2030 at 4 cents.

1. **Scores from The Odds API**, which we already read. Two credits a league and read: eight leagues every third day is about 160 credits a month, out of 500 that the bookmakers' odds,
   NBA and baseball also use. Whether it has scores for all eight leagues was not checked.
2. **Kalshi's settled winners, already stored.** They say who won, not the goals, and miss about one match in ten. Open tests hold many of these bets, so today's rules forbid reading them.
3. **OpenLigaDB**, Germany only: 9 matches a week, under the limit of 20, and a share-alike licence.

Our advice: none of them now.

## 6. What was fetched, one at a time, all from GitHub

openfootball/football.json: README, LICENSE, the eight league files of 2026-27, the Premier League files of 2024-25 and 2025-26. openfootball/england: the Premier League text
files of 2025-26 and 2026-27. Besides these, the lists of files and of changes for england, deutschland, italy, espana, europe, austria, belgium, champions-league, world, leagues and south-america. No refusal.
Not read: football-data.co.uk. Programs: research/card17/ (`make-source.py` keeps match days and times of changes, no score; `proof.py` works out sections 1 to 3).

## 7. Not verified

- 15 in 100 matches giving a card is a guess.
- The delay table rests on the Premier League file. The German file changed on mostly the same days; the other leagues were seen for this season only.
- The first days come from the sum alone. The second way (made-up bets) was not run: the answer does not hang on it.

## 8. Routes

None.

## Changelog lines

- data: We looked into our own chance for soccer matches and decided not to build it. The free source of scores is months behind this season, so our numbers would be out of date.

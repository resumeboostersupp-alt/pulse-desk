# algo28: the games whose start is still not known

Register entry: `2026-12-30-algo28-starts-still-not-known`, alone in its commit, before the code, before any new count and before any result. This round holds back no BUY and makes no BUY fewer: the owner decided on 2026-12-30 that BUYs on games stay, also close to the start and after it.

Every figure here is from the stored counts of 2026-12-30 20:30 UTC (algo27's route). **The new code has not run on the site yet, so what it settles is not a figure here.** The routes below give it.

## 1. Where the unknown starts are

Of 180,585 daily prices on Kalshi games, 109,919 had no known start, every one because the ticker holds only the day.

| League | Rows | Start not known | Of these, under a name of their own | What this round adds | What stays unknown |
|---|---|---|---|---|---|
| NBA | 39,894 | 37,693 | 4,542 | From now on: every game in the bookmakers' list and on the rating site's page, not only the game asked about. Names for the player and margin series. | Past games. No start for them was ever stored. |
| Men's college basketball | 20,253 | 18,812 | 18 | The kept lists of games from about 23 December on, and the bookmakers' list from now on | Games before that |
| Other series | 36,715 | 18,484 | all | Names; English, Scottish and European second-line football from Football-Data's fixtures | Tennis below the main tour, smaller leagues |
| NFL | 45,742 | 12,309 | 7,891 | Names, and the kick-offs in the season file the site already carries | Little, if the names work as expected |
| College football | 11,480 | 6,929 | 718 | The kept week of games, and the bookmakers' list from now on | Regular-season games |
| Women's college basketball | 5,964 | 5,553 | 0 | Nothing | All: no list the site reads carries it |
| NHL | 11,033 | 4,493 | 922 | Names | Games before the kept schedule began |
| Premier League | 3,676 | 2,132 | 714 | Names, Football-Data's fixtures, the bookmakers' list | Past games |
| La Liga, Champions League, Serie A, Bundesliga, MLS, Ligue 1 | 5,827 | 3,514 | 1,255 | The same (no fixtures file for the Champions League and MLS) | Past games |

"Rows under a name of their own" is a ceiling for what the names can settle: a name helps only where another question on the same game has a start.

Not games at all, though their tickers look like it: the stock-index series `KXINXU` (377 rows, 289 not known) and `KXNASDAQ100U` (196, 99). Left as they are: they are counted as unknown and nothing reads them as a game.

## 2. Names

`leagueOfSeries` takes a known ending off a series and keeps what is left, letter for letter. The endings are the ones seen in stored ids. `KXNFLTD`, `KXNBAPRA` and `KXNHL1PTOTAL` are now the NFL, NBA and NHL game they belong to. `UCLW`, `BUNDESLIGAW`, `ITFW`, `LALIGA2`, `NCAAFDII` and `NBA2K` stay leagues of their own. Short endings such as `TD` are read only after a big American league. Starts kept before this round under a whole series are read under the league's name; the rows are not changed.

## 3. New places a start is read from

No new request to anyone.

- **Whole lists.** When the outside run reads a bookmaker's list (The Odds API), Football-Data's fixtures or DRatings' NBA page for one question, the starts of all its games are kept.
- **College lists already stored**: CollegeBasketballData (private: only the start is taken, the list is never shown) and CollegeFootballData.
- **The NFL season file** the site carries. It writes `WSH` and `LAR` where the schedule writes `WAS` and `LA`; both are now understood.
- A listed game is used only when each team is exactly one team on the exchange's own bets, the two meet once that day, and the ticker's letters split in one way. Midnight in New York, or "time not set", is no start.

Left out: Bovada's football lists (they do not name the league in a way that can be matched without guessing) and its fights (few rows).

**One repair.** Football-Data's file states the kick-off beside its odds, but the line was stored without it. On the day of the match such a line was left out as "start not known". It now carries the kick-off. This lets more fair-value lines count on a match day. It leaves a line out only where the stated kick-off does not fit the bet's own day, or once kick-off is within the hour, as for every other bookmaker.

## 4. The expected result time

It is never a start. `game_time_says` now keeps it by game, because it goes when a bet leaves the list. The route measures it against known starts by series. A series gives a **bound** ("started no later than") only with 100 games or more and under 30 minutes between its shortest and longest gap. The bound is counted apart as `afterBound` and never added to the known starts. Whether any series passes is not known yet: no expected time was kept beside a start before this round.

Kalshi's occurrence time and Polymarket's game start time are kept the same way and used for nothing. Using either needs a new entry.

## 5. A game put off

Decided in the entry. Of two starts from one source about one ticker, the later one replaces the earlier one only if it was first said before the earlier start had come. Otherwise both stand. Between sources nothing is replaced: more than three hours apart is still "not known". A game moved to another day than its ticker's is not known.

## 6. The age of each price behind a BUY

Every new BUY row now keeps when its price was read, and for a pair when each of the two was. Best bets keep it for each leg and for the dearer listing. The route counts how old they were and how far apart, from times only. No row is refused for it. Older rows have no such time and get none.

## 7. BUYs made after the start

5,140 of the 55,940 BUY rows since 14 December were made after a known start, and 996 within the hour before it. The split by league and by time since the start needs the new route (`what=late`); the stored counts have it only by kind and week.

What the site stores of a running game:

| League | Live score or state | Where | How often |
|---|---|---|---|
| NHL | Yes | kv `feed:sports-nhl`, read by `loadNhlWeek` in `sports-slate.server.ts` | At most every 30 minutes; only the newest copy is kept, so the state at the minute of an older BUY cannot be looked up |
| NFL | No, final scores only | kv `nfl-desk-core` (nflverse) | After games |
| NBA | No. A reader for it is built and is off because it has no key | BALLDONTLIE, kv `feed:s4-bdl-games`: start, state, period, clock, score | Would be every 30 minutes on game days |
| College, football, tennis, others | No | | |

## 8. What was not verified

- Nothing here has run on the live site: not the names' effect, the lists, the gaps, the ages or the split by league.
- Whether Kalshi's listings carry an occurrence time, and Polymarket's a game start time, for most games.
- How many of the exchange's names match the lists on real data. The tests use made-up games and real spellings.

## 9. Left out as low value

- Series that look like games and are not (stock index): two series, nothing reads them as games.
- Bovada's lists: see 3.
- Two-player series (`H2H`): the two players need not be in one game.
- Reading a start off the usual slot of a league: that would be a guess.
- A limit on the age of a price: it needs the counts first, and then its own entry.

## Changelog lines

- fix: The site now knows that a touchdown, player-points or period question is on the same game as the winner question, so it can say more often whether a stored price is from before or during the game.
- feature: Game start times are kept from whole lists the site already reads: bookmakers, football fixtures, college schedules and the NFL season file.
- fix: Football odds from Football-Data now carry the kick-off time, so they can still be compared with the price on the day of the match.
- data: Each new BUY keeps when its prices were read, so their age can be counted.
- data: When a game is put off, the new start replaces the old one only if it was announced before the old start.

# kpm166: a bookmakers' line for every listed game, from lists the site already reads

Register: 2026-12-31-kpm166-listed-games-matched (rule) and 2026-12-31-kpm166-game-lines-forward (live record). Both entered before
the code. Everything is off until switched on. No request is added. Our own chance never uses a line.

## What was wrong

The site reads a whole list of games to answer one question, uses one line, and throws the rest away. On 30 December (round 156) 794
open games were reached and none had a line that could be set beside a price; four lines were stored that day.

## What it does now

1. When the outside pass ends, every game on the lists it has just read is kept: teams, start, each side's chance with the
   bookmaker's margin taken out, source, and the time the line stood.
2. Twice an hour the open "who wins this game" questions on Kalshi and Polymarket are set beside those games.
3. A line within an hour of a fresh price can be shown, handed to a bet card, and, with a third switch, make the present outside kind
   of BUY. The rule for that BUY is not changed; the 60 minutes come on top.
4. Once a question, in the 24 hours before the start, line and price are written down side by side. That record is judged on
   2027-05-15, 2027-09-15 and 2027-12-31, by result after fees. Expected: it does not pass.

## Margin

Win-draw-win lines use the power method, which passed on past matches (2026-12-02-devig-method). Two-way lines stay on plain scaling:
their own test (2026-12-12-devig-two-way-history) is written down but has not been run, and it says they stay there until it passes.
The other method's figure is kept inside the range either way.

## Several bookmakers

Each book's margin comes out first; then a plain average over at least three. A book last seen over 30 minutes before the read is left
out, and the line is as old as its oldest book. Books copy each other and are not independent, so more of them never make the range
narrower: at least 3 points each way, 5 for a single book. Lists are never averaged together; the first in the site's order counts.

## Matching

Two programs must name the same game and the same side. The first reads title, outcome and rule. The second reads the ticker's league,
day and team codes, or Polymarket's own start time and the team its rule pays on. They share the printed list of big-league teams.

Tried on 324 pairs from real open questions listed at 00:36 UTC on 31 December 2026, in 176 games, with several hundred near misses on
the same list (a day off, another opponent, the women's game): 314 found, 10 not sure, none wrong
(src/lib/kpm166/match.test.ts repeats it from src/lib/kpm166/pairs.fixture.json). The bar was 300 pairs, none wrong, 70 in 100 found.

The limit of that test: the lists' team names came from fixed tables and Polymarket's full names. No bookmaker's real answer could be
read where it was run. How often the two programs agree on live lists is counted by /api/jobs?mode=kpm166-status.

## Kinds of bet

Winner only, and the draw in soccer. The Odds API is asked for the winner alone, so there is no spread or total in hand.
Football-Data's totals are days old, and Bovada's spreads and totals are not kept by the reader.

## Which leagues deserve The Odds API's requests

One request brings a whole league and costs one credit, whatever its number of games. Open games on Kalshi's board, 00:36 UTC on 31 December:

| League | Open games |
|---|---|
| Men's college basketball | 68 |
| NHL | 31 |
| NBA | 28 |
| NFL | 16 |
| College football | 13 |
| Premier League, La Liga | 8 each |
| Serie A | 7 |
| Bundesliga, Ligue 1 | 1 each |

Women's college basketball has 73, but no list the site reads carries it. The ten leagues above hold 181 of the 321 open games counted.
The board shows only the most traded questions, so the real numbers are higher. Nothing was changed: another choice of leagues also changes
what the running outside records are fed.

## Not known

- How many games have a line under an hour old once this runs, and how many gaps are gone once both sides are fresh. The status route
  counts both: gapAnyAge is without the 60 minutes, gapTogether with them.
- The Odds API's answer is kept six hours and its lines age with it, so most of the day a line will be over an hour old.
- Football-Data's file comes about twice a week, so its lines are shown with their age but never set beside a price.

## Changelog lines

- feature: Bets on who wins a game can now show what bookmakers say, in one line with its age: "Bookmakers say about 6 in 10 (read 12 minutes ago)." It is an outside chance, not ours.
- data: The site now keeps the line of every game on the bookmakers' lists it already reads, not only the one game it asked about. No request was added.
- data: Once per question, in the day before a game, the bookmakers' chance is kept beside the exchange's price when both were read within an hour of each other. The first answer is due on 15 May 2027.

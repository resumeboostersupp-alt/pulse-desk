# kpm round 184: Polymarket's point spreads, read right (1 January 2027, UTC)

No migration, no switch, no register entry. No BUY, card, amount, running test or word on a page changes. Nothing here has run live.

## 1. Result

- **It can be told whose spread it is.** The listing ("Rockets vs. Warriors: Spread -7.5") names no team, but its stored rule does: 'resolve to "Rockets" if the Rockets win the game by 8 or more points'.
- On kept copies of stored rows the new reader named the team for **274 of 276** spreads. Two were left out.
- **The readers of our tests took 0 of 276.** So no Polymarket spread has had a chance of ours.
- **Cards would not follow by themselves.** Polymarket's list gives no number of shares for sale, and the card rule asks for $25 at the price. Without a size a bet gets no card, whoever reads the spread.
- Built: the reader, a second program that checks it, and a counts-only route. **Nothing uses the reader yet.** Section 6 has the decision, and it has a date: before 8 January.

## 2. The forms, by league

Copies of 30 and 31 December, each bet counted once (`research/kpm184/count.mjs`). No exchange was asked and no result was read.

| | NBA | NHL | NFL | college |
|---|---|---|---|---|
| "Spread -7.5", no team named (games) | 143 (10 games) | 17 (6) | 35 (10) | 81 (21) |
| "Spread: Suns (-3.5)" | 0 | 0 | 0 | 0 |
| fits the older readers' pattern | 0 | 0 | 0 | 0 |
| named by the new reader | 143 | 17 | 35 | 79 |
| left out | 0 | 0 | 0 | 2 |

Soccer names the team ("Arsenal FC (-1.5)", 72 of them). No reader of ours asks for soccer margins.

**Every place in `src/lib` that reads such a spread:**

| File | Used by | Takes the short form? |
|---|---|---|
| `card7/bets.ts` | NBA chance and cards | no |
| `algo29/state.ts` | NHL and NFL chance, hockey cards (`kpm157/questions.ts`), `card8` | no |
| `card10/bets.ts` | baseball chance (off) | no |
| `card12/twins.ts` | a count only | yes, by taking the first side; that was right in all 274 |

Other files only use the word "spread" to turn a bet away from a question on who wins.

## 3. How the reader decides, and the checks

The rule's sentence alone decides. The team must be one of the two sides, the sentence must name the same team twice, and "8 or more" must be the listing's 7.5 and a half. If anything is missing or does not fit, the bet is left out with the reason. The order of the sides and the price are never used.

| Check | Result |
|---|---|
| second program, by another road | 0 differences in 274, and in 480 made-up cases |
| price of the spread is not above the price of that team winning | 274 of 274 |
| Kalshi's price of the same game and line, where Kalshi names the team; both prices 5 cents or more from 50 | nearer this way in 153 of 153 |
| the same, prices close to 50 | cannot tell: 52 pairs |
| planted: a rule that names the second side | read as the team that gets the points; a reader trusting the order is caught |

**Limit:** in all 274 the first side gives the points. The other case has been seen only in made-up rows. The copies also lack the second side's name, so it was taken from the title; the live route uses the stored one.

## 4. How many more bets

Rough, from two evenings. "A week" is spreads a game times a usual week's games.

| | Spreads a game | More a week | Chance of ours today? |
|---|---|---|---|
| NBA | about 14 | about 700 (50 games) | not yet: each team needs ten results, so late January |
| NHL | about 3 | about 140 (50 games) | yes, before the start |
| NFL | about 3 to 4 | about 55 (16 games) | yes, as a record only; football cards are closed |
| college | about 4 | not worked out | no model of ours |

Most are further lines on a game that has a chance already from Kalshi's spreads, not new games.

**Cards: 0 expected today**, for want of a size. How many would pass with a size is not known here: it needs the live ratings. The route counts it (`cardsIfSizesWereKnown`).

## 5. Totals, halves, team totals

| | In the copies (NBA, NHL, NFL, college) | Read? |
|---|---|---|
| totals of the game, "O/U 226.5" | 276 | yes, the wording fits; a whole-number line is left out because it can end level |
| who wins | 191 | yes, the wording fits |
| first half and the like | 41 | no: we have no chance for a part of a game |
| team totals | 8 | no: no chance for one team's points |

So only the spreads were lost to their wording.

## 6. Running tests, and the decision

What each entry says, and what it gets on Polymarket spreads:

| Entry (all of December 2026) | Says | Gets |
|---|---|---|
| `30-algo29-score-buys-nhl-forward`, `-nfl-forward` | every open Kalshi or Polymarket winner, spread or total | none |
| `30-algo29-before-start-nhl-forward`, `-nfl-forward` | the same, before the start | none |
| `31-card7-nba-before-start-forward` | the three spreads nearest 50 cents on each exchange | none |
| `31-card7-nba-cards-forward` | all spreads on both exchanges | none |
| `31-kpm159-practice-cards-forward` | hockey cards, from algo29's chances | none |
| `31-card8-nfl-before-start-forward` | stored bets stand beside the test and are no part of it | none |
| `31-card10-mlb-before-start-forward` (off) | the same | none |

So the first seven hold less than their text says. This round changes none of them.

**Owner's or integrator's decision:** may these tests read Polymarket spreads, as their entries say?
- **For algo29 by 8 January 2027, 00:00 UTC.** Its rows before that moment are never judged, so a change until then touches no judged row.
- **For the NBA before its first row**, late January at the earliest. It has 0 rows now (read at 01:32 UTC on 1 January).
- After those moments a change would mix two ways of reading in one record, so it would need new entries.
- If yes: register a note of it first, then hand the older readers the bet through `asNamed()`. They stay as they are. This wiring is not built.
- If no: each judge's answer should say "without Polymarket spreads".

Recommendation: yes, in time. It makes the records what they say they are.

**Why no new test was registered instead:** it would ask the same chance about the same games that Kalshi's spreads already test, could give no card without sizes, and would make the bar higher for every other test.

## 7. For the integrator

- `GET /api/jobs?mode=poly-spreads` (cron secret, database window only). No switch.
- It writes nothing, asks no exchange and reads no result.
- Expect:
  - `written`: "spread, team named" near 0 for NBA, NHL and NFL.
  - `spreadsWithoutATeam`: `named` close to `spreads`. `noRule` is the likely reason for the rest, since we keep a rule only for a bet traded in the last day.
  - `programsDiffer` 0 and `theOlderSumDiffers` 0. If not, do not use the reader.
  - `check.againstKalshisPrice`: "the other way" 0 or close to it. An old price beside a new one can cause one.
  - `cards`: no "passes"; `noSizeStored` equal to the bets looked at.
- Best read in the first minutes of a half hour between 22:00 and 24:00 UTC, when games are near.
- `firstSideGives` below `named` would be the first real case of the other side.

## 8. Not verified

- The route on the live database, and how long it takes.
- How many stored spreads have no rule. The copies may hold mostly traded bets.
- The pass count of section 4, and the weekly numbers beyond two evenings.

## 9. Left out

- Cards on these spreads: no size is stored, and reading sizes would be new requests to an exchange.
- College spreads: no chance of ours.

## Changelog lines

- data: We can now tell which team a Polymarket point spread belongs to, from the bet's own rule. In the copies we checked it worked for 274 of 276 spreads. No pick or test uses this yet.

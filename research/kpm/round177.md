# kpm round 177: what counts as a win (2026-12-31)

Everything new is behind one switch, `kpm177-whole-rules`, OFF. No request is added, no migration, no register entry (no share is claimed).

## 0. First: what is told wrongly, and what the lead got wrong

1. **No rule was found told wrongly on the live page today.** Three wrong lines were waiting behind card20's switch, which was still off at this base. They are mended in the reader itself, so card20 may be switched on with or without this round:
   - Soccer: Polymarket's "only the result at the end of 90 minutes plus stoppage time" was not seen as a rule on extra time. The card would have said the rule does not say.
   - Tennis: "Main Draw" (the name of a round) was read as a sentence on a tie.
   - A second sentence on the same point was dropped (this one is mended only while kpm177's switch is on).
2. **Half told today:** an opened bet shows the first sentence on "called off or moved". If that one is about a move, nothing says that the call-off is missing. It never mentions overtime or a player who does not play. Mended while the switch is on.
3. **The lead was wrong in one respect.** The 571 of 5,983 and 666 of 4,383 "cut" rules were not cut at 400 letters. That copy came from the board, which sends one sentence of at most 220 letters (`settleSentence`, src/lib/plain/bet-line.ts). It cannot show how often the 400 cut hits.
4. **The second text is not thrown away.** Since kpm4 both texts are read (`kalshiTerms`, src/lib/bet-terms.ts:132). What was dropped: every sentence after the first on a tie and on a call-off (the `first(...)` calls in `read`, same file), and all sentences on overtime or a player who does not play, for which there was no place. `bet_rules.rule` itself holds only Kalshi's first text (src/lib/bets.ts, `rules:`).

## 1. Counts, from stored copies only

Board copy of 2026-12-30 13:35Z (6,000 Kalshi and 4,373 Polymarket listings). It holds ONE sentence of each rule, so a zero here is no proof that the rule is silent. "Cut" is the 220 cut. Kinds are told by series and title, roughly.

| Site, kind | Listings | Sentence cut | Overtime | Tie | Moved | Called off | Does not play |
|---|---|---|---|---|---|---|---|
| Kalshi, by how much and points | 1,344 | 211 | 202 | 6 | 0 | 0 | 0 |
| Kalshi, who wins | 651 | 130 | 124 | 26 | 0 | 0 | 0 |
| Kalshi, one player (some team bets among them) | 331 | 0 | 1 | 0 | 0 | 0 | 0 |
| Kalshi, season and other sport | 869 | 62 | 57 | 12 | 0 | 0 | 0 |
| Kalshi, all else | 2,805 | 168 | 0 | 1 | 2 (not about a game) | 0 | 2 (not about a player) |
| Polymarket, by how much and points | 627 | 0 | 0 | 0 | 0 | 0 | 0 |
| Polymarket, who wins | 387 | 0 | 144 | 13 (some are "Main Draw") | 0 | 0 | 0 |
| Polymarket, season and other sport | 316 | 1 | 0 | 0 | 0 | 0 | 0 |
| Polymarket, all else | 3,043 | 664 | 0 | 0 | 0 | 0 | 0 |

(These columns were counted by simple words, before the reader was written.)

The kept 400 letters themselves, in the few copies we have (pairs on both sites, no games): Kalshi 191 rules, none cut; Polymarket 34, of which 32 cut.

The live store on 2026-12-30 (a saved answer of `rule-terms`): of 25,150 Kalshi rules read whole, 8,702 have a sentence on a move or call-off, 952 on a tie, 10,835 on paying a part. Of 7,324 Polymarket rules: 3,143, 503 and 2,994. 22,881 Kalshi and 4,208 Polymarket rows were not read whole yet. No first sentence in our copies speaks of a postponed game, so those sentences come from the second text: it is received.

**Not known from here:** the counts per kind over whole rules, and how often the 400 cut hits. `/api/jobs?mode=whole-rules` counts both, also while the switch is off.

## 2. What is kept

- `src/lib/plain/rule-points.ts` finds which of five points a sentence is about. It never says what the sentence means.
- `src/lib/kpm177/points.ts` keeps, word for word, each such sentence that kpm4 lacks (`more`), and marks the rule `all` when none was left out (at most 500 letters a sentence, 6 sentences, 1,500 letters).
- Stored only for games a card can be about (NHL, NBA, NFL, college football, men's college basketball: who wins, by how much, points), from eight days before. An opened bet of any kind is read from the answer that opening already gets; nothing is stored for it.

**How the reader was made.** 12,299 different real stored sentences, split by family of question: 6,327 to make it, 5,972 looked at once after. On the second half one fault showed: "If the game is canceled, does not start by Friday ... or is abandoned" was also taken for a player who does not start. It was mended after that look, and words for more ways a game may not happen were added, so the second half is no longer unseen. No share is claimed. **Doubt:** these are first sentences. Our copies hold almost no real sentence on a move, a call-off or a missing player, so on those the reader is tested on one real sentence and on sentences written for the test. Any line it misses would be told as "we found nothing". The status route lists 25 real kept sentences to be read by eye before the switch stays on.

**Database.** Sample: at most about 1 in 6 Kalshi listings are such games, so some 8,000 of 48,000 rows at the very most (all days ahead), fewer within eight days. At a likely 100 to 300 letters each: about 1 to 2.5 MB. Hard limit for 8,000 rows: 12 MB. A row is rewritten once when it enters the eight days and goes when its bet leaves the list. The route gives the letters added.

## 3. Readers of the rule text

`bet_rules.rule`, `bets.settles` and kpm4's fields are written exactly as before, switch on or off (test: whole.server.test.ts and points.test.ts, over the 354-rule corpus and both parsers). Only four files name the two added fields (a test holds that).

| Reader | What it takes | Kind |
|---|---|---|
| best-bets.server.ts | rule, kpm4's terms | the list and its daily record |
| pair-check.server.ts, bet-terms.server.ts | rule, terms | match of the two sites, counts |
| bets-board.server.ts | rule, terms | boards, verdicts of pairs |
| bet-detail.server.ts | terms | opened question; the outside record does not get the added fields |
| bet-models/reference.server.ts, game-start.server.ts | start, due, occ, game | records, starts |
| kpm166/lines.server.ts, card2/read.server.ts | rule, game | records of the bookmakers' lines |
| kpm158/live.server.ts, card1/coins.server.ts, card13/live.server.ts | rule | coin and weather records |
| mispriced.server.ts, rule-marks.server.ts | rule, terms | mispriced list, warning marks |
| market.functions.ts, odds.functions.ts, exam-ledger.ts, mispriced.ts, models9/gtemp-ytd.ts, models10/gtemp-rule.ts | the exchange's answer itself | not touched |
| card20/easy.server.ts | rule, terms | card lines: CHANGED here |
| kpm177/whole.server.ts | rule, terms | new |

## 4. The page, with the switch on

- **Card** (needs card20's switch too): a rule read whole and silent: "We read all of the rule shown with this bet on Kalshi. We found nothing in it on overtime or a tie. The full terms on Kalshi may say more." A rule we cut: "We have only the start of this rule. That part says nothing on ... Read the full rule on the bet's own page on Kalshi first."
- **Opened bet:** the added sentences under their points; overtime, a call-off, a move and a player who does not play are named where the rule is silent.
- **Best bets, a row of two bets on two sites:** one line, "If the event is called off", with what each site's rule holds. There is no parlay card on the site. No stored rule we have speaks of a bet on the other site. So the line says each site pays by its own rule, and that the two may add up to less than was paid.

Not covered: sets of several bets on one exchange, and the BUY rows of the boards that are two bets.
The fold "Rules as listed" ends at 1,500 letters without saying so. Left alone: the same text is read by the outside record.

Closed card lines, heading, order, amounts, BUYs: unchanged (card20's test and page.test.ts).

## 5. Reading test

Two fresh AI readers, one after the other. They are not people. Seven questions on made-up examples; both answered all seven as meant: overtime not said; a fair price, maybe less than paid; A's rule is silent while B's is cut; read the full rule first; the two sites pay differently and money can be lost; a missing player not said; a moved game stays open.
Changed after reader 1: "50-50" is said in cents, whose rule is whose, "may say more". After reader 2: "we have" for "we hold", "the event" for "one", and the last sentence on two bets. These last words were not read again.
Both still stopped at "fair price" (the exchange does not say how much) and "within two weeks" (it does not say from when). We do not guess either.

## Changelog lines

- feature: A bet card now tells you if the exchange's rule is silent on overtime, a tie, a move or a call-off, or if we have only the start of that rule. (Only once kpm177's and card20's switches are on.)
- feature: An opened bet now shows more of the exchange's own words on overtime, games called off and players who do not play, and names what is not said. (Only once the switch is on.)
- feature: On Best bets, a row of two bets on two sites now says what each site's rule holds if the event is called off. (Only once the switch is on.)

## Next bets round

1. From `whole-rules`: read the 25 example sentences and the counts by eye. List real wordings on moves, call-offs and missing players that are quoted often, and say the most common ones in easy words. Build the corpus of whole second texts the reader lacks.
2. If `cut_at_400` is common for cards, find which kinds.
3. The two-bet BUY rows of the boards and sets on one exchange: the same call-off line.
4. The "Rules as listed" fold: say when it is cut, without changing the text the outside record reads.

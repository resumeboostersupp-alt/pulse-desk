# kpm round 196: the outside view reads "at most 1%" as "at most 1%", and checks its sources' own words (1 January 2027, UTC)

Register: `2027-01-01-kpm196-outside-view-v3-forward`. Migration 0425 (one new table, empty). One switch, **off**. No new request to
anyone. Nothing here has run live, and no ending of any bet was read.

## 1. Result

- **A Yes can no longer rest on a source's lowest price.** PredictIt cannot show less than 1¢, so its 1¢ now means "1% or less". Four of the 49 stored rows of 30 December leaned Yes on that; under the new reading all four go.
- **The list visitors see today (version 2) had already lost those four by another road:** it does not count last trades. So on today's list the new reading changes little: none of its 11 fresh Yes leans rests on a lowest price.
- **What can still change today is a No in a field of many candidates.** The candidates at 1¢ make the field's sum too large and every other candidate's share too small. Now that is a range, and a No must hold at its higher end. Six of the 19 fresh rows are a No on PredictIt. By a rough sum, at most two are close enough to go.
- **A source known to ask another question is not counted; where we do not hold its rule, the row says so.** For PredictIt that is always: its feed has no rule text.
- **Version 2's list, record, judge and day are unchanged.** The new version is made beside it and has its own record.

## 2. Every source

| Source | Smallest step | Lowest and highest | Fee or spread in the figure | How old it may be | Question, date and rule stored |
|---|---|---|---|---|---|
| PredictIt | 1¢ | 1¢ and 99¢ | the middle of its two prices (at most 10¢ apart). Its own fees are not taken off | read hourly; counted only within 60 minutes of our price | question yes. End date: from now on. Rule: not in its feed |
| Manifold (play money) | none fixed | 1% and 99% | none: play money, one chance and no two prices | lists read every 6 hours; same 60 minutes | question and close yes. Rule: from now on, only for questions with several answers, at most 4 a run |
| The other exchange, Kalshi | 1¢, on some questions 0.1¢ | 1¢ and 99¢, or 0.1¢ and 99.9¢ | the middle of its two prices | its newest re-read; same 60 minutes | all three: the first 400 letters of the rule and its key sentences |
| The other exchange, Polymarket | 1¢ or 0.1¢ | 0.1¢ and 99.9¢ | the middle of its two prices | the same | the same |
| Bookmakers' odds | none | none | the bookmakers' margin is taken out | same 60 minutes | the game yes. Their rules on overtime and call-offs: no |
| Options and futures markets, weather models, economic estimates | none | 0 and 100% | no | same 60 minutes | not needed: worked out for the bet's own outcome |

The step of each single question is not stored. So a Kalshi question with 0.1¢ steps that shows exactly 1¢ is read as "1% or less", which is the careful side. Manifold's 1% and 99% come from its own published code; PredictIt's fee was not looked up.

## 3. The joining rule

1. A figure at or under a source's lowest price is the range from 0 to that price; at or over its highest, from that price to 1. Every other figure is one point.
2. A PredictIt field is still scaled to 100%, now with the other choices' ranges: low = own low / (own low + the others' highs), high = own high / (own high + the others' lows).
3. Each end is joined by itself with the weights already published. A range gets no middle and no smaller or larger weight.
4. **Yes only if the low end beats the price** by more than the cost, the widest distance between sources, and what the quote's age can move. **No only if the high end does.**
5. With no figure at an end, this is version 2 to the letter. In 6,000 made-up cases no lean appeared that version 2 did not have, none changed side, and a second program written from the entry gave the same two ends.

Openly left: a PredictIt quote of 1¢ against 2¢ still counts as 1.5%. Both sides of its quotes are kept from now on, so a later entry can ask whether it should count less.

## 4. The same question

| What we hold | What the row does |
|---|---|
| Both exchanges' rules, every point alike | counts it |
| Both, and they pay on something else | does not count it, says so, and does not offer that price as the same bet |
| Both, one point left open | counts it, and names the point |
| No rule from the source | counts it, and says "We could not check that the other source asks the very same question" |
| The source's question names only other years or months | does not count it, and says so |

## 5. Before and after

| Stored rows | Leans before | Go | Come | Change side |
|---|---|---|---|---|
| Version 1, saved 30 December: PredictIt, Yes | 28 | 4 (at 1¢) | 0 | 0 |
| PredictIt, No | 10 | not known: the field's other prices were not saved | 0 | 0 |
| Options market and bookmakers | 11 | 0 | 0 | 0 |
| Version 2, 1 January 13:33 UTC: fresh, Yes | 11 | 0 by price | 0 | 0 |
| Fresh, No, PredictIt | 6 | 0 to 2, estimated | 0 | 0 |
| Fresh, No, options market | 2 | 0 | 0 | 0 |
| No fresh figure (listed lower, not leans of the record) | 7 | 0 by price | 0 | 0 |

The two that may go: the Republican party to win in 2028 (if three of PredictIt's other choices stand at 1¢) and Marco Rubio as nominee (if seven do).
Boards' BUYs: none was shown at 13:00 UTC (kpm195), and the boards do not read this view. How many rows go for asking another question could not be counted here: it needs the store. **The dry run after deployment gives the exact list, by name and reason** (section 9).

## 6. The register entry

Starts on the later of 2027-01-03 and the switch. Judged once, on 2027-12-31, on questions closing by 2027-12-15: do version 3's leans make money at the asking price after the fee, on at least 100 questions over 30 closing days. Expected, written first: too few to tell; if enough, no.
Power: with 104 questions only a gain of 17.7¢ a share would be found 8 times in 10 under the whole register's correction. So this record mainly counts what the change does.
The entry was corrected once, in its own second commit, after part of the code but before any row, push or reading: coins and all games are left out too, because other tests hold them longer. It delays no other test's reading.

## 7. Readers

Two fresh model readers on made-up rows. Both read "at least 89 times in 100" and "1 in 100 or less" rightly, and neither found a promise. Both were misled by "Other sources say" over a single source, by not seeing that the sameness of the question was unchecked, and by "the lower for a Yes, the higher for a No". All three are changed; the changed words were not read again. Left as they were: the long "Why" sentence and "It would read agree" under "Show more", which version 2 shares.

## 8. Not done

- The panel that opens under a row still shows the older view, and says so. The boards do not use this view.
- The names whose prices are read again for the page stay version 2's, so that requests do not rise. A row only version 3 has may show an older price.
- The counts pages of kpm164, kpm170 and kpm173 go on describing version 2's list.

## 9. Steps for the integrator

1. Apply 0425. Under 1 MB a month.
2. In the database window: `/api/jobs?mode=outside-view-3-make&dry=1`. It keeps nothing. Look at `counts.leans`, `changes` and `counts.programs.different` (should be 0), and at the time it took (the step allows 40 seconds).
3. `/api/jobs?mode=outside-view-3-on`. Until 3 January it is made and not shown. `-off` puts version 2 back at once.
4. `/api/jobs?mode=outside-view-3` for the state. Rebuild the strategy map, which has one more entry.

## Changelog lines

- fix: (true only when the switch is on) In Best bets, an outside source's lowest price now means "this chance or less". PredictIt cannot show less than 1¢, so its 1¢ is no longer a reason to lean Yes.
- model: (true only when the switch is on) In a PredictIt question with many candidates, we now allow for the candidates stuck at 1¢. A No must still hold when they are worth nothing.
- feature: (true only when the switch is on) A Best bets row now says when we could not check that the outside source asks the very same question. A source we can see asks another question is not counted.
- data: We now keep PredictIt's end dates and both sides of its prices, and Manifold's own rules where we already receive them. This adds no requests.

# card12: the same bet on both exchanges. Counted; no line built

1 January 2027 (UTC). No register entry, no migration, no switch. No card, BUY, limit, amount or word on a page is changed.

## 1. Decision

The brief's bar was: if fewer than one card a day has a true twin on the other exchange, build no line. **It is fewer: 0 of the 1 card written so far.** So there is no "Cheaper on X" line.
What was built is a counts-only route, so that the question can be asked again with one read.

## 2. What counts as one bet

Same game, same side, same line, and the same answer in BOTH stored rules when the game is moved or called off (and, in football, tied). If one rule does not say, the two are **not** called the same.

## 3. The counts

Stored rows only, copies that earlier rounds had kept (`research/card12/count.mjs`). No exchange was asked and no result was read.

| | 31 Dec 00:37 UTC | 31 Dec 03:08 UTC (winners only) |
|---|---|---|
| rows looked at | 6,297 | 729 |
| same game, side and line listed on both | 229 pairs, 34 games | 19 pairs, 19 games |
| of those: winner / spread / total | 32 / 135 / 62 | 19 / 0 / 0 |
| shown to be one bet by both rules we hold | **0** | **0** |
| middle price age, Kalshi / Polymarket | 178 / 28 minutes | 89 / 36 minutes |
| both prices 45 minutes old or less (the cards' own rule) | 11 | 3 |
| of those, yes or no costs 1 cent or more less on one side, after each one's own fee | 5 (3 games) | 0 |

- The 11 are few and share games (6 games, 6 of the 11 bets on one football game). 5 of 11 is no rate to rely on. The five gaps were 1.48 to 1.51 cents.
- Without the age rule, 121 of 229 differ by a cent or more. Most of those set a three-hour-old price beside a newer one, so that is mostly age, not a saving.
- No fee rate was in the copies, so each exchange's standard rate was used.
- NBA 151 pairs, NFL 33, NHL 17, college football 14, college basketball 14.

**Other matched questions** (live count, 1 January 01:00 UTC): 213 pairs, all on elections, a song contest, a football award and a change of company head. None is of a kind that can have a card.

**Cards** (live count, same minute): 1 card in all since the cards were switched on at 03:30 UTC on 31 December (21.5 hours), a daily coin bet. Coins cannot have a twin (below).
Hockey, NBA, weather and bookmakers'-odds cards are off or have no fresh chance of ours. If they ran as guessed in round 15, about 2 cards a day would be on games listed on both, so the rules would then decide.

## 4. Why look-alikes are not one bet

| Kind | Why |
|---|---|
| Daily Bitcoin and Ether | Kalshi uses an index averaged over a minute; Polymarket uses one exchange's one-minute price, at another hour. |
| The day's high | Kalshi's rule names The Weather Company; Polymarket's names aviationweather.gov or Hong Kong's weather office. In the copy looked at, no city and day stood on both (56 and 55 day-bets). |
| Games | In the wordings our code knows: a called-off game pays a "fair market price" on Kalshi and 50-50 on Polymarket; a moved game is waited for two weeks on Kalshi and until it is played on Polymarket. |

**How sure is the last row?** Not fully. The copies hold only the first sentence of each rule, and none of the 458 speaks of a move or a call-off. So for all 229 pairs the honest reading is
"not shown to be the same", not "shown to differ". The wordings come from the site's rule reader and its tests. The new route reads the full stored rules and will settle it.

## 5. What a card already does

For one game, the card picks over both exchanges by room after the fee. In 500 made-up games listed on both, every card stood on the exchange that cost less after its fee (a test).
Two limits: a card shown earlier keeps its place, and an exchange with an old price or a thin book is left out. So a line would have added little even with true twins.

## 6. For the integrator

- Route: `GET /api/jobs?mode=card-twins` (cron secret, database window only). It writes nothing, asks no exchange and reads no result. No switch to set.
- Expect: `onBoth.pairs` in the tens to low hundreds on a day with games; `onBoth.oneBet` 0 if section 4 is right; `cards.oneBetOnBoth` 0.
- Read `sentences` by eye once. Each comes with how it was read. If `oneBet` is above 0, check those sentences before believing it.
- `cards` can only compare bets that are still open, so read `stillOpen` beside `written`.

**When to count again:** once soon after this is live, to settle the rules. Then 14 days after NBA or bookmakers'-odds cards are switched on, or when an exchange changes its call-off rule.
Build the line only if `cards.oneBetOnBoth` is 7 or more for 7 days, with most of those cards still open when read.

## 7. Found on the way, not changed

Polymarket's stored spreads are written "Rockets vs. Warriors: Spread -7.5", with the team as the outcome. The NBA and hockey card readers (`src/lib/card7/bets.ts`, `src/lib/algo29/state.ts`) accept only "Spread: Suns (-3.5)".
In the copy of 31 December there were 174 of the first form and none of the second. So, by the code, Polymarket spreads get no chance and no card. Running registered tests use those readers, so this is for the integrator to decide.

## 8. Not verified

- The new route on the live database (it is not deployed), including how long it takes.
- The full rule texts of real pairs (section 4).
- The share of cheaper sides on a normal day: two moments on one evening were looked at.

## 9. Left out, with the reason

- The "Cheaper on X" line, its pay-up-to and the two-program check of it: below the bar.
- The reading test: no word on a page changed.
- A stored daily history of this count: one read on request answers the question.
- Matching player bets, halves and quarters: no card is of such a kind.

## Changelog lines

- data: We counted how often a practice card's bet is also sold, under the same rules, on the other exchange. So far it is none, so cards do not name a "cheaper" exchange. Two listings that look alike can end differently when a game is called off.

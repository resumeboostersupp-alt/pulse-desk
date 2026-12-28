# bp13: what would it take for a bet to earn a BUY?

Register: `2026-12-28-bp13-buy-gate-map-read` (descriptive), `2026-12-28-bp13-own-chance-after-fees-history` (scored once),
`2026-12-28-bp13-weather-after-fees-forward` and `2026-12-28-bp13-props-after-fees-forward` (forward, sequential). All four
were committed alone before any figure or code. No gate, bar or date that stood before this round was changed.

## The answer

At 09:00Z on 12-28 the board held 17,247 markets and no BUY. Three things stand between a bet and a BUY:

1. **Our own chances cannot call a BUY today.** The verdict rule reads three edges: a gap between the two exchanges, two
   rungs of one ladder that contradict each other, and an outside figure that clears the fee. Our Weather and Props
   chances feed none of them. Every challenger test (about 25 are running) asks whether a new chance beats our current one,
   not whether it beats the price. A pass there does not bring a BUY.
2. **The one after-fee gate for Weather is dead.** `2026-12-08-bm-flags-weather-forward` has never held a row and cannot:
   it reads its two forecasts from the outside record, and that record's own rule (`2026-12-02-outside-forward`,
   amendment 2) refuses to write both. The step's test puts the rows in by hand, so it stayed green.
3. **Most gates are too small to see a good chance.** Against the price, a chance worth 2 cents a share after fees needs
   about 4,650 independent bets to pass a 2-standard-error bar 8 times in 10. The fair-value gates count from 300.

**What the owner can now trust:** a dated, written answer to "does betting our own chance pay after fees", which no record
on the site was collecting.

## 1. The map

GOOD = a forecast whose bets are each worth 2 cents a share after the fee. USELESS = worth nothing.

| Family | Our own price-free chance | Judged against | Graded so far | Score so far (lower is better) | Frozen gate | First answer | GOOD passes | USELESS passes | What blocks it |
|---|---|---|---|---|---|---|---|---|---|
| Weather | yes, 3 models corrected for the station | price; after fees from this round | 1,099 rows, 28 days | ours 0.1214, price 0.0988 (t 4.8, price better) | new: after fees, 300+ flags, 60+ days | 2027-03-31 (last look 2027-12-31) | 96% | 2% | the price is better |
| Weather, outside figure | same models | after fees | 0 | none | 300 flags, 60 days a half | never | 0% | 0% | no row can be written |
| Weather, 18:00 forecast (`sig-01`) | corrected blend | price | 0 | none | 400 station-days a half | never as built | 0% | 0% | its 18:00 write was never built |
| Player props | yes, the player's games | price; after fees from this round | 3,803 rows, 17 days | ours 0.2194, price 0.2102 (t 2.9, price better) | new: after fees, 300+ flags, 20+ days | 2027-02-17 (last look 2028-02-16) | 32% | 2% | the price is better; one day's games move together |
| Player props, the exam | price pulled 6.8% toward our model | price | 130 exam units, 111 priced | sealed | 2,850 units (2,000 at least), t 2 | 2027-02-16, or after week 8 of 2027 | 24% | 2% | see section 2 |
| NFL winners | yes, our game model | the market | 62 NFL rows since 12-07 (the gate's own count is not read here) | sealed | 400 games, t 2 | about 2028-01-10 | 16% | 2% | about 270 games a season |
| Other games | none (bookmakers' lines) | after fees | in the new route | in the new route | 300 flags, 60 days a half | 2027-06-30 | under 1% | under 0.1% | the bars in each half |
| Bitcoin, 15 minutes | yes | Kalshi's quote | 76 of 500 pairs | sealed | 500 pairs, t 2 | about 2027-01-07 | 19% | 2% | too few pairs for a small edge |
| Crypto, daily levels | none (option prices) | after fees | in the new route | in the new route | 300 flags, 60 days a half | 2027-06-30 | under 1% | under 0.1% | the bars in each half |
| Fed | none (futures) | after fees | in the new route | in the new route | 60 flags, 12 meetings a half | not for years | 0% | 0% | 8 meetings a year |
| Inflation | none (Cleveland Fed nowcast) | after fees | in the new route | in the new route | 60 flags, 18 releases a half | not for years | 0% | 0% | about 12 releases a year |
| Gasoline, mortgage, unemployment | yes | price | 17 rows waiting | none | 40, 40 and 60 events | end of 2027 | not worked out | not worked out | about one event a week or month |
| Politics | none | nothing | 0 | none | none | none | – | – | no forecast of our own |
| Companies | none | nothing | 0 | none | none | none | – | – | no forecast of our own |
| Everything else | none | nothing | 0 | none | none | none | – | – | no forecast of our own |

The board's own BUY calls (`2026-12-14-bets5-verdict-forward`) are a gate of their own: 100 rows, read 2027-06-30. Outside
figures had 31 graded by 12-28. At about 300 by June a GOOD rule passes 6% of the time.

`GET /api/jobs?mode=bp13-map` (cron secret, database window) prints this with the day's counts, including the fair-value
records per family, which no route showed before.

## 2. Can the gates ever be passed?

**Cannot be passed in 2027, even by a good forecast (under 5%):** Weather's outside-figure gate (no rows), `sig-01` (never
built), crypto and other games after fees (two standard errors in each half of 300 flags: 0.5%), Fed, inflation, NFL
winners (decided January 2028) and Props after fees (its last look is February 2028; an earlier look needs a much bigger edge).

**Can be passed:** Weather after fees (96%), the props exam (24%), Bitcoin's 15 minutes (19%, before the register-wide
correction, which lowers it), the board's own calls (6%).

These are ceilings where bets of one day move together and that was not measured. It was measured for two: 1.1 for Weather,
2.9 for Props (2.9 bets of one day carry the news of one). Expected counts are projections. The store holds
165,555 contracts settled yes or no (116,897 Kalshi, 48,658 Polymarket) on 1,751 Kalshi series.

**A pass of the props exam would still not make BUYs.** It judges the price pulled 6.8% of the way (in log-odds) toward our
model. At an even-money price our own model must say 84% before that pulled chance covers the fee and the spread, and 94%
before it leaves 2 cents. That is arithmetic, not a finding about the exam, and no exam outcome was read.

## 3. The nearest one: built

The missing thing was the asking price. We wrote our Weather and Props chances beside the middle of the quote and threw the
bid and ask away. Every Weather, extra-station and Props row now keeps them, and says whether our chance clears the frozen
flag rule (`flagFor`, unchanged) and at what cost. No new request, no new row, no grading step, no migration.

**History first, scored once** (54 pages of the read-only export, 107,318 rows, sums only; quote taken as the middle less and
plus 1 cent, because older rows kept only the middle):

| | graded | flagged | days | cents a share after fees | t | halves | at 2 cents |
|---|---|---|---|---|---|---|---|
| Weather | 1,115 | 442 (40%) | 27 | -4.3 | -1.8 | -4.7, -3.9 | -6.3 (t -2.4) |
| Props | 3,803 | 1,472 (39%) | 17 | +0.2 | 0.1 | 0.0, +0.3 | -0.6 (t -0.3) |

Expected, written first: Weather -3 to -8 (**right**), Props -2 to -6 (**wrong**: it broke even). Neither passes. Props bought
on the Yes side made 4.1 cents and on the No side lost 5.3; that split was looked at after the fact, on 17 days, and claims
nothing. The script saw 16 more graded Weather rows than the scoreboard read minutes apart; most likely grades that landed
between the two, not checked.

No registered challenger beats our current chance yet.

## 4. A new family: proposed, not registered

Men's college basketball winners. Counted from the store on 12-28 (whether a result exists, never which way it went): the
site holds 698 settled Kalshi games of this kind (1,334 contracts) since 12-07, against 141 NHL and 133 NBA games. At that pace about 3,200 more settle by early April. Women's games add 503 since 12-07.

Why it is the best candidate: one public file the site already reads (Bart Torvik's ratings, no key) names a win chance for
every men's Division I game with no price in it, and games are close to independent. At 3,000 games a GOOD forecast passes a
2-standard-error test against the price about 76% of the time; no other family gets there in one season.

Not built, because two things are open: the file's terms of use were not re-read this round (no outside host was contacted),
and matching its team names to the exchange's needs its own labelled check. Proposed next round: terms, then a name-match
corpus, then a store-only shadow.

## 5. Plain words

Where the board holds no BUY it now says, from the same map: "No BUY in Weather right now: no price we hold leaves a gap
after fees that our written rule accepts, and our first test of whether such bets pay after fees is read on Mar 31, 2027,
which may well say no." For politics, culture and other it says we make no forecast of our own there. Once a date has
passed the sentence drops it.

## Skipped as low value

A page for the map (the owner's route is enough); more challenger shadows (none can bring a BUY); widening the outside pass
for crypto and games (300 flags would still pass a good rule under 1% of the time).

## Exact after-deploy checks

1. `mode=bp13-map` inside the window: `ok` true, 8 families, no `error` under `fairValue`, `outsideMarks14d`,
   `settledBySubject` or `ownAfterFees`; `outsideMarks14d` names neither `open-meteo-corrected` nor `open-meteo-ensemble`;
   the `weather` line of `fairValue` shows 0 refs. If it shows any, section "The answer", point 2, is wrong: say so.
2. After the next Weather and Props writes, `ownAfterFees` for that day: `quoted` equals `rows` for rows written after the
   deploy (rows are written once a UTC day, so a full day needs the next one); `flagged` is 25% to 50% of `quoted`.
3. The bets board shows the sentence only when its "Bets only" count is 0; choose Politics and Weather to see both forms.
4. `mode=bp-scoreboard`: Weather and Props counts keep growing as before; no chance changed.

## Not verified

- That Kalshi's college games close with a usable quote before tip-off; only the settled count was read.
- The Weather gate's empty record is proven from the code and a test, not read from the live table (check 1 reads it).
- The settled counts by subject and the fair-value counts per family: no deployed route gives them before this one.
- How long the settled count takes on the full table; it is one read, only in this route, and a failure prints as `error`.

## Next rounds

1. College basketball shadow, as above; every week of delay loses about 230 games of this season.
2. If the owner agrees, a new entry that names what a pass of the after-fee tests may do.
3. Props on the first look (2027-02-17): the one family where the money read is not a loss.

## Owner questions

1. If our own Weather or Props chance passes its after-fee test, may it call a BUY on the board? Nothing does that today, and
   a pass opens nothing by itself.
2. The Weather outside-figure gate will end as "too few to tell" in June with no row. Leave it, or close it early in the
   register with the reason? The new test asks the same question on far more bets.

## Changelog lines

- data: Every temperature and player-prop forecast we save now keeps the price you could really have bought at, so we can check whether acting on it would have paid after fees.
- model: On forecasts already settled, betting our temperature chance would have lost about 4 cents a share after fees, and our player-prop chance about broke even. Neither is good enough to call a BUY.
- feature: Where the bets board shows no BUY, it now says why in one sentence, and when the first test of our own bets is due.

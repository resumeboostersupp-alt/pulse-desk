# kpm round 190: temperature long shots, where our number is twice too high (1 January 2027, UTC)

## 0. Which days are unused? None (settled from the register and the code before any figure was worked out)

Our chance here is `wx-card-v1` (card13): the day's high in seven cities. A test on past days needs, for the same day, the three forecasts of the day before, the reading, the price paid the evening before, and how the bet ended.

| Days | What we hold | Who used them, and for what | Free? |
|---|---|---|---|
| July 2021 to February 2024 | prices and endings (New York and Chicago, later Austin and Miami); **no forecasts of the day before** | endings read by price: `kalshi-longshot-fills`, `archive-calibration-atlas` | no: our chance cannot be made; 2023 and 2024 are closed |
| March to December 2024 | all four | card13: **fit**, and its cards looked at beside the verdict. algo5, algo6, algo7: fit | no; closed |
| 1 January to 31 March 2025 | all four | card13: **fit**, and its cards looked at beside the verdict. algo5, algo6, algo7: fit | no |
| 1 April to 24 November 2025 | all four | card13: **the one reading** (1,177 cards, 337 of them long shots). Its entry says: "No second version is tried on these days." Also: `weather-bias-correction` and `weather-corrected-pick-hit` scored them from 19 May; algo5 to algo7 fitted to 31 August, and algo5 **chose** two of our inputs from 1 September | no |
| 25 November 2025 to 28 November 2026 | forecasts, readings and endings; **no price of the evening before** (the archive of trades ends on 25 November 2025) | `weather-bias-correction` scored to 30 September 2026; algo5 chose inputs to 13 December 2026; algo8 and kpm181 scored | no |
| 29 November to 27 December 2026 | prices and chances on the site's own rows | `bp13-own-chance-after-fees-history` (442 flags), models8, bp10; from 13 December also held by open tests | no |
| From then to 31 December 2027 | the same, and card13's own record from 1 January 2027 | **held** by open tests; by `algo20-open-test-contracts-rule` nobody reads them before 2028 | no |

- Houston in 2025 (399 contracts) was never scored by a chance of ours. It is no way out: no station, no forecast and no figures are stored for it, and its nights are the same nights as the other cities'.
- Daily lows: no past prices are held.
- kpm189 wrote "read once on days nobody has used". There are none. card14's brief ("the days kept aside are used up") was right.

**So this round has no test on past days.** What is left: find the cause, fix a mend beforehand, and work out from what day a live record could answer.

**Which days may be looked at for the cause?** Only 1 January to 31 March 2025: fitted on and looked at already, and outside the closed years. card13's later days are not opened again; only what card13 printed about them is quoted. (Our stored chances for these three months were made by card13 with days of 2024 in the fit. No row of 2024 is read here.)

## 1. Result

- **No honest test on past days, and no live test that could answer in 2027.** So none was started. The first day anybody may read one is in January 2028, and a gain of the size seen would need until May 2028 even at the easier bar.
- **Why twice too high: the picking.** Our chance is about right when nobody picks. A card takes the bets where we differ most from the price, and there we are mostly the one who is wrong.
- **The mend, fixed beforehand, leaves no bet at all.** The number it rests on came out near zero on the older half.
- Nothing on the site changes: no switch, no migration, no request, no card, no BUY. Real money stays $0.

Register: `2027-01-01-kpm190-long-shots-why-read`, descriptive, entered alone, expected answer first, before the script.

| Expected, written first | Came |
|---|---|
| the chance is honest, the picking makes it look too high (85%) | yes |
| one part in four or five of our lead is real (w 0.15 to 0.35) | **lower**: 0.13 (error 0.07) on all three months |
| no other fault explains a quarter of the gap (75%) | yes |
| the mend leaves about half of the bets | **no: none** |
| no live record follows (90%) | yes |

## 2. Why our number is too high

Days: 1 January to 31 March 2025, seven cities, 630 city days, 3,756 ranges. The script finds the same 107 long shots as card13, with the same mean in each month.

| | Number | We said | Cost | Came true |
|---|---|---|---|---|
| All sides bought at 2 to 20 cents, nobody picks | 1,321 on 90 nights | 12 | 10 | 7 |
| The long shots picked by the rule | 107 on 69 nights | **37** | 12 | **16** |
| Our number 20 to 30 cents above the price | 63 | 36 | 12 | 17 |
| Our number more than 30 cents above the price | 27 | **54** | 10 | **11** |

- **The more we differ from the price, the more we are wrong.** With more than 30 cents between us, 11 in 100 came true, which is what the price said.
- **Of each 10 cents we say above the price, about 1 was real** (w 0.13, error 0.07 by night; 0.04 on the older half, 0.21 on the newer). card13's printed sums for its later picks give 2.
- **Made-up nights show the same with no fault anywhere.** We made a chance that is exactly right on average, and a price as good or better. Picked by the same rule, ours then says 26 to 43 in 100, and 9 to 19 come true. So "twice too high" is what such a rule must give, and not a sign of a broken forecast.
- It may also be why our high chances (over 60) look too sure on the exchange's ranges: the ranges on offer already stand where the market expects the high.

**Other faults, one at a time.** The gap is 21 points.

| Looked at | What it changes in what we say for the picks |
|---|---|
| The line between two degrees, moved half a degree down or up | +2.4 or -2.3 points |
| Our width 10 or 20 in 100 narrower | -0.3 or -0.8 |
| Our width 20 in 100 wider | +0.4 |
| Station | the reading fitted the exchange's ending on 3,752 of 3,756 ranges |
| City | no city's forecast was off by more than 0.7 degrees on average (New York, too warm); our number was too high for the picks of all seven |
| Month | February missed most (2.5 degrees, January and March 1.8) |
| Warm or cold side | 60 of 103 YES picks lay warmer than our middle: no clear lean |
| Where the high ended | in the range 16 times of 103, one degree off 19, further 68 |
| The hour of the day's high | **cannot be seen**: our files hold the day's high without its hour |

**Nights, not bets.** 107 bets stand on 69 nights, and 29 of those held two or more. A share made +2.9 cents counted by bet, but **+0.9 cents counted by night** (error 3.5). Nothing that can be told from zero. card13's +4.6 cents (337 bets, 181 nights) was already judged with its error by night; its mean by night was never printed and was not worked out here, since those days are closed to us.

## 3. The mend

One number, fixed on 1 January to 14 February 2025: how much of our lead over the price is real (w). A pick stays only if that real part still pays the fee and the 2 cents. Our chance itself does not change, and no price enters it.

| | Older half (used to fix w) | Newer half, 15 February to 31 March |
|---|---|---|
| Picks today | 55 on 34 nights | 52 on 35 nights |
| Gain by bet | -2.1 cents (error 3.8) | +8.2 cents (error 5.9) |
| Gain by night | -2.2 cents (error 4.4) | +3.9 cents (error 5.4) |
| w | **0.04** (error 0.09) | 0.21 (error 0.11) |
| **Picks after the mend** | **0** | **0** |

- By the entry, w under 0.05 means that no pick stays. So there is no gain to count after the mend.
- w is badly known: its error is as large as the figure on the older half, and half of it on the newer. We did not take the newer half's number instead. That would be choosing after looking.
- **Lowering the number shown is not a mend either.** Saying 16 in place of 37 is what card13's cards already do: they say what such picks did, and that our number was about twice too high.

## 4. When could a live test answer?

One night's result spreads by 26 cents a share (from card13's printed error), and 76 of 100 nights had a long shot. Record from 11 January 2027; "found" means 8 times in 10.

| True gain a share | Nights with a bet, cards' bar (t 2.5) | Last night needed | At today's bar of the whole register (z 3.66) |
|---|---|---|---|
| 2 cents | 1,929 | December 2033 | 2039 |
| 3 cents | 857 | February 2030 | August 2032 |
| 4.6 cents | 365 | **May 2028** | May 2029 |

- All later than the end of 2027. A rule that keeps half of the nights needs twice the time. The mended rule keeps none.
- These dates ask only for the error bar. card13's rule also wants both halves above zero, so they are, if anything, early.
- Open tests hold these contracts to the end of 2027, so no day before January 2028 is allowed anyway.
- **No live record was entered.** The entry asked for one only if it finds 4.6 cents 8 times in 10 by the first allowed day. card13's own cards test nearly the same bets and are read on 8 January 2028. A second record of them would add no answer and would raise the bar for every other test.

## 5. What to do with this

1. **Strike "temperatures, the long shots" from kpm189's list of best places.** Its reason was a fault to mend and unused days to read. There is no such fault, and there are no such days.
2. The two running temperature tests and card13's record go on untouched. 31 March 2027 is still the first temperature answer. We still expect a no.
3. What could help is **something the price does not know yet**, not another way of cutting our number. The morning chance (`wx-morning-v1`) is the one such try already running: 31 March and 30 June 2027.
4. The same will hold for every own chance: a card rule that takes the largest lead will show a number that is too high. For hockey, coins and basketball, the judges should set what came true beside what we said **for the cards**, not only for all rows. Their days and bars stay as they are.

## 6. Steps for the integrator

1. Apply `kpm190.mbox` (base `bf66ee024`). No migration, no switch, no route, 0 MB a month, 0 requests. Nothing to look at on the live site but one line in the Tests list.
2. Likely small clashes: the end of `research/register.json` and the line after kpm189's in `src/lib/test-ledger.ts`. Keep both sides.
3. Make the strategy map's table again, as for any new entry. This one is "described" and fills no cell.

## 7. Not verified

- The forecasts' own faults by hour of the day's high: no hour is held.
- Whether the same w holds after March 2025. Those days are closed to a second version.
- The made-up nights use bell curves and a price at the middle, with no gap between buying and selling. They show that picking alone is enough, not how much of the gap it made on real days.
- The stored chances of these months were fitted by card13 partly on days of 2024. No row of 2024 was read here.
- card13's kept files (on this Mac, outside the repository) were used as they are.

## 8. Left out on purpose

- Any second form of the mend, or another cut by city, price or season: three months and 107 bets would always show one that looks good.
- Houston, lows, rain: no stored forecast or no past prices.

## 9. For the owner to decide

1. **Stop new building time on temperature long shots until 31 March 2027?** Our advice: yes.
2. Nothing else. No yes is needed for what runs now.

**For the owner, in plain words:** You asked which bets will win. We looked hard at the cheap temperature bets, the only kind that had made a little money on past days. Our number for them was twice too high because we always pick the bets where we disagree most with the market, and there the market is mostly right. When we correct for that, no bet is left. We have no unused past days to try again on, and a fair live test of a gain that small would run into 2028 or later. So we cannot tell you to bet on these. The next real answer on temperatures comes on 31 March 2027, and we expect it to be no.

## Changelog lines

- model: We looked into why our number for cheap temperature bets was twice too high on past days. The forecast was not broken. We had picked the bets where we differed most from the price, and there the price was mostly right. With a stricter rule no bet was left, so nothing changes.

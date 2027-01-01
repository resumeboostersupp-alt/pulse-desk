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

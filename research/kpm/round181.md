# kpm181: a temperature chance from the morning's blend is no better than the one we have

31 December 2026. **The round stopped at step 2: the answer is no.** One register entry, `2026-12-31-kpm181-weather-morning-joint-history`, alone in its commit before the script, any download and any score. Nothing was built: no code of the site, no switch, no route, no migration, no forward test. The site's formula and its version name are as they were.

## 1. What was tried

`wx-joint-morning-v1`: NOAA's blend by its 12 UTC run of the day itself, corrected by its own misses of the last three weeks, then moved by the joint model's four inputs with the figures frozen on 28 December. For the day's high at nine stations, written at 15 UTC (16 UTC for Los Angeles), and only from a file whose own stamp shows it was out by then.

Scored once on 4,022 station-days (447 days, 1 September 2025 to 28 November 2026). No figure was fitted on these days. They end before the first stored row of any open temperature test. No price was read. 64 station-days were left out: 36 without the three models, 27 because the run came too late, 1 without a reading.

| Chance | Usual miss | Log loss a station-day | Brier a range |
|---|---|---|---|
| Present rule, forecasts of the day before | 1.73 F | 2.2315 | 0.1208 |
| Joint model, forecasts of the day before (`wx-joint-v1`) | 1.64 F | 2.1733 | 0.1178 |
| NOAA's morning blend alone | 1.84 F | 2.2875 | 0.1236 |
| **New: the joint on the morning blend** | 1.78 F | 2.2440 | 0.1221 |
| Present rule at the same morning hour (**an estimate**) | | | 0.1110 |

| Condition, fixed before | Result | Holds? |
|---|---|---|
| 1. Beats the present rule, t 3, both halves, both scores | log loss worse by 0.012 (t -0.5), Brier worse by 0.0013 (t -1.1) | **no** |
| 2. Log loss gains at 7 of 9 stations | 4 of 9 | **no** |
| 3. Better than the blend alone | by 0.0014 a range (t 3.6) | yes |
| 4. Better than the present rule at the same hour, t 2 | worse by 0.011 a range (t -9.7), an estimate | **no** |
| 5. At least 2,500 station-days | 4,022 | yes |

First half: log loss +0.013, Brier -0.0004. Second half: -0.038 and -0.0022.

| Station | Log loss gain over the present rule | t |
|---|---|---|
| Los Angeles | +0.133 | 1.8 |
| Miami | +0.074 | 1.7 |
| Washington | +0.070 | 1.4 |
| Denver | +0.017 | 0.4 |
| Austin | -0.011 | -0.2 |
| New York | -0.071 | -1.3 |
| Philadelphia | -0.082 | -1.4 |
| Boston | -0.094 | -1.7 |
| Chicago Midway | -0.149 | -2.5 |

**Against the expected answer.** The no was expected (85%). Its reason was not: the new chance was expected to beat the present rule by 0.002 to 0.006 a range, and it did not beat it at all. The gap to the same hour was expected at 0.001 to 0.005 and came out at 0.011.

## 2. Is the no real?

- **Not a reading fault, as far as was checked.** After the score, one bulletin was read by eye: right column, right day. Against the day before or the day after, the blend misses by about 5 F; against its own day by 1.8 F.
- **No look-ahead**: 300 of 300 station-days built again from cut data were equal, and all 300 changed with one more day cut.
- **It does not hang on the estimate.** The new chance fails against the day-before forecasts, which were scored and not estimated. It is level with the present rule only if that rule used forecasts 29 hours old.
- **It was tilted in the new chance's favour.** The four inputs were chosen by an earlier round on these same days. That makes the no safer, and it means the joint's own gain below is no clean proof.
- A likely reason, not shown: the bulletin gives the high of the daytime, and the official high counts the whole day. A cold front at noon puts the high at midnight. Boston and Chicago, which have many fronts, lose most.

algo8 had the same hint and did not say it: in its own file, NOAA's morning run scored 0.1195 on six stations while our rule with forecasts of the day before scored 0.1222 on nearly the same days. That small lead is gone with nine stations and four more months.

## 3. What it means for the next step

- **Drop NOAA's morning bulletin as the base of our chance.** A morning chance needs our own three models read in the morning. That one is already being written (`wx-morning-v1`), with looks on 31 March and 30 June 2027. No past file that we may read holds it, so only that test can answer.
- The joint on the forecasts of the day before again beat the present rule on these days: 0.0030 a range (t 7.6), at all nine stations. Its forward test is running, first look 31 March 2027. These days were used to choose its inputs, so this adds little.
- **Worth a round of its own**: the joint's figures on our own three models **read in the morning**, as a new entry on new days only. It could be written beside the running morning rows, and the rain and wind reader must be on. Forward only; plan one look. This round does not register it, because its entry forbids a second version on the same days, and a forward one needs its own sum first.
- 31 March 2027 is still the only look on which the present after-fees test can pass, and we still expect it to lose. Nothing here changes that.

## 4. The other items of the brief

| Item | State |
|---|---|
| 3. NOAA's morning run: requests, bytes, database | Not needed: nothing is built. For the record, the study took 4,692 small reads, 42 MB, for 485 days of nine stations. |
| 4. A forward after-fees test with one look | Not registered, by the rule. |
| 5. The Weather Company against the Weather Service | **Cannot be counted today.** All settled days known to name The Weather Company are held by open tests; the first day anybody may count is 1 January 2028, and our own record answers on 8 January 2028. What is on file is older: 2,493 of 2,494 city days in five cities to 30 September 2026 fitted the Weather Service's reading, and that file does not say which source the rules named then. |
| Football after fees | Not due: it waits for the January games. Its look on 17 February can hardly pass (round180). |

## 5. The integrator's steps

1. Apply the patch. There is no route to run, no switch, no migration and nothing to look at on the live site.
2. The strategy map and its table are made files: make them again as for any new entry.
3. For the football question, after the games of 11 January and in the database window: `/api/jobs?mode=looks&dry=1&id=2026-12-28-bp13-props-after-fees-forward` (counts only). Under about 30 counted bets a game day, the look of 17 February will not reach its 500.

## 6. Hosts asked

Open-Meteo's archive of earlier runs (18 requests), ACIS (9) and NOAA's public bucket (4,692, and one more for the check by eye). The same hosts as algo5 to algo8 used; no new one. None refused.

## 7. Not verified

- The estimate for the same hour is a straight line between two ages, as in algo8. Nobody holds the three models by run.
- Why the blend misses more in Boston and Chicago.
- The day's low: it was not tried, since most of it has happened by the morning.

## 8. Skipped as low value

- Any second version (other weights, another run, no correction): the entry forbids it, and trying until one wins proves nothing.
- A page for this result: the test list carries one line.

## For the owner

We tried to make our temperature chance better by using a government forecast from the morning of the day. It did not work. On 4,022 past city days it missed the day's high by 1.8 degrees on average, and the chance we have now missed by 1.7. So nothing on the site changes, and we did not start a new test with it. The better hope is a morning chance made from the three forecasts we already use. The site has been writing that one down since late December, and its first reading is on 31 March 2027.

## Changelog lines

- model: We tested a new temperature chance made from a government forecast of the same morning. On 4,022 past city days it was no closer than the one we have, so we did not use it.

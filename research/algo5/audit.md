# algo5: the learning engine, round 5 of 175 (2026-12-28)

Focus: G1 (beat the price) by giving the engine information our chances do not use. Weakness scan first. Not advice: no
orders, no sizing. A shown chance does not change this round, and the engine still only proposes.

Registered before their code (append-only, 0 removed lines, the register goes 621 -> 626):
`2026-12-28-algo5-input-census-history`, `-missing-input-nightly-read`, `-stock-records-watch-read`, then, after the
census was scored once, `-weather-width-forward` and `-weather-which-model-forward`.

The order can be checked on branch `builder/algo5b`: registrations, scripts, coverage counts, scores, the two forward entries,
their code. The patches put the registrations first and group the rest by theme.

## In one line each: what you can now do or trust

- You can see which unused inputs help on history: 4 of 21, all Weather; none of 11 Props inputs does.
- Two Weather challengers built from them now run in shadow, with their looks fixed in advance.
- Every night the engine says which stored input is missing where we miss, or that none is.
- The seven stock BUY records are watched every night; one that stops writing is flagged within about a day and a half.

## 1. What changed since algo4 (weakness scan)

| Rank | Weakness | Evidence (read-only routes 05:30Z 12-28) | New since algo4? |
|---|---|---|---|
| 1 | The search has nothing left to try | `algo4-check`: night 12-28 made 4 tries, skipped 41 as repeats, 0 worth a look | yes, its first night |
| 2 | Props: our chance is far under the price and wrong | 465 rows on 17 days, we said 0.305, the price 0.510, 0.542 happened (Brier gap 0.070, t 4.5) | unchanged in kind |
| 3 | Weather trails the price most 36 to 48 hours out | 1,057 rows on 27 days, gap 0.022, t 4.7 | unchanged |
| 4 | Stock records were watched by nobody | the engine read bets only | found by the brief, fixed here |
| 5 | Rain: `oursRain` silent, api.weather.gov refused | drift flag; its successor speaks on 14 of 37 rows | unchanged |

**Closing prices kept (the brief's 90% question).** Before algo4 went live, 53% to 76% of a started game's Props contracts
had a close (one game 90%). The first game after it, JAX at DAL, had 67 of 67. `props-offline` has written 112 rows (56 on
12-27, 56 on 12-28). Nothing needed fixing. One game is thin evidence, and the registered window opens only on 2026-12-30:
`algo4-check` still counts 0 contracts there.

## 2. The input census

Coverage was committed first (`counts.json`), then everything was fitted on the earlier period and scored **once** on the
later one. No price, book line or implied total was read. Holm correction over all 21.

**Props** (11,706 player-week lines, 2025 weeks 6-18 and 2026 weeks 6-12; fitted on 2023-2024). Gain = log loss saved a line.

| Input | Known before the write? | Rows it touches | Gain | t | Verdict |
|---|---|---|---|---|---|
| Air yards against catches' yards | yes | 99% of receiving lines | +0.0009 | 1.6 | no |
| Own quarterback out | by schedule | 5% | +0.0000 | 0.8 | no |
| Opponent allowed by position | yes | all | +0.0003 | 0.7 | no |
| Observed wind and cold (bound only) | **no** | 15% | -0.0000 | -0.5 | cannot pass |
| Rest days | yes | 41% | -0.0003 | -0.6 | no |
| Line-mates out | by schedule | 19% | -0.0000 | -1.0 | no |
| Roofed stadium | yes | 88% | -0.0004 | -1.1 | no |
| Opposing defenders out | by schedule | 21% | -0.0001 | -1.4 | no |
| Pace | yes | all | -0.0005 | -1.6 | no |
| Coaching change | yes | 2% | -0.0001 | -1.7 | no |
| Travel and home | yes | all | -0.0008 | -2.4 | no (worse) |

**Weather** (8,368 station-day highs and lows, 9 stations, 2025-09-01 to 2026-12-13; fitted 2024-04-01 to 2025-08-31).
Every input is a day-before forecast or a reading two or more days old. Baseline log loss 2.253, mean miss 1.81 F.

| Input | Gain a station-day | t | Holm p | Both halves up | Verdict |
|---|---|---|---|---|---|
| How far the three models disagree, as a width | +0.0103 | 5.2 | 0.000005 | yes | **passes, goes forward** |
| Which model stands apart | +0.0177 | 4.4 | 0.0003 | yes | **passes, goes forward** |
| Rain | +0.0091 | 3.7 | 0.004 | yes | passes, waits |
| Wind direction, by station (siting) | +0.0145 | 3.1 | 0.040 | yes | passes, waits |
| Cloud | +0.0079 | 2.8 | 0.09 | yes | no |
| Recent wetness (for soil) | +0.0018 | 2.3 | 0.36 | yes | no |
| Pressure | +0.0021 | 1.9 | 0.75 | yes | no |
| Dew point | +0.0063 | 1.8 | 0.85 | yes | no |
| Swing against last week | +0.0021 | 1.6 | 1 | yes | no |
| Wind speed | -0.0000 | -0.0 | 1 | no | no |

Against the expected answers written first: Props "at most one of 11" was right (none; the opponent's gain fell just
under its range). Weather "two to four of 10" was right (four). Wrong: wind direction and rain were expected small,
and dew point was expected near the top.

Not held as it was known at the time, so not tested: forecast soil moisture and snow cover, single ensemble members,
game-time weather as it was forecast, depth charts before 2025, routes run.

Read these with care:
- The width gain is nearly all in the highs (+0.0177; lows +0.0030, t 1.3).
- "Which model" got worse at Miami and Chicago Midway, and its second half gained under half of its first.
- The test uses forecasts made 24 hours before each hour. Our live write is often earlier than that.
- Four inputs were each tested alone. Their gains overlap and do not add up.
- The 2025 and 2026 injury files carry no time of change, so the last report was taken as known 24 hours before kickoff.
  In 2023 and 2024, 32 of 2,402 out or doubtful listings changed later than that.

Two coding points, both settled before any score: a game the file marks neutral at the home team's own ground is read as a
home game, and one weather connection that never opened on the first run was asked once more. No host refused.

## 3. The two shadow challengers

| | `wx-width-v1` | `wx-models-v1` |
|---|---|---|
| What it changes | the spread: wider when the models disagree more than usual | the centre: moved by which model stands apart |
| Stored as | `oursWidth` | `oursModels` |
| Extra requests | none | none |
| Looks | 2027-03-31, 06-30, 09-30, final 12-31 | the same |
| Expected, written first | does not pass the whole-register step; clears its own level more likely than not | the same |

Both are in the judge fence, and a silent row says why. Neither joins the learning rule's pool: that needs a new
registered rule version, and it is too early while neither has a graded forward row.

## 4. The engine asks for data

Each night, for up to eight cells (weakest first, then Props and Weather whole), the engine tests whether an unused stored
input separates our misses, against 1,999 shuffles of whole games or days, corrected over the night's pairs. It stores
names and counts only, so nobody can tune a chance on it.

Trial on the stored rows of 01:30Z 12-28, Props only (the local export has no station readings): **nothing is asked for.**
The nearest was home or away for rushing yards, 5 of 1,999 shuffles as strong, which does not survive 42 pairs. 1,056 of
3,750 Props rows could not be read because the built-in season file stops at week 15; the live read uses the newer copy.

Opponent allowed by position is left out from 2026-12-08 on, because `agree-v1`, a registered forward record, reads it.

## 5. Stocks join the engine

Same export: six of seven records are writing, none has missed a session, none has a graded one, and the strict buy rule is
waiting by its own rule until the 2027-01-04 session. Counts only: no return is read. My expected answer said one to three
records would have a gap; none has. buys7's new record is not in the frozen list of seven (see the next list).

## 6. Milestone

**No registered challenger has beaten our current chance yet.** None is judged. The engine now prints this line itself.

## Checks after deploy

1. `mode=algo5-dry` inside the window: `ok`, `wrote:false`, `unread` empty, `missing.unread.Props` near 0, seven stock records.
2. After the next Weather write, `mode=algo5-check`: `shadow` shows today's rows. At first `why` may read "no record of the
   three models kept with the correction", until the kept correction is next read. `width` and `models` must then equal `rows`
   apart from stations without a correction.
3. After 00:30Z on 12-29: `mode=algo5-check` lists the night, and `mode=algo2-check` shows a fresh heartbeat.
4. `mode=algo1-check`: the night's tries are still few, and no new "challenger silent" flag names `oursWidth` or `oursModels`.

## Not verified

- No route or nightly step of this round has run on the live store. The tests use an in-memory database.
- The missing-input read has never seen real station readings.
- Whether a gain in log loss on nine stations carries over to Brier score on Kalshi's ranges at seven. That is the forward test.

## Skipped, as too small to be worth it

- Forward tests for rain and wind direction: my own rule allowed two.
- A display of any of this on the site.
- A combined Weather model: it would be a fresh fit on data already looked at.

## Top 10 for algo6

1. Judge nothing early; confirm both Weather challengers speak on every row that has a correction.
2. Rain and wind direction together with the two winners as one joint Weather model, on station days after 2026-12-13 only.
3. Props: find the price-free cause of the rows where we say 0.31 and 0.54 happens. The census rules out 11 candidates.
4. Air yards for receiving yards only (+0.0017, t 3.3 inside a failed test): a new entry on fresh weeks, never this data.
5. Read the first nights of missing-input answers and check the unread counts.
6. The closing-price share on the first full slate after 2026-12-30.
7. Add buys7's record, and later ones, to the stock watch through a new entry.
8. The width idea for Props: does disagreement among a player's own games deserve a wider chance?
9. Store forecast soil moisture and game-time weather now, so they can be tested later.
10. A learning-rule version with the Weather challengers as members, registered before their first look.

## Questions for the owner

None.

## Changelog lines

- model: The learning engine tested 21 inputs our Props and Weather chances do not use. Four Weather inputs helped on past station readings; none of the 11 Props inputs did.
- model: Two new Weather test versions are now recorded in the background: one is less sure when the forecast models disagree, the other weighs which model stands apart. The chances shown do not change.
- model: Each night the engine now checks which stored input might explain where our chances miss, and says so when none does.
- model: The engine now also watches the seven stock BUY records every night and flags one that stops writing.

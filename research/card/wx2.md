# wx2: our weather tests, and what the exchange pays on

31 December 2026. Four register entries, in two commits before any code. No outside host and no live page was asked for anything. No judge was run. No price or ending of a December weather bet was printed.

## 1. Where code and entry differ

- **`2026-12-08-s4-extra-forecasts`** (judged 2027-03-31) says its label is the Weather Service's daily report. The code (`src/lib/algo12/judges.server.ts:212-216`) also takes the climate office's archive (ACIS) for a day without a stored report. This was known: `2026-12-27-e2e12-climate-store-acis-feed` found the two equal on 107 of 107 days, and the judge prints how many days came from each. It is **not** marked by Kalshi's settlement, and the wx1 list left it out. It compares two forecasts and names no bet.
- **`2026-12-02-weather-forward-nbm`** does what its entry says, but the check is weaker than it sounds. It voids if over 3% of days differ from Kalshi. The share is taken over all settled days, also those with no Kalshi answer beside them. Kalshi's answer is looked up once, in the hour the report is read, and never filled in later. A day without it counts by the report alone.
- No other difference was found.

## 2. The count (`2026-12-31-wx2-weather-marks-source-count`)

Two tests are marked by the report while Kalshi's rules name The Weather Company: the one above and `2026-12-24-models2-weather-voices-station-shift-forward`. On 2027-03-31 it is counted, for each forecast in each test, on how many of its days a Kalshi settlement is stored and on how many the two name another range.

The verdict is told as "against the Weather Service's report, not shown for the bet itself" unless at least 100 days hold both, these are at least 90 of 100 days, and at most 3 of 100 of them differ. This must hold over all days and again from 14 December on.

- By its own rule the first test leaves out days that differ, so its counted days can hold none. The count adds those days back. Without that it would always read zero.
- For the second test the number that differ is the first test's, as the most it can be.

**Why it is allowed** (`2026-12-29-algo20-open-test-contracts-rule`): item 2(a) allows "a test's own judge, on that test's look and for that test's own figures". The days that differ are one of the first test's own figures (its `mustAlsoReport`). So the program opens only when every forecast of that test has its verdict. The second test's words name no such figure, so its days that differ are not split out. How many hold a settlement "is a count and not a reading".

Until then the looks route shows how many days hold a settlement, never how many differ. A dry read does not load the rows at all.

One test guard was widened by one exact phrase (`withoutCounts` in `src/lib/algo11/made-up.ts`): a count may ask whether a settlement is stored. A test shows that asking which one still fails.

## 3. The three without a judge

| Old entry | Decision |
|---|---|
| `sig-13` (the day's highest reading so far, against the price) | New entry `2026-12-31-wx2-weather-afternoon-price-forward`: rows of 14:00, days 2027-01-04 to 2027-06-27, marked by Kalshi's settlement, judged once on 2027-06-30. Expected: does not pass (93%). |
| `s4-weather-observed-in-reference` (the same reading, against our own chance without it) | New entry `2026-12-31-wx2-weather-observed-own-forward`: rows of 13:00, days 2027-03-01 to 2027-06-27, same marking and day. Expected: passes (88%). It says nothing about the price. |
| `sig-01` (a chance written at 18:00 the evening before) | No judge. No row was ever written, and the wx1 record asks nearly the same on 2028-01-08. |

`2026-12-31-wx2-three-weather-tests-will-not-be-run` closes the three old ones with their reasons. None ever had a row. Each still counts as an idea tried, at p = 1. The not-judged list is three shorter.

Both new tests use rows the site has written since 27 December (`wx-sday`). No new request, table or switch.

## 4. What marks each open weather test

"Kalshi" is the exchange's own result: `gradeCrowd` (`src/lib/ledger.server.ts:967-997`) writes it to `hit`, and `bet_results` holds it too.

| Entry | Judge day | Marked by | Where |
|---|---|---|---|
| `2026-12-02-weather-forward-nbm` | by 2027-03-31 | **the report**; days where Kalshi paid another range left out | `weather-forward.server.ts:300-345`, `weather-forward.ts:320-324` |
| `2026-12-24-models2-...-station-shift-forward` | 2027-03-31 | **the report only** | `algo12/judges.server.ts:104-116` |
| `2026-12-08-s4-extra-forecasts` | 2027-03-31 | **the report**, else ACIS | `algo12/judges.server.ts:212-232` |
| `2026-12-09-unlock-tomorrow-forecast` | 2027-03-31 | the report, by its words; its recorder was never built | `algo12/judges.server.ts:30` |
| `2026-12-08-s4-nbm-percentiles` | 2027-06-30 | the report, by its words; **no judge** | `algo11/judges.ts:105` |
| `2026-12-24-weak3-...-sharpened`, `weak4-weather-observed-today`, `models1-...-blend`, `models3-...-ensemble`, `2026-12-26-bp5-...-centre` | 2027-02-15 to 03-15 | Kalshi | `algo11/older.server.ts:62-105` |
| `2026-12-26-bp4-weather-settlement-day-forward` | 2027-03-01 | Kalshi | `algo12/judges.server.ts:47-53` |
| `2026-12-27-src7-...-more-stations` | 2027-03-01 | Kalshi (`gradeCrowd` grades its rows too, line 973) | `algo11/eight.server.ts:50-60` |
| `2026-12-27-algo3-clv-leads-weather`, `algo4-conformal-weather-coverage`, `algo2-learning-rule`, `2026-12-28-bp13-weather-after-fees` | 2027-02-20 to 12-31 | Kalshi | `algo11/eight.server.ts:91-94, 134-139, 165-168` |
| `2026-12-14-weather-correction-cli-forward` | 2027-04-07 | Kalshi | `algo12/judges.server.ts:274-277` |
| `2026-12-28-algo5` (two), `algo6-weather-joint` | 2027-12-31 | Kalshi | `algo8/looks.server.ts:26-36` |
| `2026-12-28-algo9-weather-morning` (two) | 2027-06-30, 12-31 | Kalshi | `algo9/looks.server.ts:29-45` |
| `2026-12-08-bm-flags-weather-forward` | 2027-06-30 | Kalshi | `bet-models/reference.server.ts:123-124` |
| `2026-12-31-card13` (two), `2026-12-31-wx1-weather-high-source-forward` | 2028-01-08 | Kalshi | `card13/judge.server.ts:65`, `kpm157/judge.server.ts:87-89` |
| `2026-12-25-models4-weather-obs-trail-read` | 2027-01-20 | Kalshi, with its own number | `audit34/models4.server.ts:28` |
| `weak4-rain-month`, `weak7-rain-month-normals` | 2027-06-30 | counters only, **no judge** | `algo11/judges.ts:98` |
| `2026-12-08-s4-global-temperature`, `models9-gtemp`, `models10-gtemp` | 2028 to 2029 | not a day's weather; **no judge** | `algo11/judges.ts:98, 105` |

**`bp4` may end VOID on 2027-03-01**, whatever its forecast is worth: `src/lib/algo12/judges.test.ts` shows its shuffle check throwing out a chance that is right every time. That is why the second new test starts on 1 March and has no such check.

## 5. Page words

Checked in the stored rules (three copies of late December): all 105 Kalshi questions on a day's high or low name The Weather Company. Rain and snow questions name no source. The only temperature questions of the other exchange name the Hong Kong Observatory. So no page now says that bets are settled from the Weather Service's report: `weather-live-sources.tsx` (and its copy in `site-map.ts`), `weather-today.tsx`, `outside/nws.ts`, `sources.ts` (two lines), `climate-days.ts`, `data-status/retention.ts`.

That the two sources give the same number is **assumed**, and the words say so.

`site-map.ts` is a made file. Its one line was set by hand to what its script would read from the new text.

## 6. Not done, for the next brief

- **Rule lines (item 5).** One lead, from a stored copy: we cut the kept rule text at 400 letters (`RULE_EXCERPT`, `src/lib/bets.ts:282`). 571 of 5,983 Kalshi rules and 666 of 4,383 Polymarket rules in the copy are cut there. So a "silent" rule may be our own cut. How often it is silent on overtime, ties or moved games was not counted.
- `s4-nbm-percentiles` and the rain tests still have no judge.
- The rows the two new tests use have no end date. After 2027-06-27 nobody judges them.

## 7. Not verified

- How many rows of `wx-sday` arrive a day, and how many have a close quote. If many afternoons are silent, both new tests may end "too few to tell".
- How often Kalshi's answer was there when the report was read. If seldom, the count ends in "not shown for the bet itself".
- Nobody but the writer has read the new sentences.

## Changelog lines

- fix: Our weather pages no longer say that bets are settled from the National Weather Service's report. Kalshi's rules for a day's high or low now name The Weather Company. We take the two numbers to be the same, and have not proved it.
- feature: Two new weather tests. One asks if our afternoon chance is closer than Kalshi's price. The other asks if the day's highest reading so far makes our own chance better. Both are marked by how Kalshi settled the bets, on June 30, 2027.
- data: Three old weather tests will not be run, because what they needed was never stored. They count as neither passed nor failed.

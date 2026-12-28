# algo12: the next judges, and whether the older ones score what their entries say (2026-12-28)

Not advice. No shown chance, test version, register entry or stored record changes in this round.

## 1. How each new judge reads its entry, written before its code and before any forward row was read

Where an entry's words allow more than one reading, the stricter is used: fewer rows count, or it is harder to pass. No entry is changed.

| Day | Entry | Readings the words allow | Used |
|---|---|---|---|
| 03-01 | Settlement day (`2026-12-26-bp4-weather-settlement-day-forward`) | "more than 7% of draws reach abs(t) above 2 in a half": (A) either half's own share is above 7%, (B) the average of the halves | A. Both signs count, as abs(t) says |
| the same | the placebo on a date with one station | no other station's high exists, so the date takes no part in the placebo. If no date can take part the placebo cannot void. The number of dates in it is printed |
| the same | too few rows and a void placebo at once | TOO FEW TO TELL first: under the counts nothing is judged |
| 03-06 | Gap sightings (`2026-12-06-h10-gap-sightings`) | which spells a kind holds: (A) every spell first seen on or before the day, as registered, (B) only those logged under the newest rule | A gives the word; B is printed beside it by the code audit23 wrote for that |
| the same | fewer than 30 spells | "otherwise fleeting" covers it. The word is printed with the count, so a short record can be seen |
| 03-31 | Shifted voices (`2026-12-24-models2-weather-voices-station-shift-forward`) | the unshifted chance: the stored figure in whole tenths with the 2.5 F spread, over the row's own stored ranges | one reading. A row that settled outside every stored range is left out and counted |
| 03-31 | Lean and next move (`2026-12-14-media5-lean-next-move`) | the p of the 0.01 bar: (A) the binomial over rows, (B) the sign test over days | B, as its last sentence says; A is printed |
| the same | a day whose hit share equals its expected share | gives no sign, so it is no draw. It still counts as a day with a lean row |
| the same | "closes_daily for stocks and funds", though the grader it points to reads the nightly scan | closes_daily, on one share basis, as the entry's own words name it |
| the same | the price "at the mark" | the last two-sided quote in `bet_ticks` at or before the mark and at most 24 hours old, or that UTC day's `bet_marks` price (written in the day's first run, before marks begin at 12:00 UTC), whichever is newer |
| the same | the first price "at least 24 hours after" from `bet_marks`, which stores a day and no time | the row of day D+2 is the first that is surely 24 hours later; the row of D+1 is not used. A `bet_ticks` quote is used at its own time |
| the same | "a scorer run once in GitHub Actions" | this round's brief puts every judge on the one route, which runs on the site against the same database and asks no host. The place differs; the rule does not |
| 03-31 | SEC filings (`2026-12-07-sec-fundamentals-history`) | see section 2: its judge existed and algo11 did not find it |
| 03-31 | Extra forecasts (`2026-12-08-s4-extra-forecasts`) | "no provider key found by 2027-03-31": the judge may not read keys, so it asks whether any forecast of a provider was ever stored | no stored forecast by the day gives TOO FEW TO TELL. If there are some, the look waits for 600 station-days or 2027-09-30 |
| the same | "re-centred" placebo | the other station's forecast, moved by the difference of the two stations' mean forecasts over the test's days |
| the same | the label "NWS CLI daily high", which stopped arriving on 2026-12-22 | the climate report where stored, else the ACIS reading of the same station-day (107 of 107 highs equal, register 2026-12-27-e2e12-climate-store-acis-feed). The count of each is printed |
| 03-31 | Tomorrow.io (`2026-12-09-unlock-tomorrow-forecast`) | "no recorder by 2027-03-31" | the recorder its entry describes was never built, so on the day the word is TOO FEW TO TELL. If someone builds it the judge must be extended, and a test says so |
| 04-07 | Weather correction (`2026-12-14-weather-correction-cli-forward`) | "the first made_at day's rows": (A) the first day of all rows of the station-day, (B) the first day among rows the correction reached | B: the entry's data line defines its rows first. Station-days never corrected are counted |
| the same | the day the errors are grouped by | the station-day's own climate date |
| the same | the counts (300 units, 45 days) are named for PASSES only; FAILS names t at or under -2 and no count | as written: a t at or under -2 FAILS at any count. Otherwise TOO FEW TO TELL under either count, else NO DIFFERENCE |

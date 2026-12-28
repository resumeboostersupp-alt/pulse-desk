# algo11: every registered look has a judge that runs on its day (2026-12-28)

Not advice. No shown chance, test version, register entry or stored record changes in this round.

## 1. How each entry is read, written before any forward row was read

Where an entry's words allow more than one reading, both are listed and the stricter is used. No entry is changed.
"Stricter" means: fewer rows can count, or it is harder to pass. Each count under the other reading is printed beside the look.

| Entry | Readings the words allow | Used |
|---|---|---|
| Nine more Weather stations (src7), 01-18 | (A) a contract's first row, kept only if that row carries both chances. (B) the first of its rows that carries both. bp12's words ("takes every row with a numeric oursNbm") lean to B | A, as algo8's reading rule. The count under B is printed |
| Closing price (algo3 Weather and Props, algo4 v2) | "rows" of a look: (A) every station-day or stat-day with enough contracts, (B) only those with an answer, ties left out | B. A price that did not move is known before the outcome, so those ties leave the count at once. If a tie shows only with the outcome and brings a look under its target, nothing is kept or shown and the look waits |
| The same | "due before the look's date minus 2 days": the date in the register, or the day the look is really read (later if it waited for rows) | the day it is read, as the stored code already does |
| The same | every cell agrees, so the days do not differ and no t exists | no z, so it cannot pass. The words name no other way |
| After fees (bp13 Props and Weather) | "its first row that carries a flag" has one reading | the first flagged row, also when an earlier row of the contract had no flag |
| The same | too few due days (20 or 60) at the last look | cannot pass. The shared design knows a floor for rows only, so it would say DID NOT PASS where the entry says TOO FEW TO TELL. Written here so whoever records that look corrects the word |
| Learning rule (algo2), 02-20 | which p for the register-wide step when both groups are read on one day | each group's own, with the other group's p counted as one more try |
| 80% range (algo4), 03-03 | a station-day with no stored width the night before | left out and counted, as written |
| Older versions with "first row" | as src7: A or B | A |
| Observed today (weak4) | "crowd rows with the field": every such row, or one a contract | every such row: the words name no first or last |
| models8's three | p from the normal curve (its history study) or from Student's t | Student's t: larger p. The bar is BH over its three cells, as written |
| Props role (bp2), 02-16 | "after the props gate decides": (A) on the date, (B) only once the gate has its verdict | B |
| Props book and count (bp3), 02-16 | the words are plain: after the gate has decided; if it failed, other weeks | refuses until the gate has a verdict, and if the gate failed it refuses these weeks |

## 2. The eight that had no working judge

All eight are read by one route, `GET /api/jobs?mode=looks` (cron secret, inside the database window). `&dry=1` gives counts,
gate open or closed, date and rows needed, and writes nothing. `&id=<register id>` gives one entry. The first reading is kept
in `kv` and never made again. Before the day no statement selects how a contract settled, only whether it did; a test watches
every statement for that.

| Day | Entry | What it had | Judge now (`src/lib/algo11/eight.server.ts`) |
|---|---|---|---|
| 01-18 | `2026-12-27-src7-weather-more-stations-nbm-forward` | a counter | first row a contract, blend against ours, at least 300 |
| 01-20 | `2026-12-27-algo3-clv-leads-weather-forward` | the reader of its history, never called for the forward days | agreement by station-day, at least 120 |
| 01-27 | `2026-12-27-algo3-clv-leads-props-forward` | the same | agreement by stat-day |
| 01-30 | `2026-12-27-algo4-clv-v2-props-last-price-forward` | a reader of both stores | the same with the later price store, at least 22 at the first look |
| 02-17 | `2026-12-28-bp13-props-after-fees-forward` | the map's arithmetic on old rows | result a flagged share less its cost, 500 flags, 20 due days |
| 02-20 | `2026-12-27-algo2-learning-rule-forward` | a counter | Props and Weather each on their own counts |
| 03-03 | `2026-12-27-algo4-conformal-weather-coverage-forward` | the width stored each night | station-days inside the stored 80% width |
| 03-31 | `2026-12-28-bp13-weather-after-fees-forward` | the map's arithmetic | as Props, 1,500 flags, 60 due days, both kinds of row |

Each was run on made-up rows with a known answer: one that passes, one that fails, one with too few. The figures an entry
"must also report" are kept beside its look.

Two faults found on the way and corrected before any forward row was read:

- A sum of price moves such as 0.1 + 0.2 - 0.3 is not exactly zero in a computer, so a station-day whose moves cancel was
  given a direction. It is a tie now (`src/lib/algo3/clv.ts`).
- A closing-price cell could pass its row target on the count and fall under it once ties were known. Such a cell is no longer
  kept or shown; the look waits.

## 3. The fifteen older versions due 02-15 and 02-16

Only two had code that gives their verdict: the injury tally and the Sleeper reader. Each of the fifteen now has a judge, reached by
the same route.

| Day | Entry | Scoring code before | Now |
|---|---|---|---|
| 02-15 | `2026-12-23-models8-challengers-forward` | the study's scorer, for the held-out rows only | three cells, BH over the three as its rule says |
| 02-15 | `2026-12-24-weak3-weather-sharpened-forward` | none | yes |
| 02-15 | `2026-12-24-weak3-props-stat-recalibrated-forward` | none | yes |
| 02-15 | `2026-12-24-weak4-weather-observed-today-forward` | none, counts only | yes |
| 02-15 | `2026-12-24-weak4-props-injury-news-forward` | none, counts only | yes |
| 02-15 | `2026-12-24-models1-weather-nws-blend-forward` | none, counts only | yes |
| 02-15 | `2026-12-25-models3-props-injury-late-forward` | none, counts only | yes |
| 02-15 | `2026-12-25-models5-props-injury-team-week-forward` | none, counts only | yes, with the daily rows beside it |
| 02-16 | `2026-12-26-bp2-props-role-forward` | none for the verdict | yes, waits for the props gate |
| 02-16 | `2026-12-26-bp3-props-book-forward` | none | yes, waits for the gate; nothing against the price is printed |
| 02-16 | `2026-12-26-bp3-props-book-v2-forward` | none | the same |
| 02-16 | `2026-12-26-bp3-props-count-forward` | none | yes, waits for the gate |
| 60 cases, or after 02-15 | `2026-12-08-nfl-injury-benefit-forward` | its tally, on the page | the same tally, kept once |
| with the one above | `2026-12-25-models2-injury-report-pre-kickoff-read` | named in the code, never scored | the same tally on the late-report rows |
| 40 rows, or after 02-16 | `2026-12-25-src4-sleeper-props-pre-kickoff-forward` | its reader, in `mode=src4-check` | the same reader, kept once |

Two more entries of the same shape came with the reader: `2026-12-25-models3-weather-voices-ensemble-forward` (02-28) and
`2026-12-26-bp5-weather-nbm-centre-forward` (03-15).

Two more faults found by tracing these:

- `mode=src4-check` calls itself "counts only" but printed the drop list's running figures of a test still open. It prints
  counts only until the day. Whether anyone had read them before is not known.
- The injury tally counted cases written from the late report, which models2's entry says are judged apart. They are apart now.
  The page's tally of that test can therefore show fewer cases than before.

Not written: if the props gate fails, bp3's three entries move to units due from 2027-09-01 to the end of week 8. The route
refuses the exam weeks and says so; the reader for the autumn weeks is not written.

## 4. The test that keeps it true

`src/lib/algo11/judges.test.ts` takes every open register entry with a look date. Each must be read by `mode=looks`, or be
named in `src/lib/algo11/judges.ts` with the function that gives its verdict and the file that calls it, or be on that file's
list with a reason. It checks that the function exists, that its caller calls it, and that a route or script reaches the
caller. An entry registered after 2026-12-28 cannot use the list: with no judge, CI fails.

On 2026-12-28: 33 entries are read by the route, 93 have a judge elsewhere, and 80 have no judge yet. The judges elsewhere were
found by reading the function that gives the word; their arithmetic was not checked against their entries in this round.
Of the 80, these fall due first:

| Due | Entry | What is missing |
|---|---|---|
| 03-01 | `2026-12-26-bp4-weather-settlement-day-forward` | its scorer |
| 03-06 | `2026-12-06-h10-gap-sightings` | the one reading beside its table; it has no pass or fail |
| 03-31 | `2026-12-24-models2-weather-voices-station-shift-forward` | its scorer |
| 03-31 | `2026-12-14-media5-lean-next-move`, `2026-12-07-sec-fundamentals-history`, `2026-12-08-s4-extra-forecasts`, `2026-12-09-unlock-tomorrow-forecast` | no scorer found |
| 04-07 | `2026-12-14-weather-correction-cli-forward` | its scorer |

One more, `2026-12-28-buys13-steady-buy-forward` (2027-12-31), reached the register while this round was being built: 81 in all.

The rest are due from 2027-06-30 on. Four are named in no code at all, so they may hold no rows:
`2026-12-14-sentiment4-mood-calibration`, `2026-12-21-signals1-indicator-forward`,
`2026-12-08-swing-scores-vs-implied-forward`, `2026-12-14-m9-sw2-ensemble-vol-companion`.

## 5. The calls for each look day

The night step reads a due look by itself after 00:30Z and keeps it. By hand, inside the database window (the first ten
minutes of each half hour):

1. The day before: `mode=looks&dry=1&id=<register id>`. Read `counts` and `gate.why`.
2. On the day: `mode=looks&id=<register id>`. `look` null with "short of" in `gate.why` is right, not a fault: it waits.
3. Save the answer and run `node --experimental-strip-types scripts/algo7-look.mjs <file>`. For a look of a planned series it
   prints the row to commit; for an entry judged once it prints the verdict for its line in `src/lib/test-ledger.ts`.

| Day | `id=` |
|---|---|
| 01-18 | `2026-12-27-src7-weather-more-stations-nbm-forward` |
| 01-20 | `2026-12-27-algo3-clv-leads-weather-forward` |
| 01-27 | `2026-12-27-algo3-clv-leads-props-forward` |
| 01-30 | `2026-12-27-algo4-clv-v2-props-last-price-forward` |
| 02-15 | the eight of section 3 due that day; leave out `id=` to read them all |
| 02-16 | the two injury entries; the four that wait for the props gate |
| 02-17 | `2026-12-28-bp13-props-after-fees-forward`, `2026-12-25-src4-sleeper-props-pre-kickoff-forward`, and algo6's shape entry as before |
| 02-20 | `2026-12-27-algo2-learning-rule-forward` (save the answer with both parts: each counts the other) |
| 02-28 | `2026-12-25-models3-weather-voices-ensemble-forward` |
| 03-03 | `2026-12-27-algo4-conformal-weather-coverage-forward` |
| 03-15 | `2026-12-26-bp5-weather-nbm-centre-forward` |
| 03-31 | `2026-12-28-bp13-weather-after-fees-forward`, and the shadows as before |

An entry judged once is read on its day with the rows graded by then; `counts.units` less `counts.graded` is what was still
open. If many are open on the day, that is worth a line in the verdict.

Props closing price: no agreement, no direction and no count of agreeing days is printed before 01-27.

## After-deploy checks

1. `mode=looks&dry=1`: `ok: true`, no `failed`, every `look` null, every `gate.open` false, sorted by date.
2. `mode=looks&dry=1&id=2026-12-27-src7-weather-more-stations-nbm-forward`: one entry, `gate.why` "counts only until 2027-01-18".
3. `mode=algo7-looks&dry=1`, `mode=algo8-looks&dry=1`, `mode=algo9-looks&dry=1`: the same answers as before.
4. `mode=algo10-calendar`: `readBy` is not null for any of the eight.
5. `mode=src4-check`: the cells under Sleeper hold `n`, `games` and `days` only.
6. The morning after: the night's `algo11` block holds its looks and no figure; `ms` is small. The night counts only looks
   within seven days, and the two that may open early.

## Not verified

- No judge has met a real row. The rows in the tests are made up, and the live counts were not asked for.
- How long the route takes on the full table. Each entry is one read of the crowd rows. If `mode=looks` is slow, use `&id=`.
- The judges named elsewhere in `judges.ts` were checked to exist and to be called, not to follow their entries.

## Skipped

- The bp4 settlement-day scorer (03-01): another unit and another score. It is next.
- Judges for the entries due from June on.

## Questions for the owner

- The props gate's kill clause says no other model of player history, volume or injuries is judged on its exam weeks. Four Props
  entries are due 02-15, before the gate has its verdict: `2026-12-24-weak3-props-stat-recalibrated-forward`,
  `2026-12-24-weak4-props-injury-news-forward`, `2026-12-25-models3-props-injury-late-forward` and
  `2026-12-25-models5-props-injury-team-week-forward`. Their own words name the date and not the gate, so the route follows the
  date. If they should wait, say so before 02-15; it is one word a line in `src/lib/algo11/older.server.ts`.
- The injury test's page shows its running mean before its day. That was so before this round and is unchanged.

## Changelog lines

- model: Every test of our Weather and Props chances due between now and mid February can now be scored on its own day, once, by one checked route. Before this, most of them had no code that could give the answer.
- fix: The Sleeper roster test no longer shows its running result before its judging day, and injury cases written from the late report are counted apart, as their test asks.

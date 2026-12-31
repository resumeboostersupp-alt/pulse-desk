# sent6: a year of the coins' options gauge, and a look at the sheets we throw away

Sixth sentiment round. Registered first and alone as `2026-12-31-sent6-options-gauge-year-back`. No new source, no price read, and nothing here feeds a BUY, a lean or a score.

## In short

- **The coins' options gauge need not wait five months.** The site asks Deribit for 31 days; the same request can bring 400. With this version it does so until the past is filled, about seven reads, then goes back to 31 days.
- **The other sheets of the New York Fed's workbook were not seen today.** No copy is on file. A read-only route now lists them; it has not been run.
- **European Commission surveys may be used** with credit. No figure was asked for.
- **The Census business outlook stops here:** the host of its interface turned our reader away.
- Two items of the brief (counting the futures lines, and looking at a day's kept money) need readings that do not exist yet. Their steps are below.

## The options gauge

| | Until now | With this version |
|---|---|---|
| Days asked for | 31 | 400 while days are missing, then 31 |
| Requests a read | 6 | 6, same addresses |
| Size of the answer, a coin | about 1.3 kB | about 16 kB while filling |
| Days written | the last 30 | 60 a read, newest first |
| The line can speak | after about five months | after the fourth read |

- **Known from the day we read them.** A day filled in now does not count as known earlier, so no later test may use it as if it had been.
- **The Crypto tab stays the same.** Its low and high of 30 days are worked out from the last 31 days of the longer answer. A test holds the two side by side.
- **Limits.** Files saved on 2 December show one answer holds up to 1,000 days and that no day is missing since March 2021. The source record names no limit for requests without a key; their number does not change.
- **If the source ever holds fewer days,** the long answer is asked for about once a day, not at every read.
- **Not counted:** how much of this gauge is only the price move before. It began in 2021, too few weeks to the end of 2022.

Room: about 740 more rows at once, about 0.2 MB at sent5's measured 250 bytes a row. The limit of 5,000 rows (about 1.2 MB) stays. No migration.

## The workbook's other sheets

The new route downloads the file once (about 1.3 MB, the file the site reads each day). It tells each sheet's name, its number of rows and months, its first and last month, and the words of its first six rows. Numbers are shown as "#", so no reading is seen before a register entry says what would be done with it. It does not ask while the site's own reader is paused, and stores nothing.

What comes next, once the answer is saved:

1. Keep only sheets with 25 months or more whose question bears on prices, interest rates or jobs.
2. Fewer than two: leave it, and say so.
3. Otherwise a new entry first: which column, which market's earlier moves, what is expected. Then the count to the end of 2022, by sent5's rule.

## The next sources: terms and robots only

| Source | Terms | Robots | Verdict |
|---|---|---|---|
| European Commission business and consumer surveys | CC BY 4.0: free with credit, changes must be named | the survey site and the Eurostat interface are open | may be asked, if the integrator agrees |
| Census Business Trends and Outlook | open to programs with a set line of credit; using it counts as accepting an agreement | the interface's host answered with a rejection page | stopped, not to be asked again from here |

The site already reads Eurostat for prices, jobs and growth. Eurostat may carry the same Commission surveys, which would mean no new host. That was not checked; it is the first thing to look at.

## Routes to run, in order

`mood-days` has been on since 31 December, 18:35 UTC. All reads below are read-only. The route of step 3 answers only in minutes :00 to :09 and :30 to :39.

1. Before this version is live: `mode=mood-days-check`. Expect 30 or 31 rows a coin. Save the answer.
2. About half a day after it is live: `mode=mood-days-check` again. Expect 399 to 401 rows for each `dvol` series, first day late in November 2025, `known_too_early: 0`. If a coin stays near 31, look for a pause at Deribit; do not ask by hand.
3. `mode=survey-sheets-dry&dry=1`, once. Expect `ok: true` and a list `sheets` with "Stock Prices" among them (about 162 months, first 201306). Save it for the next round. `refused`: stop, do not run it again.
4. `mode=mood-days-dry`: 23 lines. "bitcoin-swing" and "ether-swing" now have a `step`. Then `mode=mood-days-lines-on`, if step 5 is clean.
5. Item 2 of the brief, a day or more after the switch: in the answer of step 2 the bitcoin fund series should hold about 275 rows from late November 2025. `changed_later` is how often a day changed afterwards. Above about 1 in 10 of the days read twice, the page should say that new days can still change.
6. Item 1 of the brief: `mode=mood-days-positions`, saved as a file; `notHeld` should name the S&P 500. Then, once: `node --experimental-strip-types scripts/sent5-count.mjs <folder of saved files> <that file> --write`, and commit `src/lib/sent5/count-results.ts`. The folder must hold `entry-oc-yahoo-SPY.json`, `xasset-yahoo-IEF.json`, `xasset-yahoo-UUP.json` and `models4/coinbase-BTC.json` and `coinbase-ETH.json`; all five were found, and the program gave sent5's survey figures again.

Back to 31 days: `mode=mood-days-off`, which also stops the keeping.

## Not verified

- Deribit was not asked today. That it answers 400 days rests on files saved on 2 December.
- The new route was tried on a made-up workbook only.
- No live value was read and no page was opened.

## Changelog lines

- data: We can now fill a year of the coins' options gauge from a request we already make. So we can soon say whether traders expect bigger price moves in Bitcoin and Ether than usual, instead of in about five months.

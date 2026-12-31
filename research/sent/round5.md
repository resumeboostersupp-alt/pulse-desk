# sent5: a survey with its release time, and a longer past for what was kept only 30 days

Fifth sentiment round, covering round 13 of the program and what sent4 could not say. Registered first and alone as `2026-12-31-sent5-surveys-flows-and-uncounted-lines`. No new request, no price after a reading was read, and nothing here feeds a BUY, a lean or a score.

Nothing shown today was found wrong. The page was not opened, so this rests on the code.

## In short

- **Money into bitcoin funds need not wait 180 days.** The file the site already downloads holds every day since the funds began; the site threw all but 30 days away. With the switch on, 400 days are kept in about half a day, and the line can speak then.
- **The coins' options gauge must wait.** The answer holds 31 days, and the rule needs 187 days in a row: a first line about five months after the switch.
- **One survey may be shown:** the New York Fed's question to households on stock prices. 162 months are held, 24 were needed.
- **The survey mostly does not just follow the price:** earlier moves of US stocks went with about 5 in 100 of its ups and downs (range 0 to 29; 91 months to the end of 2022). That does not make it a signal.
- **The bonds, dollar and coin futures lines are not counted yet.** Route and program are ready; one more step is needed (below).
- Built, tested and **off** (switches `mood-days` and `mood-days-lines`).

## Surveys we hold

| Survey | From | Read | Out | Licence on file | Shown here |
|---|---|---|---|---|---|
| New York Fed, households: chance that US stocks are higher in a year | June 2013, monthly | once a day | in the month after | free with credit | yes |
| University of Michigan, consumer sentiment | monthly, long | twice a day | first reading in its own month | reuse needs written consent | no; nothing new is shown |

No survey of investors or fund managers is held. The New York Fed's workbook has other sheets that the site downloads and drops; what they hold was not looked at.

**Release time.** The site never wrote down when a month came out. With `mood-days` on it notes the day it first reads each month. That is within about a day of the release, not the release itself. The first month noted is not shown with a day, because it was out long before.

## The rule

As sent4: more or less than usual means higher or lower than nine in ten of the reading's own earlier ones.

| Reading | Against | At least | Too old after |
|---|---|---|---|
| Survey | the 120 months before | 24 | 75 days from the first day of its month |
| Bitcoin fund money, 5 trading days added up | a year of such sums | 120 | 6 days |
| Options gauge, mean of 7 days | a year of such means | 180 | 3 days |

## How much is only the price move

| Line | Cases | Share in 100 | Range | Earlier half, later half | Unusual, and after a move the expected way |
|---|---|---|---|---|---|
| Households and US stocks | 91 months | 5 | 0 to 29 | 21, 6 | 21 of 29 |
| 10-year bonds, dollar index, Bitcoin and Ether futures | not counted yet | | | | |

Against what was expected: the survey was guessed at 15 to 45 and came out at 5, so **the guess was wrong**. Unusual months: 29 of 91, or 32 in 100, inside the 25 to 45 expected.

Not to be counted: S&P 500 futures (our table of positions since 2006 does not hold them), fund money (began in 2024) and the options gauge (too few weeks to the end of 2022).

**Why the futures wait.** The positions are only in the site's store and the long prices of the funds only in files saved earlier on the Mac. The route hands out the positions, public US government data, to the end of 2022 and nothing later. Then the program counts.

## No forward test

The survey needs 46 separate cases and gives at most 3.9 a year: about 12 years. None was opened.

## Room

Measured on an empty copy of the table: 3,288 rows took 811 kB, about 250 bytes a row with its indexes. Three rows a day for three years is about 0.8 MB; the limit of 5,000 rows is about 1.2 MB. At the limit nothing more is written. Rows go after three years. No migration (0421 was not used).

## Two readers

Fresh AI readers, one after the other, on made-up readings. Both said it does not tell them to buy or sell, and both named the same five unusual readings and the right ages. Both stumbled on the sentence about fund money, which was rewritten after each. The last wording was not read by a third.

## Routes to run, in order

1. `mode=mood-days-check`: `on: false`, `held: []`.
2. `mode=mood-days-on`.
3. About a day later `mode=mood-days-check`: about 275 rows of fund money from late November 2025, 30 or 31 rows for each coin, 1 survey month, `known_too_early: 0`. Fund money fills 60 days at each read, one read every three hours.
4. `mode=mood-days-dry`: 23 lines. Households and fund money have a reading; the two options gauges say there is not enough past.
5. `mode=mood-days-lines-on`. The lines show only when `fear-lines` is on too.
6. `mode=mood-days-positions`: save the answer as a file. `notHeld` should name the S&P 500. Then `node --experimental-strip-types scripts/sent5-count.mjs <folder of saved files> <that file> --write` and commit `src/lib/sent5/count-results.ts`. The lines pick the shares up by themselves. A market with fewer than 150 weeks stays "not yet counted".

Off again: `mode=mood-days-off`, `mode=mood-days-lines-off`.

## Not verified

- No live value was read and the page was not opened in a browser.
- That the live fund file still holds its whole past: seen in a saved copy of early December and in the reader's own note, not today.
- How often the fund tracker changes a day afterwards. A change within ten days is kept beside the first number.
- That the store's positions since 2006 are complete. They were switched on on 30 December.

## Changelog lines

- feature: The Sentiment tab can say what US households expect of stock prices, how unusual that is, and which month they were asked in.
- data: We can now keep a longer past of the money going into bitcoin funds and of the coins' options gauge, so we can say when they are unusual. This waits to be switched on.
- data: We checked 91 months of the households' survey. Earlier moves in US stocks went with only about 5 in 100 of its ups and downs. It is still no reason to buy or sell.

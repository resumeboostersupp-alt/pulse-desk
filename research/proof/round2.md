# What happened to our picks, round 2: the road from our lists to the answer (2027-01-02)

**Short answer.** Still no answer to "did they explode". No price after a pick was read, by anybody of this round. The stored prices sit
in the site's database, and no page or route of the site gave out picks and prices together. This round built the one that does (reads
only), the step that turns stored rows into what both programs read, and the maker of the result file. They wait for the release; then
the reading takes one allowed window (section 6).

**What can be said now** is how old the picks are. After 5 sessions many are old enough. After 21 and 63 none of the daily lists is.

Entry: `2027-01-01-proof1-what-happened-to-our-picks`, unchanged. Exact sums: `research/proof/rules.md`, unchanged.

## 1. How many picks are old enough

From the counts read on 2 January (names and days only), to the session of 31 December, for picks followed from the next session's open.
A pick whose list was written later than that evening, or that had no trade, is younger than this says; the exact figure comes with the
route's `what=coverage`.

| List | Seen | Picks | 1 session | 5 | 21 | 63 |
|---|---|---|---|---|---|---|
| Stock BUY | shown | 47 | 47 | 0 | 0 | 0 |
| Stock BUY by the older rule, companies of $1 billion or more | shown | 324 | 324 | 273 | 0 | 0 |
| Stock BUY by the older rule, companies of $1 billion or more | background | 114 | 103 | 0 | 0 | 0 |
| Stock BUY by the older rule, every other listing | shown | 299 | 299 | 260 | 0 | 0 |
| Stock BUY by the older rule, every other listing | background | 108 | 88 | 0 | 0 | 0 |
| Best buys by the older rule, first ten | shown | 26 | 26 | 20 | 0 | 0 |
| Best buys by the older rule, first ten | background | 5 | 5 | 0 | 0 | 0 |
| Opportunities by the older rule | shown | 80 | 80 | 66 | 0 | 0 |
| Opportunities by the older rule | background | 27 | 23 | 0 | 0 | 0 |
| Undervalued, passes the value check | shown | 400 | 0 | 0 | 0 | 0 |
| Undervalued, the month's record (top fifth) | shown | 470 | by the month | | | |
| Explosive board, all three parts lined up | shown | 367 | 353 | 242 | 0 | 0 |
| Explosive, Today's 10 | shown | 84 | 78 | 57 | 0 | 0 |
| The other scored names of the same model | background | 887 | 828 | 553 | 0 | 0 |
| Swing, the top 20 | shown | 73 | 70 | 54 | 0 | 0 |
| Swing setups, five families | shown | 1598 | 1422 | 1047 | 0 | 0 |
| Under $10, Today's 10 | shown | 187 | 177 | 141 | 0 | 0 |
| Under $10, the setup's top fifth | shown | 500 | 480 | 391 | 0 | 0 |
| Model picks score, the month's BUY list | shown | 20 | by the month | | | |
| Top-ranked stocks, monthly | shown | 21 | by the month | | | |
| The ten fastest growers | background | 10 | 10 | 0 | 0 | 0 |

- **Stock BUY as visitors see it since 28 December has 47 picks, all of one day.** Their fifth session is 5 January, their 21st 28 January,
  their 63rd 31 March. One day's picks are close to one case, not 47.
- Lists by the month (Undervalued's month record 470, monthly Picks 20, Top-ranked stocks 21): their age hangs on the hour they were
  written, which the counts do not give. Buying windows: 383 openings, the same. Both come with the route.
- The first daily picks reach 21 sessions on 4 January (Under $10, Today's 10, of 2 December).
- A mark reached early is named on a pick's own row and waits like the others: else quick ones would count and quiet ones not.

## 2. Choices made before any price was read

Written down here first, so that nobody can say they were picked to suit an answer. None changes the entry.

1. **The first price** is the next session's open: our stored opening prices passed the site's own registered check
   (`FIELD_CHECK` in `src/lib/rise/bars.ts`, opens: passed). One store has no opens; where only it has the day, the pick starts at the
   close and says so. An open outside its own day's range, or three times away from its close and the close before, is left out, as the
   site's one reader of prices does.
2. **Two stores.** The one with opens counts. The other fills a day the first lacks, with its close alone. That one is on the share count
   of the day it was read, so a split between the two days is put back in; else it would count twice. Days are New York days.
3. **Two stores more than 2% apart** on a day: the first counts, the day is listed, and under a pick that reached a mark it is looked at by
   hand before anything is shown.
4. **One split told by three records is one split.** Same size, within 7 days: one. Its day is the one on which the traded price took the
   step. Where no price took it, the sums show the step that did not come as a price in doubt.
5. **Payouts** of two records within 7 days of each other are one.
6. **Changed tickers** come from the exchanges' listing files. A ticker that comes back under another company's name ends the pick.
7. **The end** of a stock: the session after its last close once that is settled, else the day it left the files. One that leaves the
   exchange and trades on has not ended.
8. **The newest day** counts only when nine in ten stocks have its close.
9. **Shown and background are two lists.** A pick by the older BUY rule that began after 24 December was on no page: background. One that
   began before and stayed is shown.
10. **Buying windows:** each opening is a pick of its own. Two signals on one stock on one day are two openings; the line of stocks counts it once.

## 3. Mended from round 1

The Explosive board's list had the first version's only session in it (7 December, 65 names), although the map said it had not. That version
is another rule under another entry, and the board's own entry says its session is not carried over. It is left out now: 367 picks, not
432. Found from names and days alone; no price of those 65 was read. Round 1's table stands as it was read.

## 4. What was built

- **The route**, `/api/jobs?mode=pick-input`, secret needed, allowed minutes only. `what=coverage`: counts alone, how many picks are old
  enough, at an open or a close, with no newest close; never which way one went. `what=picks`: 2,500 a page. `what=prices`: up to 150 stocks
  a page. A test shows that every statement is a read and none takes a judge's result. No migration.
- **The step to the sums**, `src/lib/proof2/input.ts`, and the result file's maker, `src/lib/proof2/result.ts`.
- **The runner**, `scripts/proof2-picks.ts`. It keeps raw prices outside the repository and refuses a folder inside it. It writes the result
  file only when both programs agree on everything and each day in doubt is settled or waved on by hand.
- **The result file**, `src/lib/proof2/results.ts`: empty until then, on the list of results files, on no page. It will hold percent moves by
  pick and counts by list: no price, no average.

## 5. Both programs again

On the 19 made-up cases by hand and 1,367 new made-up picks by chance: no difference. On made-up stores at the real size (2,700 stocks,
5,700 picks, with splits told and untold, holes, changed tickers, stocks that stop), through the whole new step: no difference.
On real prices: not run yet. **Price-in-doubt days: none known, because no price was read.**

## 6. Steps, after the release

In minutes :00 to :09 or :30 to :39. Nothing here changes a row.

1. `pick-input&what=coverage`. `failed` must be empty. Put its counts of old enough picks in section 1.
2. `SITE=<the site> CRON_SECRET_FILE=<file> node scripts/proof2-picks.ts read <folder outside the repo>`. About 20 short pages; if the
   minutes run out it stops, and goes on where it was the next time.
3. `node scripts/proof2-picks.ts run <folder>`. Any difference between the programs: stop, show nothing.
4. `to-settle.json` in the folder: settle each day in doubt in `research/proof/settled.json` from a stored split record or filing, named in
   `from`. Look at the days the two stores are apart. Run again.
5. `node scripts/proof2-picks.ts keep <folder>` (`--unsettled` keeps what cannot be settled on its own line). Then `tables.md` goes into this
   note, rises and falls side by side, under the words "without like stocks: means nothing yet".

Best read after the session of 5 January: then the 47 stock BUYs of 28 December have their five sessions.

## 7. Open tests

None was read, scored or changed. Single picks' moves are an early look at part of the 27 tests the entry names, closest for the Explosive
board, Today's 10 and its chances. Owner's question, carried on: that look is allowed by the entry because the owner asked for it.

## 8. Not verified

- The route and the step have run on made-up rows only.
- Whether payouts are held for every stock. A missing one makes a move look a little lower than it was.
- Whether the time a list was written is the first time it was written, for the lists a record writes again.

Skipped as of low value: a page, a nightly run, coins and futures (later rounds by plan).

## Changelog lines

- fix: Our count of past Explosive board picks no longer includes 65 names from an older version of that list.
- data: We can now line up every stock we suggested with the prices that followed. The answer itself is not worked out yet.

## For the owner

You asked whether the stocks we suggested have exploded. We still cannot say, and nobody has looked yet. What we know is the age of the
picks: the stock BUYs you see now began on 28 December, 47 names on one day, and none since. They have had three sessions. Older lists have
hundreds of picks with five sessions behind them, none with a month. When the counts come, they will say how many rose a lot and how many
fell as much. They will not say that we knew, because stocks we did not pick may have done the same that week. That comparison is round 3,
and only then does a number mean something.

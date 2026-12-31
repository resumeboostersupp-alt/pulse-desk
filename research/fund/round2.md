# fund2, part one: what funds bought and sold, and the tab

Rules: entry `2026-12-30-fund1-what-funds-hold`, unchanged; no new entry. **No real report has been read.** The SEC answered the probe on 2026-12-31, but the switch that stores holdings is off and waits for the owner. Everything here was tested on made-up reports. Part two starts when the first real quarter is in the store.

**In short.** The step that works out what was bought and sold is built: two programs written apart must agree on the stored reports, or nothing is shown. The tab "Hedge funds and other big investors" is built and says one line until a quarter is read. With one quarter it shows who holds what; with two, what was bought, sold, opened and closed.

## 1. The probe, against `tables.ts`

| Item | Seen | |
|---|---|---|
| Address | The two newest files stand in **another folder** than we assumed | Mended |
| Parts of a file | 206, 109,149,889 bytes in all | as assumed |
| Members | All seven tables, no folder before the name | as assumed |
| Size | 109.1 MB packed, holdings 437.8 MB unpacked | as assumed |
| Text, dates, kinds of report | Tabs, no broken line in 26,922; day only, no minute; the four forms, both kinds of correction | as assumed |
| Values | 8,888 of 8,891 lines read whole | as assumed |
| Open identifier (FIGI) | The column is there; empty in the three lines shown | tickers will rest on name and price if that holds |
| INVESTMENTDISCRETION | The column is there; only SOLE in the three lines shown | the other two words are still assumed |
| OTHERMANAGER2 | The table is there; **its columns were not looked at** | the reader refuses the file if one is missing |

**The folder.** The probe itself was not misled, because a name on the SEC's page goes before ours. But the next file (December to February) is not on the page the probe kept, so our own guess would have been asked, found nothing, and the reader would have waited for ever. Now the guess names the new folder for files from June 2026 on, and if a file is not there the reader looks at the SEC's page once and goes where that points (two requests more, only then).

The parser is as it was, so `TABLES_VERSION` stays 1 and the probe need not be run again.

## 2. The changes step

`scripts/fund-changes.mjs`, the second step of `fund-holdings.yml`. It asks only our own site, for reports already stored. No request to the SEC.

1. It asks whether lists are due: a usable quarter is stored and its lists are not made, or the quarter before it has come, or our splits have changed.
2. It fetches the stored reports of one or two quarters and works out the changes (`src/lib/funds/changes.ts`, on the rules in `moves.ts`).
3. The holders of every stock must come out as the reader counted them. If one differs, it stops.
4. `scripts/fund1-second.py packs` reads the same stored reports with its own reader and does the same work. Counts for every stock and every manager, the lists, splits and new numbers must be the same. If not, it stops and nothing is posted.
5. It posts one line a stock (buyers, sellers, new, closed, money, and its main holders), each manager's turnover, and last of all the lists. The tab reads nothing before the lists are there.

- **Biggest bets** come from the reader's own count, because stored money is rounded to a thousand dollars. The second program checks them only roughly: more than 5 in 100 apart stops the step.
- **Splits.** Ours go first, found through the ticker. Where the reports show another ratio, nothing is told of that stock. A split we learn of later makes the lists due again.
- **A stock nearly everybody sold** has fewer than three holders left and had no line. It gets one if three managers or more bought or sold it, so it can stand among the closed positions.
- **Unknown is not zero.** With one quarter every change is empty. Where the money of one change is not known, the stock is left out of the two money lists.

On four made-up markets, each with no split known, with the right one, and with a wrong one, both programs agreed, and the counts were the same out of the stored reports as out of the raw tables. Four answers of the second program changed by hand were each refused.

## 3. The tab

In the menu under "Flows & filings". Until lists are stored it says: "Nothing has been read yet. Once the first quarter of reports is in, this page shows what large managers of US stocks hold." It fills by itself; no second deploy is needed.

| Part | Shows |
|---|---|
| Top, always | Held at the quarter's end, told up to 45 days later, no shorts, no price paid, no day of purchase, may have been sold since. Nobody is called a hedge fund by us yet, because that rule has not been judged |
| Search | A manager or a stock, by name or ticker |
| One list at a time | One quarter: most widely held, biggest bets. Two: also most bought, most sold, new, closed. Stocks and exchange-traded funds apart. 10 rows, then up to 40 |
| Largest managers | 50, by value; any other by search |
| A manager | What it holds, bought, sold, new, closed; how much was swapped; corrections, doubles and secret positions said in words |
| A stock | How many hold it, now and a quarter earlier; largest holders; who bought and sold most |
| Below | How many are counted, what is left out and why, the share of money without a ticker |

"As of" and "filed" stand on every list, manager and stock, and a test holds them there. No arrow, score, gain or advice, and not the word that ratings use; a test looks for those too. No rating reads any of it. A stock's page has one line that leads here, and nothing at all while nothing is read.

The page was looked at as a drawing at a phone's width (375 px) with made-up names, not on a site.

**Patterns.** Buyers beside sellers is all this version tells. Who moves together, who leads, what is sold when something is bought: round 4, on real quarters.

## 4. What the owner's switch would store

`/api/jobs?mode=fund-holdings-on` reads two quarters (end of June and end of September 2026).

| | |
|---|---|
| Requests to the SEC | about 30 a quarter (28 pieces of 4 MB and the index), 60 in all; at most 12 a half hour and 120 a day |
| Read | about 110 MB a quarter, 220 MB in all; the files are not kept |
| Stored by the reader | 18 to 29 MB a quarter, 36 to 58 MB for two |
| Stored by this round's step | 4 to 9 MB, for the newest quarter only (about 260 to 450 bytes a stock, 15,000 to 20,000 stocks); the lists 0.1 MB |
| **Together** | **about 45 to 65 MB**; the tables stop at 150 MB |
| Later | about 30 requests a quarter. Older quarters keep their positions until `fund=trim` |

The database is already past its own alarm size (2,000 MB). These are estimates from made-up reports and the real file's size.

**This round stored nothing:** no migration, no new table, no request. The columns it fills were made by migration 0395. The lists are one row in the general store (`fund-lists`), on the Data status line of the fund reports.

## 5. Decided

- **Name and place.** The owner's words "its own tab"; the name says "and other big investors" because everybody who must report is in it.
- **In the menu now, with one line**, not hidden: it then fills by itself when the data comes.
- **Single reports of the largest managers in the week they are due** (300 to 600 requests a quarter): not now. "Largest hedge funds" needs the rule for kinds first, and the next reports are due in mid-February. Decide in part two.

## 6. Part two: what it needs, in order

1. **The owner's yes** and `mode=fund-holdings-on`. Then 2026-09-30, and after it 2026-06-30, in `fund=status` under `stored` with `usable: true`. The reader takes one quarter a run, two runs a day.
2. `fund=status`: `changes.made` names the quarter, then also the one before. If the job failed with "the two programs do not agree", stop there and mend.
3. **Brief item 2**, before anybody is told a figure: 20 reports by lot against the SEC's own page (through the site), and the counts against the entry's expected answers (1) to (3). The tab fills as soon as the lists are stored, so do this the same day. If a count is wrong, switch the reader off and take the row `fund-lists` out (a delete, so the integrator's step): the tab goes back to its one line.
4. **Brief item 3**: `fund=names&quarter=2026-09-30&lot=1`, all 200 read, then `&go=1`. Until then the tab shows names as filed, no tickers, a search by ticker finds nothing, and the line on a stock's page stays away. The lists come due again by themselves if a split is found.
5. **By eye:** the ten most bought and ten most sold. A split, a merger or a new number that slipped through shows there first.
6. Lines the probe did not show: other words in INVESTMENTDISCRETION, whether FIGI is ever filled, the columns of OTHERMANAGER2.
7. **Brief item 5**: the kinds. Turnover is stored by then. Until a kind has passed, the page keeps its sentence that nobody is called a hedge fund.
8. The real megabytes (`bytes`, `changes.topBytes`) against section 4.

## 7. Routes for the integrator, in order

1. Merge and deploy. No migration.
2. `GET /api/jobs?fund=status`: still off; `changes.due` says off, `changes.made` is null.
3. Open the tab (`?tab=funds`): one line, "Nothing has been read yet."
4. **Owner's yes needed:** `GET /api/jobs?mode=fund-holdings-on`. Then wait for `fund-holdings.yml` (15:57 and 21:57 UTC).
5. Part two, section 6.

New routes, all for the job: `GET fund=changes`, `fund=refs`, `fund=splits` (read only); `POST fund=changes`, `turned`, `lists` (refused while the switch is off).

## Changelog lines

- feature: A new page, Hedge funds and other big investors, is ready for what large managers of US stocks report they hold each quarter. It says that nothing has been read yet, and fills once the first quarter is in.
- model: What managers bought and sold between two quarter ends is worked out by two separate programs, and shown only when both agree. We call nobody a hedge fund until the rule for it has been judged.
- fix: The reader of the quarterly fund reports looks up a file's new address when the SEC has moved it.

## Not verified

- Anything on real reports: no count, no list, no match, no manager. The rules for splits, new numbers and doubles have met only made-up cases.
- Time and memory of the changes step at full size. 570,000 made-up positions took 3 seconds and 370 MB; a real pair has about ten times as many, on a machine with 16 GB.
- The new workflow step has not run on GitHub.
- The second program shares the reader's marks for doubles and far-off prices, since the raw tables are not kept. It checks the changes, not those marks.
- The tab on the live site, and at a computer's width.

# pipeline12: undo one bad repair, a blind basis check, spin-offs listed as splits, and two tables about to expire

Owner, 2026-12-22: "Can we keep going thru our data and make sure there are no errors to make sure we're achieving
maximum accuracy" and "We must ensure no staleness".

Amendment `2026-12-22-pipeline12-same-day-shares` (research/register.json) is committed alone, before the code. It
covers the Undervalued list's market value. No entry, grade, verdict or pass bar is changed, and the December-marks
grader's FORMATION VALUE keeps its registered rule (`marketValue`, every listed ratio, is unchanged).

Reads: 2026-12-22 14:30Z to 14:31Z, in the database window, through the read-only routes
(`?only=audit1&family=symbols`, `?only=pipeline7&step=pack-holes&s=`). Nothing was written to live data.

## What was wrong, and on how many stocks

| # | Fault | Stocks / rows (as read) | Fixed by |
|---|-------|-------------------------|----------|
| 1 | The 12-22 13:30Z prev-close apply set MECPF's previous close (session 12-18, close 0.005) from 0.007 to 0.154, read from the Screener's pack. The page shows -96.8% instead of -28.6%. The repair kept only the new value and its store (`prev_note = universe_bars:2026-12-17`), so nothing in the store held the value it replaced. | MECPF (1 row). The same two applies changed 31 other rows (29 on 12-21 13:03Z, EAI and SRPT on 12-22); the route reports for each named stock whether its repair still stands. | `step=prev-undo` (new). The repair now keeps every replaced value and note in kv `prev-repair-log`; the two earlier applies' values are taken from their own printed answers. |
| 1b | MECPF's 0.154 is not a one-bar spike. Its pack holds 0.006 to 0.007 until 12-11, then 0.112, 0.167, 0.167, 0.154, 0.11, 0.114 (12-14 to 12-21): a level 16 to 28 times higher for six sessions. The every-stock row, from another Yahoo read, says 0.005 on 12-18 (previous 0.007). Two Yahoo copies of the same stock disagree by about 20 times. Neither split list holds a split. Which one is right is not known from the store; a reverse split the lists do not hold would explain the pack. | MECPF; GLTR shows the same kind (row 151.70 on 12-18 against the pack's 15.17, 10x). | `step=bar-spikes` lists one-bar spikes (3x from both neighbours) and, in `rowVsPack`, every stock whose row and pack differ more than 3x on the same day. |
| 2 | step=basis asked for ONE steady ratio over the whole 30-day window. A split is a step (the factor before its day, 1 after), so a split inside the window was never steady and one before it showed 1.0. It printed 0 stocks for every pair at 14:01Z. | Every pair; MIN, SENEB, SITM, EMBJ unseen | The off days of each stock are grouped by ratio; the window is 120 days (`days=`); each pair says what it compared (stocks, sessions, first and last day) and `nothing` when it compared none; every recorded split in the window is listed as seen (by which pair) or unseen. |
| 3 | Market value and P/E multiplied a filed share count by every listed "split" after its date, spin-offs included. | Listed ratios no split has, as read: CMCSA 1.067 (2026-01-05), FNF 1.037 (2025-12-17), MOD 1.086 (2026-10-02), SPGI 1.057 (2026-07-01), UL 0.888 (2025-12-09), TR 1.03 (yearly), SCCO about 1.01 (each quarter), BKT 1.008 (2025-09-29), CBSH 1.05 (yearly). Which of them have a count dated before the change is read by `step=share-changes` (not read before deploy). | `marketValueOnDay` (value list), `valuation` (company page), the short-interest share: splits only; a change of unknown kind after the count leaves no figure, with the reason. |
| 4 | Two hand tables fail the 120-day clock-ahead run. | BLS_TABLE ends 2027-05-07 (jobs); TABLE_CHECKED 2026-12-06 | BLS dates past the table come from FRED's stored copy; the network table was re-read for ETH and now dates itself plainly instead of failing. |

### Item 1: the put-back route and MECPF

`?only=pipeline7&step=prev-undo&s=MECPF` (dry run) prints, in `lines`:

    MECPF 0.154 -> 0.007 (2026-12-18; replaced by the repair of 2026-12-22T13:30:53.757Z, read from answer 2026-12-22T13:30:53.757Z; universe_bars 2026-12-17 0.154 is 31x the row's close 0.005, 2026-12-09 0.007 is 1.4x)

With `apply=1` (window only) it writes `prev_close = 0.007, prev_note = null` where the row still holds session 2026-12-18 and 0.154, and keeps the put-back under `undone` in kv `prev-repair-log`. A second run prints no line and `skipped: [{ symbol: "MECPF", why: "already put back at ..." }]`. The prev_note the row held before the repair is not on record; null is written because the repair only fires on a row whose previous close was Yahoo's own (a filled one carries a note and is judged right). After the put-back the pipeline11 judge reads the row as "apart" (0.154 is 31 times the row's close and further from it than 0.007), so no later prev-close apply writes 0.154 back.

Two caveats for the integrator. First, rule 1 of the pipeline9 amendment counts a previous close only from the session just before: 0.007 is from 12-09, so strictly the day change would be empty. 0.007 is what Yahoo's own answer gave, and it is what the page showed before the error. Second, the pack suggests MECPF may be trading near 0.11 (see 1b). If so, even 0.005 is wrong. That needs a fresh read of the stock, which this round cannot make from this Mac.

### Item 2: step=basis after the fix

`?only=pipeline7&step=basis` (read only; `days=` from 5 to 400, default 120). Expect under "Marketstack as traded / long store on today's basis": MIN at about 0.16667 (sessions before 2026-10-08), SENEB at 5, SITM at 0.33333 or 3, EMBJ 4 or 0.25, CBSH 1.05 if its 12-01 dividend is not yet applied, each with `split` naming the recorded entry. `recordedSplits.seen` should hold MIN, SENEB, SITM and EMBJ with `by: ["m/c"]`. Every pair prints `compared`.

### Item 3: share counts across spin-offs

Read 14:30Z: Yahoo writes a real split in full (BKT 0.3333333 in 2022, CMCSA 2 in 2017) and a price-ratio entry to three decimals (CMCSA 1.067, FNF 1.385 in 2017, UL 0.888). Marketstack writes everything to three decimals. So the rule is that a split's ratio, or its inverse, is a whole number up to 1,000, or p/q with p and q from 2 to 10, in full or rounded to three decimals. Any other ratio is a change of unknown kind. A spin-off adds no shares and a stock dividend (CBSH, TR, SCCO) does. The ratio cannot tell the two apart, so:

- Undervalued list (`figuresOf`): no market value, so the stock is not ranked, with the reason, while its newest filed count is dated before such a change. It returns with the first count filed after the change.
- Company page (`valuation`): market value, P/S, P/B and FCF yield are empty across such a change after the count's date, and the P/E across one after the newest filing. A line says why.
- Value list's short interest as a share of shares out: empty in the same case.
- Unchanged, on purpose: the own-history points (Yahoo's month closes are adjusted by the same list, so multiplying the count back by the same list gives the right past value), `classSafeShares` (a 4x tolerance; registered by the December-marks entry), the December-marks grader (registered rule), and the forward P/E's "a split since the forecast was read" (refuses on any listed change).
- Congress: "since the trade" is a price move. Adjusting by the listed ratio matches Yahoo's adjusted closes, so it is right. The dollar amounts are the filed ranges and never multiply a price by a share count (no share figure in congress-trades.server.ts).
- Holdings "since paid": a price move, as Congress.
- Dividend history: Yahoo's payments are stored as Yahoo gives them, and the dividend summary reads only payments and month closes from the same answer. Whether Yahoo divides past payments by a spin-off's ratio was not checked against Marketstack's as-paid amounts this round (left; see below).

RGC 38 (2025-06-16): it is in both lists with the same day and ratio 38 (Yahoo in full, 38 is whole). The splits step applied it because the stored close of 2025-06-13 equals Marketstack's as-traded close, which shows the stored series was on the old basis. Today's 4.65 against a pre-split price of about 38 times that is consistent. Regencell Bioscience's 38-for-1 forward split of June 2025 is a known event. Its filed share count was not read (no route shows the kept SEC copy), so the share side is unverified.

### Item 4: the two tables

- BLS: FRED's release dates (CPI 10, jobs 50, PPI 46) are already read every 12 hours with the site's own key (`feed:bls-dates-fred`, sources3.server.ts). The catalysts collector now adds them to its stored agency dates (no new request). A FRED date within 5 days of a hand-table row of the same kind is that row. `blsKnownThrough` gives the last date known per kind. The calendar test now checks the merge; the 40-day gap check on the hand table stays. www.bls.gov was not contacted.
- Network table: re-read on ethereum.org/roadmap/glamsterdam on 2026-12-22. Mainnet is "January 26, 2027 · Date not yet confirmed" (kept as estimated). The page still lists the Hoodi fork of 2026-12-15 as the next milestone, so whether it went cleanly is not known. Bankless (2026-12-03) gives epoch 505600 and says the date waits on a clean Hoodi fork. solana.com answered 429 and was not asked again (add it to refused-hosts.txt); its one row is past. TABLE_CHECKED is 2026-12-22. After 60 days each row says "Not re-checked since 2026-12-22 (N days): the date may have moved." and reads as estimated, instead of a test failing. /api/health's hand:network item still warns 45 days before.
- The clock-ahead REMINDERS (scripts/clock-ahead-run.mjs, cicd2's file) still name the two old test titles. They no longer exist, so the entries are dead. cicd2 or the integrator can drop them.

### Item 5: the 8 rows still held and ABSI, HEPS, NBTX

The 8 rows still held by `remeasure` (p11-rem-re.json) are all three stocks: ABSI 5, NBTX 2, HEPS 1. In each case Marketstack's newest stored bar is 2026-12-11 (read 14:31Z), so the second source does not reach the move. That is a staleness of its own: for these three, Marketstack's daily bars stop 11 days back.

- ABSI: 10.28 (12-14) to 6.855 (12-15), -33.3%, then 7.87, 8.88, 8.94, 8.97. The size matches a 3-for-2 (0.6668), but neither list holds a split, and the rebound of +15% and +13% over the next two days does not look like a basis change. Most likely a real fall. Not settled until Marketstack holds 12-14 and 12-15.
- NBTX: 32.36 (12-17) to 19.70 (12-18), -39.1%, then flat (19.72). The ratio is 0.609, no split size, and nothing is listed. Most likely a real move.
- HEPS: 2.41 (12-18) to 1.65 (12-21), -31.5%. The ratio is 0.685, no split size, and nothing is listed. Most likely a real move.

## Dry-run routes for the integrator (in the window; nothing is written without apply=1)

1. `?only=pipeline7&step=prev-undo&s=MECPF` prints `lines[0]` starting `MECPF 0.154 -> 0.007`, `wrote: 0`. Then `&apply=1` gives `wrote: 1`. A re-run gives no lines and "already put back". `s=` takes up to 50 stocks; to check the other 31 repaired rows, `s=EAI,SRPT,TK,HL,...` lists each as put-back-able or "a later read rewrote it". Only MECPF should be put back.
2. `?only=pipeline7&step=bar-spikes&s=MECPF,GLTR` (read only, all packs, up to 200 s): `spikes` with `byVerdict`, `subCent` (one-tick moves under a cent), the top 500 rows, `rowVsPack` (MECPF and GLTR expected) and `shown` (each named stock's last 12 bars). `stoppedEarly` must be false.
3. `?only=pipeline7&step=basis` (read only): see item 2.
4. `?only=pipeline7&step=share-changes` (read only): `stocks` (listed changes of unknown kind in two years), `marketValueWithheld`, `peWithheld`, `onValueList` (with the market value the list showed), and the rows. Read it before and after the first Undervalued build on this code.
5. `?only=pipeline7&step=prev-close` (dry run): unchanged, plus `logged` on apply.

## Not verified

- Nothing has run on the deployed server. The counts for items 2 and 3 are expectations.
- Which of MECPF's two Yahoo copies is right (1b), and GLTR's.
- Whether Yahoo divides past dividend payments by a spin-off's ratio (affects dividend growth for CMCSA, SPGI, MOD, FNF).
- RGC's filed share count across 2025-06-16.
- UL 0.888: read as a change of unknown kind because Yahoo writes it to three decimals; whether Unilever's December 2025 entry was a share consolidation or the demerger's price ratio was not read from a primary source.

## Deliberately skipped (lower value)

- A coverage line on the calendar cards ("CPI dates known through ..."): FRED fills the dates, and `blsKnownThrough` is there for a card if the feed ever stops.
- Rewriting MECPF's or GLTR's pack: the right copy is not known.
- Dropping the dead REMINDERS entries: cicd2's file.

## Changelog lines (for the integrator; English)

- fix: A wrong previous close written by a repair can be put back from a kept record, and MECPF's day change reads -28.6% again instead of -96.8%. (fix)
- data: Every repair of a previous close now keeps the value it replaced, so any later correction can be undone exactly. (data)
- fix: The share-basis check now finds stocks whose stored prices are on different share counts around a split (MIN, SENEB, SITM, EMBJ), and says what it compared. (fix)
- fix: A company's market value and P/E no longer count a spin-off as new shares. When a spin-off or stock dividend falls after the newest filed share count, the figure is left empty and says why. (fix)
- data: CPI, jobs report and PPI dates past the hand table now come from FRED's copy of the official schedule, so the calendars keep showing them. (data)
- data: The coin network upgrade dates were re-read (Ethereum's Glamsterdam is still pencilled for 26 January 2027, not confirmed), and each row now says when it was last checked. (data)

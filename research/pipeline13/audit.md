# pipeline13: stale lanes and conflicting copies

Owner, 2026-12-22: "We must ensure no staleness", "We need accurate buy ratings. Continue auditing everything from top to bottom".

Reads (2026-12-22, inside the database window, read-only routes; copies in research-lc/pipeline13-reads, outside the repo):
`/api/jobs?marketstack=status` 15:30Z, `/api/feeds` 15:30Z, `?only=pipeline7&step=bar-spikes&s=...` 15:30Z,
`?only=audit1&family=symbols&s=` (20 stocks) 15:33Z; the marketstack.yml run of 15:12Z (GitHub log). One request to
www.ncei.noaa.gov from this Mac (not a price source, not refused). No register entry, verdict or pass bar changed: no
amendment was needed (nothing here scores; the day-change guard is display).

## 1. The Marketstack lane: state, cause, fix

State at 15:30Z: Professional plan, 50,233 of 97,000 used this month, today's cap 5,197 spent ("5,197 of 5,197 today").
The 15:12Z run answered `waits: today's cap of 5,197 is reached` for every part. By lane this month: history 32,580,
catchup 10,562, daily 4,721 (of 11,640), misc 1,622, live 541, realtime 0 (of 11,640). The newest stored Marketstack bar
of ABSI, NBTX, HEPS and CDT is 2026-12-11.

Two causes, both in how the day is spent, not in the allocation:
1. History may take the whole of today's cap while it is fetched (laneDayFor). It runs every pass, including the
   overnight ones from 00:00 UTC, while the closes are only due six hours after the close (about 03:00 UTC). So history
   spent the day's cap before the closes were asked (most-traded names waited: "end of day 2026-12-21: 0 most-traded
   ... asked") and long before the open (the 1-minute pass made 0 requests all month).
2. Outside the 469 most-traded names the rotation skips every listing a free source prices daily (free_daily). ABSI,
   NBTX and HEPS are such names, so nothing ever asked Marketstack for their bars after 12-11: the second source for
   remeasure, reconcile and the big-move check could never reach their moves, and their 8 rows stayed held.

Fix (marketstack.ts historyDayFor, marketstack.server.ts ask / movesDue / stepEod), no plan, share or allocation change:
- History waits for what the daily closes, the rotation, the later tabs' stores, the pages' reads and (on a session day,
  before 21:00 UTC) the realtime pass still have to spend of today. From 22:00 UTC nothing is kept, so the day's cap is
  still spent. With today's figures, history gets about 2,723 of 5,197 before 22:00 instead of all of it; the history
  backfill (71,786 to go) is slower by what the other lanes now really spend.
- A "moves" pass in the daily lane's share: each session, US listings with a one-session move past the step guard
  (screen_days ret1 at or past +45% or -31%) in the last 15 sessions, or whose every-stock row is more than 3x from its
  previous close, and that Marketstack does not hold through the target session, are asked back to the session before
  the move. At most 150 a session (the daily lane spends about 300 of its 582 a day). ABSI, NBTX, HEPS, CDT and the
  other jumpers are in it.

Settling ABSI, NBTX and HEPS (dry run, after deploy and after the first pass past 03:00 UTC that asks them):
`?only=pipeline7&step=remeasure` (no apply). Expect `steps` rows for ABSI 2026-12-15 (10.28 -> 6.855), NBTX 2026-12-18
(32.36 -> 19.70) and HEPS 2026-12-21 (2.41 -> 1.65) with `msBefore`/`msAfter` filled; where Marketstack moved the same
within 2% the verdict is `real` and `rowsStillHeld` falls to 0 (8 rows in all). The `?only=audit1&family=symbols&s=ABSI,NBTX,HEPS`
read should show Marketstack rows past 12-11. Not settled here: Marketstack holds no bar of those sessions yet.

## 2. Conflicting copies and newest-bar jumps

bar-spikes 15:30Z (24,543 packs, stoppedEarly false): 1,741 spikes in 633 stocks (657 sub-cent); rowVsPack holds two
stocks: MECPF (row 0.005, pack 0.11 on 12-18, 22x) and GLTR (row 151.70, pack 15.17 on 12-18, 10x).

The rule (price-checks.ts, decided before the census was read): a listed split of the same size (either list, within 3
sessions, ratio within 25%) explains a jump; under a cent a jump is one-tick noise; otherwise as-traded volume decides
(a reverse split leaves the money traded about the same and cuts the shares traded about N times: shares traded at or
under 3/N of the median of the 5 sessions before is a share change not listed; shares traded up with the money traded
10x or more is a real move); anything else is uncertain. Two copies: another store (Marketstack within 8 days,
closes_daily x adj_factor) within 1.5x of one copy and not the other settles it; a pack step that is itself a share
change sides with the pack when the row is still at the level before it; else uncertain.

Per stock, from the stored evidence read 15:33Z:

| Stock | Copies / jump | Other stores | Verdict now | Why |
|---|---|---|---|---|
| MECPF | row 0.005 (12-18, prev 0.007) vs pack 0.11; pack 0.006 to 12-11, 0.112 from 12-14 | none: no closes_daily, no Marketstack row, no split in either list | pack right if the pack's shares traded fell ~19x or more across 12-14, else uncertain | only the census reads the pack's volumes; route below |
| GLTR | row 151.70 (prev 154.23) vs pack 15.17, 15.0-16.2 for 12 sessions with no step | none (no closes_daily, no Marketstack row, no split) | uncertain | no store but the two Yahoo copies; nothing in the store decides it |
| CDT | 0.019 -> 1.35 (71x) on 12-21, row | Marketstack: serial reverse splits (0.04 09-29, 0.05 11-06), bars stop 12-11 | not a gain (share change or uncertain by volume) | 71x is no listed size |
| SXTC | 0.0252 -> 0.709 (28x) on 12-21 | Marketstack lists 0.04 (1-for-25) on 12-21 | listed split (not yet applied in the pack) | 1/0.04 = 25, within 25% of 28 |
| RETO, OLB, TRNR | 52x, 23x, 19x on 12-21 | serial reverse splitters in Marketstack's list; none listed on 12-21 | not a gain unless the census shows a real move | |
| QNME, MTEK, ORGS | 51x, 18x, 14x | no split listed | not a gain unless the census shows a real move | |
| SLMUF, PPTL, DMIFF, AICOF, CTBG, VRSEF, JNHMF, PMDRF, ZHCLF, MTEKW | sub-cent or near it | | one-tick noise (sub-cent) or by volume | |

What the pages do now (universe-wide.server.ts wideRowOf: the every-stock directory and the listing page): a row whose
price is more than 3x from its previous close shows no day change unless the kept census calls it a real move, with the
reason ("No day change: the price moved 71.05x from the previous close (0.019 to 1.35), and ... a reverse split no list
holds yet. It is not counted as a gain or a loss."). Before the first census it says the move "is not yet checked". A
stock whose two copies are uncertain shows "Uncertain price: two Yahoo copies of 2026-12-18 disagree 10x (151.7 on the
every-stock list, 15.17 in the Screener's daily store), and ... Neither is used for a rating." No stored price is changed.

The repair's dry-run route: `?only=pipeline7&step=price-checks` (read only, up to 200 s). Expected: `stoppedEarly:
false`, `packs` about 24,543; `byVerdict` with "share change not listed", "listed split", "one-tick noise", "uncertain"
and few or no "real move"; `notAGain` holding CDT, RETO, QNME, OLB, TRNR, MTEK, ORGS (and the sub-cent names); SXTC as
"listed split"; `copies` with MECPF ("pack right" or "uncertain") and GLTR ("uncertain"). With `&apply=1` (window only)
it answers `wrote: true` and writes only kv `pipeline13-price-checks`; the pages read it at once. It is a snapshot: run it
after each US session (a nightly call is the integrator's choice; it writes one kv row).

For ratings4 (its files; not changed here): every rating, the Screener build (screener-every.server.ts rowOf, its ret1/
ret5/ret20 and verdict), the explosive board, signals and the Undervalued list must skip a stock for which
`skipForRatings(symbol, await readPriceChecks(sql))` (src/lib/pipeline13/price-checks.ts and .server.ts) returns a
reason, and show that reason; ratings4 has its own src/lib/ratings4/newest-jump.ts, so the integrator should make the two
agree (one rule, mine is volume-based and reads both split lists). Records (graders) must not count a jump that is not a
real move as a gain. A registered grader that would skip rows needs an amendment first (ratings4's register.json).

## 3. NCEI late: cause and fix

`weather-live:ncei` last read 12-20 19:37. One request from this Mac with the collector's exact URL shape (7 stations,
12-08 to 12-22) answered 200 in 1.3 s with `[]`. Earlier windows answered rows ending 2026-12-06: NCEI's daily archive
runs 16 days behind. The section asked for the last 14 days only, so from about 12-20 every answer was empty, counted as
a failed read, and the kept copy aged. Not slowness and not a refusal. Fix: the request reaches back 60 days and keeps the
newest 14 days per station; the archive fold says how many days behind the newest day is, from the row itself.

## 4. Crypto mood: kept copy

`feed:crypto-mood-fng` (api.alternative.me, the same 31-day call as before, labels kept) and `feed:crypto-mood-flows`
(bitbo.io's table) are warmed feeds (job "crypto mood", feeds lane, 12 s budget, hourly rhythm; max age 48 h / 72 h in
the source watch). The collector reads each when due; a page view reads kv only (loadFeed storeOnly) and asks no host.
Each card says when it was read and its rhythm (amber past one, red past three), and a note when late or refused.
bitbo.io was added to the feeds lane's hosts and to SHARED_HOSTS (bets and feeds). The question readers (bets lane) keep
their own short memory reads, unchanged. The old in-memory loadCryptoMood stays only for its test; no page calls it.

## 5. Every other on-view copy (/api/feeds 15:30Z: 257 on-view)

| Copy | Count | State | Feeds a first screen? | Is a page view the right writer? |
|---|---|---|---|---|
| feed:coin-daily:<coin> (Coinbase daily candles, 6 h) | 181 | all ok, newest 15:26 | a coin page's daily chart and drivers; also read by the signals, explosive coin history and coin drivers day steps | yes: the collector steps read it through too, so it is not page-only |
| feed:coin-network:<coin> (chain figures, 12 h) | 44 | all ok, newest 06:14 | a coin page's chain block | yes: once a day by the coin drivers step as well |
| feed:coin-history:<coin> (OKX, 30 min) | 15 | 14 ok, 1 paused (ETH, OKX pause) | the open coin page only | yes |
| feed:coin-tape:<coin> (1 min) | 15 | ok | the open coin page only | yes (a tape is only worth reading while watched) |
| feed:news-moves (30 min) | 1 | paused (quote host) | the News page's own list | yes: the list is the page's own |
| feed:polymarket-closed (1 h) | 1 | ok, last 12-12 | no: the "resolved" fold | yes (17 exchange requests a read) |

None needs a collector writer. Not in /api/feeds on this build: macro-extra:energyFred (on-view by rule, read by the
macro extra job only while EIA's own copy is not fresh).

## Not verified

- Nothing ran on the deployed server: the history reserve, the moves pass, the price-checks census, the page guard and
  the crypto mood job are verified by tests only (N: pipeline13 6 tests; marketstack 45, weather-live 6, universe-wide 7,
  lanes 10, feed-max-age 2, macro-extra 22 and the 30 other files that read the changed sources, all passing, normally
  and under the clock-ahead runner for the touched ones). No local typecheck (rule); CI runs it.
- MECPF's and GLTR's verdicts: the pack's volumes are read only by the census.
- Whether the moves pass gets Marketstack rows for the ABSI/NBTX/HEPS sessions (Marketstack may answer none for an
  older session).
- Whether bitbo.io answers the server (it did for the old reader; nothing new was asked from here).
- The crypto mood cards' layout (no browser on this Mac).

## Left, and why

- Wiring `skipForRatings` into ratings, the Screener build, the explosive board and records: ratings4's files.
- A nightly price-checks apply: a scheduled write is the integrator's call.
- GLTR: needs a store other than the two Yahoo copies (Marketstack's moves pass will not ask it: no move, it is an ETF
  on the listed list; the census can add it once Marketstack's daily group or rotation holds it).

## Deliberately skipped (lower value)

- Rewriting a pack or a row's price: no copy is proven wrong by a third store yet; the guard keeps either from counting.
- A Data status line for the moves pass: its count is in the marketstack run note ("N with a large move for the second source").

## Changelog lines (for the integrator; English)

- fix: The Marketstack reader no longer spends the whole day's allowance on old history overnight, so the most-traded stocks' closes and the 1-minute prices for starred stocks and BUY rows are read again each day. (fix)
- data: Stocks with a large one-day move are now checked against Marketstack's own closes within a session, so a big move can be confirmed instead of being held for weeks (ABSI, NBTX, HEPS). (data)
- fix: A price that jumps more than 3 times in a day without a listed split (a reverse split, as with CDT) no longer shows as a huge day gain; the stock page says why. (fix)
- data: Two copies of a stock's price that disagree (GLTR 151.70 against 15.17) are listed with a verdict from the other stores and the shares traded, and an unsettled one is shown as uncertain with both figures. (data)
- fix: NOAA's official daily weather archive is read again: it runs about two weeks behind, and the reader looked only at the last 14 days. (fix)
- fix: The Crypto tab's fear-and-greed index and bitcoin fund flows are kept by the site's collector and show when they were read, instead of being fetched on each visit. (fix)

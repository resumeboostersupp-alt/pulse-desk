# pipeline6 audit (2026-12-21)

Branch `builder/pipeline6`, cut from main c78f9d2a (pipeline5 merged). No migration, no new outside host, no new key,
no register entry (no test of an edge, no repair applied: see item 4). `research/register.json`, `src/lib/test-ledger.ts`,
`package.json` and `src/lib/changelog.ts` are untouched (learn6 and tabs21 change them): the changelog lines are at the
end of this file. New tests run through `scripts/pipeline6-suite.test.mjs` (the pipeline5 pattern). No file learn6 or
tabs21 change was edited (checked with `git diff --name-only refs/remotes/origin/main...origin/builder/<name>` before
each commit).

| patch | what the owner can now trust |
|---|---|
| a | The nightly cross-check really compares futures (it compared none) and compares dividends on one share basis, so "apart" means a real disagreement |
| b | Marketstack's stored dividend for a day paid in two parts is the whole day's cash, not half |
| c | A quiet weekend no longer removes coins from search and coin pages; a coin leaves only when delisted or gone for four weekly reads |
| d | Two read-only audits the integrator can run on the deployed server: old Marketstack fill rows, and the day's quotes |
| e | The two coin lists are two weeks fresher: 49 to 66 further coins and 71 to 80 venue coins, none lost |

## Item 2 first (the integrator's note): the first reconcile run with the four new kinds

`~/.config/pulse-desk/reconcile-p5.json` (live c78f9d2a, day 2026-12-18): stocks 0 apart; index day change 3 / 0;
coins 3 / 0; currencies 4 / 0; **futures 0 compared**; **dividends 1,999 compared / 308 apart**.

**Futures, 0 compared: a reader bug, not the data.** The run's own note: "no Commodities read stored (kv
feed:commod-prices)". The kept feed is `{ at, every, data: { rows, spreads } }` (feed-cache.server.ts, commodities.server.ts
`PricesData`); reconcile read `data` as the row list, so it saw no rows. pipeline5's store test passed because it wrote
the rows bare. Fix: `commodRows()` (wider.ts) takes `data.rows` (and a bare list), tested on the real shape; the store
test now writes `{ rows, spreads }` and compares 2 / 0.

**Dividends, 308 apart: two causes found in the rows, both fixed; the rest named.**

| cause | rows | which side is right | fix |
|---|---|---|---|
| Split after the ex-day. Yahoo's dividend events (the tab's figure) are on today's share basis; Marketstack's are as paid | BGMS 36 vs 0.15 (x240, a reverse split), HDB 0.3755 vs 0.75 (its 1:1 bonus issue, Aug 2025), YARW x50, HTCR x20, ALIT x20, LFT/MKZR/RC x10, SDEV x5, ICON x5, EMBJ/CLMB x1/4 | Both, on different bases. The tab's is right for its use (yield over today's price) | reconcile puts Marketstack's amount on today's basis with the splits after its ex-day from the tab's own Yahoo read (dividend_profiles.splits), and the copy says "on today's share basis (N splits since)" |
| Two payments on one ex-day. The tab's reader sums them (parseChart); Marketstack's store kept the last row only (`new Map(... exDay)`, primary key symbol+ex_day) | UBS 1.102 vs 0.55, NOAH 1.381 vs 0.69, MMLP 0.005 vs 0.01 (the other way: may be a split) | The tab: 0.55 + 0.552 = 1.102 exactly | `oneRowPerExDay()` (marketstack.ts) sums distinct rows of one ex-day before the store write; exact repeats count once. Rows already stored are corrected when the listing's history is next read (not forced) |
| Unexplained by either | DAC 1 vs 6, BAP 14.276 vs 1.46, OCG x3, AU, ELPC | not decided: no row read from here shows the cause (BAP may be a currency; DAC's 6 may be a special) | none; they stay apart and visible on Data status |

The split ratios above are the ratios the two amounts imply; the split rows themselves were not read from here (no
database reader on this Mac; only curl with the cron secret). What the fix is checked against: the ratios are exact
round splits (240, 50, 20, 10, 5, 1/4), HDB's 1:1 bonus is public, and the test reproduces the stored amounts.
**Integrator:** after deploy, in a write window, run `GET /api/collect?only=reconcile` once and read the dividend kind:
the split cases should agree; what is left apart is the third row of the table plus cases whose split Yahoo's read
does not list. No registered test reads Marketstack's dividend rows (the Dividends tab's yields and dividend_marks are
from Yahoo), so no amendment was needed; nothing registered was re-scored.

## Item 1. Coin lists keep a listed coin (patches c, e)

`src/lib/coin-keep.ts` `keepListed` (pure): a coin on the committed list stays while its venue trades it, at any volume
(with this read's volume, for ordering); it leaves when its venue marks it delisted (Coinbase product status
"delisted"; Kraken pair status "delisted"), when a fixed rule rules it out (on the board or an earlier list now, a
currency, peg, copy, leveraged token), or when it is missing from its venue's read on 4 rebuilds in a row. The count is
written into the generated file (`MORE_COINS_MISSES`, `VENUE_COINS_MISSES`), so the next build carries it on. New coins
still need the volume bar. A refused or failed venue still stops the build with nothing written, so a refusal never
counts as "missing". The coins job now runs weekly (Monday 07:17Z with the symbols job; it was monthly).

First rebuild under the rule: `repo-files.yml` run 50713029572 on builder/pipeline6, 2026-12-21 02:16Z (a Sunday's 24
hours):

| file | before | after | dropped | committed |
|---|---|---|---|---|
| more-coins-data.ts | 33 Coinbase + 16 Kraken = 49 | 48 + 18 = 66 | none | yes (grew) |
| venue-coins-data.ts | 71 | 80 | ASTER, TRUST, OP, PNUT (now on the Coinbase list, so still on the site) | yes (no coin left the site) |

Of the 80 venue coins only 37 were over the $500,000 bar on this read; 43 stayed because their venue still trades them:
the weekend cut pipeline5 saw. feeds4.test.ts's "every coin over the bar" check became "coins over the bar or kept".
Checked offline first on a copy of the scripts with synthetic reads: a delisted coin leaves, a missing coin is kept with
count 1, and after four missing reads it leaves.

## Item 4. Old bad fill rows (patch d; not run)

There is no database reader on this Mac (no route answers arbitrary SQL; reads only through curl with the cron secret),
so pipeline5's question could not be run here. Built instead: `GET /api/collect?only=fill-audit[&limit=N]` (read only,
no outside request): the count of `closes_daily` rows from `marketstack-eod` with close at or under $0.001 (and up to
200 of them), and each listing with fill rows run through the price screen on its whole stored Marketstack history
(placeholders first, then the most rows; 40 listings or 20 seconds a call), listing rows the screen would leave out or
rescale. Tested on AKTS's real fixture rows and in PGlite (writes nothing).
**Integrator, after deploy, in a write window:** `curl -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)"
".../api/collect?only=fill-audit&limit=400"`. If `placeholder.rows` or `screened.flaggedRows` is above 0: register a
one-off repair first (append-only), then mark the rows additively. Owner decision needed on the marking: closes_daily
has no mark column and 87 queries in 37 files read it directly, so a mark only fixes the figures once those readers
honour it (or the marked closes move to ingest_quarantine with the close replaced by the screen's figure, which is an
update, not a delete). Not built until the count says there is something to mark.

## Item 5. The day-quote kv (patch d; no guard)

Read at 02:30Z through `/api/health?detail=1` (listing block): kv day-quotes holds 5,246 stocks for 2026-12-18, all with
a volume; Alpaca's IEX last trade sits within 1% of the stored close for 94.3% of 3,963 compared (within 0.5% for
88.8%, median gap 0.07%); the nightly cross-check finds 0 of 5,246 apart store to store. No bad row is visible from
here (the rows themselves are not on any route). Built `GET /api/collect?only=day-quotes-audit` (read only): the rows
through the registered screen's constants (close at or under $0.001; a day step of 3 times or more, with and without
volume). No guard was written: there is still no real bad row to build it from. **Integrator:** run it once after
deploy; a "placeholder close" or "step onto no volume" hit is the evidence for a guard in noteDayQuotes.

## Checks (real exit codes)

| check | result |
|---|---|
| pipeline6.test.ts (9 tests), pipeline5, reconcile, test-list, marketstack, ms-explorer, feeds4, freshness, world-exchanges, and the 12 test files that read the coin lists | exit 0, normally and under scripts/clock-ahead.mjs |
| CI on builder/pipeline6 | green: 50713031224 (patches a-c), 50713765680 (a-e) |

## Skipped or deferred (one line each)

- Item 3, per-figure amber read times on the 10 most-used tabs: every one of those tabs' main components (desk.tsx,
  signals-today, screener-best, undervalued-tab, cheap-stocks, cheap-growth, bet-board, bet-value, dividends-tab, spikes,
  ui/panel) is in tabs21's diff, so it cannot be done without editing their files; the shared chip already exists
  (`ui/read-at.tsx` ReadAt, amber past a cadence) and the server's per-tab freshness reads 35 of 35 tabs within cadence.
  Best done by tabs21 or after it merges.
- The unexplained dividend rows (DAC, BAP, OCG, AU, ELPC): need the stored rows; the next reconcile lists them.
- A one-off re-read of Marketstack's dividend history to fix rows stored as half: they are corrected as each listing's
  history is next read; forcing it would spend the request budget.

## Changelog lines (for src/lib/changelog.ts, one release)

- fix: The nightly cross-check now really compares futures closes with Marketstack (it compared none, reading the stored prices in the wrong shape) and compares dividends on today's share basis, so a split no longer shows up as a 240-times disagreement; what it reports apart is now a real difference.
- fix: A dividend paid in two parts on one day is stored from Marketstack as the whole day's amount (UBS 1.102, not 0.55).
- data: Coins no longer drop out of search and coin pages after a quiet weekend: a listed coin stays while its exchange trades it and leaves only when delisted or missing four weeks running; the coin lists are rebuilt weekly, now 66 further coins and 80 from other exchanges.

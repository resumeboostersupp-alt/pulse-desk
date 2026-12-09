# The day's listing without Nasdaq: parity with the old listing

Movers round, read on 2026-12-08 between 19:38 and 19:50 New York time (after the close). Inputs only: no outcome of
any record was read. Code: `src/lib/day-listing.ts`, `src/lib/day-listing.server.ts`.

## What was compared

**Old listing.** Nasdaq's stock screener as the Explosive board last stored it: kv `explosive-board-listing`, read at
2026-12-07 21:28 UTC and stored as session 2026-12-07. The whole stored listing is not public; what is public is the
board built from it (`/api/snapshot?part=explosive`, 200 rows, read once). 131 of its rows were charted and show the
chart's figures; the other **69 rows show the listing's own last sale, day change and volume**. Those 69 are the
sample. The board's universe counts (listed, eligible, by band) are the whole listing's.

**New listing.** Built with the shipped parser (`sparkDayQuotes`, `buildDayListing`) from Yahoo's spark feed for
session 2026-12-08: every common stock and ADR on the listing master plus every stock on the site's two lists, 5,682
symbols, 285 requests of 20 symbols, one at a time, 0 failed, no refusal. For the 69 sample stocks, one daily chart
each (5 sessions) to have 2026-12-04 and 2026-12-07 as well.

**Not compared: Alpaca.** The builders' machine holds no Alpaca key (rule: keys are never read there), so the IEX
snapshot read could not be run. It is built into the collector as a cross-check that runs on the first session
(`checkAgainstIex`, kv `day-listing-check`, shown in the board's sources line and on `/api/health?detail=1` under
`listing.iexCheck`): the share of rows whose IEX last trade is within 0.5% and 1% of the close, and the distribution of
IEX volume over all-exchange volume (5th, 25th, 50th, 75th, 95th percentile). No rule reads IEX volume, before or
after that measurement.

## Finding 1: the old listing was a session stale

The 69 Nasdaq rows stored as session 2026-12-07, against Yahoo's daily bars:

| Against Yahoo's | volume within 1% | volume within 0.1% | last sale within 0.5% of the close | exact to the cent | day change within 0.5 points |
|---|---|---|---|---|---|
| **2026-12-04** (the session before) | **69 of 69** | 62 | **68 of 69** | 19 | 68 of 69 |
| 2026-12-07 (the session it was stored as) | 3 of 69 | 0 | 13 of 69 | 2 | 10 of 69 |

Volume ratio Yahoo / Nasdaq for 2026-12-04: median 1.0000, 5th to 95th percentile 0.998 to 1.000, range 0.996 to
1.000. Against 2026-12-07 the same ratio runs from 0.39 to 2.47.

So the feed, read 28 minutes after Monday's close, still held Friday's figures. The board stored for 2026-12-07 took
its eligibility, price bands, day change and shortlist order from 2026-12-04. Its chart-based parts were read for
2026-12-07 itself. One read is all that can be checked from outside; whether every read was stale is not known.
Recorded on the paused register entry (`2026-12-06-explosive-board-forward`, `amendment1.finding`). The record is left
as written.

The new listing cannot do this: a close is taken only from a bar dated D, and a volume only when the source's own
time stamp (`regularMarketTime`) is on D (test: "only for the session asked").

## Finding 2: same volume basis, same prices

For the session the Nasdaq rows really describe (2026-12-04), the new source agrees with them:

- **Volume**: 69 of 69 within 1%, median ratio 1.0000. Nasdaq's listing volume and Yahoo's are the same figure
  (all exchanges). The volume basis of "last sale x volume >= $1 million" does not change.
- **Last sale**: 68 of 69 within 0.5% of Yahoo's regular-session close, median gap 0.05%, largest 0.59% (XXI, $3.40
  against $3.42). Only 19 are exact to the cent: Nasdaq's "last sale" includes late prints, the new listing is the
  regular-session close.
- **Day change**: 68 of 69 within 0.5 points; the "up 5% or more" line gives the same answer for 69 of 69.
- **Eligible** (price >= $1 and dollar volume >= $1M): same answer for 69 of 69. **Price band**: same for 69 of 69.

Same-day check of the volume field used going forward (`regularMarketVolume` in the spark header) against the daily
chart's bar for 2026-12-08, same 69 stocks: equal for 69 of 69; closes equal for 69 of 69.

## Symbols and universe: old listing (stored 2026-12-07) against new (2026-12-08)

Different sessions, so day-to-day drift is in these numbers too.

| | Old (Nasdaq screener) | New (listing master + scans) |
|---|---|---|
| Rows on the listing | 6,904 | 5,526 |
| Site's two lists | 3,950 | 3,950 |
| List stocks with a close and a volume | not stored | 3,928 (99.4%) |
| **Eligible, on the site's lists** (the registered universe) | 3,466 (3,798 less the 332 rows outside the lists) | **3,464** |
| **Base panel** (one in eight of those) | 461 | **460** |
| Eligible rows outside the lists (display only) | 332 | 126 |
| Eligible, all | 3,798 | 3,590 |
| Under $10 / $10 to $50 / $50 and up (all eligible) | 861 / 1,627 / 1,310 | 822 / 1,474 / 1,294 |

- **1,378 fewer rows on the listing.** Nasdaq's screener lists closed-end funds, preferreds, units, rights and notes
  beside common stocks. The new listing takes common stocks and ADRs from the listing master (5,570 on the built-in
  copy) plus every stock on the site's lists whatever its kind. A list stock is never dropped for its kind: 57 list
  stocks the master calls a fund, preferred or note (ARCC, BXMT, GBDC and others) are read by the listing step's own
  gap read (3 requests) and all 57 answered.
- **The registered universe is the same size**: 3,464 against 3,466, panel 460 against 461.
- **206 fewer display-only rows** (126 against 332): the non-list rows that are not common stocks or ADRs on the
  master, mostly funds. They were never in the shortlist, the arm or the panel. Owner decision 3 below.
- **22 list stocks had no close for 2026-12-08** from Yahoo (9 common stocks, 3 ADRs, 1 note, 9 no longer on the
  master: AES, VAL, TECH, DV, PSNL, HZO and others). 13 of them are in the nightly scan's $1 billion list (2,475 of
  2,488 answered). The lists were built on 2026-11-29 and 2026-12-02 and cannot be rebuilt from Nasdaq; they lose a
  few names a week until they are rebuilt from another source (owner decision 4).

## Fields: what replaced what

| Nasdaq row field | Now from | Difference |
|---|---|---|
| symbol, name | listing master (Nasdaq Trader files, stored daily) and the site's lists | common stocks and ADRs only outside the lists |
| last sale | Yahoo spark feed, daily bar close for D (from the nightly scan and the wider scan) | regular-session close; no late prints |
| % change | that close over the close before it | unknown (not zero) on a first day of trading |
| volume | `regularMarketVolume` in the same answer's header, only when its time stamp is on D | same all-exchange figure |
| market cap | the site's lists, $ millions as of each list's build (2026-11-29, 2026-12-02) | not today's; none outside the lists. Shown only, in no rule |
| sector, industry | the site's lists | none outside the lists |
| country, IPO year | not carried | no reader of the listing used them |

## Request budgets (per session)

| Host | What | Requests |
|---|---|---|
| api.nasdaq.com | never asked | 0 (was 8: 1 listing, 7 calendar days) |
| query1.finance.yahoo.com | listing | 0 extra: kept from the nightly scan (about 125) and the wider scan (157, 20 a collector run) |
| query1.finance.yahoo.com | gap read, list stocks no scan reads | 3 on 2026-12-08, at most 15 |
| data.alpaca.markets | IEX cross-check, once | about 56 for 5,526 stocks, at most 80; plan allows 200 a minute |
| www.alphavantage.co | earnings calendar | 0 extra: the catalysts step's one read every 20 hours |

Timing: the wider scan now reads the site's $100 million list first (1,405 of its 3,137 symbols, 4 collector runs),
so the listing is built about two hours after the close instead of after all 8 runs; rows outside the lists are added
when the pass ends. This is an estimate from the run schedule (every 30 minutes), not yet measured live.

## Owner decisions

1. **Dependent records.** The squeeze watch (v1, v2, v3), drivers ensemble and explosive4 forward records take their
   stocks from the board. Their rules and chart inputs did not change, so they continue with a dated note
   (`amendment1` on each) instead of a restart. Restarting them is the stricter choice.
2. **Alpaca's consolidated feed.** Alpaca's basic plan may serve all-exchange daily bars once they are 15 minutes old
   (`feed=sip` on bars, `delayed_sip` on snapshots). That would give the whole listing in about 60 requests 20 minutes
   after the close. Not tried: the brief names the IEX feed as the one licensed for display, and the plan's terms for
   showing consolidated figures need the owner's reading.
3. **Funds outside the lists.** About 340 non-ETF funds on the master could be read for display rows: 18 more spark
   requests a session.
4. **Rebuilding the two stock lists.** `scripts/universe-build.mjs` and `scripts/cheap-universe-build.mjs` read
   Nasdaq's screener and now stop before any request. A rebuild needs market value and sector from another source
   (SEC share counts times price; SIC codes), which is the queued universe2 work.
5. **Explosive forward (H2).** Its catalyst flag is registered as Nasdaq's earnings calendar and is not read any more
   (the gate answers for the host). Switching it to the stored calendar is a new register entry; not done here.

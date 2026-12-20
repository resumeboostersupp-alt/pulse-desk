# screener4 audit (2026-12-20): scanning coverage first, then the Screener tab

Base refs/remotes/origin/main 2bdb1b01, branch builder/screener4. Evidence: /api/jobs?screener=status, ?screener=census and
?universe=status read with the cron secret at 18:57Z (stored copies beside this note's working files); no browser, no
refused host, no Yahoo or Marketstack request from this Mac.

## S1. Why no reading (the table)

BEFORE (12-20 18:57Z, live 2bdb1b01; the exact per-row breakdown did not exist yet, so these are worked out from the
stored aggregates: rows, readAny, universe_bars n/n210, range52 and source counts):

| Reason | Rows (approx.) | How it is known |
|---|---:|---|
| Has a BUY / NOT A BUY reading | 12,764 | status readAny |
| Too little history, trades on too few sessions (a full year stored, under 210 closes in it) | about 8,700 | range52 rows outside the scan (about 19,070 hold a year) minus the about 10,370 packs with 210 closes |
| Too little history, a newer listing (under a year of closes) | about 2,800 | rows with a close and a pack but no 52-week span |
| No free daily history (Marketstack rotation only, or one stored close) | about 1,150 | rows (25,684) minus packs (24,537) |
| Stale price (no close in the last 5 sessions) | 237 | status "older" |
| No volume | 0 as a reason | the rule never needs volume; but every pack outside the scan held 1 session of volume (census vol5 = 0, volMax = 1), so "× usual volume" was read for no listing outside the scan |
| A fund kind the rule skips | 0 | no kind is skipped: funds, ADRs and preferreds are read with the same rule |
| Not yet asked its first year | 5 | status waiting |

AFTER: written by the build at each lap's end into /api/jobs?screener=status `state.counts.whyNo` (counts by reason
and by kind, newer listings' dates to 210 closes, volume-short count, readings kept out of the forward record, and
`text`, the same lines the Screener shows under "Why N have no BUY / NOT A BUY reading"). Exact numbers need the
deployed build's first lap: the integrator should paste `state.counts.whyNo.text` here after deploy.

## S2. The history gap: what was done

The cause, from the stores: the whole-universe Yahoo read already asks one year (range 1y) the first time it reads a
listing (waiting = 5), so the gap is NOT unread history. It is (a) about 8,700 listings that trade on fewer sessions
than the calendar has, so a year holds under 210 closes, and (b) about 2,800 listings newer than a year.

1. Two-year read (deep lane, universe-wide.server.ts): a listing outside the $1B+ scan whose stored year holds under
   210 closes over a full year is asked once for range=2y, after the due, catch-up and seed lanes, in the same request
   shape (spark, 20 a request), host, 500 ms gap, refusal stop and 4,000-a-day ceiling. Never asked twice (kv
   universe-deep-done). A pack keeps its newest 260 closes within 800 days when 400 days hold fewer (screener-every.ts
   keptDays); a listing trading every session is unchanged. ETA: about 8,700 listings = about 435 requests, inside one
   day's spare requests (12-20: 1,104 of 4,000 used by 18:57Z). Expected gain: every listing trading on half or more of
   the sessions (two years then hold 250 or more closes); thinner ones stay "trades on too few sessions" with their count.
2. Marketstack's stored history (no request; the allocation is untouched, owner "Keep as is"): each pack that a
   marketstack_bars history pack (5,254 tickers) covers takes Marketstack's volumes on the pack's own days where the two
   closes agree within 2% (split-adjusted), and, only when the pack holds under 210 closes, Marketstack's older closes.
   Only while Marketstack's closes pass their accuracy check (the display gate). 40 listings a slice, at most 20 s of
   each build call; a lap of 5,254 takes about 30 build calls (about 15 hours at two calls an hour); then a new lap after
   30 days.
3. Newer listings: nothing older exists anywhere the site reads; each reads on the session it reaches 210 closes (the
   breakdown lists how many within 5, 20 and 60 sessions and the last date).

S5 (no new BUY claim without a record): a reading resting on more than 400 days of closes (the two-year read) or on
Marketstack's closes carries "Read on a longer or Marketstack history: not in the registered forward record." and is
left out of both forward records (2026-12-20-screener2-wide-indicator-forward reads one year of Yahoo closes;
2026-12-20-screener3-opportunities-forward), so neither registered population changes. Giving those names a record of
their own needs a new register entry; a draft is below for the integrator (register.json is a tabs17 file this round).

## S3. The same indicator set

Every row outside the scan was already read with the same rule, moves, × usual move, 3-month flags and 52-week range as
a scan stock; the one figure missing was × usual volume (relVol needs 16 sessions of volume, and Yahoo's spark answer
carries only the session's). Marketstack's stored volumes fill it for the names it holds; every other listing adds one
session a day (about 2027-01-12 for all). Liquidity stays a display label and the owner's filter; it never stops a read.

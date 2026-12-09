# Feeds round 5: re-measured after round 4 (2026-12-09)

Owner, 2026-12-08 late: "audit our data and data feeds and upgrade any weaknesses". This round re-measures the live
site after round 4 (research/feeds4-audit.md) and takes the rows that round reported but did not change. Rows round 4
fixed are not repeated.

## How it was measured

The live site's own endpoints, read once each at 2026-12-09 02:26 UTC: `/api/health?detail=1` (503: one check failing,
"A step failed in its last run"), `/api/feeds`, `/api/sources`, `/api/sources?detail=1`. Outside: three plain requests
to data-api.ecb.europa.eu (a host the site already reads; two answered 200 after 11.6 and 12.0 seconds, the third 503
in 0.4 seconds, after which it was not asked again). No refused host was contacted. Tiingo's API was not contacted from
this machine (its key is on the server only).

## State, round 4 against now

| Figure | Round 4 (12-08 23:34 UTC) | Now (12-09 02:26 UTC) |
|---|---|---|
| Kept feeds | 240: 121 warmed, 88 on view, 31 named by no rule | 240: 121 warmed, 88 on view, 31 named by no rule |
| Warmed feeds on time | 121 of 121 | 121 of 121 |
| Within cadence 99% of the day | 118 of 121 (3 Polymarket feeds at 80%) | 118 of 121 (the same 3, at 88.8%: 1 late check of 9) |
| On-view feeds failing or empty | 0 | 0 |
| Outside requests, 24 hours | 21,026 to 152 hosts; 7 refused, 43 failed | 35,413 to 167 hosts; 9 refused, 64 failed |
| Yahoo share | 56% (11,678) | 53% (18,849) |
| data-api.ecb.europa.eu | 25 of 31 failed | 44 of 54 failed (16 of 19 in the last hour) |
| Feed monitors | nothing to look at | 198 answers checked for shape, 4 cross-checks; nothing to look at |

Refusals in the day: previous-runs-api.open-meteo.com 7 of 261, cdn.finra.org 1 of 13, tennisabstract.com 1 of 1.
Failures other than the ECB: clob.polymarket.com 4 of 1,298, api.weather.gov 4 of 993, decrypt.co 4 of 11,
mesonet 3 of 259, rss.marketingtools.apple.com 2 of 3, and four hosts with 1.

## Hosts on the refused list that are still read (open owner decision: NOT changed)

| Host | Requests, last 24 hours | Last hour | Refused or failed |
|---|---|---|---|
| mesonet.agron.iastate.edu | 259 | 63 | 0 refused, 3 failed |
| data-api.binance.vision | 45 | 7 | 0 |
| marketdata.theocc.com | 9 | 2 | 0 |
| cdn.cboe.com | 2 | 1 | 0 |
| www.cboe.com | 1 | 0 | 0 |

The gate round 4 added is working: en.wikipedia.org and api.nasdaq.com show 145 and 2 requests in the day (from before
the gate was deployed) and 0 in the last hour. `www.nasdaq.com` (14 in the day, 1 in the last hour) is a different host
from the refused `api.nasdaq.com` and is not on the list; it is named here so the owner can say whether the refusal
should cover it.

## Leftover rows from round 4

| Round 4 row | What it was | This round |
|---|---|---|
| 20. 31 kept copies named by no reader rule | Judged against nothing: "no cadence recorded yet", 21 of them shown as late | FIXED. 27 are copies a collector step writes on its own schedule (news lanes, House index, Fed balance sheet, listing master, short-sale files...). They are now class "step", judged against the max age the daily check already holds for each (source-watch.ts), using the row's own write time where the copy carries none. 4 are dead copies no reader writes (`feed:coin-dev:*` x3, `feed:sweep2-fpi`): retired. Expected after deploy: 0 unlisted. |
| 21. data-api.ecb.europa.eu failing 25 of 31 | Cause not known | FIXED (cause found). The ECB's data service takes about 12 seconds to answer on a slow day; the three readers allowed 8, 10 and 12 seconds, and the rates reader started two ECB requests at once, which the per-host queue serves one at a time, so the second ran out of time waiting. ECB reads now get 25 seconds and go one after the other. A 503 was also seen once: the service is unsteady, so some failures will remain. |
| 9. Coinbase and Kraken board rows carry the read minute as trade time | 93 of 111 coin rows | NOT changed. The honest fix is a label on the row ("read 12:04", not "traded 12:04"), which is board markup that the navigation round (nav2) is rewriting now. Listed for the next round. |
| 10. Three "change" bases in one column | Kraken since 00:00 UTC, Coinbase 24 hours, stocks since the previous close | NOT changed: one basis for the column is an open owner decision (math2). |
| 19. No EIA spot against futures cross-check | 1 pair | NOT built this round. |
| 8 (still not crisp). The price check runs only for an open page | No sweep | NOT built this round. A whole-board sweep is about 1,200 extra price reads a pass against Yahoo, already 53% of all requests: it should wait for the shared quotes job (an unanswered owner decision). |
| 2 (still not crisp). Graded records read unadjusted closes | Owner decision (math3 decision 4) | Open: listed, not changed. |

## Tiingo against Yahoo and Alpaca closes

Not measured: no Tiingo price exists anywhere yet (the store ships switched off, and Tiingo is never asked from a
builder's machine). Once tickers are stored, the comparison is a count of stored Tiingo closes against `closes_daily`
(Yahoo) for the same ticker and day, reported as rates only (research only: no Tiingo figure may be shown). The step
for it is not built; it is listed in the report.

## Still open

1. The rows marked NOT changed above.
2. The failing step behind `/api/health`'s 503 belongs to the bug round (bugsweep3) and was not touched here.
3. previous-runs-api.open-meteo.com refused 7 of 261 requests in the day: its reader's pause handling is worth a look
   in the next feeds round (not a new refusal list entry on this evidence).

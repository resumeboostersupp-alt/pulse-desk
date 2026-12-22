# tabs30 audit, 2026-12-22

Owner: "We must ensure no staleness". Reads: `/api/jobs?timing=calendar` at 13:30 (the brief's), 14:30 and 15:00 UTC,
and `/api/feeds` at 15:00 UTC (both read-only, inside the database window; copies in research-lc/tabs30-reads, outside
the repo). Live checks compared: tabs27-after, tabs29-after (run 51072652219) and tabs29b-after (run 51077434200).

## 1. Why every Macro section was stale

The Macro and Economy pages' outside sections (kv `macro-extra:<section>`, macro-extra.server.ts) had exactly one
writer: a page view. A page answered from the kept copies and, when any was past its time, started the full read after
the answer (tabs26, the host's waitUntil). No collector step, no workflow and no Vercel cron read them. So the figures
were as fresh as the last visit:

| Read (UTC) | What the kept copies said | Why |
|---|---|---|
| 13:30 | nowcast, yields, banks, boe, mortgage, tsa, auctions read 06:23 (426 min, rhythm 30) | no visit from 06:23 until the first live check (the Mac slept; no live check ran) |
| 14:30 | the same sections read 13:32 and 14:11 | the two live checks' page views, nothing else |
| 15:00 | read 14:43 | a live-check page view again |

What macro.yml does instead. The weekday "Macro snapshot" job (POST `/api/jobs?snapshot=macro`) stores FRED readings
for "Where each indicator is now" in `saved_snapshots`. It never wrote a `macro-extra:` section. And when any FRED
series did not answer on the runner, the runner kept the old `takenAt`, the route answered
`ok: true, "not stored: older than the stored copy"`, and the job passed while storing nothing. Now the answer says
`nothing new stored`, names the time of the copy the pages read, its age in hours, and `stale: true` past 48 hours (the
word "unchanged" is kept only for a copy whose content really is the same). It still answers 200, so the job is not red
every weekday; a fail on `stale` is one line in macro.yml for cicd2 if the owner wants it red.

Section by section:

| Section | Source host | Rhythm | Age at 15:00 | Why it was stale | What refreshes it now |
|---|---|---|---|---|---|
| nowcast | www.clevelandfed.org | 30 min | 17 min | page views only | collector, feeds lane, warm job "macro extra", each half hour |
| bls | api.bls.gov | 6 h | 88 min | page views only | same |
| claims | oui.doleta.gov (+ FRED ICSA for later weeks) | 3 h | 40 h; newest week 2026-11-21 | no read has succeeded since 12-20 23:05. If the Labor Department had answered at all (200, even empty, or a timeout), the gather would have stored FRED's later weeks, so it most likely refused (403/429): a refusal pauses the host for a day and is not worked around, by rule. Not proven: the pause and the failed status were not readable from here until this patch | the collector, under the same pause rule. The card and timing=calendar now say the pause or the failed status (`pausedUntil`, `pauseWhy`, `failedAt`, `failedStatus`) |
| yields | home.treasury.gov | 30 min | 17 min | page views only | collector |
| banks | bankofcanada, data-api.ecb.europa.eu, bankofengland | 30 min | 17 min | page views only | collector |
| boe | www.bankofengland.co.uk | 30 min | 17 min | page views only | collector |
| mortgage | www.freddiemac.com | 30 min | 17 min | page views only | collector |
| gas | gasprices.aaa.com | — | never | AAA is a refused host for good (refused-hosts.ts); the reader keeps its refusal and asks nothing | nothing; the card now says AAA refuses and points to EIA's weekly gasoline price in the energy card. No warmed rule, so health does not count it late |
| tsa | www.tsa.gov | 30 min | 17 min | page views only | collector |
| eia | api.eia.gov | 3 h | 3.8 days | api.eia.gov has refused the server since 12-18 (sources3); paused a day at a time | collector, paused; the energy card shows FRED's copy (energyFred) as before |
| stocks | api.eia.gov | 6 h | 4 days | same refusal; FRED does not carry these weekly series (accuracy2) | collector, paused; the card names the refusal and its date |
| auctions | api.fiscaldata.treasury.gov (+ TreasuryDirect from the Rates store) | 2 h | 88 min | page views only | collector |
| releases | apps.bea.gov | 6 h | 88 min | page views only | collector |
| energyFred | api.stlouisfed.org | 3 h | 88 min | page views only | collector, only while EIA's own prices are not fresh (on-view rule in health, so it is never called late when EIA is back) |

How it works now. feed-classes.ts lists twelve `macro-extra:` sections as warmed feeds (job "macro extra", feeds lane,
40 s budget); `macro-extra:` is a section prefix in feed-cadence.ts, so `/api/feeds`, `/api/health` and the header chip
judge them by wall-clock age like every other warmed feed (`:tried:` marks are not copies). A kept copy carries its read
time in ms (`at`), and a refusal writes `pausedAt` on it, so health says "paused", not "late". A page view reads the kept
copies only and asks no source at all, during or after its answer; a copy past its rhythm says when it was read, its
rhythm, and why it is still old: the host's pause and until when, or the collector's last failed read with its HTTP
status, or "due; the collector asks again within half an hour". Since pages no longer trigger reads, Macro no longer
asks again 15 s after loading, so its cards no longer change under the reader.

New hosts in the feeds lane (lanes.ts): oui.doleta.gov, www.clevelandfed.org, www.bankofcanada.ca, www.bankofengland.co.uk,
www.freddiemac.com, www.tsa.gov (shared with the bets lane's question readers, owner feeds) and data-api.ecb.europa.eu
(added to its shared lanes). No new schedule and no workflow change: the collector already runs at :07 and :37.

## Every other kept section (from /api/feeds at 15:00 UTC, 442 kept copies)

| Class | Count | State | Writer |
|---|---|---|---|
| warmed | 158 | 151 on time, 6 paused after a refusal, 1 late | the collector's warm steps, each half hour |
| step copies | 27 | all within their limits (1 paused) | their collector steps |
| on-view | 257 | 255 ok, 2 paused | a page view by design: per-coin daily candles (181), chain figures (44), OKX history (15) and tapes (15), the News page's own quotes, and Polymarket's closed markets (read when the "resolved" fold is opened; last opened 12-12) |
| macro-extra (not yet in /api/feeds) | 14 | above | page views only → the collector (this patch) |

The not-ok ones:

| Key | Rhythm | Last read | State | Why |
|---|---|---|---|---|
| weather-live:ncei | 6 h | 12-20 19:37 | late | www.ncei.noaa.gov is slow or failing for the collector too; the Weather page waited for it (below) |
| feed:eia-weekly, feed:s4-eia-retail, feed:sweep-eia930 | 6-12 h | 12-18 20:33 | paused | api.eia.gov refusing since 12-18 |
| feed:commod-eia-days, feed:commod-eia-petroleum | 6 h | 12-20 / never | paused | www.eia.gov history pages (refused host) |
| feed:commod-prices | 30 min | 12-22 13:56 | paused | a host in its job refused today; its other sections show their kept copies |
| feed:coin-history:ETH, feed:news-moves | 30 min | — | paused (on-view) | OKX / quote host pause |

Stored page answers (kv `page:*`: weather, economy, politics, props, NFL, context, catalysts, plays, holds-up, ranges,
bet records, congress) are written by the collector's "page answers" step when due; a page view of a stale one refreshes
it behind the answer as well. Not page-view-only, so unchanged.

Not kept at all: the Crypto tab's mood block (alternative.me's index and bitbo's fund flows, loadCryptoMood) is read
inline by a page view with half an hour in one server's memory, never stored. Left for the next round (below).

## 2. What tabs29 broke

| Live check | Cause | Change |
|---|---|---|
| undervalued phone 0.152, wide 0.136 (both runs) | the lead was set one effect after the list arrived, so for one frame `hold` was false and its place was let go, then taken back (-56 px then +56 px wide) | the lead is worked out in the same render as the list; the last default lead is kept while a filter is on |
| macro/all wide 0.128 (tabs29b) | not the stale sections: the Macro lead's loading line was one line and its answer two, so everything under it moved 23 px | the sentence holds two lines wide, four on a phone, loading or not |
| weather/all wide 0.096 (tabs29b) | the "where our forecast and the crowd differ" line arrived with the cities, 64 px under the sentence | its place is held (3 rem wide, 4 on a phone) |
| futures/more wide 0.148 (tabs29b) | the funds table (CFTC) replaced a one-line "Reading…" with a 280 px table at 1.1 s | the block holds 17 rem while it reads |
| commodities/lanes wide 0.111 → 0.018 | came and went; Marketstack's fold landing either side of the screen edge | none |
| weather/ladders 9.4-11.0 s (was 1.9) | the station reports' server answer took 8.2 s (fn a95513cc, 0.28 s before): the page read every due source itself with a 12 s budget, and NCEI is late in health too. No code change since tabs27 | a page view waits 2 s at most for a due source; a slower one shows its kept copy with its read time and says it was slow. The collector still reads each section every half hour with 12 s |
| screener/unusual phone 36,962 px (was 12,628) | "New buys today" drew all of its up to 200 rows open on a phone (24,279 px) | a phone starts with ten, then "Show all"; the session movers list likewise |
| kalshi/markets phone 13,834 (8,991) | the tested picks list drew every pick on a phone (3,937 px) | a phone starts with three |
| bets/markets phone 19,968 (14,839) | the "same question on both exchanges" rows of that hour; tabs29b measured 11,967 with no change | none |
| live/now wide 3.6 → 6.6 s, live/movers wide 5.1 → 7.1 s | measurement, not slower answers: tabs29's lead counts stocks up and down "so far", so the page changes with every batch of prices and "settled" is the last batch (the slowest site request is still about 0.9 s); on live/movers the last change was a "10 s ago" label ticking | none |

## 3. Still slow, not changed this round

live/now phone 5.6 s, markets:index phone 5.5, markets:coin wide 5.5, markets:stock 5.0-5.4, markets wide 5.3; Kalshi
record 1.42 s and picks 1.18 s on the server; Congress "summary, built" 675 ms cold. Each is one reading, and the
staleness work came first. Deliberately skipped as lower value: the SITM union rule (brief: the next ratings round).

## What the live check should show after this ships

- `timing=calendar`: within an hour of deploy every section but claims, eia, stocks and gas inside its rhythm, written
  at :0x or :3x minutes (the collector), not at live-check times; claims, eia and stocks each with `pausedUntil` or
  `failedAt`/`failedStatus`.
- `/api/feeds`: 170 warmed feeds; the macro-extra ones on time except claims/eia/stocks (paused, or late if the Labor
  Department fails without refusing).
- Shift under 0.1 on undervalued (phone and wide), macro/all, weather/all, futures/more.
- weather/ladders data under about 3 s; screener/unusual phone well under 12,628 px; kalshi/markets phone under 8,991 px.
- The header's warmed-feed chip may name a macro section (claims or stocks) as late or paused: that is the staleness it
  used to hide.

## Not verified

- Nothing ran on the deployed server: the warm job, the new card lines, timing=calendar's new fields, and the 2 s
  Weather budget are verified by tests only.
- Why claims stopped (refusal vs failure) is inferred from the code path; timing=calendar says it after deploy.
- Heights and shifts are not measured locally (no browser on this Mac); the holds are sized from the live check's dy.

## Left, and why

- Claims while the Labor Department refuses: FRED's ICSA would fill it, but using it because DOL refused is switching
  host on a refusal. Reading ICSA from FRED as the section's own source, refusal or not, is an owner decision.
- The Crypto mood block (not kept; a page view reads two hosts inline): the same treatment as Macro, next round.
- weather-live:ncei late for two days: the collector's reads fail or time out too; needs a look at NCEI's answers.
- macro.yml failing on `stale`: a workflow line for cicd2, if the owner wants a red run then.

## Changelog lines (for the integrator)

- fix: The Macro tab's outside figures (inflation nowcast, yields, central banks, mortgage rates, air travel, Treasury auctions, release dates) are read by the site's own collector every half hour, so they are no longer as old as the last visit; before, a quiet night left them seven hours old. (tabs30-a)
- fix: A Macro card showing older figures now says when they were read, how often they should be, and why they are still old: the source refusing (until when), the last failed read and its answer, or a read due within half an hour. (tabs30-a)
- data: The Macro tab's sections count on the health page like every other kept feed, so a late or refused one shows there. (tabs30-a)
- fix: The weekday Macro snapshot job says when it stored nothing new and how old the kept copy is, instead of passing as "older than the stored copy". (tabs30-a)
- fix: Undervalued, Macro, Weather and Futures no longer jump as their first lines and the funds table arrive. (tabs30-b)
- fix: On a phone, the Screener's new buys and movers and the Kalshi picks start with their first rows and a "Show all". (tabs30-b)
- fix: Weather's station reports answer in about two seconds at most; a slow source shows its last copy with its time instead of holding the page for ten. (tabs30-b)

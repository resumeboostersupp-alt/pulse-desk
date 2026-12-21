# fresh1 round 2: no staleness, 2026-12-21

Owner (2026-12-21): "We must ensure no staleness". The earlier fresh1 round (2026-12-14) is in research/fresh1-audit.md.
Ages per tab, before and after: ages.md in this folder. All reads were the public `/api/health?detail=1` and
`/api/feeds`, plus the Bearer status routes, at 2026-12-21 05:19 to 06:05 UTC.

## What the owner can now trust

- Every tab's main figure carries an age chip coloured from its source's cadence. A test
  (src/lib/fresh1-chips.test.ts) fails when a tab in the freshness map has a main figure with no chip.
- A figure more than two of its own cadences late (two closes missed for a once-per-close store) raises a red item on
  the health report and the nightly check, naming the source and the tabs it stands behind.
- A paused source shows as paused with its age, never as "late" and never worked around.

## The staleness alarm

- `staleAlarms` (src/lib/tab-freshness.ts) reads the same blocks the tab dots do. Each block now says how many
  cadences old it is (open market time only), so the alarm never fires for a closed market over a weekend.
- `/api/health?detail=1` returns `tabFreshness.alarms` and `alarmText`. The health report (site-health.ts) raises one
  red `stale:<id>` item per source, which opens a GitHub issue. It is left out when that source's `fresh:<id>` item
  is already red, so one cause raises one issue.
- The nightly check has item 13, "stale-figures": red with the alarm's sentence, green when none, amber when the ages
  could not be read. It reads the same ages (src/lib/tab-freshness.server.ts).
- Threshold: amber starts past 1.5 cadences, red past 3.5, and the alarm sits between at 2. The owner hears before a
  tab turns red.

## Late sources, worst first

| Source | Before | Cause | Fix |
|---|---|---|---|
| feed:commod-shock-news (the 1 collector step past its limit) | 6 d old, limit 2 d | news.google.com has been held since 2026-12-15 after a 429. The heartbeat was written only when a source returned matches, and the news pipeline had none in a quiet week. | The heartbeat moves on every run that read a source; an empty pipeline answer is a good read. While Google is held it carries `pausedAt` and the hold's reason, so it shows as paused with its age. Google is not asked; no other host was tried. |
| Kalshi list (bets:kalshi) | 40 to 85 min old, cadence 30 min, shown as fresh at 40 | Two causes. (1) src/lib/bets.server.ts skips a refresh when the newest row of either venue is under 30 min old. Runs about 30 min apart often find 29 min and skip ("bets fresh", 05:10 UTC), so the list refreshed about hourly. (2) Kalshi refused the server at 05:28 (429), a real pause. | Tolerance: half a cadence of grace (45 min) matches the window schedule, so 40 min reading as fresh is by design; 53 min read amber. The skip is bets10's file, so it is not changed here. The fix, for after bets10 lands: skip only when the newest row is under 20 min old (the same window), per venue. The alarm now names the list when it passes 60 min. |
| commod-curve shape finding (05:08 UTC) | 12 of 30 curves gone for 2 h | A partial read: 18 of 30 markets answered and the kept copy was replaced by the 18. The market list has not changed since 12-14. | A market this read missed keeps its earlier curve, marked "kept from an earlier read" in amber, while its prices are under 6 days old (`keepMissingCurves`). |
| bls-dates-fred (98.0%) | 24 runs "not read this time" | FRED's empty answers were counted as failures before sources3's fix (12-20). | Already fixed on main. The late samples are ageing out of the 24 h window. |
| nws-alerts, commod-cftc, commod-eia-gas, commod-fao, commod-real-yields, commod-wasde, sweep-cpc-nino (each 97.9%, one late sample) | one late half-hour each | One collector run in the day ran out of time before any step ("skipped: out of time (0.0 s left)"). Missed and late scheduled runs belong to cicd1. For a 7-day feed (commod-fao) to read late from one missed run, its kept row must have been replaced. loadFeed saved an empty row when the kv read itself failed and then the source failed. | loadFeed no longer saves over a row it could not read. Each feed under 99% now lists the times of its late samples (`lateAt` in /api/feeds), so the next one can be matched to its run. |
| world-holidays (HK, Taipei, Mumbai) | due: Taipei read 2027 only, Mumbai 2026 only | TWSE's open API moved to 2027 and dropped 2026. NSE has not published 2027. | The builder also reads TWSE's own year page (www.twse.com.tw, which is not refused), so Taipei's 2026-12-25 is a holiday again. HK runs through 2027-12-31 from HKEX. Mumbai stays 2026 only, and is never guessed. Each list records the day its calendar last answered. A world price outside a list's years says "holidays not yet published". The repo-files check reads the Mumbai list as "due, waiting on NSE" while the builder asked within 8 days, and as stuck after that. Rebuilt on GitHub (repo-files.yml, only=holidays, run on this branch). |

## Paused feeds (never worked around)

| Feed | Host | State | Replacement |
|---|---|---|---|
| feed:commod-eia-days, feed:commod-eia-petroleum, feed:eia-weekly, feed:s4-eia-retail, feed:sweep-eia930 | www.eia.gov, ir.eia.gov, api.eia.gov | paused after refusals; shown paused with age | None allowed: EIA's other hosts are the same source, and switching to one is switching host. FRED carries some EIA series (petroleum-fred). Listed for the owner. |
| feed:coin-history:ETH (on view) | OKX | paused | Coinbase candles already feed the coin pages. Not switched on a refusal. |
| feed:commod-shock-news (Google News part) | news.google.com | held since 12-15 after a 429 | The site's own news pipeline is read on every run. |
| Standing refusals | api.nasdaq.com (403 since 12-08), SEC (paused), federalregister.gov (403), Marketstack (429 pace) | unchanged | none |

## Age chips

AnswerLine shows the session chip when its "as of" names a close. Board, Strategic, Under $10, Explosive, Buying
windows, Catalysts (This week and Upcoming), My desk (a stored close shows its session chip, a board price its age)
and the daily health panel gained chips. The test maps every tab in TAB_SOURCES to its main component and fails when
none of the main figure's chips (ReadAt, SessionAsOf, FreshChip, Freshness, QuoteAge, a LiveQuote that shows its age,
a header with `at=`, or an AnswerLine naming a close) is there.

## Cadences tightened

None this round. The Kalshi and Polymarket lists already run on the 30-minute collector, and the effective hourly
refresh is the skip described above (bets10's file). A cadence under 30 min would need more collector beats than
the half-hour schedule has. Kalshi's whole list already takes four or five passes (bets.server.ts).

## Owner decisions

- None needed for keys or accounts.
- EIA: the five EIA feeds stay paused while EIA refuses the site's server. Whether to ask EIA for access is the
  owner's call. This round does not work around the refusal.

## Skipped, low value

- A per-chip test for every secondary card. The test covers each tab's main figure, as the brief asks.
- Re-reading the 20:27 UTC run that stamped commod-cftc, wasde and cpc-nino outside the DB window: cicd1's area.

## Changelog line

"The data-health report and the nightly check now name any figure more than two of its own update intervals late,
and every tab's main figure shows how old it is." (src/lib/changelog.ts, 2026-12-21)

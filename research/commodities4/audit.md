# commodities4: the Commodities tabs (owner 2026-12-20: "upgrade our commodities tabs")

Branch builder/commodities4 on main 814ab6f6 (first cut from b78ede2c, rebased after tabs19 merged). No migration, no
new feed key, no new outside host, no register entry (no new signal or test of an edge). changelog.ts is changed by
etherscan1 and bets9, so the changelog lines are at the end of this file for the integrator.

## Evidence read first

- Live check 50677196130 (build c76094aa, 20:58Z): every Commodities view settled in 2.0-3.95 s (cards@wide 3.95 s is the
  slowest); Futures views 5.2-6.6 s. Overview table, 30 rows x 12 columns: cocoa's row had a price and every change
  blank with no reason; the Curve column read "Backw. -20.7%" (natural gas), "Contango +14.8%" (heating oil), "Flat
  +16.0%" (RBOB), "Contango +5.3%" (live cattle) and so on.
- /api/feeds (cron secret, 23:36Z): feed:commod-eia-petroleum paused after a refusal, lastRead null (never read);
  feed:commod-petroleum-fred "its last 42 reads (on a page view) failed", lastRead null; feed:commod-eia-days paused;
  feed:eia-weekly (api.eia.gov) paused since 12-18; Gold-API, CFTC, WNGSR, WASDE, Treasury, FAO, Pink Sheet all ok.
- /api/jobs?macro=fred (the server's own FRED key, 23:40Z): WCESTUS1, WGTSTUS1, WDISTUS1, WPULEUS3 all "missing";
  GASREGW and DCOILWTICO answered (500 and 480 points). A second batch of 16 candidate ids (WCRSTUS1, WTTSTUS1, Cushing
  W_EPC0_SAX_YCUOK_MBBL, ...) also all missing. FRED does not republish EIA's weekly stocks: sources3's backup could
  never fill.
- Live check macro/all table "Oil and fuel in storage, weekly": 422.5 / 226.3 / 113.3 million barrels with week changes:
  the Macro tab's own reader (api.eia.gov, macro-extra.server.ts) holds EIA's own figures for the newest week.
- /api/jobs?marketstack=asof&series=commodity: 10 stored rows, all for 2026-12-18 (first stored 2026-12-20; none
  earlier). Against the tab's closes for the same session: corn 441.25 = 441.25, cotton 91.82 vs 91.81, gasoline
  2.4526 vs 2.4525, platinum, sugar, wheat equal; soybeans 1,271.25 vs 1,269.00 (0.18%); Brent 90.02 vs 87.80 (2.5%),
  coffee 286.30 vs 279.30 (2.5%), aluminium 2,744.2 vs 2,814 (COMEX; Marketstack's is likely LME).

## Built (ranked by value)

### A1. Weekly petroleum: EIA's own figures again, with when and since when (patch a)
- Cause: EIA's history pages refuse the site and the FRED backup asked for series FRED does not carry, so the block
  and the crude / gasoline / heating oil cards' stock facts were empty, and every page view made four failing FRED
  requests.
- Fix: loadPetroleumBest (commodities.server.ts) no longer asks FRED. While EIA's history pages are not current it reads
  the Macro tab's kept copy of EIA's API (kv macro-extra:stocks and its api.eia.gov pause: one kv read, no request, no
  other host; petroleum-kept.ts) and shows crude, gasoline and distillate for the newest week with the change on the
  week before (only when exactly seven days apart). The note says: the week, EIA's usual publication time for it
  (Wednesday after the week ends, 10:30 a.m. ET), when the site got it, since when EIA's history pages have refused,
  whether EIA's API is refusing too, that the five-year range, year-ago, Cushing and refinery use are empty, and that
  FRED has no copy. The page's as-of line judges it on a week (a weekly report), not six hours.
- Cards: a stock fact with no five-year figures reads "-2.10 M on the week (no five-year or year-ago figures in this
  copy)" instead of a row of dashes; the table's empty 5-yr cells show one dash.
- data-status registry: "petroleum-fred" replaced by "petroleum-kept" (kv macro-extra:stocks); lineage crude-stocks the
  same. petroleum-fred.ts kept only for eiaOwnCurrent (marked NO LONGER READ).

### A1b. A refusing source says since when (patch a)
- feed-cache.server.ts: the store keeps refusedSince, the first refusal since the last good read (a copy paused before
  this field existed starts at its pause; a good read ends it). FeedView.refusedSince carries it; the Commodities
  sources list says "refusing the site since ..." on every refusing feed.

### A1c. The Curve word matches its number (patch a)
- The overview's Curve word came from the next month against the front and its number from the month a year out, so
  they disagreed on 8 of 30 rows (RBOB, heating oil, natural gas, cotton, cocoa, live cattle, steel, Class III milk on 2026-12-20). curveWords (commodity-overview.ts): with a month a year out the word is that roll's
  sign (positive = backwardation, under 0.5% a year = flat) and the next month's shape is named under it only when it
  reads the other way ("Contango -20.7%" / "next month backw." for natural gas); without one the word says "next
  month". Signs were checked: roll yield = (front / later - 1) x 12 / months apart; positive when the later month is
  cheaper; gold -5.0% (contango, normal carry) and WTI +16.5% (backwardation) read right.

### A2. Spot gold and silver on the Commodities card (patch a)
- "Spot and future" asked only the Pyth stream, which has sent nothing since Pyth refused the site's key (2026-12-14),
  so spot and the future-spot gap were blank. It now uses Gold-API's spot (the same backup as the Live strip and the
  market pages, useSpotBackup) while Pyth sends none, labelled "Spot (Gold-API, backup)" with its read time.

### B1. Every close checked against a second stored source (patch b)
- commodity-second.ts: each market's last close against Marketstack's stored daily price for the same New York session
  (marketstack_asof, newest ten days, one query in loadCommodities; no outside request). One line under the overview:
  "Second source: Marketstack's stored price for Dec 18 agrees within 0.5% on 7 of 10 markets; apart: Brent ...,
  coffee ..., aluminium ...", with the caveat that Marketstack does not name the contract month or exchange. Neither
  figure is replaced.
- Cocoa-type rows: a row with a price and no changes says why on the row ("no changes: too few daily closes", or
  "Yahoo's daily closes are off its price").

## Tests (failing first)
- src/lib/commodities4.test.ts (run by scripts/commodities4-suite.test.mjs; 8 tests). failing-first-a.log: the file
  against the old code (petroleum-kept.ts, curveWords, refusedSince absent: fails). failing-first-a2.log: the old
  loadPetroleumBest with EIA refusing, FRED answering "series does not exist" and the Macro copy present: no figures,
  four api.stlouisfed.org requests. secondSourceCheck and emptyWhy did not exist before B1.
- petroleum-fred.test.ts: its FRED loader tests replaced by "FRED is never asked, even with a key".
- Touched suites, normally and under scripts/clock-ahead.mjs: 202 of 202 pass (commodities, commodities3,
  commodities-round2, lineage, display-spec, data-status registry and run, feeds-health, feeds3, feeds4(.server),
  read-clock, sources3, spot-metals, fed-money, nfl-data, smalldeals, test-list). Every time in the new tests is injected.
- CI: run 50697057280 on 961db8d2 (A1+A2) green. Patch b's run: see the hand-back.

## Not done, and why
- Five-year range and year-ago for petroleum, Cushing, refinery use: need EIA's history (www.eia.gov refuses; api.eia.gov
  refuses since 2026-12-18). ir.eia.gov/wpsr carries the same tables, but asking another of EIA's hosts after a refusal
  is the "never switch host" rule: OWNER DECISION (yes/no to reading ir.eia.gov/wpsr for the weekly petroleum tables;
  the tab already reads ir.eia.gov for natural gas storage, which predates the refusal).
- CFTC "vs the 5-year range for that week": the tab shows the change on the week and the 3-year percentile from the
  same weekly rows; COT has no seasonal "same week" convention, so no 5-year band was added (low value).
- GC=F -1.52% vs MGC=F -0.98% on the Futures board at the same price 3,677.90: two different prior closes for the same
  front month. Needs both series' bars from a stored read to tell which; not diagnosed (futures-prior.ts rule). For the
  integrator's next accuracy check.
- Futures pages settle 5.2-6.6 s: the live check's last growth is the stream sentence changing at about 5.6 s ("85 of
  the 134 rows here ride the live stream" -> "All 134 rows ..."), not data; the board's figures are drawn by about 3 s.
  The fix belongs in desk.tsx tabStreamNote (show the split only once the subscription stops growing) or in the live
  check's settle rule. Not built (desk.tsx was tabs19's while this started; low value against the risk).
- feed:commod-petroleum-fred keeps its kv row with 42 failures, so /api/feeds still lists it "failing" until it is
  classed retired: feed-classes.ts is etherscan1's. INTEGRATOR: in feed-classes.ts change
  `v("feed:commod-petroleum-fred", ...)` to `r("feed:commod-petroleum-fred", 6 * HOUR, "FRED carries none of EIA's weekly
  petroleum series (commodities4); the Commodities tab reads the Macro tab's kept copy of EIA's API instead")`, and drop
  its source-watch FEED_MAX_AGE_HOURS entry (source-watch.ts, also etherscan1's) and its read-clock.ts line.
- The Macro tab's "stocksFred" backup (macro-extra.server.ts FRED_STOCKS) asks FRED for the same three missing ids on
  each Macro view while EIA is not fresh; it can never fill. Not this builder's tab: drop FRED_STOCKS / stocksFred there.
- Commodities cards@phone height (26,927 px): left alone (tabs16's layout). strategic/companies 8.3% empty: Strategic
  is tabs19's area.
- Signal column: the shared indicator rule's reading (signals-today.tsx, shared with every tab); its header already says
  "Not tested yet" and the page line "none has shown an edge after costs yet". No commodity-specific BUY/SELL or lean
  exists to relabel, so no register entry was needed.

## Skipped as low value
- A per-row "checked" mark for the second source: one line naming only the gaps carries the decision with fewer words.
- Re-reading Yahoo from this Mac to settle Brent/coffee: Marketstack does not name its contract, so a third read would
  not decide which is "right"; the line says so.

## Changelog lines (for src/lib/changelog.ts, one release, kind "fix" unless noted)
- fix: Commodities › Weekly petroleum shows EIA's own crude, gasoline and distillate stocks again (newest week and its change), from the Macro tab's kept copy of EIA's API, with the week, EIA's publication day, when the site got it and since when EIA has refused; the FRED backup is gone because FRED does not carry these series.
- fix: Commodities › Every market at a glance: the Curve word now describes the same months as its number (the month a year out), with the next month's shape named only when it reads the other way.
- feature: Commodities › Every market at a glance checks each last close against Marketstack's stored price for the same session and names the markets more than 0.5% apart.
- fix: Commodities › gold and silver cards: Spot and future shows Gold-API's spot, labelled as the backup with its read time, while the Pyth stream sends nothing.
- fix: Commodities: a source that refuses the site says since when on the sources list, and a row with a price but no changes says why.

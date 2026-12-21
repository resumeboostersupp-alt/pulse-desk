# audit1 results (2026-12-21)

Reads: `/api/collect?only=audit1&family=…` on build 3f7b18d7, 2026-12-21 05:05Z–05:09Z (DB window, cron secret, read only).
Also used: the nightly reconcile (`reconcile-p6.json`, 03:31Z), pipeline6's `fill-audit` and `day-quotes-audit` (03:32Z), and
`family=symbols` for the stocks named below. The `formulas` family and audit1 b's fixes ship with patch b, so their
first read waits for that deploy (see "After deploy").

## Totals

| | |
|---|---|
| Datasets checked | 22: 17 tables (closes_daily, screen_days, price_points, price_adjustments, universe_names, screener_rows, marketstack_eod, marketstack_splits, marketstack_dividends, dividend_profiles, dividend_marks, value_rows, short_interest_reports, bets, bet_marks, bet_results, estimates) and 5 kv copies (day-quotes, dividends-view, board-quotes, after-hours-scan, data-quality, through the reconcile and pipeline6's audits) |
| Checks | 44 row checks (7 families) + 8 reconcile kinds + 2 pipeline6 audits = 54 run; plus 2 SQL and 12 stored-copy formula recomputes in patch b (not yet run on the server) |
| Rows checked | 7,521,615 by the row checks; 9,493 pairs by the reconcile; 5,246 day quotes |
| Rows flagged | 64,678 by the row checks; 296 by the dividend reconcile; 4 by the day-quote audit |
| Real errors found | 501: 278 false dividend disagreements, 18 impossible dividend marks, 5 bare extreme yields on Undervalued, 74 pre-close scan closes, 115 day returns over a missing session (none of these 115 is fixed here), 10 Marketstack closes from the wrong listing, 1 bad live coin price |
| Fixed at the source, or ruled out by rule | 301: 278 + 18 (amendment first) + 5 |
| Left, with a reason | 200 errors (74 + 115 + 10 + 1), plus the store-level findings in the table (sessions missing from 232 stocks' runs, an almost empty split store) |
| The rest of the flagged rows | Marketstack source quality of an unshown second source (3,561: closes outside the day's range, holiday bars, foreign repeats), and rows where the check's rule did not fit the data (FINRA floors days to cover at 1; real sub-penny OTC prices; backfilled study rows; real specials and crashes). Each is named in the table |

## The table

| Dataset | Check | Rows checked | Flagged | Examples | Cause | Fix / verdict |
|---|---|---|---|---|---|---|
| kv dividends-view vs marketstack_dividends | dividend-amount (reconcile) | 1,999 | 296 → 18 | HBM 0.007 vs 0.01; ABEV, AG 0.014 vs 0.01; MMLP 0.005 vs 0.01; MTR 0.025 vs 0.02 | Marketstack stores amounts under a cent rounded to the cent (278 of the 296) | **Fixed (patch a)**: `centRounded` counts a whole-cent Marketstack amount within half a cent as the same payment (`agreedBy`). The 18 left each carry a cause (below) |
| same | dividend-amount, still apart | 18 | 18 | UBS 1.102 vs 0.55, NOAH 1.381 vs 0.69 (two payments on one ex-day); DAC 1 vs 6 (6x); CMBT, SHG, WF, PKX, DB, ZGN (Marketstack 10-40% lower); BAP 14.276 vs 1.46, AU 0.71 vs 1.3, ELPC 0.199 vs 0.11, CBSH, GRFS, EMBJ, RCI, HMC, SCCO (unexplained) | UBS/NOAH: Marketstack's stored history from before pipeline6's `oneRowPerExDay`. Foreign payers: Marketstack's amount is net of withholding or in another currency (ratio 0.68–0.75); the tab's Yahoo USD gross is the shown figure | **Left**: UBS/NOAH correct themselves on the listing's next history read. The foreign and unexplained cases are named in the nightly result (`causes`). The tab's figure is the one shown, and Marketstack's dividends stay unshown (its gate fails at 5.37%) |
| dividend_profiles | splits applied (integrator's question) | 1,999 pairs | 0 split cases left | BGMS, YARW, HTCR, ALIT, LFT, MKZR, RC, SDEV, ICON, HDB are gone from the apart list | pipeline6's `onTodaysBasis` reads `dividend_profiles.splits` | Verified: the splits are filled and applied |
| dividend_marks | marks-impossible | 2,096 | 18 | PARA 58,997%, GMEX 16,016%, SLTE 1,041%, RBNE 714%, OPNW 464%, AVZO 427%, VISN 398%, NLOP 261%, AIV 224%, YARW 140%, ABR 102%, DOMH 92%, IEP 86%, HIHO 81%, TORO 78%, AD 62%, OXLC 58%, AIOK 51% | December's marks were written on 2026-12-01..19, before pipeline4's yield guard reached the table on 12-20 (one-offs, payments on a later share basis, crashed prices) | **Ruled out by rule, amendment first**: register `2026-12-21-audit1-dividend-marks-impossible-excluded` (commit b1, alone), then `dividend-marks-rule.ts markImpossible`. Rows kept unchanged (insert-only). The first cohort (holding month 2027-01) would have put them in P1 |
| value_rows | value-yield-high | 2,290 | 5 | SUPN 25.5% (one 8.13 payment), AD 57.5% (specials), TASK 36.6%, ETD 33.1%, UWMC 28.6% | Undervalued showed the Dividends tab's trailing yield bare. The tab itself marks yields of 25%+ "check the figure" | **Fixed (patch b)**: `value/dividend-yield.ts`. An extreme yield is not shown, and the cell gives the reason. A special year shows the regular yield. New hourly rule `value-rows/yield-unchecked` |
| closes_daily vs screen_days | closes-vs-screen | 46,879 | 74 | BRK-A 2026-11-30: scan 867,565.10, kept 860,800 (the official close; Marketstack agrees); RVT 16.77 vs 16.72; FORTY 131 vs 129.23 | All on 11-27..12-07. The scan's backfill rows are written `on conflict do nothing`, so the first, pre-close read of a session is kept | **Left (ingest, pipeline7)**: let the backfill update a row when the newer answer covers the whole window. That changes registered tests' inputs (screen_days), so an amendment goes first. New hourly amber rule `screen-days/disagrees-with-closes` |
| screen_days | screen-ret1 | 46,958 | 115 | AADX 12-17 ret1 +2.8% vs +1.4% from its two stored closes (Yahoo's answer lacked 12-16 at scan time); AHCO 12-08 −3.0% (12-07 missing) | `metricsAt` counts by array index, so a session missing from Yahoo's answer makes ret1 (and ret5, ret20, z, high63) span an extra session. The backfill never rewrites it | **Left (ingest, pipeline7)**: skip or re-measure a day whose previous bar is not the previous NYSE session; an amendment comes first (screen_days feeds registered tests). New hourly amber rule `screen-days/ret1-vs-closes` |
| closes_daily | closes-gaps | 2,470 stocks | 232 | KMTS, ELC, PLBL, ENIC, AMH, CMBT, MPT, ESAB: 60–61 of 62 sessions | Same Yahoo answers with a missing session (the long store keeps what the answer held) | **Left (ingest, pipeline7)** |
| closes_daily | closes-step-no-cause | 1,215,467 | 17 (review) | ABVX 10→68.6, BMNR 4.27→33.9, BULL 13.25→62.9 (real, 2025); EMBJ 78.73→18.9 on 2026-11-17 | Real moves, except EMBJ: an ADR ratio change that neither split list holds (EMBJ also reads 1:4 in the dividend pairs) | **Left**: EMBJ's basis change needs a `price_adjustments` row (ingest). The real moves are not errors |
| closes_daily | not-session, future, placeholder, stale | 1,215,467 each | 0 | | | Clean: no ET/UTC session-day errors |
| screen_days | not-session, impossible, step-no-cause | 46,958 each | 0 | | | Clean |
| price_points | points-step | 101,709 | 1 | TON-USD 0.00147 at 20:02Z then 0.9301 at 20:18Z on 12-02 | One bad live coin print | **Left (ingest)**: 1 row |
| price_points | points-impossible | 101,709 | 0 | | | Clean |
| price_adjustments | adjust-duplicate | 1 | 0 | | The site's split store holds **one row** | See the marketstack_splits row |
| marketstack_splits vs price_adjustments | ms-splits-vs-adjustments | 123 | 122 | MLI 2:1 2026-07-01, COKE 10:1 2025-05-27, CLBK 2.2; also MOD 1.086, WDC 1.323, J 1.01 (spin-offs or distributions, not splits) | `price_adjustments` is almost empty. closes_daily is still on one basis through its own `adj_factor` (no unexplained step on MLI or COKE) | **Left (pipeline7)**: decide whether `price_adjustments` should be filled, or the swing grader and `screen-days/jump-no-split` should read `adj_factor`. That rule is blind while the table is empty |
| marketstack_eod | ms-eod-vs-closes | 20,809 | 10 | AMX 1,100.88 vs 24.71 (pesos); RCI 301.36 vs 35.11; WEX 5,370.55 vs 180.32; SITM 3x for 5 sessions | `marketstack_queue` maps these to another listing (a foreign line, or another class) | **Left (ingest)**: Marketstack closes are compared only, never shown. The nightly reconcile covers 469 most-traded tickers |
| marketstack_eod | ms-eod-impossible | 188,659 | 17,094 | 2,763 closes outside the day's low–high (MQY 10.32 under a 10.345 low; BRK.A 860,800 under 862,940); 14,331 at or under $0.001 (GDHG 0.0008 on 58M shares) | Marketstack's close is the official close while its range is consolidated. The sub-penny rows are real OTC and foreign prices | **Left**: source quality of an unshown second source. The sub-penny rows are not errors |
| marketstack_eod | ms-eod-not-session | 188,659 | 341 | BIOX, IBEX, AGFAF on 2026-11-26 and 2026-09-07 | Marketstack writes bars on US holidays for OTC and foreign listings | **Left**: unshown. universe_names holds 0 non-session days |
| marketstack_dividends | ms-div-near-duplicate | 114,010 | 457 | 1299.XHKG, BMW.XETRA, INFY.XNSE: one amount on two ex-days a day apart | Marketstack repeats foreign payments | **Left**: foreign, unshown |
| marketstack_dividends | ms-div-dates | 114,010 | 3 | LU, ABND, AHYB: declared after the ex-day | Source dates | **Left**: 3 rows, unshown |
| dividend_profiles | div-event-yield | 89,355 | 113 (review) | WULF 5 on 15.05 (2021), CBIO 143 on 55, GEN 12 (2020), QXO 26.18 | Real specials and liquidation payments | Not errors. The tab marks them (special or extreme trap), and the page guard (pipeline4) keeps yields over 200% off it |
| dividend_profiles | currency, duplicate, impossible, stale | 89,355 / 5,276 | 0 | | | Clean: every Yahoo dividend listing is quoted in USD (BAP too) |
| universe_names | universe-impossible, universe-step | 32,904 / 30,387 | 2,152 / 33 | CGAM, TRBO, URYL at $0.0001; CSBI 0.0051 → 0.0999 | Real sub-penny OTC prices and their tick-size moves | Not errors (OTC, browsing only). TROO is in the day-quote row below |
| universe_names | not-session, vs-closes | 25,990 / 2,465 | 0 | | | Clean |
| screener_rows | screener-vs-universe | 25,985 | 538 | ORPEF 14.22 vs 11.42; NEOVW 0.211 vs 0.30; SLOIY 62.09 vs 60.80 (all 2026-12-18) | Rows built from an earlier read of the same session (490 of the 538 are yahoo-wide OTC/foreign reads) | **Left (pipeline7)**: the Screener's builder should rebuild a row when its listing is re-read for the same session. Build times are not on any route from here |
| screener_rows | screener-impossible | 25,998 | 0 | | | Clean |
| value_rows | value-impossible, value-vs-closes | 2,310 / 1,584 | 0 | | | Clean |
| short_interest_reports | short-days-to-cover | 112,055 | 41,270 | BH 158,600 short / 194,047 a day = 0.82 → 1 | FINRA publishes days to cover with a floor of 1 | Not errors. The check's rule did not allow for the floor |
| short_interest_reports | short-previous | 112,055 | 20 | CDLR previous 0 vs 819,946; CECO 1,541,145 vs 736,263 | FINRA revises a past figure; the stored older report keeps the first figure | Not errors (FINRA's revision). Low value |
| bets, bet_marks, bet_results | ranges, after-close, before-close | 102,965 / 266,869 / 105,170 | 0 | | | Clean |
| estimates | estimates-order | 76,240 | 1,930 | props-gate 1,912 (frozen settled games, made after their T-6h due time by design); options-day 16; revgrowth-est 2 | Backfilled study rows | Not errors (props-gate's freezer writes settled events) |
| estimates | estimates-graded-early | 52,689 | 13 | revgrowth-est ASAN graded 2026-12-09, due 2027-05-19 | The revgrowth research test (did not pass; store purged) graded before its due date | **Left**: reported only. The test is scored and closed, and nothing is re-scored |
| estimates | estimates-quoted | 68,049 | 120 | analyst-insider CIFR −0.97 | `quoted` holds a score, not a price, for these kinds | Not errors (the check assumed a price) |
| kv day-quotes | day-quotes-audit (pipeline6) | 5,246 | 4 | FFTT 7.44→0.43 (11.7M shares), HCAI 3.05→0.156, TROO 3.50→0.58, JUNS 1.001→3.20 (110M shares) | **Verdict: real moves.** Marketstack (the second source) shows FFTT falling 3.91→5.24→… and JUNS 0.57→1.20→0.91 into 12-11, with heavy volume. Neither split list holds a split near 12-18 (FFTT's last is 2026-08-11, HCAI's 2026-10-23, JUNS's 2026-08-07). The drops of 92–95% cannot be reverse splits | Not errors. Marketstack's newest bar is 12-11, so the 12-18 session itself has no second-source bar yet |
| closes_daily (fill rows) | fill-audit (pipeline6) | 0 | 0 | | The Marketstack fill has never run: health `marketstack.steps.fill = false`, `closesFill {on: false, rowsAdded: 0, at: null}`. The route's source name equals the writer's (`FILL_SOURCE`, tested) | Expected, not a bug |
| kv board, backdrop, data-quality, commod-prices | reconcile kinds (close, day change, second sources, index, coins, FX, futures) | 7,494 | 0 | | | Clean |

## Formulas (owner's added item)

Each tab's headline figures are recomputed in patch b from the stored rows, by a separate rule, and compared with the stored page copy.

| Figure | Recompute | Status |
|---|---|---|
| Dividends trailing and forward yield | ttm / close, fwd / close; the close against day-quotes for the same session; the close's day is an NYSE session | Built (`div-yield-*`, `div-close-*`), tested; first server read after deploy |
| Returns per year (Dividends 5- and 10-year price return, 1-year total return) | A separate loop over the stored month bars and payments | Built (`div-returns-*`), tested |
| Undervalued dividend yield, P/E, close | Against the Dividends tab's judged figure; P/E and forward P/E above zero and equal to the row's own figure; the close against day-quotes | Built. Before the fix, 5 rows were apart: the value-yield-high row above |
| Best bets' fees and costs | Leg cost = price + fee; the fee inside the venue's rule (Kalshi between 3.5% of p(1−p) and one contract at 7% rounded up; Polymarket 0–5% of p(1−p)); the row's cost = its legs together | Built (`best-*`), tested |
| Scan returns and breakout levels | ret5 and ret20 against the long closes 5 and 20 stored sessions before; high63 and low63 against the 63 closes ending that day (split factor applied, last 10 sessions) | Built (`f-scan-returns`, `f-breakout-63`). Expected to find the ret1 cause above in ret5, ret20 and the flags too |
| P/E from SEC net income; Best buys rating inputs; move-since-call | Not built | Left: P/E's net income is not in a stored column (the value score's own tests cover `mv / ni`). Best buys' builder (screener-best.server.ts) is tabs22's file this round. Move-since-call has a different outcome shape per kind; reading it takes a shape read first |

## After deploy (integrator, DB window)

1. `?only=audit1&family=formulas`: expect `value-yield-judged` to be 0 apart after the next value build. Read `f-scan-returns` and `f-breakout-63`: they size the scan's missing-session cause for pipeline7.
2. `?only=reconcile` (or the 06:33Z run), then `&read=1`: the dividend kind should read about 18 apart, with `agreedBy` near 278 and a cause on each one left.
3. `?only=audit1&family=fundamentals`: `value-yield-high` should be 0.

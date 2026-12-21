# audit1: a full error sweep of the stored data and the tabs' formulas (owner 2026-12-21)

Owner, 2026-12-21: "Can we keep going thru our data and make sure there are no errors to make sure we're achieving
maximum accuracy". Later the same day: "debug everything in our data and formulas". Branch `builder/audit1`. The
results, with counts per check, are in `results.md`. This file covers what was built, why, and what is left.

No migration, no new outside host, no new key. Data was read only through curl with the cron secret, inside the DB
window. No browser was used, and no page was loaded from this Mac. New tests run through
`scripts/audit1-suite.test.mjs`, because package.json belongs to bets10 this round. Neither bets10's nor tabs22's
files were edited (checked against `git diff --name-only` of both branches). `src/lib/changelog.ts` is not edited:
the changelog lines are at the end of this file.

| patch | what the owner can now trust |
|---|---|
| a (merged, 3f7b18d7) | Every stored dataset can be checked row by row across its whole history with one read-only call. The nightly cross-check's dividend count (296 apart) now counts real disagreements only: 278 of them were Marketstack's amounts rounded to the cent |
| b1 (register, alone) | Amendment `2026-12-21-audit1-dividend-marks-impossible-excluded`: an impossible December dividend mark (PARA 58,997%) can no longer land in the first dividend-portfolio cohort |
| b2 | Undervalued no longer shows a dividend yield the Dividends tab itself marks to be checked (SUPN 25.5% from one payment, AD 57.5% from specials). A formulas sweep recomputes each tab's headline figures from their stored rows. Three hourly checks keep the new findings watched |

## 1. Inventory

Each dataset the site shows or grades on, with what reads it and the audit1 checks that cover it. The table is
generated from `data-status/registry.ts` and `audit1/checks.ts`. "Hourly validity" means the registry checks the
newest session only; "age rule only" means the dataset has no row check yet.

| dataset (registry id) | tables / kv | read by | audit1 checks |
|---|---|---|---|
| live-quotes | price_points | the board, the monitors, the health check | points-impossible, points-step |
| screen-days | screen_days | the Screener, swing and swing2, sentiment, the evidence block, catalyst size, premarket, after hours, what cha | screen-not-session, screen-impossible, screen-ret1, screen-step-no-cause, f-scan-returns, f-breakout-63 |
| closes-daily | closes_daily | swing and swing2 ranking, the growth card, evidence grading | closes-not-session, closes-future, closes-placeholder, closes-step-no-cause, closes-gaps, closes-stale, closes-vs-screen |
| price-adjustments | price_adjustments | the swing grader, the Marketstack cross-check (the adjusted view screen_days_adj is read by nothing) | adjust-duplicate |
| listings | listing_events, kv feed:listed-directory, kv day-quotes | the wide scan, the Under $10 wide list, movers, the directory page; listing changes: chart markers only | age rule only |
| marketstack-eod | marketstack_eod, marketstack_tickers, marketstack_splits, marketstack_dividends, marketstack_misc, kv marketstack-state | nothing on a page yet: its own cross-check only | ms-eod-not-session, ms-eod-impossible, ms-eod-vs-closes, ms-splits-vs-adjustments, ms-div-dates, ms-div-near-duplicate |
| universe-names | universe_names, kv universe-wide-state | the Stocks tab's every-stock list, the search box and market pages of listings the site's own lists do not hol | universe-not-session, universe-impossible, universe-step, universe-vs-closes |
| universe-bars | universe_bars | the Screener's Every stock view (its moves, volume and BUY / NOT A BUY outside the nightly scan) and register  | hourly validity: range |
| screener-rows | screener_rows, kv screener-every-state, kv universe-bars-scan-day | the Screener's Every stock view and its header counts | screener-vs-universe, screener-impossible |
| poll-store | poll_reads, poll_daily | nothing on a page yet: kept so a politics calibration (poll average against Kalshi and Polymarket approval and | hourly validity: range |
| marketstack-history | marketstack_bars | nothing yet: the accuracy check that would allow display waits for 200 tickers | hourly validity: range |
| marketstack-asof | marketstack_asof, kv ms-bar: | the Stocks tab's every-listing rows and a stock page's Marketstack line (through ms-bar copies); models throug | hourly validity: known-before-as-of, non-positive, disagrees-with-live |
| tiingo-history | tiingo_bars, tiingo_frame | nothing yet: two registered tests wait for the full sample (licence: internal research only) | age rule only |
| pit-store | observations, series | chart markers (funding, rate changes, COT extremes) and the feature store; the series catalogue is read by not | hourly validity: future-known |
| features-daily | features_daily | the health route only; no model or page reads it yet | hourly validity: known-at-compute |
| security-master | securities, security_ids | nothing yet: model owners switch to it through their own registered change | hourly validity: two-open-tickers, ticker-two-owners |
| snapshots | snapshots | nothing yet: history tests that need what was known on a past day | age rule only |
| asset-features | asset_features_daily | nothing yet: model owners switch to it through their own registered change | age rule only |
| sec-filings | sec_filings | the J1 filing-reaction store; nothing on a page yet | hourly validity: accepted-before-filed |
| insider-trades | insider_trades | the J2 join view (insider_short_join); nothing on a page yet | hourly validity: after-filing, negative |
| halts-history | halts | the J5 halts description (registered); nothing on a page yet | age rule only |
| short-interest-history | short_interest_reports | the J2 join view (insider_short_join); nothing on a page yet | short-previous, short-days-to-cover |
| fails-to-deliver | fails_to_deliver | nothing yet: offered to the squeeze and sentiment owners | hourly validity: negative-fails |
| filing-reactions | filing_reactions | the registered J1 test only | hourly validity: impossible |
| filings | filing_companies, filing_queue, filing_features, filing_sections, filing_changes, filing_events | the registered filings tests (2026-12-14-filings-*) and the company page's 'What the filings say' panel | hourly validity: features-before-acceptance |
| small-deals | small_deals, small_deal_checks | the Small-company deals tab, the company page's Deals block and the registered forward test (2026-12-14-smalld | hourly validity: unknown-class |
| small-deal-leads | small_deal_leads | the Small-company deals tab (keyword hits, "From the news, awaiting the filing") and the deal reader's queue ( | hourly validity: unknown-kind |
| company-newsrooms | company_newsrooms | the Small-company deals tab ("From the news, awaiting the filing") | hourly validity: unknown-status |
| ipo-calendar | ipo_filings, ipo_companies | the Catalysts tab (IPO may price, lock-up ends) and the per-ticker catalyst timeline | hourly validity: priced-before-2019 |
| small-deal-prices | small_deal_prices, small_deal_entries | the deals' registered forward test (2026-12-14-smalldeals-forward; smalldeals-4: entries in small_deal_entries | hourly validity: non-positive-close, entered-without-close |
| facts | facts | nothing | age rule only |
| forward-ledger | estimates | every forward record and badge on the site | estimates-order, estimates-graded-early, estimates-quoted |
| congress | congress_filings, congress_trades | the Politicians tab, the evidence block, what changed | hourly validity: impossible |
| senate | senate_filings, senate_trades | the Politicians tab's Senate section | hourly validity: impossible |
| news | news_items | the news stream, coverage spikes, sentiment, chart markers | hourly validity: future |
| short-interest | kv short-interest: | squeeze, explosive4, swing2, the Screener, drivers, sentiment | age rule only |
| earnings-calendar | kv catalysts-calendar | explosive4, squeeze, catalyst size, implied move | age rule only |
| eps-estimates | eps_estimates | stored for later registered tests of estimate revisions (none yet) | hourly validity: estimate-after-report |
| earnings-date-check | kv catboll-earnings-check | Data status (an accuracy figure for the Catalysts tab's earnings dates) | age rule only |
| dividends | dividend_profiles | the Dividends tab | div-currency, div-event-yield, div-event-duplicate, div-event-impossible, div-profile-stale |
| value-rows | value_rows, kv value1-view, kv value1-not-ranked, kv value1-bench, kv value1-verdict, kv value1-judged | the Undervalued tab and each stock page's Value block | value-impossible, value-yield-high, value-vs-closes |
| dividend-marks | dividend_marks | registered tests 2026-12-12-dividend-safety-cut-forward and 2026-12-12-dividend-portfolios-forward | marks-impossible |
| revgrowth | revgrowth_store | its own registered test (did not pass) | age rule only |
| bets-lists | bets | every bets page and the grading | bets-impossible |
| bet-marks | bet_marks, bet_results, bet_mark_events, bet_fields, bet_late, bet_snaps | the value board, edge tests, top picks | marks-range, marks-after-close, results-before-close |
| bet-trades | bet_trades, bet_ticks | nothing yet: the trades reader has no caller (betstrades is queued) | age rule only |
| cross-venue | gap_checks, gap_log, arb_checks, arb_sightings | Opportunities; the H10 test | age rule only |
| outside-views | outside_marks, outside_observations, outside_seen, crowd_markets, bet_outside, bet_refs, bet_ref_flags | bet cards and edge tests | age rule only |
| bet-media | bet_media, bet_media_marks, bet_media_log, bet_news, bet_news_asks | bet cards; the daily review log is unlabelled and unused | age rule only |
| bet-stance | sent_links, sent_bet_stance, sent_runs, bet_mood, bet_mood_marks | bet cards and drawers (mood line, not tested yet); the sentiment4 forward tests | hourly validity: slow-scoring, failed-run |
| sentiment4-events | kv sentiment4-events-tally, kv sentiment4-ic | the forward tests 2026-12-14-sentiment4-event-study and -asset-ic; the News signals card (counts, not tested y | age rule only |
| climate-reports | climate_reports, climate_products, climate_fills, kv climate-days:refused, kv reader-ok:nws-cli | Weather page station correction (21 days), Climate cards' recent-skill line and month-to-date rain; the crowd  | hourly validity: impossible-temp, future-day, stuck-preliminary |
| senate-votes | kv feed:s2-senate-votes | bet cards: confirmation and bill questions (outside view, context only) | age rule only |
| house-votes | kv feed:s2-house-votes | bet cards: bill questions that name the bill's number (outside view, context only) | age rule only |
| petroleum-kept | kv macro-extra:stocks | the Commodities tab's Weekly petroleum block and the crude, gasoline and heating oil cards, in place of EIA's  | age rule only |
| macro-eia-fred | kv macro-extra:energyFred | the Macro tab's Energy prices card, in place of EIA's own figures while api.eia.gov does not answer | age rule only |
| outside-asof | outside_asof, kv feed:s2-coinmetrics | the Crypto tab's Bitcoin panel (on-chain block, context only); models through /api/jobs?outside=asof | hourly validity: known-before-as-of, non-positive, stale-day |
| dfs | dfs_snapshots, dfs_slate_grades | the DFS tables | age rule only |
| daily-health | kv daily-health, kv daily-health-log | the header dot, the Tests tab | age rule only |
| source-watch | kv source-watch, kv source-history | the Sources tab, the Model tab | age rule only |
| feed-monitors | kv feed-monitors, kv feed-live | /api/health, the Sources tab | age rule only |
| quality-report | price_checks, kv data-quality | /api/health, the Sources tab | age rule only |
| saved-under-10 | kv saved-copy:under-10 | /api/snapshot (and the page's saved copy, through /api/snapshot?saved=1) | age rule only |
| saved-explosive | kv saved-copy:explosive | /api/snapshot?part=explosive | age rule only |
| saved-snapshots | saved_snapshots | the Under $10 and Explosive pages when the database's live read fails (/api/snapshot?saved=1), the macro readi | hourly validity: unknown-part |
| media6-features | entity_sentiment_features | News and sentiment on the market pages and Commodities cards; models through /api/jobs?media6=features; regist | hourly validity: known-before-as-of |
| coin-feeds | kv feed:coin-tape:, kv coin-history:, kv coin-daily:, kv coin-network: | the coin pages | age rule only |


Repo-built files (freshness/repo-files.ts) are judged by the stuck check. On 2026-12-21 one item was red: the HK,
Taipei and Mumbai holidays list runs out 2026-12-31. Outside reads (/api/feeds): 158 warm feeds, 153 on time and
5 paused after a refusal (Pyth Pro, EIA, OECD). Neither is a row error; both stay on Data status.

## 2. What was built

- **Row checks** (`src/lib/audit1/checks.ts`, `audit1.server.ts`, `/api/collect?only=audit1&family=<family>`):
  - 46 SQL checks in 8 families: prices, listings, marketstack, dividends, fundamentals, bets, ledger and formulas.
  - Each check is one statement: rows checked, rows flagged, counts by cause and examples.
  - They run read only, one family a call, each under a second. A failing check reports its error and the rest still run.
  - `family=dividend-pairs` lists every Dividends-tab payment apart from Marketstack's, with its cause.
  - `family=symbols&s=…` returns one stock's rows in every price store, with its splits and dividends, to judge a flagged step against a second store.
- **The dividend comparison** (`reconcile/wider.ts` `centRounded`, `dividendCause`; `reconcile.ts` `KindRules`):
  - Two copies count as the same payment when Marketstack's amount is the tab's rounded to the cent.
  - Every pair still apart carries a named cause. The nightly result keeps `agreedBy` and `causes`.
- **Amendment first, then the rule** (`dividend-marks-rule.ts`): marks with a close at or below zero, or a yield outside 0 to 50%, are left out of every portfolio arm. The bounds are dataaudit9's data-status rule. The rows are kept, never rewritten.
- **Undervalued's dividend yield** (`value/dividend-yield.ts`, wired in `value/view.server.ts` and `score.ts`):
  - The figure is the Dividends tab's own, as that tab judges it.
  - A trailing yield of 25% or more (the tab's "check the figure" trap) is not shown, and the cell says why.
  - A year with 30% or more one-off payments shows the regular yield.
  - The column stays "shown, not scored", so no registered test reads it. The value tests' inputs are unchanged.
- **Formulas** (`audit1/formulas.ts` plus two SQL recomputes): see results.md, "Formulas".
- **Kept checked** (item 6): every check that found real rows now runs in the hourly data-status step, or in the nightly reconcile.
  - `screen-days/disagrees-with-closes` (amber)
  - `screen-days/ret1-vs-closes` (amber)
  - `value-rows/yield-unchecked` (amber)
  - The dividend causes, in the nightly reconcile.
  - `dividend-marks/impossible` and `marketstack-eod/disagrees-with-closes` already existed.

## 3. Top causes, by rows affected

1. **Marketstack rounds sub-cent dividends to the cent: 278 false disagreements.** Fixed in the comparison (patch a).
   Verified live: 296 apart before, 18 after, 278 agreed.
2. **The scan keeps its first, pre-close read of a session, and measures returns by array index: 74 + 115 rows, plus 232 stocks with a missing session.**
   Left for pipeline7 (ingest), with the fix named in results.md. Both changes alter `screen_days`, an input to
   registered tests, so each needs an amendment first. Two new hourly rules keep them counted.
3. **Impossible December dividend marks: 18 rows** in a registered test's first formation month. Ruled out by an
   amendment (b1) before any cohort exists, then by code (b2).
4. **Undervalued showed extreme trailing yields bare: 5 rows.** Fixed (b2), with a failing-first test on SUPN's and AD's
   real figures, plus a new hourly rule.
5. **Marketstack store quality** (an unshown second source): 10 closes from the wrong listing (AMX in pesos), 2,763
   closes outside their own range, 341 holiday bars, 457 foreign repeats. Left: nothing on a page reads them. The
   mapping errors are for the Marketstack queue owner.

## 4. Integrator's questions (answered in results.md)

- Dividends: the split cases are applied (dividend_profiles.splits is filled; BGMS and the rest left the apart list).
  UBS and NOAH wait for their history re-read. BAP, AU and ELPC stay unexplained: BAP's Yahoo listing is quoted in
  USD, and Marketstack's 1.46 is neither the same payment nor the same currency.
- fill-audit's 0 rows are expected: the Marketstack fill has never run (`steps.fill = false`).
- The four day-quote steps are real moves. No split is stored near 12-18 on either side, and Marketstack's last bars show the same trend on heavy volume.

## 5. Skipped or deferred (one line each)

- The scan backfill and missing-session fixes, the screener rebuild on a re-read, the split store, and the Marketstack queue mapping: pipes and ingest, left to pipeline7 as the coordinator asked.
- P/E recomputed from SEC net income: net income has no stored column, and the value score's own tests cover `mv / ni`.
- Best buys' rating inputs: its builder is tabs22's file this round.
- Move-since-call: each estimate kind keeps a different outcome shape; a shape read comes first.
- Raising `div-event-yield`'s 113 specials to errors: they are real payments the tab already marks.

## Checks (real exit codes)

| check | result |
|---|---|
| audit1 suite, registry, run.server, test-ledger, pipeline6, reconcile, test-list, every value test, every dividend test (18 files, 119 tests) | exit 0 normally, exit 0 under scripts/clock-ahead.mjs |
| CI | a: 50722539737 green; b: see the hand-back |

## Changelog lines (for src/lib/changelog.ts, 2026-12-21)

- data: Every stored dataset can now be checked row by row, across its whole history, with one read-only call (44 checks: weekend and holiday dates, placeholders, steps with no split, gaps, staleness, cross-store closes, dividend units and duplicates, bet ranges, ledger order). You can trust that an error anywhere in the stored data gets counted, not just on the newest day.
- fix: The nightly cross-check no longer counts a Marketstack dividend rounded to the cent as a disagreement (278 of 296), and names the cause of each one left. You can trust that "apart" on Data status means a real difference.
- fix: Undervalued no longer shows a dividend yield the Dividends tab marks to be checked (SUPN 25.5% from one payment, AD 57.5% from special distributions); a year with specials shows the regular yield. You can trust the yield beside a cheap stock to be its regular dividend.
- data: Eighteen impossible December dividend marks (PARA 58,997%) are left out of the monthly dividend portfolios by a rule registered before any portfolio was formed. You can trust the portfolios' first month not to hold a figure error.
- data: Each tab's headline figures (dividend yields, returns per year, Undervalued's yield and P/E, best bets' fees and costs, the scan's returns and 3-month highs and lows) can now be recomputed from their stored rows and compared. You can trust a mismatch between a figure and its inputs to show up.

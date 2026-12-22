# ratings4: the buy ratings, audited top to bottom (2026-12-22)

Owner, 12-22: "We need accurate buy ratings. Continue auditing everything from top to bottom and implement upgrades that
fix any of the weaknesses you find". This round starts from the code and the stored rows, not from earlier audits.

"Accurate" is judged four ways for each rating:
- **A.** The inputs are right.
- **B.** The rating is computed as defined and reads the same on every page.
- **C.** The words claim no more than the measured record.
- **D.** The record is measured fairly.

This file is written in parts, in the order the brief sets. **Part a** covers the wrong or stale inputs and the
cross-page disagreements. **Part b** covers the wording rule, and **part c** the challengers.

## How this was read

- **Live rows, 2026-12-22 15:00Z** (build 7fd843dd, session 2026-12-21). All reads were curl with the cron secret,
  inside the DB window. No browser, no outside host, nothing written. Copies are in
  `src/lib/__fixtures__/ratings4/`. The routes:
  - `/api/health`
  - `/api/collect?only=audit1&family=screener&n=200`
  - `&s=SITM,AIIR,MGRT,RLBD,BHAV,CZR,IHS,MAIN,LILA,LILAK`
  - `/api/collect?only=audit1&family=symbols&s=SITM,AIIR,MGRT,RLBD,BHAV`
  - `/api/collect?show=analyst-insider&limit=40`
- **Code:** read at e2dce29e (main 7fd843dd plus the cicd2 audit).
- **Hit rate and base rate:** as ratings3 defines them. The hit rate is the share of a rating's names that beat SPY
  after costs. The base rate is the same share among every name read on the same dates.

## Part a: wrong or stale inputs, and the cross-page disagreements

### A1 (S1). The joined closes let the scan's as-traded close win: SITM read Sell. Fixed; amendment first.

- **What was wrong.** The Signal card's closes are the scan's rows joined to the long store
  (`closes-daily.ts unionSeries`). When the two stores disagreed and no clean change of share basis was found, the scan's
  own close won. The Signal card, Signals today, the Swing ranking and the model's daily ratings all read that join, and
  so do the Screener's scan rows, which take the card's reading.
- **SITM.** The scan holds 463.5, 452.8, 472.5 and 424.3 for 12-01 to 12-04, before its 3-for-1 split of 12-07. The long
  store holds 154.5, 150.9, 157.5 and 141.4, on today's shares. Two scan rows already on today's basis (11-24 and 11-25,
  pipeline11 defect A) broke the clean-change test. So the series fell from 424 to 130 in one session, and the rule
  read Sell.
- **Three readings of SITM disagreed.**

  | Where | SITM reads |
  |---|---|
  | Screener row | Sell (-1) |
  | The rule worked out again on the long store | other |
  | Stock page, which reads the long store | -6 (other) |

  The check counted them as the same because both are NOT A BUY (B1 below).
- **Union count before the fix** (kv `closes-daily-union` for 12-21): 3 of 2,478 stocks and 10 of 49,452 shared days. On
  every one of those days the scan's close was used.

  | Stock | Days apart | Scan close | Long store close |
  |---|---|---|---|
  | AIIR | 12-01 | 6.315 | 6.46 |
  | MGRT | 12-03 | 132.2 | 135.8 |
  | MGRT | 12-04 | 130 | 132.83 |
  | SITM | 6 of 19 shared days | | |

  No third stored source holds the AIIR and MGRT days.
- **Why the long store should win.** basisChange keeps it on today's shares against each night's chart. pipeline7 also
  found that the scan kept closes read before the official close (BRK-A 11-30), where the long store held the official
  one. Its remeasure already takes the long store as the reference.
- **Amendment** `2026-12-22-ratings4-union-long-store-wins`. It is registered alone in its commit, with its test-ledger
  mapping, before the code. It covers the signals1, screener2/3/4, value1, learn1 model, laggard, swing, sw2 and
  explosive-closes entries. It changes no pass rule, no bar and no verdict. Grading never reads the join, so no grade
  changes. The signals1-day record of 12-21 keeps SITM as a sell, as written.
- **The fix.**
  - On a disagreeing shared day, the long store's adjusted close is used. The day is still counted, and the tally's
    example now says "the long store's close was used".
  - A day only the scan holds, older than a day the long store won by a split-sized multiple (2% or more), is put on
    that day's basis. Under a clean split this is the old rebase, unchanged.
- **Union count after the fix.** By construction, 0 days use a scan close that disagrees with the long store. The
  `disagree` count stays: it says how many days the two stores differ, now resolved to the long store.
- **Tests.** In src/lib/closes-daily.test.ts, the SITM case uses pipeline11's rows; in src/lib/ratings4.test.ts S1, the
  15 stored rows each of SITM, AIIR and MGRT. Both fail on the base code (research/ratings4/failing-first.log). The old
  test "a lone disagreement keeps the scan's close" is changed: that was the rule being amended.
- **What it moves.** On the next nightly run, SITM's card should read "other" on the Screener, on its page and in the
  signals1 record of the new session. AIIR (-6) and MGRT (BUY) are not expected to change their reading, because the
  differences are 2 to 3% on old days. Not verified until the next nightly run.

### A2. Undervalued BUYs: 24 (12-18), then 169 (12-21), then 197 (12-22 13:31Z). The cause is the registered list order, not a wrong input.

**The cause.** The Undervalued list is ordered by quality tier first, then by value score
(`2026-12-14-value1-value-score-forward`, ORDER). A BUY is the top fifth of that order, quality passes, and not read
Sell (`view.ts valueVerdict`). The top fifth of 2,310 rows is 462 places. Only 214 stocks pass quality. So every
passing stock that is not read Sell lands in the top fifth and reads BUY, whatever its value score:

| Tier | BUY | Not a BUY |
|---|---|---|
| Quality passes | 197 | 17 (Sell) |
| Unclear | 0 | 1,681 |
| Trap | 0 | 415 |

**Why the count rose.** ratings2 found 2,201 of 2,327 stocks with unclear quality on 12-18; on 12-22 it is 1,681 of
2,310. The SEC reader has kept quality figures for about 520 more companies, and each one that passes became a BUY.
**So the BUY count follows how many companies' filings have been read, not how cheap they are.** This is the rule as
registered, and it is not changed here (cell A is the top fifth of this order). What changes is what can be seen:
- The check now prints `ratings.under.explain`:
  - `buys_outside_top_fifth_by_score`: the BUYs that the value score alone would not put in the top fifth.
  - `buys_median_place_by_score`
  - `buys_lowest_score`
  - `buys_sec_read_after_cohort`: BUYs whose SEC copy was read after the monthly record's formation day.
  - `filed_after_day` and `buys_filed_after_day` (A3 below).
- Part b words the Undervalued BUY with this fact.
- **Not verified:** the numbers. They print after deploy.

**For the owner (question, with numbers after the deploy read):** Undervalued's BUY is registered as "top fifth of the
list's order". Until more than 462 stocks pass quality, that means "quality passes". Keep it, or register a challenger
that takes the top fifth by score among stocks whose quality passes? A challenger would change no live word until the
owner chooses.

### A3. Fundamentals: filed before the rating day?

- **What the code takes.** `value/facts.ts` takes the latest filing of each period (restatements replace the first
  figure). Fiscal years are kept by their period END on or before the read day (ratings3 noted this).
- **The live list.** It can only hold what was filed by the time it was built. But the list for session D is built the
  next morning (12-22 13:31Z for the 12-21 close). So a 10-Q filed on D+1 enters D's list. That is a one-day look ahead
  in the monthly record's formation.
- The check now counts these rows (`filed_after_day`). Their count prints after deploy.
- **Not changed here.** It is a registered input, and value/score.ts and value/view.server.ts are pipeline12's files
  this round. **For the integrator:** if the count is above 0 on the formation session, the value1-month record should
  report it under "mustAlsoReport". Fixing it means a new registered entry ("figures filed on or before D").
- **Share counts after spin-offs** are pipeline12's (`2026-12-22-pipeline12-same-day-shares`). That entry was not
  touched here.

### A4. Stale inputs: the analyst-insider rows are 14 days old

- **Why they stopped.** On 2026-12-08 api.nasdaq.com refused the site. `/api/health` at 15:00Z says "5 steps are held by
  a standing refusal (api.nasdaq.com; not asked again until the owner clears it): grade earnings beat, cheap growth,
  growth any, analyst-insider, options flow". The newest stored analyst-insider row is 2026-12-08 (ZYME 18:31Z, from
  `show=analyst-insider`). By the bot-challenge rule, no other host or client is tried. **It cannot be fixed from
  here.** It resumes only when the owner clears the refusal.
- **Which buy ratings read those rows.** None of the stock BUY ratings in the inventory does.

  | Where | What it reads | Age shown? |
  |---|---|---|
  | Screener "Insider buying" preset | SEC Form 4 rows (`insider_trades`), not Nasdaq. Newest purchase 12-16 | Each row shows its own date |
  | Undervalued: forecast and analysts' target | Nasdaq | Already "not read since Nasdaq refused the site on 2026-12-08" (`value/view.ts SOURCES`) |
  | Stock page analyst and insider notes (`notesFor`) | Nasdaq | Shown only when under 7 days old, so stale ones are not shown |
  | Analyst-insider board | Nasdaq | Carries the refusal |

- **The health check reads red for a held source.** Health's daily kind check reads red ("newest row 14 days old, should
  be under 4") for a source the collector holds by design. **For the integrator** (health is cicd2's file): judge
  `kind-analyst-insider` against the standing refusal, the way the step check already does (amber, "held since 12-08").
  Then a real stop, for a new reason, is still red.

### A5. props-agree grading failed "for a new reason" (12-22 14:42Z)

- The 15:00Z health says: "Its last run finished every step it may run." The step recovered on the next run.
- `gradePropsAgree` calls Kalshi from the deployed server and catches any error into "props agree grading failed: <reason>".
- The run's note was not kept anywhere these routes read. See the 15:30Z read below.

### B1. The same stock in every place: the check was too lenient in three ways. Fixed.

The check is `/api/collect?only=audit1&family=screener`. Its read at 15:00Z, before this patch:

| Part | What it showed |
|---|---|
| Records | screener2-wide-day 3,926, screener3-opps-day 343, signals1-day 2,397: every `differ` empty. The stored card view and the rows agree on 2,359 of 2,359 |
| Page | 14 of 16 "same" |
| Model | CZR, IHS, MAIN "buysHereRatedSellThere" |

The three faults, and what changed:
- **Page against row compared only BUY against not BUY.** SITM's row read Sell (-1), and its page read -6 (other); both
  count as NOT A BUY, so it showed as "same". Now each row also carries `sameCode`, the reason code compared exactly, and
  `differ` lists a stock apart on either measure.
- **RLBD and BHAV were wrongly "apart".** RLBD is OTC at $0.0001 with 11 closes; BHAV is listed at $10.15, flat, with
  171 closes. Each page shows NOT A BUY, "not enough data" (-7), and each Screener row has no reading and says why. That
  is the same answer. It now counts as same, and the row's `why` is printed beside it. **Which is right:** both. Neither
  page shows a reading the record does not hold.
- **The model check named the model's raw call, which no page shows.** CZR, IHS and MAIN are Screener BUYs whose raw
  model call is on the sell side. On the page, the model rating is HOLD for every stock (`shown` 0 of 2,385), because
  its history test did not pass. So a visitor sees the Signal card's LEANS UP and the model's HOLD, with no clash. Now
  `model.shown` reads kv `learn1-ratings`:
  - `shownSellHere`: Screener BUYs the page shows as SELL or STRONG SELL. Expected empty.
  - `rawSellHere`, `notHold`
- **When two shown ratings disagree.** No rating overrides another. Each shows its own word and its own record beside
  it, on every page. The check now names any Screener BUY that the model shows as a sell (`shownSellHere`). There is
  none today: the model shows HOLD, and the likely-laggard list has not been written yet.
- **Union.** `agree.unionDays` lists each day the stocks named in the union's tally disagree. Beside each it gives both
  closes and Marketstack's stored bar, if one exists.
- **Test.** ratings4.test.ts B1 runs on the in-memory database. It fails on the base code.

## 1. Inventory: every place a stock buy or sell word appears

Every board's forward verdict is still "running" (`rating-words.ts BOARD_RECORDS`). So every buy word prints as
**LEANS UP**, except a Signal-card BUY from a tested board rule that passed. The model shows HOLD.

| Surface | Word drawn (file) | Defined (file) | Words it can print | Evidence beside it (after ratings4) | Record | Read from |
|---|---|---|---|---|---|---|
| Signal card, stock page verdict | components/signal-card.tsx VerdictBadge, HeaderVerdict | signals/asset-signal.ts cardReading, verdictOf | LEANS UP (strong/weak), NOT A BUY + reason; BUY only from a passing rule | the evidence line in the badge's title; the card's learn8 line; honestyLine | signals1-day | worked out in the browser from the stored closes |
| Model rating | components/model-rating.tsx | learn/wl-model.ts shownRating | HOLD (every stock, live); band words only if its test passes | the evidence line on the qualifier; "its history test did not pass" | learn1-wl-day | kv learn1-ratings |
| Likely laggard | components/laggard-warning.tsx | learn/laggard.ts warningWords | "Likely laggard: led its history test but did not pass it" | its record line; no list yet (first 2027-01-04) | learn2-laggard-list | kv learn2-laggards |
| Every stock / Screener readings, presets, notes | components/screener-every.tsx (VerdictBadge board stocks-wide) | screener_rows.verdict (the card's rule) | LEANS UP, NOT A BUY, "not read" | badge title; header record line; learn8 note | screener2-wide-day | screener_rows |
| Opportunities | components/screener-opps.tsx | lib/screener-opps.ts rankOpps | "N LEANS UP calls"; chips "+ LEANS UP reading", "+ Undervalued LEANS UP" (were plain "BUY reading", "Undervalued BUY") | chip title = evidence line | screener3-opps-day | screener_rows |
| Best buys and its formula | components/screener-best.tsx | lib/screener-best.ts rankBest; learn5/learn8 notes | "N LEANS UP calls", tier pill, the same chips | per-row record; formula note (fair ties) | screener4-best-day | stored |
| Undervalued list, Value badge | components/undervalued-tab.tsx | value/view.ts valueVerdict | LEANS UP / NOT A BUY + reason | badge title = row line + evidence line; the coverage sentence beside the count (A2) | value1-month | value_rows |
| Signals today (Today page) | components/signals-today.tsx | kv signals1-today (signals/today.server.ts) | LEANS UP, NOT A BUY | badge title; footnote with learn8 | signals1-day | stored |
| List cells: Explosive board, Under $10 wide, Swing, Swing2, Deals, desk lists, Catalysts | signals-today.tsx SignalCellView, StockSignal | kv signals1-today + screener_rows | LEANS UP, NOT A BUY, "not read" | badge title (the stale "Not tested yet unless..." tooltip is gone) | signals1-day / screener2-wide-day | stored |
| Deals and tab lines | components/tab-buy-line.tsx | lib/tab-buy-line.ts | "N of these read LEANS UP today" | BUY_RECORD_WORDS = the evidence line (was "not tested yet") | signals1-day | stored |
| Price chart BUY history | components/price-chart.tsx | signals/verdict-history.ts | LEANS UP / NOT A BUY band | the evidence line (was "The rule is not tested yet") | signals1-day | replayed in the browser |
| Buy tab | components/top-picks.tsx | lib/top-picks.ts wording | "Our lean: own for the month (untested)" / "Buy and hold for the month" only if passed | its own badge (Not tested yet / Tested and passed ...) | picks-buy | kv top-picks-view |
| Swing | swing-tab.tsx, swing2-panel.tsx | swing2-words.ts | "Watching (untested)", "No edge on history" | its family records | swing-setups-day, swing2-top20-day | stored |
| Under $10 Today's 10 | under10-today.tsx | cheap-forward.ts | trust words ("Tested and passed on past data; live check still running") | recordLine from kv cheap-tally | cheap-a, cheap-b | stored |
| Claude / ChatGPT get_stock | lib/family/mcp-tools.server.ts | lib/rating-tool.server.ts (new) | `ratings[]`: Signal card or Every stock, Undervalued, Model, each `{word, reason, session, evidence, source}` | evidence line per rating (before ratings4: no rating at all) | as the pages | screener_rows, value_rows, kv learn1-ratings |
| "Today's leads" | no surface of that name; Today's first sentence (tab-leads.ts todayLead) prints no rating word; Signals today is the Today page's rating list | | | | | |

Not changed, and why: the Buy tab, Swing and Under $10 have their own record words ("untested", "No edge on history"),
which already say no more than the record. Explanatory text that names the rule ("the BUY rule", "No tradable BUY at this
close") is a description, not a rating of a stock.

## Part b: one wording rule (C), and the tools (B)

**The rule.** `src/lib/rating-evidence.ts` is the one module. Every surface above takes a stock rating's word and its
evidence line from it, and the tests check that. `ratingEvidence(board, call, { live })` returns `{ word, phrase, proven,
n, asOf, due, line }`.
- **The word** is rating-words.ts's. A record that has not passed never reads plain BUY.
- **The line** says what the live record holds. When the surface read the record's tally, that is n, the hit rate
  against the base rate, and the date. Otherwise it says that no call is graded yet (n = 0) and when the first grade is
  due: the record's first session with names plus its own horizon, in NYSE sessions, and "was due" once the date passes.
  Where learn8 measured the same rule, the line ends with its past record beside any stock (today's listings only).
- **The first grades it gives, today:**

  | Rating | First grade due | Horizon |
  |---|---|---|
  | Model | 2027-01-20 | 20 sessions |
  | Signal card, Every stock, Opportunities | 2027-01-21 | 20 sessions |
  | Best buys (judged cell) | 2027-01-22 | 20 sessions |
  | Undervalued | 2027-03-23 | 63 sessions |
  | Likely laggard | 2027-06-28 | 120 sessions after its first list on 2027-01-04 |
  | Swing | no single date | its own windows |

  The dates come from the records' first sessions with names (read 15:00Z, `inputs.records`) and the horizons in their
  register entries.
- **Where it is applied:**
  - the shared badge (every list cell and card)
  - the Opportunities and Best buys chips (no plain "BUY" any more)
  - Deals' line
  - the price chart's BUY history
  - the Undervalued badge, with the coverage sentence from A2
  - the model's qualifier
  - get_stock

**B2: the tools.** get_stock said "everything Pulse Desk shows for one stock" but carried no rating. It now returns
`ratings`, read from the same stored rows as the pages:
- the Screener row: the Signal card for a $1B+ stock, Every stock otherwise;
- the Undervalued row;
- the model as shown.

Each rating comes with its evidence line and its source. A caveat tells the agent to pass the evidence on with the word.
- **Tests:** ratings4.test.ts C1 (every board's line has n and a date; no unproven plain BUY), C2 (each surface reads
  the rule; the stale and plain words are gone from the source) and B2 (get_stock's words against stored rows, with
  CZR's raw model sell shown as HOLD). All three fail on the base code (failing-first.log).

**Changelog lines (part b):**
- fix: Every stock rating (Signal card, Screener, Opportunities, Best buys, Undervalued, model, list cells, Deals, the price chart) now carries one evidence line beside its word: how many live calls are graded (none yet), when the first grade is due, and how the same rule did on past dates against any stock. You can see at a glance that a LEANS UP is not a proven edge, and when it will first be measured.
- fix: Opportunities and Best buys: the chips read "LEANS UP reading" and "Undervalued LEANS UP" instead of a plain BUY the ratings' records do not support.
- fix: Undervalued: beside the count, the list now says when its BUYs are every stock whose quality passes (fewer pass than a fifth of the list), so a rising count reads as more filings read, not more stocks getting cheap.
- feature: Claude and ChatGPT tools: get_stock now returns the stock's ratings as the pages show them (Signal card or Every stock, Undervalued, model), each with its evidence line and source.


## A6. Newest-bar jumps over 3x (coordinator, 15:30Z bar-spikes read)

**What was wrong.** The bar-spikes step found 44 newest bars more than 3x from the close before. The fixture holds the 18
named rows, for example CDT 0.019 to 1.35 and RETO 0.1275 to 6.66. None has a second store for the day. Such a bar is
likely a reverse split no split list holds yet, or a bad bar.

Read 15:31Z (audit1 screener s=):
- CDT, QNME, OLB and AICOF read "watch" and ORGS "no signal" on that bar, and an Every stock row shows a day move in
  the thousands of percent.
- None of them is a BUY. None is in the 2026-12-21 signals1-day record or the explosive4-day record (read 15:32Z), so
  no graded row is affected so far.

**What changed** (amendment `2026-12-22-ratings4-newest-jump-not-rated`, committed alone before the code). Such a stock
is not rated (code -7, with the reason on the row), and the Every stock row shows no day, 5-session or 20-session move,
no 52-week high and no 63-day high, until a later close is stored.
- It covers the Signal card, Signals today, list cells, the signals1 forward record and Every stock (and so
  Opportunities and Best buys).
- A recorded split confirms the bar (EMBJ's 4-for-1 keeps its move).
- Test J1 checks the 18 real rows (failing-first.log: "SLMUF day move shown" on the base code).

**Not changed, and why.** The day listing's `chg` (explosive board, Under $10 wide, listing movers) is
pipeline13's area. The explosive board's formation is registered, so changing it needs its own amendment. Both are
written down in `patches/ratings4-to-pipeline13.md`.

**Read route after deploy.** `GET /api/collect?only=audit1&family=screener&s=CDT,QNME,OLB,AICOF,ORGS` (a read-only
route). It should print `agree.page.rows`:
- page -7 for each, with `rowWhy` beginning "Not rated and no moves shown: the newest close is";
- `sameCode` true;
- `row` null, until a later close is stored.

## Part c: challengers (D and 6)

**Registered before any outcome:** `2026-12-22-ratings4-buy-challengers-forward`, committed alone, before the code.
It has two cells, each judged against all of the same session's Signal card BUYs. The labels and costs are the
incumbent's: 20 sessions, against SPY, 0.5% under $5 and otherwise 0.2%.
- **AVOID:** the BUYs not on the newest likely-laggard list. This tests the one strong past pattern, the laggard list,
  used as stocks to avoid. It runs only on sessions after a list exists (the first is 2027-01-04).
- **ABSTAIN:** the BUYs whose closes were neither thin (under 252 sessions) nor apart (stores disagreed, or a basis
  change, in the window).
- **Bar:** at least 60 graded sessions, a mean difference above 0, a Newey-West t (lag 19) of 2.0 or more, and the cell
  keeping at least 80% of the BUYs. Holm over the two cells. Judged once, at 60 sessions or on 2027-06-30. Void under
  20 sessions.
- **Expected answer, written down first:** no difference in either cell.

Formation is written by the collector step "signals today" from the first session after deploy (estimates kind
`ratings4-challenger-day`, closed rows, written once). It reads only what that step holds for the session.

The Screener check reports the cells beside the incumbent as `ratings.challengers`, labelled "challenger, not tested
yet". Nothing changes on a page. A challenger replaces the incumbent only if the owner chooses it after it passes.

**Not registered, with reasons:**
- **Best buys with fair ties:** Best buys already breaks ties by dollar volume under its own registered entry. A second
  ordering rule needs a held-out history run, which needs Actions (cicd2's area). Left.
- **Filings facts:** none of the routes I read measures filings-facts coverage, so I can't show the 30% gate is met
  (214 of 2,310 ranked stocks pass quality, but that is not coverage). Not registered; left.
- **Learn8-style held-out history for the challengers:** needs a workflow run with the archive (cicd2/integrator).
  The forward record above is the test that can be run from here.

**D findings (fairness of the measured records):**
- **Overlapping windows.** The 20-session records over 113 dates give about 28 independent windows, not 39,049. The
  laggard's 120-session record gives about 4.7. The evidence line now says "today's listings only", and the t's are
  Newey-West. Learn8's verdicts are not changed (register rule).
- **Survivorship.** Learn8's history is built from today's listings only, so stocks that delisted are missing. That
  biases a buy record up. The line says so; it cannot be fixed without delisted closes, which no allowed source gives.
- **Lookahead.** The Undervalued list for D is built on D+1, so a filing made on D+1 enters it (A3). Every forward
  record writes its formation before its outcome, and the challengers read nothing after the session (test X1).
- **Costs:** included in every forward label (0.2% / 0.5%).
- **Ties:** Signal card ranks are ties broken by symbol, but no record grades the rank, so the ties do not bias a
  record.

**Changelog lines (part c and A6):**
- fix: A stock whose newest close jumped more than threefold with no second source (most often a reverse split not yet on file) is no longer rated or shown as a huge day move on the Signal card, Every stock, Opportunities or Best buys; the row says why, and the stock is rated again once a later close is stored.
- model: Two challengers to the Signal card's BUY are now recorded each session (BUYs not on the likely-laggard list, and BUYs whose price history is complete and undisputed), written down with their pass bar before any result, so you can later see whether either beats the plain BUY; neither changes a rating unless you choose it.

## Read routes for the integrator (part a; all read-only, inside the window, after the deploy)

1. **`/api/collect?only=audit1&family=screener&n=200`**
   - `agree.page`:
     - `sameBuy` equals `checked`, and so should `sameCode`. RLBD and BHAV are no longer in `differ`; if drawn, they
       show `rowWhy`.
     - SITM, with `&s=SITM`: before the next nightly run, row -1 and page -6. After it, both -6 (or both the same code).
   - `ratings.model.shown.shownSellHere`: empty. `notHold`: 0, while the model's history test stands as failed.
   - `ratings.under.explain`:
     - `buys` about 197; `passes` about 214; `top_fifth` 462.
     - `buys_outside_top_fifth_by_score` > 0: how many BUYs the score alone would not make BUYs.
     - `buys_sec_read_after_cohort`
     - `filed_after_day`: expected small, possibly 0.
   - `agree.unionDays`: the rows of AIIR, MGRT and SITM that differ (from the stored tally of 12-21).
2. **The same route the morning after the next nightly scan:** `agree.union.examples` should read "... the long store's
   close was used". `disagreeStocks` may stay at 3, because the stores still differ.
3. **`&s=SITM`:** `sample.off` empty (the row reads "other", the same as the recompute).

## Not verified (part a)

- Nothing above has been seen live. The patch is not deployed, and no page was opened from here.
- What the signals1 record of the next session says for SITM.
- The props-agree failure reason.

## Changelog lines (part a; for the integrator; English only)

- fix: Signal card, Screener and Signals today: a stock whose stored closes disagree with the long store no longer reads its split as a crash; SITM read Sell on 12-21 because four sessions before its 3-for-1 were three times too high. You can trust a Sell after a split.
- data: Screener check: page and Screener are now held to the same reason, not only to BUY or not, and a page's "not enough data" beside a row with no reading counts as the same answer.
- data: Screener check: the model is read as the page shows it (HOLD for every stock while its history test stands as failed), so a raw model sell no page shows is no longer reported as a clash.
- data: Screener check: the Undervalued list's BUY count is explained from its own rows (how many BUYs only quality puts in the top fifth, how many companies' filings were read since the month's record, how many figures were filed after the session).

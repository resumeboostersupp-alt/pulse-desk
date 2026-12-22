# polish1: the leftovers of datacheck1, uiux3 and bets13 (2026-12-22)

Owner 2026-12-22: "Please continue upgrading everything" and "make sure all of our data doesn't have any bugs and is
showing in real time and all tables and charts are correct". Base: refs/remotes/origin/main with datacheck1 merged in
(uiux3 and bets13 already on main). Tests: src/lib/polish1/*.test.ts (8 files, run by scripts/polish1-suite.test.mjs);
each failed first on the sources before its change (research/polish1/failing-first.log). No figure on a page changes.

## Value order (done in this order)

1. The best-leg-fee check (item 1): the standing check's one formula that called right figures wrong.
2. The standing check reaching the health list (item 4), so a table that starts to disagree raises the alert by itself.
3. The bets health's waiting count (item 7), the Kalshi pause on empty boards (item 3), the stall lines (item 8).
4. The live check's settle on live/monitor (item 5), as-of times on five tables (item 2), the Signal card's phone fold (item 6).

## 1. The best-leg-fee check (audit1/formulas.ts bestBetFigures)

The 2026-12-22 reading (/api/collect?only=audit1&family=formulas): 93 legs, 4 called wrong.
- Three are the legs of kept sets (two Netflix chart sets at 91¢ and 94¢, a Eurovision cross pair at 99.06¢). A kept set
  is stored as one leg at its outlay with fee 0, no listing id and gradable false (best-bets.ts: its fees are inside the
  outlay the regular check found). The check judged them against one contract's fee: the check was wrong, not the table.
  Fixed: a kept set's legs (gradable false or an empty id) are not judged for a per-contract fee.
- KXETHY-27JAN0100-B1375, an outside-view Kalshi No at 60.5¢ with fee 0. **Cause:** the leg's fee is
  legFee("kalshi", 0.605, bets.fee_rate, 100), and it is 0 only when the row's stored rate is 0 (100 contracts at 7% would
  be 1.68¢ a contract). bets.fee_rate comes from kv kalshi-series-fees (bets.server.ts readSeriesFees), which is 0 only
  when Kalshi's own GET /series/KXETHY published fee_type "fee_free" or a zero fee_multiplier (bets.ts kalshiSeriesRate).
  No code path writes 0 otherwise: the in-memory gap reader's Number(null) = 0 (bets.server.ts kalshiRates) never reaches
  bets.fee_rate, rounding cannot give 0 at 60.5¢, and the maker designation is not read here. So the fee follows the
  series' published schedule and the check, which assumed every Kalshi series charges at least 3.5%, was wrong.
  **Fix:** the check judges a Kalshi leg at its series' stored rate (between rate × p(1−p) and one contract at that rate
  rounded up; the old 3.5%-7% bounds only when no rate is stored), and each example names the series' stored fee type,
  multiplier and read time, so the next reading shows the cause in its own figures.
  Not verified: the stored kv row for KXETHY itself. No read-only route serves kv kalshi-series-fees and Kalshi is refused
  from this Mac, so the fee type is inferred from the code; the first formulas reading after deploy prints it
  (examples[].feeType). If it shows a positive rate, the row is from an older rate and the check now flags it as wrong.
- Test: src/lib/polish1/best-leg-fee.test.ts (the four legs as read; fails on datacheck1's head: 2 of 2).

## 2. As-of times (datacheck1's list, section 1)

Done, each from the time its stored rows were written, through ReadAt:
- Props book (props-book.tsx): "Newest reading as of …" from max(made_at) of the props-book rows (counts.lastAt).
- Senate trades (senate-trades.tsx): "list last read as of …", amber past a day (owner hold since 12-15: it will show red).
- Model health (model-health.tsx): the scorecard's own time (view.at).
- Service levels (slo-panel.tsx): the newest stored sample (slo.server.ts sloBlock now carries `at`).
- Weather forward record (weather-forward-record.tsx): the newest stored row (weather-forward.server.ts `newestAt`).
Test: src/lib/polish1/as-of.test.ts.

Not done (left, with why):
- sentiment-board: sentiment6's surface this round.
- DaySpark: its hover already names the newest 5-minute close; a visible label would change every tile's layout.
- ladder-curve, models5-scorecard, nfl-team: drawn inside a parent that shows its as-of (economy card, Track record, NFL desk).
- tab-opens, screen-history, spike-follow, exploder-forward, options-lean: their stores keep a day, not a time; a ReadAt
  from a bare day would count hours from midnight UTC. They show their day; a time needs a column.
- catalyst-study: its table is the committed study (static); only the counts line reads the store.

## 3. Empty boards during a Kalshi pause

The weather, economy and props boards (weather-today.tsx, desk.tsx Economy, props-week.tsx) draw ExchangePauseNote under
their empty line: "Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC; showing nothing rather than stale
prices." It asks loadExchangePause (exchange-pause.functions.ts: this server's pauses and kv exchange-refusals; one kv
read, no outside request) only when the board is empty, and draws nothing when no exchange is paused.
Test: src/lib/polish1/exchange-pause.test.ts.

## 4. The standing data check on the health list (site-health.ts healthItems)

/api/health's dataCheck block: each red item (a sampled table's disagreements rose since the last reading, or no run for
six hours) is its own red item (`datacheck:<check>:<sub>`, group quality), so the header's Health pill shows it and the
Health alert fails and opens its issue; standing disagreements are one amber item (`datacheck`), never failing; green
when every sample agreed. Test: src/lib/polish1/health-datacheck.test.ts.

## 5. The live check's settle on live/monitor

smoke-lib LIVE_COUNT (and the same expression in smoke.mjs's probe): the digits of "N of M markets have a price less than
a minute old" and "N have a price less than a minute old" are left out of the settle size, like TICK_AGE; the number
watched and any other count still count. Measurement only. Test: src/lib/polish1/live-count-settle.test.ts (and
accuracy2.test.ts's pin of the probe's expression, widened to allow the new replace).

## 6. The Signal card on a phone (signal-card.tsx)

A phone starts with the verdict, the reading, the rule and its record; the six indicator chips and the context cards
are one PhoneFold line ("Show the 6 indicators and N context readings"). A computer draws the card as before.
Heights, from the code (no browser here): a chip is about 145 px on a phone (label 16, value 22, a two- to three-line
line 45, a two- to three-line record 40, padding 18), six in one column with 8 px gaps about 910 px; the context cards
about 120 px each. Before: the card 2,396 px on markets:fund (uiux3's live check), markets:stock 17,730 px. After: about
1,100 px for the card (about 1,300 px folded, a 44 px line added), so markets:stock about 16,450 px and markets:fund's card
about half its height. Test: src/lib/polish1/signal-fold.test.ts.

## 7. The bets health's waiting count (bets-health.server.ts)

The waiting query mirrors gradeBets's queue, and bets13 added maker_markets to gradeBets: the health count now includes a
closed maker market with no result. Test: src/lib/polish1/bets-health-maker.test.ts (PGlite, the real schema).

## 8. Track record's stall lines (call-scorecard.ts KIND_LINKS, whyOf)

Lines for buying-window (step "buying windows"), value1-month (value1-grade job), screener4-best-day (screener=grade
job), pick (the bets step), ratings4-challenger-day (written closed, no per-row grader), ratings6-lag-short and
ratings6-insider-cluster (their jobs in learn2-laggards.yml), from bets13's trace. A record graded by its own job (a note
and no collector step) now says which job and that its runs are read in GitHub Actions, instead of "the database does not
say why"; an unlinked record keeps the plain line. Test: src/lib/polish1/record-why.test.ts.

## Not verified

- Nothing ran on the deployed server or in a browser: the as-of chips, the pause note, the phone fold's heights and the
  health items are verified by tests only.
- KXETHY's stored series fee (above): read by the first formulas reading after deploy.
- One read of /api/collect?only=audit1&family=formulas was made at 20:26Z, four minutes before the database window
  (a slip, read-only, one call); nothing else was read.

## For the integrator after deploy (in the window)

- `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/collect?only=audit1&family=formulas&n=50" | jq '.recomputed[] | select(.id=="best-leg-fee") | {checked, bad, examples}'`:
  expect 90 checked (the three set legs left out), and KXETHY's example gone if its series is stored fee-free (or shown
  with feeType and multiplier if it is not).
- /api/health: a `datacheck` item in the health list's quality group.

## Deliberately skipped (low value)

- Re-reading KXETHY's series fee by hand: a write and an exchange read, the integrator's and the server's.
- The rest of item 2's list (above), each with its reason.

## Changelog lines (for the integrator; English)

- fix: The standing data check no longer calls a kept set's fee or a fee-free Kalshi series' zero fee wrong: it judges each Kalshi leg at its series' published rate and names that rate, so a red fee reading is a real one. (fix)
- feature: When a sampled table starts to disagree with its stored rows, or the standing check stops, the header's Health pill turns red and the Health alert opens an issue, so a broken table reaches you without waiting for an audit. (feature)
- fix: The weather, economy and props boards say when they are empty because Kalshi paused the site after a refusal, and until when, so an empty board is not mistaken for no markets. (fix)
- data: The bets health counts the Kalshi 91-99¢ test's closed markets among the bets waiting for a result, so a stuck one shows on the health page. (data)
- fix: Track record says which job grades the buying windows, value, Screener best-day, top picks, challenger and ratings6 records, so a stalled one points to where to look. (fix)
- fix: The props book, Senate trades, model health, service levels and weather forward record show how old their stored figures are, so you can tell a stale table at a glance. (fix)
- feature: On a phone, the Signal card at the top of each market page opens with its verdict and record; the six indicators are one tap away, so the chart is reached sooner. (feature)
- fix: The live check measures the Live monitor's settle by its prices, not by its ticking count of fresh markets. (fix)

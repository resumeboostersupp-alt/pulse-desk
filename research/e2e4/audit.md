# e2e4: data and formulas end to end, round 4 of 40 (2026-12-25)

Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end) first, then G2 and G1. Started from
research/e2e3/audit.md's ranked list (e2e3 merged to main during this round, after it began), sig9's open item and
audit22's not-verified line.

How it was checked:
- Code read hop by hop: the squeeze watch's chart parts (board chart and Under $10 digest -> view -> v1/v2/v3 records),
  the SEC twelve months (companyfacts -> parseFundamentals -> kept copy -> value score), the Opportunities record's
  filters (screener_rows -> readOppInputs -> writeOpps), and every exchange request's count (takeTurn/count -> the
  pacer's memory -> flushCounts -> kv exchange-requests:<instance> -> /api/health).
- Pure functions and hand-made rows; the before values re-run on an untouched copy of main (below).
- No live read was useful this round: e2e3 (board cut, coin day basis, board day) merged to main during the round but
  was not deployed, and the three new checks need this branch deployed. No outside host was asked; every test ran with scripts/no-real-fetch.mjs.
- Nothing was re-scored; no verdict, pass bar or scored entry changed.

## Pipelines traced, and where values broke

1. **Squeeze watch chart parts** (pipeline 6). above20At and up5At count by position in the stored closes. When a
   session is missing from the closes, "up 10%+ in 5 sessions" compares with the close 6 sessions back, and the
   "20-session average" spans 21 sessions. pipeline10 fills the board's series from stored closes, but where no store
   holds the session the position count still reads across the gap. The Under $10 digest is not filled. The three
   squeeze records are registered, so the session count is a new version recorded beside them (fix 1).
2. **SEC twelve months** (pipeline 7). When the newest four quarters are four in a row, a figure any one of them lacks
   makes the twelve-month figure "not known", even when those four quarters are exactly the fiscal year whose 10-K
   files the figure. The value score then drops the yield, or the stock ("no revenue in the last twelve months").
   Fixed under a registered amendment (fix 2).
3. **Opportunities record count** (G2, sig9's open item). writeOpps keeps the session's BUYs that are not of another
   session and not read outside the registered data (OUTSIDE_RECORD_NOTE), then one class per company. sig7-check's 477
   counts every BUY, so 461 against the expected 465 to 472 is consistent with outside-record and other-session BUYs left
   out. No route counted them. There is one now (check 1). It must be read before the 12-26 session's rows replace the
   12-24 ones.
4. **Exchange request counts** (audit22's not-verified line). Every Kalshi and Polymarket request is counted in the
   process's memory. flushCounts writes at most once a minute, and only when called. saveRefusals forces it (audit22),
   but a step that reads an exchange and does not end with saveRefusals left its last minute of counts unwritten, and
   they were lost when the process ended. Every route and lane end already calls flushNetMeter, so the forced write
   goes there (fix 3).

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G4, G1 | Squeeze above20/up5 counted by NYSE session (squeeze.ts above20BySession, up5BySession; board chart `sq.ss`; Under $10 digest digestSessions; view rows `ss`), and a new record kind `squeeze-sessions-day` written beside squeeze-v1's record for the same stocks. Registered first as 2026-12-25-e2e4-squeeze-chart-by-session (descriptive, expected answer first). | 100 six sessions back, 112 today, the 5th session back missing: position count `up5 = true` | session count `null` (not read). With every session held, both give the same answer. The record counts agree, differ and not-read per part and per list, plus the watch calls that would change. |
| 2 | G4 | SEC twelve months from the same fiscal year (e2e4/ttm-year.ts; sec-facts.ts parseFundamentals; value/score.ts figuresOf and ttmOperatingIncome read kept copies through it). Registered amendment 2026-12-25-e2e4-sec-ttm-same-twelve-months. | Four quarters 2025-03..2025-12, Q2 net income not filed: `ttm.netIncome null`, operating income `null`; the 2025 10-K holds 62M | `ttm.netIncome 62M`, `fromYear ["netIncome"]`, operating income 124M. When the newest quarter is 2026-03-31 (not the fiscal year), both stay null. A figure the quarters all hold is never replaced. |
| 3 | G4 | flushNetMeter writes the exchange pacer's counts, forced (net-meter.ts) | Two Kalshi requests a second apart, then the route's end: 1 row written, and the second request is not in it | 2 rows; the second holds both requests |
| 4 | G2 | Read-only check `step=opps-count`: the session's BUYs, those of another session, those read outside the registered data, the classes left out, and the record's own count | No route gave the filter's names | One line per session, plus the names (sig9's 461 against 465) |
| 5 | G4 | Read-only check `step=ttm-corpus`: the kept SEC copies with four-quarter twelve months, and how many gain a figure under fix 2 (the amendment's corpus, read from stored rows) | Not countable | Counts and up to 80 names, revenue first, paged |
| 6 | G4 | Read-only check `step=squeeze-sessions`: the stored view's rows, session parts against position parts (what the new record holds) | Not readable | Counts and up to 40 differing rows |

The before figures come from an untouched copy of main (the same fixtures run through main's functions):
`up5 across the gap (position count): true`, `ttm netIncome: null operating income: null year netIncome: 62000000`,
`pacer rows written after the route's end: 1 (the second request is in kv: false)`. On main, src/lib/e2e4/e2e4.test.ts
fails: its new functions do not exist there.

## Weaknesses not fixed, and why

- Squeeze v1/v2/v3 still read the position count. They are registered, and the new record measures how often it matters
  before any version's inputs change (2% line in the entry).
- rvol2Within5 (the 2x-volume part) also counts by position. It was not in the ranked item; the same record shape can
  take it in a later version.
- SEC twelve months when the newest quarter is past the fiscal year end (year + year-to-date - last year's
  year-to-date): this needs two spans' figures in the same tag. Rule 2 leaves it alone. The corpus count shows whether
  it is worth an entry.
- SEC share count carried by splits only, and cheap-growth's period-end look-ahead: registered inputs, not reached.
- e2e3's live checks (board-cut venue split, db-explain on bets_volume_dollars, quotes?board=crypto dayBasis, the board's
  day after 19:00 ET): e2e3 merged during this round and is not yet deployed. They are listed under the integrator checks for after its deploy.
- Prices re-trace after the 24 h coin basis (Yahoo against Coinbase over 2%; Kraken samples across instances): this needs
  e2e3 live for a day.
- The exchange counts of a process that dies mid-step, before any route end: still lost. Only a per-request write would
  keep them, and that is one database write a request.

## Registrations

- e2e4-a, alone in its commit with its two test-ledger rows, before the code:
  - `2026-12-25-e2e4-squeeze-chart-by-session`: a new version (s1) of the two chart parts. Descriptive, read once after
    20 written sessions. Expected first: under 2% of rows off on the board list; under 2% (or 2% to 20% if the digest's
    answer drops sessions) on the Under $10 list; watch calls change on under 0.5%.
  - `2026-12-25-e2e4-sec-ttm-same-twelve-months`: an amendment of the value records' twelve months. Expected first:
    0.2% to 3% of four-quarter copies gain a figure, under 1% revenue, and fewer than 10 stocks join the eligible pool.

## Read-only checks for the integrator (inside the window, cron secret, after this branch is deployed)

- `/api/collect?only=audit1&family=e2e4&step=opps-count&day=2026-12-24`: read it BEFORE the 2026-12-26 session's
  screener rows are written (12-26 after about 21:00Z). Expect `buysRead` about 477, `otherSession` + `outsideRecord` +
  `oneClassDropped.length` = `buysRead - wouldWrite`, `wouldWrite` 461, and `record.count` 461 with the line "the same".
  `outsideRecord` should be about 11 to 16 (477 - 5 classes - 461). A different `wouldWrite` means a row moved session.
- `/api/collect?only=audit1&family=e2e4&step=ttm-corpus` (then `&offset=800`, and so on while `next` is set): `lines[0]`
  gives copies read, four-quarter copies, same-year copies, and gained (and %). Compare the gained % with the expected
  0.2% to 3%. `examples` names the stocks.
- `/api/collect?only=audit1&family=e2e4&step=squeeze-sessions`: after the first board and view built post-deploy,
  `rowsWithSessionParts` should be near `rows`; `counts.byList.explosive.above20Off` should be under 2% of
  `counts.byList.explosive.rows`. The first `squeeze-sessions-day` row appears with the next v1 record (20:20Z on a
  session); the collector note reads "session-counted parts for <day> written (...)".
- `/api/health?detail=1`: after a bets lane run, the Kalshi `hourByPath` should hold the run's book shapes
  (`/markets/*/orderbook`) beside its list shapes, with no hour that has list requests and no book requests.
- e2e3's checks, unchanged, once e2e3 deploys (research/e2e3/audit.md: board-cut, db-explain, quotes?board=crypto, the
  board's day).

## Owner questions

None new. Open from earlier rounds (not acted on): the options partial-day amendment; a cross-process Kalshi per-minute
count.

## Not verified

- Every live figure above: the three checks need the deploy.
- Whether the Under $10 digest's answer drops sessions (it decides between the two expected answers in the squeeze entry).
- The forced pacer write's cost: one kv upsert per route or lane end that holds counts (tens a day). Expected to be
  small, not measured.
- No page was seen (the squeeze and Undervalued pages show no new wording; the Undervalued rows can gain a yield).

## Ranked next-round list

1. Read the three e2e4 checks and e2e3's checks after the deploys; close sig9's 461 against 465 with opps-count.
2. Squeeze: if the record's first sessions pass the 2% line, register v1/v2/v3 input versions counted by session
   (expected answer first). Include rvol2Within5.
3. SEC twelve months past the fiscal year end (year + year to date - last year's year to date), if ttm-corpus shows a
   material count.
4. Re-trace prices after the 24 h coin basis has been live a day.
5. The Best buys first grade (12-31 13:03Z) through e2e3's best-grade dry route.
6. Options records' prior window by sessions (owner question).

## Skipped as low value

- A per-request write of exchange counts: one database write a request, for counts the route-end write now keeps.
- A page line for the session-counted squeeze parts: the record is descriptive; no shown figure changes.
- Re-running sig9's one-class read: its figures are recorded; only the 461 gap was open.

## Checks run

- Related tests (scripts/related-tests.mjs --why: 548 files after the rebase onto e2e3), in 28 batches of up to 20:
  normally 3,972 passing and 0 failing, and under the clock-ahead import 3,972 and 0. Before the rebase, 543 files, the
  same in both modes, after one fix (scripts/fetch-guard.test.mjs named the round's test: it now loads the guard first).
  After the last rebase (desk.tsx and changelog.ts on main), the 63 tests that read those files and the ledger, list and
  figures tests: 525 and 37 passing in both modes. narrow-tsc exit 0. Failing first: src/lib/e2e4/e2e4.test.ts fails on
  main. The personal-information grep: 0 hits.

## Changelog lines

- data: The short squeeze watch now also records, each session, its 20-session average and 5-session rise counted by trading session, beside the readings it is judged on, so a reading taken across a missing session can be counted before any version changes.
- fix: When a company's newest four quarters make up its fiscal year and one quarter's filing lacks a figure, the twelve-month figure now comes from the annual report for those same months, instead of showing as not known on the Undervalued list.
- fix: The health page's Kalshi and Polymarket request counts now include the requests made in the last minute of each job.

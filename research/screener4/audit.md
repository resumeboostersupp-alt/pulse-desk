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

## S4. Scans today (Screener, Unusual moves and scans view)

- New BUYs and BUYs dropped: each finished build lap stores the session's BUY list (kv `screener-buy-days`, the newest
  15 sessions); the view compares the newest stored session with the one before it. The first comparison exists after
  the second lap that follows the deploy.
- Stocks moving now: from the board's stored quotes (price_points) since 09:30 New York; flags are a gap at the open
  (3% or more from the prior close), a move at least twice the stock's usual day (5% when no usual move is stored), and
  a 52-week high carried higher. Descriptive lists: no new BUY claim, so nothing to register (S5).
- Pre-market and after-hours movers: read from the existing scans' stored views (kv `premarket-scan`,
  `after-hours-scan`), joined to each name's stored reading.
- Every scan's timing and coverage, judged at read time: the $1B+ scan (close + 4 h, 95% of the list), the wider scan
  (close + 8 h, 80%; paused shown amber), the universe read (close + 15 h, 90%), the Screener build (a lap in the last
  3 h, 97% of the previous lap's rows), pre-market (09:15 New York on session days), after hours (close + 2 h), plus
  the history backfill's progress. Late or shrunk shows red on the Screener. **Data status row:** the data-status files
  are tabs17's, so the integrator should add one registry row reading `scanHealth` (src/lib/screener-scan.server.ts)
  after tabs17 lands; nothing on Data status changes from this branch.

## Screener tab items

1. Sector and industry: a stock on neither of the site's lists takes its sector from the SIC code its SEC filing list
   states. The Form 4 reader already fetches that list (data.sec.gov submissions); it now keeps `sic` and
   `sicDescription` in the same kv copy (no extra request). Shown as "<SIC words> (SEC SIC nnnn)", dated by the day the
   list was read. Fills as the Form 4 reader reaches companies; funds' categories are not stored anywhere, so funds stay
   "not read" (no source in the allocation).
2. Short interest: the FINRA reader now keeps every other US listing in the Screener from the pages it already reads
   (kv `short-interest-wide:<date>`, KEEP_REV 3 reads the six kept dates once more: about 6 × 2 pages), copied into
   `short_interest_reports` by history keep; the cell shows the settle day. The copy now counts each key's own symbols,
   so a report's later rows still copy (test in history.server.test.ts).
3. Earnings and insiders: an empty insider cell is 0 ("none filed in 90 days, Form 4 list read") or null ("not read
   yet"); every row carries the earnings calendar's read day, so an empty earnings cell reads "none on the calendar read
   <day>". Both notes are in the CSV.
4. Plain-words reasons: every row's reading line already says why (readingText); every Best buys row adds why it ranks
   where it does.
5. Saved screens, client-side sort/filter on every column, phone layout, new/dropped per preset: NOT DONE. The column
   table is src/components/screener-table.tsx, which tabs16 changes; the Every stock view already keeps its screen in
   the address. New/dropped BUYs are in Scans today (whole list, not per preset).
6. Speed p95 < 2.5 s: NOT MEASURED. It needs the live check's stored timings, and the Live check is not to be
   dispatched from here. The new views each make one server read (two kv rows plus today's BUY rows, a few hundred).

## BEST. Best buys

- View: the Screener's first sub-tab "Best buys" (key `opportunities`, so old links land; screener3's agreement list
  follows it). Order (src/lib/screener-best.ts): tier A a rule whose test passed (none today: every tested board rule
  that fires has "no edge" or "edge before costs only", and no learned rule is active), tier B under a live forward
  test (more independent agreeing readings first), tier C readings outside any record; tradable first in each tier.
  Each row: why it ranks there, the record of the rule behind it ("too few graded yet" until 10 graded sessions; then
  sessions, names, share beating SPY, mean after costs vs SPY), and dollar volume.
- Rule records: worked out in the Screener grading job (`/api/jobs?screener=grade`, its own job and workflow, not the
  collector's grade lane) from the stored outcomes of signals1-day (BUY arm), screener2-wide-day (BUY-LIQUID) and
  screener3-opps-record; kv `screener4-best-rules`.
- Combined ranking registered: `research/screener4/register-entry-best.json` is the entry
  2026-12-21-screener4-best-buys-forward. research/register.json is changed on builder/tabs17, so this branch does not
  touch it: **the integrator appends that object to register.json's `entries` in the same deploy**, before the first
  recorded session (BEST_FROM 2026-12-22). Shown "tested forward, not yet proven" until judged.
- Report card: the top 10 tradable names a session (estimates kind screener4-best-day, written by the build 8 h after
  the close, once), graded at 5, 20 and 60 sessions (kinds screener4-best-5/20/60, each once) in the same grading job,
  card in kv `screener4-best-card`, shown on the Record tab and under the view.

## Changelog lines (changelog.ts is tabs16's and nfl2's; add after they land)

- feature: "Screener: Best buys leads the Screener. Today's BUYs are ranked by registered evidence only: a rule whose
  test passed first (none yet), then BUYs under a forward test with more readings agreeing, each with the record of the
  rule behind it and how easily it trades. The daily top 10 are written down and graded 5, 20 and 60 sessions later
  against SPY after costs, on the Record tab. Tested forward, not yet proven."
- feature: "Screener: Scans today on Unusual moves and scans: new BUYs and BUYs dropped since the session before,
  stocks moving now (gaps, outsized moves, new highs), pre-market and after-hours movers, and whether each scan ran on
  time and covered its list (late or short shows red)."
- feature: "Screener: every listing without a BUY / NOT A BUY reading is counted under one plain reason; listings that
  trade on fewer sessions are asked for two years of closes once, and Marketstack's stored history fills older closes
  and volumes with no extra request."
- feature: "Screener: a stock on neither list now shows its sector from its SEC industry code; short interest is kept
  for every US listing with its settle date; an empty insider or earnings cell says whether it was read."

## Integrator, after deploy

1. Append research/screener4/register-entry-best.json to register.json (before the 2026-12-22 close is recorded).
2. `/api/jobs?screener=status` (cron secret): paste `whyNo.text` under S1 AFTER.
3. After the next build lap past 8 h after a close: estimates rows of kind screener4-best-day and screener3-opps-day
   for that session; after the next screener-grade run: kv screener4-best-rules exists and the note says "best buys".
4. Data status registry row for scan health (see S4), after tabs17.

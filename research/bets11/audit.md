# bets11 audit: the bets lists' refresh, an honest error for one-way cells, a second NFL closing line

Builder bets11, branch builder/bets11, base origin/main (the integrator's formulas1 merge). Reads through /api/jobs with
the cron secret only; nothing was asked of Kalshi or any refused host from this machine, and the site was not opened in a
browser.

## Two patches, and why

- bets11-a: item 1 and the clusteredMean floor. No register entry needed: no registered test reads it.
- bets11-b (held): the mark-fill re-read's owner route and the NFL closing quotes. Each needs its entry in
  research/register.json first. pipeline7 is changing that file and src/lib/test-ledger.ts, so neither was edited here.
  The entries are in research/bets11/register-entries.json and the ledger lines in research/bets11/test-ledger-lines.txt.
  NEITHER ENTRY IS REGISTERED YET. Once pipeline7 lands: append both entries (registeredAt = the real time), add the two
  ledger lines, commit that alone, then apply bets11-b. Never deploy bets11-b before them: its collector step starts
  keeping closes on its first run.

## Value ranking (done in this order)

1. Item 1, the lists refreshed about hourly instead of every collector run: every price, spread and cost on the Kalshi,
   Polymarket, Bets, Politics, NFL and Weather tabs reads them.
2. Item 2, a t of 38.5 that meant nothing: the one figure that could have started a forward test of resting quotes.
3. Item 4, the waiting diagnostic: decides whether any graded record is stuck.
4. Item 3, a second NFL closing line: described only, and it fills over seasons; done last.

## Item 1: the Kalshi and Polymarket lists refresh every collector run

Cause (fresh1): bets.server.ts skipped a refresh when the newest row of EITHER exchange was under 30 minutes old. The
collector runs about 30 minutes apart, so it often found 29 minutes and skipped, and the lists refreshed about hourly.

Fix: `betsFresh` skips only while BOTH exchanges' newest stored rows are under 20 minutes old
(`select venue, max(seen_at) ... group by venue`). An exchange with no stored rows counts as behind. The 20-minute refresh
claim (`bets-started`) still stops two refreshes inside one window. A Kalshi refusal (429) still pauses Kalshi: its
reads stop at once while it cools off (bets-guard.ts pausedFor), and a run started only because Kalshi is behind reads
Polymarket and leaves Kalshi alone.

Tests (src/lib/bets11.server.test.ts, in-memory Postgres, a fake exchange that refuses): fresh lists are skipped with no
request; 29 minutes refreshes (failed on the old rule); one exchange 70 minutes behind with the other at 5 minutes
refreshes (failed on the old rule) and asks the refusing exchange once at most.

## Item 2: an honest error when every market in a cell settled one way

`clusteredMean` (bets-strategy.ts) now takes each row's outcome and price paid when the caller has them. When every row
won or every row lost, the cluster error holds only the spread of prices paid, so the error becomes the larger of that
and the coin-flip floor sqrt(p(1-p)/markets), and the result says `oneWay`. Rows without outcomes read exactly as before
(every existing caller, including every scored entry).

learn7's study is to be re-read under a NEW entry, drafted as 2026-12-21-bets11-mark-fill-floored-read (described only; learn7's entry,
trigger and words untouched). The same fills and cells, the floor where a cell is one way, and a cell clears only when
learn7's trigger holds and its t is at least 2 (fixed before the read).

Expected from the cells already published (/api/jobs?bets=mark-fill at 07:08Z 2026-12-21, 1,222 settled fills, 65
markets; the floored figures are worked out by hand from the means, assuming every fill in the cell went one way):

| Cell | Fills / markets | Mean after fee | learn7's error, t | Floored error, t |
|---|---|---|---|---|
| Polymarket 90-98¢ | 107 / 18 | +7.37¢ | 0.19, 38.5 | about 6.2¢, about 1.2 |
| Polymarket 2-10¢ | 105 / 23 | -7.15¢ | 0.23, -30.5 | about 5.4¢, about -1.3 |
| Polymarket 75-90¢ | 162 / 22 | +8.21¢ | 6.06, 1.36 | not one way: unchanged |
| Kalshi 90-98¢ | 68 / 16 | +1.83¢ | 3.32, 0.55 | not one way: unchanged |
| Kalshi 50-75¢ | 58 / 11 | +14.49¢ | 6.63, 2.18 | not one way: unchanged; under learn7's minimums (60 fills, 15 markets) |

This is NOT the registered read, which runs on the deployed route. The t bar of 2 was fixed with these figures already
known, which the entry discloses, so it is not a blind test. No forward test of quotes at the mark is registered now;
one may be only if the first deployed read has a cell that clears.

## Item 3: a second closing line for the NFL figures (drafted, not registered yet; described only)

Entry 2026-12-21-bets11-nfl-exchange-closing-line is to be registered before any close is captured. Each game's Kalshi and
Polymarket market ids are learnt from the stored list before kickoff; the newest stored quote at or before kickoff (at
most 3 hours before it, from bet_snaps or the stored list) is copied into kv 'nfl-exchange-close' by the collector's NFL
step, because bet_snaps keeps only 30 hours. Each figure's lean from the exchange's own written price is then signed
against that exchange's move to its close, with the CR1 correction and a shuffled-side placebo, judged once on
2028-01-10. Shown nowhere on the page; `/api/jobs?nfl=clv` returns it as `exchange`.

## Item 4: verdicts still waiting for a result

| Read | Kalshi | Polymarket | Missing | Over 7 days |
|---|---|---|---|---|
| Integrator, 2026-12-21 06:38Z | never asked 57 (under 6 h), pending 22 (oldest 43 h) | open 109 (oldest 50 h), never asked 68 (under 6 h) | none | 0 |
| This builder, 07:09Z | pending 42 (oldest 44 h), never asked 34 | open 118 (oldest 50 h), pending 6 (4 of them 3-7 days, oldest 78 h, 28.5 asks on average), never asked 4 | none | 0 |

Nothing to fix so far: no market came back missing and none waits over 7 days. The four Polymarket verdicts pending 3-7
days are three markets (7869564, 7869565 twice, 7869567); Polymarket still reports their results as not final. The
integrator's saved file is cut off at 1,501 bytes, inside its last row, so that row is not in the table. The second read
is half an hour after the first, not a day: the 24-hour re-read had not happened at hand-back.

## Owner decisions (listed, not changed)

- nfl-game-model.ts `clustered` has no G/(G-1) correction (CR0); every other cluster error on the site has it (CR1).
  Three entries name it as their scorer. For the two running forward tests (2026-12-06-nfl-game-anchored-forward and
  2026-12-21-accuracy2-nfl-closing-line-value) its t reads sqrt(G/(G-1)) too high: about 3% at 17 season-weeks and 4.4% at
  the closing-line test's 12-week minimum. A t near the bar at judging (2.24 for the closing line) could pass under one
  and not the other. Changing it would change registered scorers, so it is the owner's call before 2028-01-10.
  The drafted NFL entry uses the corrected error.
- formulas1's `takerFeeOne` change (Polymarket's null rate charges the 5% ceiling) is kept as is.

## Not done, and why

- A forward test of resting quotes at the mark: the registered read has not run yet, and no cell is expected to clear.
- Any page text for the second NFL closing line: it would add words without a decision until 2028.

## Integrator after deploy (2 is patch a; 1 and 3 are patch b)

1. `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/jobs?bets=mark-fill-floor" | jq '{oneWay, verdict, cells: [.cells[] | {venue, band, fills, markets, t: .all.t, oneWay: .all.oneWay, clears}]}'`.
   Expected: Polymarket 90-98¢ and 2-10¢ one way with t about 1.2 and -1.3; verdict.met false.
2. Two collector runs later, the bets log line should no longer read "bets fresh" on alternate runs, and the
   newest Kalshi and Polymarket rows should be under about 35 minutes old. (Kalshi's list is read in parts, so one
   Kalshi row can still be up to about 2.5 hours old.)
3. `/api/jobs?nfl=clv` `.exchange`: games learnt this week, and closes after the next kickoffs.

## Checks

- 40 test files that import or read the changed files: 390 pass, 0 fail, normally and 120 days ahead; scripts/learn7-suite 3 pass.
- CI on builder/bets11: run 50757364360 (patch a) and 50758748137 (a and b, before this note's last edits): success.
- Not verified: anything on the deployed site. The collector's refresh rate is only proven in tests.

## Changelog lines (for the integrator)

- The Kalshi and Polymarket lists now refresh on every half-hour run instead of about once an hour. Polymarket's most
  traded prices are now at most about half an hour old, and Kalshi's full list comes round in about two and a half hours
  instead of about five, unless an exchange is refusing us.
- The study of resting quotes at the mark no longer mistakes a run of one-sided results for an edge: where every market
  settled the same way, its error now includes the chance of the other result. Nothing is claimed from it.
- (patch b only) The NFL desk now also keeps each game's last Kalshi and Polymarket price before kickoff, a second closing line to
  check the two NFL forward figures against. It is recorded now and judged in January 2028.

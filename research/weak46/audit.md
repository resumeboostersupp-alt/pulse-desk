# weak46: four small holes other rounds found on 2026-12-28

Not advice. Nothing here is live yet: this describes the patch and what was measured before it.

## In short

| Item | What was true | What changed | What it gives the owner |
|---|---|---|---|
| 1. Our own host's failures | All were one answer, 503 "nothing held", to our servers asking for two stored price copies | Each release carries both copies; the edge's copies run out inside a database window; a coin sample is kept every half hour; "nothing held" is a 204 | A coin's or a finished future's day change should be there right after a release, not up to half an hour later |
| 2. Our chance had no version | No stored Weather or Props row named its formula | New rows name it; a test fails if the formula changes without a new name; the buys14 gate shuts on any other version | A future pass can only ever open the formula that earned it |
| 3. Ledger text | Three lines said "not yet run" for tests that had been read | The three lines, their buys12 placement, and a test that finds such a line | The test list says what happened |
| 4. `MARKS_PER_DAY` | The limit is per run; the plan assumed about ten times the real rows | Name, comment and the plan's figure | The storage plan can be read as it stands |

## Expected, written before any figure was read (2026-12-28 19:59 UTC)

1. **Our own host.** The callers are page reads, `/api/quotes` itself and the tick, asking for two shared copies: the coins' and the
   futures' stored prices from a day ago. Most failures are 503, our own "nothing held just now", given when the edge has no copy and
   the database is outside its ten minutes; a few are asks cut off at 3 seconds. None is a 304. No figure goes missing: a coin says
   "since 00:00 UTC" and a future shows no day change until the next database window.
2. **Formula version.** No row of either family names the version of the shown chance.
3. **Ledger.** One line besides the bets8 one, at most, still says "not yet run" with a judgement on file.
4. **Marks a day.** About 8,000 Kalshi and up to 3,000 Polymarket rows a day, more than twice what the storage plan assumes.

## Against the expected answers

1. **Mostly right.** Callers, paths and the 503 were as written, and none was a 304. Wrong in one part: the database being shut was not the only
   cause. 108 of 789 came inside the window.
2. **Right.**
3. **Wrong.** Two other lines, not one.
4. **Wrong.** The rows are about a tenth of the plan's figure, not more than twice it. Polymarket writes about 4,850 a day, not up to 3,000.

## 1. Our own host

**Which.** Vercel's request log, 24 hours to 2026-12-28 20:00 UTC, asks from our own servers to `/api/quotes`:

| Answer | Asks |
|---|---|
| 200 from the edge | 2,684 |
| 200 worked out | 642 |
| 503 | 789 |
| 302, asks to a release's own address, sent to a sign-in page | 85 |

Every 5xx was a 503 to `?coinbases=1` or `?futurebases=1`. The health page's own tally (50 of 1,386 in the hour to 20:00, 312 of 2,082 in the day) counts less, because
a server that stops loses what it had not written. Its callers were `api:quotes` (1,002 a day), three page reads (539, 239, 122) and the tick (135).

**Why.**

| Cause | 503s | Mended by |
|---|---|---|
| A release starts with an empty edge copy, and only a database window can fill it. 25 releases, 19 begun outside a window, 159 minutes in all | 601 | `scripts/day-bases-file.mjs`: the build's last step writes both stored rows into the release as `/day-bases.json` |
| A copy ran out between two windows, or was not there for another reason | 80 | `keepIntoWindow`: a copy runs out half a minute after a window opens |
| Inside a window: no coin price from a day before, since samples came only when somebody opened the board (none 2026-12-27 19:30 to 21:37, none 12-28 10:30 to 12:30) | most of 108 | `keepCoinSamples`: the tick asks Kraken once each half hour, only if no server has sampled it |
| Inside a window: a second ask within a minute was told "nothing held" while the first was still reading | some of 108 | The second ask waits for the same read |

The last two are not split: the log does not say which. The causes are read from the code and the times, not from a trace of each request.

**Did a figure go missing?** None was wrong. Kraken's 18 coins said "since 00:00 UTC" and finished futures "since last trade" until the next window, up to
about 28 minutes after a release.

**What counts as what.** Nothing held is now 204, an ordinary answer. A store that did not answer is still 503 and still counts. No failure is hidden: the
count falls because the copies are there, and a 204 that lasts would show as a coin labelled "since 00:00 UTC".

**Cost.** One more read of two rows a build, while the build's migrations have the database awake; at most one Kraken request a half hour.

**Left.** The coin holes of 12-28 stay until a day after they happened: about 70 minutes in all, the last near 11:40 UTC on 12-29, will still have no day-back price.

## 2. The version of our own chance

- `oursV` is stored on new rows of kinds `crowd` (Weather, Props), `wx-more` and `props-news`: `wx-ours-v1`, `props-ours-v1`. Old rows have none and never will.
- `scripts/weak46-formula.mjs` hashes the source of every function and constant behind each chance, followed through imports. Hashes are in `formulas.json` and
  named in the register entry 2026-12-28-weak46-own-chance-version, entered before the code.
- The test was tried on 13 changed figures (all found), one new input (refused), and a comment, a new station and an unrelated rename (all let through).
- The gate: after a pass, the test's rows must name exactly one version, and the site must run that one. Contracts first flagged by another version are not called.
  With no pass recorded, as today, it still asks the database nothing.
- Weather's formula code is the same as at bp13's commit. Props' was only moved into a function (algo9), with the same arithmetic; read in the diff, not hashed,
  since the check does not find the older shape. That is why unnamed rows from before the first named one may count as the same version.
- Limits: a change at a forecast provider is not seen. A tidy-up that changes no figure still needs a new version, and during a test that would leave two versions
  and keep the group shut. No registered test's rows, rule or hash was touched.

## 3. Ledger lines

| Test | Said | Says now | Source |
|---|---|---|---|
| 2026-12-20-bets8-history-v3-backtest | not yet run | too few to tell | research/bets9/audit.md |
| 2026-12-22-outside2-matcher-corpus | not yet run, "not drawn yet" | did not pass (precision 0.889, bar 0.95; version 2 stays) | research/outside3/audit.md |
| 2026-12-22-sentiment7-bet-stance-lead-or-follow | not yet run | descriptive record, with its two shares | research/bets14/audit.md |

No test was scored again. The first two were added to buys12's "about bets, weather or sport" (39 to 41; left out 124 to 126); the third has no pass or fail.
The word for the matcher corpus is this round's reading of its registered bar: the outside3 notes say "not adopted". The integrator may prefer another.

`src/lib/weak46/ledger-says.test.ts` reads every round's notes for a "not yet run" or "running" test written there as read. Before the edits it named exactly these
three, and one planned date it no longer counts. It sees full ids only, not short forms such as "-v3".

**Not settled:** 2026-12-22-sentiment7-event-score-change still says "not yet run". No note records a reading, so it was left.

## 4. Marks a day

`bet_marks`, 2026-12-14 to 12-27, from algo16's run 52367569911 (no new database read):

| | Median a day | Least | Most |
|---|---|---|---|
| Kalshi | 8,032 | 7,009 | 10,545 |
| Polymarket | 4,852 | 4,453 | 5,221 |
| Both | 12,847 | 11,745 | 15,448 |

The plan (research/backend-plan-2026-12-08.md) assumed about 120,000. The table grows 3.8 MB a day and is 78.0 MB. The limit itself, 3,000 a run for each exchange, is unchanged.

## Skipped as low value

- The 85 redirected asks: a new release's own address sends our server to a sign-in page. A few a release, no figure lost, and the redirect is now simply not followed.
- `oursV` on the morning rows: they already carry a version of their own.
- Retiring the edge copies for the release's file alone: the file ages, the copies do not.

## After the deploy

1. Build log: a line `[day-bases] N coins, M futures`. `/day-bases.json` answers 200.
2. Right after a release that lands outside :00-:09 and :30-:39, a finished future shows its day change. `/api/quotes?coinbases=1` there is 200 or 204, not 503.
3. A day later, health: failures of our own host near 0 of its requests. The holes named above may leave some 204s, which do not count.
4. `/api/quotes?coinbases=1` two days on: samples about every half hour for each coin, no gap over an hour.
5. A Weather and a Props row written after the deploy carry `oursV`.
6. `mode=bp13-map`: both `ownBuy` groups shut, "no look recorded" as before.
7. The three ledger lines read as in section 3.

## Not verified

- Nothing has run on Vercel: not the build step, not that the platform serves a file added after the framework's own build, not the tick's Kraken request.
- That the day's 503s fall. The expectation rests on the split above.
- No stored row was read to confirm none carries `oursV`; the writers' code shows it.
- The gate has only met made-up rows; no test has been read, and neither is expected to pass.

## Checks

- Types: clean on the code as pushed. The round's four test files, buys12's placement, buys14's, the ledger's, e2e13's coin test and e2e14's: pass, and pass with the clock 120 days ahead.
- CI run 52377705723 failed on one test, `parser-versions.test.ts`: the commodity prices' kept copy uses the futures' stored row, whose reader changed. Its figures read
  the same, so its version stays and only its print was renewed. That test should have been run here first.
- CI run 52406537183, with that mended (commit 17975ef22): green. Its clock-ahead job does not run on a branch push, so only the files above have met the later clock.
- The personal-information grep: 0 hits.
- The commit that adds this audit has the subject "x", a slip. It was already pushed, so it was not rewritten.

## Changelog lines

- fix: Right after an update of the site, coins and finished futures should show their change over the last day straight away. Before, they could show a shorter span, and say so, for up to half an hour.
- data: Coin prices are now kept every half hour whether or not anyone has the board open, so the change over 24 hours no longer has gaps a day after a quiet hour.
- model: Each new Weather and Props row now names the version of the formula behind our own chance. If a formula ever passes its test, only that version can be shown as a BUY. Nothing is shown as one today.
- fix: Three tests in the list said "not yet run" although they had been read: the history edge by hours to close (too few to tell), the check that matches questions between sites (did not pass) and whether stories lead bet prices (a description, no pass or fail).

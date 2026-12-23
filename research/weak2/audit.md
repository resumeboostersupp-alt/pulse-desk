# weak2: the weakness track, round 2 of 15 (2026-12-23)

Owner: "Can we audit every weakness you just mentioned 10 times and upgrade this each time" (15 rounds). Round 2 takes
weak1's ranked next-round list (research/weak1/audit.md) as its starting point. Everything below was read on
2026-12-23 between 08:00Z and 12:10Z. The database was read only inside the window, and only through read-only routes
(the estimates backup page route, the health detail, and the two stance routes with dry=1). No refused host was asked,
no request rate went up, no orders or sizes were given, and nothing was spent.

Order of value: W1 (the live check is the only way to see the site from here, and it turned red over a company name)
> W5 (each red run e-mails the owner) > W3 (rules stale inputs in or out) > W2 (a properly specified question, and
the counts that bound it) > W4 (facts for an owner switch) > W6.

## W1 Visibility

**Audited.** The first live-check run with weak1's key shots (run 51283696475, 08:11Z, on f05bc72c) is in
weak2-data/lc-51283696475 (not in the repo). Its 18 records: 16 photographed, 2 missed. Both `kalshi-bet-panel`
records (wide and phone) failed with `locator.click: Timeout 10000ms exceeded` and left no photo. The quiet-view
records were clean (no outside host, no socket, CSP header present). The normal pages hold three sockets
(streamer.finance.yahoo.com, ws-feed.exchange.coinbase.com, ws.kraken.com). Each record has one CSP report about
`unsafe-eval`. I curled the deployed quiet header at about 09:00Z: `connect-src 'self'` is present, `cache-control:
private, no-store` is set, and the answer carries **two identical `set-cookie: pd_quiet=1`** lines. At 08:06Z the
header was not deployed yet. The live check went red 4 times on 12-22/23 (runs 51198428464, 51203077036, 51206497829,
51215845405) because the smoke text rule for `Infinity` matched the company name "Infinity Natural Resources" (INR)
on the exploder and drivers pages.

**Upgrades.**
1. *The smoke rule tells a company name from a leaked Infinity.* Before: `/(?<![\w-])-?Infinity(?![\w-])/` matched
   "Infinity Natural Resources Inc." and failed the whole live check (4 red runs, each e-mailed). After:
   `(?!\s+[A-Z])` was added. A capitalised word after it is a name. These leaks are still caught: "up Infinity%
   today", "$Infinity", "ratio Infinity x", "gain Infinity", "Infinity days left" and "(Infinity)" (cases in
   scripts/smoke-lib.test.mjs; I checked that the old rule flagged the name).
2. *A quiet load of every page.* Before: the quiet view was checked on two pages (today, ccl-1d). After: a new
   live-check step, "Quiet view of every page (judges nothing)", runs scripts/quiet-sweep.mjs. It loads all 49 tabs
   from src/lib/nav.ts TAB_IDS at 1440 px with `quiet=1`. Each page is judged by weak1's quiet verdict (outside
   hosts, sockets, the note, the CSP header), plus "did not load" and **blankness** (fewer than 200 characters in
   `main` counts as "blank in the quiet view"). Pages are loaded one at a time, and a page is photographed only when
   it is not clean. Each dirty page prints a `::warning title=Quiet view::` line, and the summary says "Quiet view,
   every page at wide: X of Y clean". The step is new and in its own workflow commit, with `continue-on-error`,
   warnings only and a 15-minute timeout, and it is listed in scripts/workflow-silent.test.mjs. It lives in new
   files (scripts/quiet-sweep-lib.mjs, quiet-sweep.mjs, quiet-sweep-lib.test.mjs) because tabs35 changed the
   key-shots files during this round.
3. *One quiet cookie, not two.* Before: the deployed `?quiet=1` answer set `pd_quiet=1` twice (the middleware can
   pass one answer through twice). After: applyQuietView adds the cookie only when the same cookie is not already
   there (src/lib/weak2/quiet-once.test.ts: applied twice, there is one cookie and one site-only policy).

The missed bet-panel shot was the selector, and tabs35 fixed it in its own branch (`/?tab=kalshi&v=events`, 20 s
click timeout, a tall section photographed from its top). I wrote the same fix (on Every question) and dropped it
when tabs35's commit appeared, so as not to edit its files. Still open in key-shots.mjs, which belongs to tabs35
this round: a step that misses throws before the photo, so the record shows nothing of what the page drew.

**Honestly left.** The 49-page sweep has not run yet. It runs on the first live check after weak2-b deploys, so I
have no blank-tab finding to fix this round. tabs35 also checks the quiet view, and I left its files alone. The
`unsafe-eval` CSP report appears on every page, including quiet ones, and its source was not traced. 

## W2 No edges

**Audited.** No register entry rests a *directional* order. The maker entries (2026-12-02-kalshi-longshot-fills,
2026-12-06-h9-maker-taker-split, 2026-12-06-paper-market-making, 2026-12-08-kalshi-dear-maker-tapes-forward) rest by
price band or on both sides. bets14 and weak1 pay the spread. So a stance trade bought with a resting order is a new
question. I registered it before its scorer ran.

**Upgrades.**
4. *Registered and built: the stance trade bought with a resting order* (weak2-a, f3d206bc):
   2026-12-23-weak2-stance-maker-entry-history and -forward. It is bets14's units and exit with one change. The order
   is a paper resting order at the side's own best price on the first two-sided tick within 60 minutes. It fills only
   when a bet_trades print trades strictly through it within 24 hours (the other side's taker). Unfilled orders cost
   nothing and are counted. Kalshi pays the maker fee 0.0175·P·(1−P) (paper-market-making's rule); Polymarket pays
   none. The placebo scores the other side as its own resting order. Bar, halves and whole-register BH are as
   bets14's. Expected answer, written first: TOO FEW TO TELL or NO EDGE AFTER COSTS. Code:
   src/lib/weak2/maker-entry.ts (pure), maker-entry.server.ts and the route mode `maker-entry` in
   src/routes/api/bets14.ts (dry, history once, forward refused before 2027-06-30).
5. *Results wiring for both stance variants, prepared without being run.* The integrator's single fast-entry call has
   not been made. At 12:00Z the dry route returned `already: false` with no answer kept. scripts/stance-variants-results.mjs
   turns either kept answer (fast or maker) into src/lib/weak2/stance-variants-results.ts with BH over the whole
   register (wholeRegisterFamily over the same cells bets14-results.mjs builds). Each answer is written once, and a
   second write is refused. In the same step the script changes that entry's ledger row from `file: null` to the
   results file and lists the file in results-files.ts. The ledger's own rule is that a named file must hold the
   export, so the rows stay `file: null` until then. I ran it once on a made-up answer in a throwaway state, and the
   ledger and figures tests passed there; the real files were then restored.

**The dry-run counts (12:00Z, read-only):** fast-entry history has 7,320 yes/no stances and 4,013 units (Kalshi
3,912, Polymarket 101) on 1,001 events. **Only 30 units (Kalshi 23) have a two-sided tick within 60 minutes of T.**
Both bets14 variants need at least 60 events in each half, so both histories are bound to be TOO FEW TO TELL. The
maker rule posts only where the fast rule has a tick, so it gets at most 23 Kalshi units before fills. These are
counts of eligible units, not outcomes. The bar was fixed before they were read. The forward halves depend on tick
coverage within an hour of a story, and that is a collection question (next round).

**Honestly left.** No edge was found or claimed. The maker scorer has not run against the database. Its dry note
needs weak2-b deployed. The route answered "mode is stance or fast-entry" at 12:00Z.

## W3 Our bet chance worse than the price

**Audited.** This is the descriptive read 2026-12-23-weak2-bet-input-age-read, registered in weak2-a with its
expected answer before the read. It uses the models8 estimates read (04:38Z, ids up to 631927) plus 297 rows read
after it at 12:00:09Z (the backup page route, in the window): 82,902 rows, 13,508 of them crowd rows.

**Findings** (src/lib/weak2/input-age-results.ts, wired to the ledger):
- *Props, by how stale the box scores were* (graded first-day rows; gap = Brier of ours minus the price's):
  lag 0 (12-02 to 12-08, current record): +0.0059 (n 1,060, 4 days, t 3.03). Lag 1: +0.0036 (n 1,154, 5 days).
  Lag 2: +0.0198 (n 217, 3 days, t 0.97). Lags 1–2 pooled: +0.0062 (n 1,371, 7 days). After the database copy (from
  12-20T21:01Z) there are no graded rows yet. **Stale inputs are ruled in as a data fault (12-08 to 12-20, fixed by
  nfl2) but ruled out as the cause of the gap.** The gap is the same size with a current season record. Lag 2 alone
  is larger but rests on 217 rows over 3 days. This matches the expected answer written first.
- *Weather:* no stored weather row yet carries forecastAt or correctionAt. audit14's fields went live after the
  12-23 00:00Z write, so the first rows with input times are expected at 2026-12-24 00:00Z. Before audit14, 18 of 738
  rows with oursRaw had ours equal to oursRaw.
- *Price read time:* no group stored when its price was read (withPriceTime 0 in every group).
- *Climate:* 35 rows, all written 2026-11-29, 30 of them graded. It will not grow, because the daily ledger skips
  Climate cards on purpose (apiaudit 12-08: about 60 wasted requests a run; src/lib/ledger.server.ts collectCrowd).
  *Economy:* 835 rows over 25 days, but only 10 graded first-day rows.

**Upgrades.**
6. *Every crowd ledger row now says when its price was read.* collectCrowd writes `priceAt` on board cards (the
   board read time), Economy (event.readAt), Weather (city.readAt), Props and Politics (readAt). Props rows also
   carry `throughWeek`, `seasonAt` (the season record's build time) and `seasonFrom` (database or file). The next
   input-age read can then measure price age and props input age per row instead of inferring them from the date.
   Props gets `seasonBuiltAt` and `seasonFrom` on PropBoard (src/lib/props.functions.ts). A test pins all five
   writes.
7. *The read itself* (above). It is the first measured answer to weak1's open "stale inputs in or out" question.

**Honestly left.** Weather input age cannot be measured until rows written from 12-24 exist. The Economy grading
count (10) is low, and I did not trace why so few Economy rows grade.

## W4 Data coverage shrinking

**Audited.** No new source was added. These are the refused-host waste figures as health facts (/api/health?detail=1
at 12:00Z, per day, in network.hosts[].callersDay). "Page fn" ids were named with scripts/fn-names.mjs (new; it
recomputes TanStack's production id sha256(`file--name_createServerFn_handler`)):

| host | asked/day | refused | callers |
|---|---|---|---|
| api.eia.gov | 74 | 74 | src/lib/odds.functions.ts loadEconomy (page fn 8bebcaa47b97) 34; tick 31; collect 5; src/lib/model.functions.ts loadConnections (e665bc8bc0fc) 3; jobs lane bets 1 |
| www.eia.gov | 68 | 48 | loadEconomy 36/29; tick 23/17; collect 5/2; lanes feeds 3/0, bets 1/0 |
| pyth.dourolabs.app | 811 | 0 | api:pyth-token only (src/routes/api/pyth-token.ts → src/lib/pyth.server.ts browserToken, a 15-minute token cached per server instance, so every new instance mints one) |
| pyth-lazer-0.dourolabs.app | 3 | 3 | tick 2; loadConnections 1 |

The code that sends EIA requests: src/lib/outside/eia-energy.ts (API, reader stops with no key, line 229),
src/lib/outside/eia-weekly.ts, src/lib/outside/macro-sweep.ts:261, src/lib/macro-extra.server.ts:273 and
src/lib/sources4/parse.ts eiaRetailUrl. The key alias is in src/lib/outside/env-alias.ts.

**Upgrade.**
8. *Caller ids are now names* (scripts/fn-names.mjs, `node scripts/fn-names.mjs --health health.json` prints each
    host's callers with file and function; 3 tests, 5 known ids pinned). Before: "page fn 8bebcaa47b97". After:
    "src/lib/odds.functions.ts loadEconomy".

**The switch, honestly sized.** A code gate (adding api.eia.gov or pyth.dourolabs.app to REFUSED_HOSTS with `gate:
true`) is **not** one line. I tried it and reverted it: it fails 5 tests in 4 files (dataaudit9 F1/S5, feeds3 "no
refused host is warmed" from feed-classes.ts, sources4 catalog and keyed-reader text). The real one-line switches are
owner actions in Vercel. Remove `EIA_API_KEY` (and its alias `EIA_API_Key`) or `PYTH_DATA_KEY`. Each reader makes no
request without its key. I stopped nothing myself, because the owner question is pending.

## W5 Process slips

**Audited.** Red runs per day since 12-20 (gh, status failure): 12-20: 52 (CI 36, Health alert 12, Live check 2,
backup drill 1, NFL 1); 12-21: 16 (CI 13, Live check 2, Accuracy 1); 12-22: 12 (CI 9, Live check 2, Watch 1);
12-23 to 11:08Z: 12 (CI 2: audit12, outside3; Live check 2: the Infinity name; Watch 8). Since 12-22 the CI reds came
from typecheck (7 builder branches), the dependency audit (3) and one integrator test shard. Today's Watch reds come
at :08 and :38, from "Ask again, and fail if it is still not healthy". At 11:08Z the health answer said `"1 step
failed in its last run for a new reason: crowd"`; by 11:49Z its steps check read "Its last run finished every step
it may run." At 07:38Z a stocks lane answered 207.

**Upgrades.**
9. *Every decided register entry now has a readable count* (src/lib/weak1/zero-rows.test.ts). Before: 29 results
    files had no field the zero-rows guard recognised as a count, so a zero-row decision there would pass unseen.
    After: 0. Results files are generated and never re-scored, so I edited none. Instead the guard learned the count
    names those files actually use (months, dates, periods, units, weeks, stocks, files, markets, …) with a
    not-a-count list (seed, lag, window, horizon, …). For four entries whose counts live in a sibling file
    (sig-03, sig-17, m4-direction, revgrowth a/c/d) it gives the count's path. A `none` list asserts that every one of
    the 154 decided entries is covered.
10. *A dry-run fixture harness for every scorer with a dry mode* (src/lib/weak2/dry-harness.test.ts). bets14
    runStanceJob, weak1 runFastEntry and weak2 runMakerEntry each run dry on one PGlite fixture: 3 units across
    sent_links, sent_bet_stance, bet_ticks, bet_trades and bet_marks. Each must read 3 units and leave kv and
    bet_stance_paper empty. The positive control (a model key without its `#c1` suffix) must read 0. That is the
    shape of bets14's zero-stance bug. A new dry scorer is added with one line in DRY_SCORERS.
11. *weak2's src tests run in CI* through scripts/weak2-suite.test.mjs (the child env drops NODE_TEST_CONTEXT).

**Honestly left.** I could not tell from here which builder used the narrow typecheck. Typecheck reds fell from 11
(12-21 to 12-23 in weak1's count) to 2 today, but that is not attributed. The Watch reds are health findings, not
process slips, and I did not fix them.

## W6 Diminishing returns (reach of this round's upgrades)

| Upgrade | Reach |
|---|---|
| Infinity rule | Removes a whole class of live-check red (4 runs over 12-22/23, each e-mailed); prevents recurrence (the live checks from 07:51Z passed, so the name has left the page for now) |
| Quiet sweep | Quiet view coverage goes from 2 pages to 49 per live check; blank pages become warnings |
| Single quiet cookie | Every quiet answer (cosmetic: browsers keep one) |
| Maker entry | One new registered question; its history is bounded to TOO FEW TO TELL by 23 Kalshi units with a fast tick |
| Variant results wiring | Saves the integrator writing a script at scoring time for 2 entries |
| priceAt on ledger rows | Every crowd row from the next daily ledger on (13,508 crowd rows in 25 days, about 540 a day) |
| Input-age read | Settles weak1's open W3 question for props (ruled out as the gap's cause) |
| fn-names | Every "page fn" caller in health (about 10 ids) |
| Count coverage | 29 → 0 entries the zero-rows guard could not read |
| Dry harness | 3 scorers; every future dry scorer costs one line |

Honest read: W1 and W5 again took the working upgrades. W3 got a measured answer. W2 learned its real constraint
(tick coverage within an hour), which matters more than another variant. W4 is an owner switch.

## Dry-run routes (integrator, after deploy, inside the window :00-:09 / :30-:39)

- `curl -sI "https://pulse-desk-kappa-two.vercel.app/?quiet=1" | grep -i -E "content-security|set-cookie|cache-control"`
  (after weak2-b: exactly one `pd_quiet=1`).
- `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/bets14?mode=maker-entry&dry=1"`.
  Counts only: stances, units, units with a tick to post at within 60 min, units with any tape print in the 24 hours
  after.
- Same with `mode=fast-entry&dry=1`. At 12:00Z: 4,013 units, 30 with a fast tick.
- The one write each, the integrator's: the same URLs without `dry=1`. Then
  `node --experimental-strip-types scripts/stance-variants-results.mjs fast|maker answer.json` writes the results
  file, the ledger row and the results-files line in one step. Commit those three.

## Owner questions

1. EIA: api.eia.gov is refused 74 of 74 times a day (www.eia.gov 48 of 68). Remove `EIA_API_KEY` and `EIA_API_Key`
   in Vercel (one switch, no code), or keep them while the key is renewed? (The key may have been throttled for
   overuse.)
2. Pyth: 811 token mints a day for a stream that is mostly unused. Unset `PYTH_DATA_KEY`, or renew the plan?
3. Props: the props chance's gap to the price did not shrink with current box scores. Should the Props card show the
   exchange's price as the pick, as weak1 asked?
4. Climate: rows stopped 11-29 because the daily ledger skips Climate (to save about 60 requests a run). Keep it
   skipped (Climate stays at 30 graded rows), or log Climate again?

## Not verified

- The 49-page quiet sweep has not run (it needs the first live check after weak2-b deploys).
- The maker scorer has not met the real database. Its dry note and the history score come after deploy.
- The single-cookie fix is tested on Headers only, not on the deployed answer.
- What failed in the `crowd` step at about 11:00Z (health showed it once and then recovered), and the 07:38Z stocks
  lane 207.
- Exactly 2,000 Weather rows in the read is a round number. I did not prove the read was not capped for Weather (other
  groups have uneven counts).

## Skipped as low value

- Editing the 29 generated results files to add counts. The guard reads their real count fields instead, and the
  files stay as scored.
- A second maker variant (other post price or window): the history is already too thin to tell.
- Tracing the `unsafe-eval` CSP report this round. It is report-only and appears on every page.

## Ranked next round

- **W1:** 1 read the first sweep and fix each blank or dirty quiet page (outside tabs35's files); 2 once tabs35 is
  merged, a missed key-shot step should still photograph the page; 3 trace the `unsafe-eval` report to its script.
- **W2:** 1 tick coverage: why only 30 of 4,013 stance units have a two-sided tick within an hour (collection cadence
  vs which markets are ticked); 2 score both histories once (integrator) and write them with
  stance-variants-results.mjs; 3 no further variants until coverage improves.
- **W3:** 1 re-read after 12-24 for weather input age and per-row priceAt; 2 props lag 0 (late) once graded; 3 why
  Economy grades 10 of 835.
- **W4:** 1 apply the owner's EIA and Pyth answer; 2 the token mint rate per instance (a shared kv token would cut
  811/day) if Pyth stays.
- **W5:** 1 the Watch reds: find the crowd step's failure note; 2 attribute typecheck reds to the narrow typecheck's
  use; 3 run the dry harness in CI against each new scorer.
- **W6:** re-measure red runs per day by cause, quiet pages clean of 49, key-shot misses.

## Changelog lines

- fix: The site's automatic page check no longer fails over a company whose name starts with "Infinity" (it used to read Infinity Natural Resources as a broken number and send an alarm); a real "Infinity" in a figure is still caught.
- fix: A page opened with ?quiet=1 now sets its quiet-view cookie once instead of twice.
- feature: Every deploy's check now opens every page in the quiet view and warns about any page that shows nothing or reaches another site.
- data: Each bet-chance record written from today says when its exchange price was read, and each Props record says how many NFL weeks of results its model had, so a later check can tell stale inputs from a worse model.
- model: A new registered test asks whether the bet-story trade pays when bought with a resting order instead of paying the spread, written down before its scorer ran; the props model's gap to the price was checked against stale box scores and is the same with current ones.

# audit20: data, formulas and edges (audit track round 9 of 20)

I read the site on 2026-12-24 at 13:00Z-13:02Z and 13:33Z-13:35Z, inside the database window, through its read-only
routes. At 13:00Z the deployed build was 79d2dee3 (weak6-b changelog). At 13:34Z it was bbb320db (audit19-a changelog),
so audit19 is live. The lanes have been on since 10:02:45Z, and jobs-mode was not touched.

Two register entries were added, each in its own commit with a test-ledger row:
- 2026-12-24-audit20-gap-sightings-at-size amends the descriptive gap sightings record. It was entered before the code
  it describes.
- 2026-12-24-audit20-register-wide-fdr is the register-wide false-discovery count for the edge page's family, open
  since audit15. It is descriptive and not yet run, and its expected answer was written first.

Later in the round the integrator relayed the owner's "Yes to everything" (2026-12-24), which brought three items into
scope:
- the gaps list's one figure (upgrade 12);
- the false-discovery entry (upgrade 13);
- a route to clear www.nasdaqtrader.com's self-pause once (upgrade 14).

No model, pass bar, verdict or scored entry was changed. No hold or pause was lifted. No outside host was asked from this
Mac. Every test ran with scripts/no-real-fetch.mjs loaded.

What the owner can now trust:
- The bets lane's 11:30Z failure no longer blocks switching the lanes back on.
- The host lock says which waits are other lanes and which are a run queuing behind itself.
- The Nasdaq Trader pause can be read without a database write.
- The Weather board prices its contracts in one Kalshi request instead of fourteen.
- The gap list and the gap record count a pair or ladder at the size on offer, bought the way the exchange charges an
  order.
- The gaps list shows one figure, and it is the board's.
- The edge page's false-discovery family has a registered refresh waiting to run.
- The Nasdaq Trader pause can be cleared once, by the integrator, with a dry run first.

Reads (kept in the builder's data folder, not committed):
- At 13:00Z: `/api/version`, `/api/health?detail=1`, `/api/collect?only=audit1&family=gap` and
  `/api/collect?only=lanes-check&windows=8&since=2026-12-24T10:02:46Z&takeovers=7`.
- At 13:33Z: the same, without audit1.

## Lanes readout since lanes-on (10:02:45Z; windows 10:00Z to 13:00Z)

- `jobs.sinceOn` at 13:33Z: 7 runs a lane, 0 killed and 0 with skips. One run failed: bets at 11:30Z. takeovers:
  `{real: 0, stale: 2}`. The two stale rows are a stopped 05:00Z run's leases on data.cdc.gov (taken 10:08:48Z) and
  raw.githubusercontent.com (taken 11:38:50Z).
- Lane times, 10:00Z to 13:00Z:

  | Lane | Seconds | State | Notes |
  |---|---|---|---|
  | grade | 2.9-5.6 | ok | Reports 10.4-21.9 s of shared-host waits in each run (upgrade 1) |
  | house | 5.5-10.6 | ok | |
  | feeds | 21.9-50.1 | degraded | EIA pause; "fsi up to date" |
  | stocks | 33.8-88.6 | degraded | www.nasdaqtrader.com paused since 06:07Z; the SEC and api.nasdaq.com holds |
  | bets | 32.2-110.8 | degraded | bet news cut short; news.google.com's 429 pause. 12:00Z took 110.8 s and 13:00Z 100.7 s (upgrade 9) |

- `reEnable.ok` is still false at 13:34Z, on the deployed audit19 build: "the back-off rule would still fire: bets
  2026-12-24T11:30:00Z (bets)". audit19 read the list clause ("an exchange refused a request") as a pause. The same kept
  note also carries the outside marks' clause "9 left for later (exchange refused)", and FAILED_NOTE still reads that
  clause as a failure. Upgrade 10 fixes this. On today's notes it is the only window between the lanes and a yes.
- Undeclared hosts since lanes-on: still 12 at 13:33Z.
  - Requests: www.newswire.ca 6 (5 at 13:00Z); data.alpaca.markets 2; one each for www.gov.uk, www.whitehouse.gov,
    www.speaker.gov, www.bing.com, www.rba.gov.au, www.boj.or.jp, www.consumerfinance.gov, www.bis.org,
    www.federalreserve.gov and www.snb.ch.
  - Each run stores its own undeclared list when it runs, so these counts include every run before audit19 deployed.
    All 12 hosts are on audit19's lane map.
  - The one new newswire.ca request came in the 13:00Z window. The 13:00Z read showed build 79d2dee3, so it ran before
    audit19.
  - Not yet verified: that no host is added after the deploy. That needs a read of a window that starts after it (13:30Z
    or later).
- dayByPath on Kalshi at 13:33Z (requests in the last day):

  | Path | Requests | Share |
  |---|---|---|
  | /events?cursor&status | 580 | lists |
  | /events?series_ticker&status | 562 | |
  | /markets?event_ticker&status | 440 | was 414 at 13:00Z |
  | /markets?tickers | 350 | other |
  | /markets?tickers | 269 | live |
  | /markets/*/orderbook | 250 | |

  The weather board makes the two middle shapes, /events?series_ticker&status and /markets?event_ticker&status
  (upgrades 4 and 5).

## Upgrades by part

### Data

1. **The host lock separates a request's wait behind its own run from its wait across lanes**
   (src/lib/jobs/host-lease.server.ts).
   - Before: at 10:00Z the grade lane ran 4.1 s but "waited 13.7 s in all" on query1.finance.yahoo.com. At 12:00Z it ran
     3.5 s and "waited 13.5 s". A wait longer than the whole run can only be the run's own parallel requests queuing on
     its in-process lock. All of it was counted as a lease wait, and that count was written to host_lease.waited_ms.
   - After:
     - `waitedMs` is only the time between joining the shared lease queue and being sent, which is the wait across
       lanes. host_lease.waited_ms gets only that figure.
     - The new `queuedMs` holds the wait behind the run's own requests. The note adds ", X s more behind the run's own
       requests to the same host" and gives each held-longest item ", X s behind its own".
   - Answer to the brief: the stocks lane's Yahoo hold is not what slows grade. The stocks lane's notes report no
     shared-host wait. Grade's 10-14 s are its own queue. No reordering is needed.
   - Tests: audit20.test.ts "the host lock" (own queue against a second lane); host-lease.test.ts.
2. **lanes-check shows the stored halts pause** (src/lib/jobs/lanes-check.server.ts).
   - Before: the www.nasdaqtrader.com pause (06:07Z, "answered with a web page") could only be seen in run notes, cut at
     about 60 characters.
   - After: `holds["halts-state"]` returns kv halts-state `value->'paused'` as stored (read only, in both returns).
   - Test: the audit20 PGlite holds test.
3. **A server error that sends a web page is a transient, not a refusal** (a separate patch for sig6's files:
   ~/.config/pulse-desk/patches/audit20-halts.patch).
   - Before: halts.ts answerVerdict counted any text/html answer as refused and stored a manual pause, a 5xx included.
     The 06:07Z pause came from one such answer.
   - The net meter's day for the host: 43 requests, 0 refusals (403/418/429/451 or a challenge), 1 failure (a 5xx or no
     answer). That one failure is consistent with a 5xx page.
   - The stored corpus (data/fixtures/nasdaq-halts) has only 200 answers: the 12-02 XML feed behind Imperva, and the
     halt-codes HTML page. symbol-master's own rule counts only a 200 HTML page as refused.
   - After the patch:
     - A challenge, 403/418/429/451 or a 3xx counts as refused.
     - Any other 5xx is "failed": it is noted and the next run tries again.
     - A 200 HTML page is still refused, so it is still a pause.
     - The pause stores the answer's type and a 300-character text sample, so the next pause can be judged from its own
       body.
   - The patch does not lift the current pause.
   - Tests: the patch's halts tests passed 27 of 27, normally and clock-ahead, when applied to this branch. It is not
     committed here because halts.ts and halts.server.ts are sig6's files. Apply it after sig6.

### Bet grading

4. **The Weather board prices every kept contract in one batched request**
   (src/lib/audit20/weather-kept.ts, src/lib/weather.functions.ts).
   - The brief's multi-event form is not in the repo's stored answers or docs: the only "event_tickers" mention is in
     register.json text. So the board uses the `/markets?tickers` batch that audit19's Economy board already uses
     (batchPaths, BATCH_MAX).
   - Before: each refresh read `/markets?limit=100&status=open&event_ticker=...` once for each shown event, which was 14
     list reads in the test's board.
   - After:
     - The board keeps each event's tickers in kv weather-markets-kept. Within 3 hours of the list read (RELIST_MS) it
       prices them all in one batch.
     - It goes back to the list read for any event whose kept ticker is missing, or whose status is not active or
       open.
     - Events no longer shown are pruned.
   - Test (end to end on a fake network): first refresh, 14 list reads. Second refresh, 1 batch with the same rows. When
     the prices move and one ticker drops, 1 batch and 1 list read, and every row shows the new quote.
5. **Each city's event list is kept two hours while both shown events are open** (eventsKeepMs; keptRead keepMs).
   - Before: `/events?series_ticker&status` was read again an hour after each read: 562 requests in the last day.
   - After: the list is kept 2 hours, but only when at least 2 events are listed and both shown events' kept close is
     known and still ahead. Otherwise it is kept 1 hour, as before.
   - Test: events aged 90 minutes give 0 `/events` reads; aged 130 minutes they give 7.
   - Not verified live: the cut in dayByPath for this path and for /markets?event_ticker&status. Look one day after the
     deploy.

### Formulas

6. **The walk down both books goes past a first stretch eaten by the round-up** (src/lib/gap-math.ts walkPair; register
   2026-12-24-audit20-gap-sightings-at-size).
   - Before: since audit18, Kalshi's round-up to the cent falls once on each leg's whole order. The walk still stopped
     at the first stretch that did not pay for itself. So a first stretch of one or two pairs at the best price could
     be eaten by its own round-up while the pairs behind it paid for both, and the pair showed and logged nothing.
     - The live check at 13:00Z gave sizes listPays 6, boardPays 29, disagree 23. In 23 of the 123 cross pairs, one
       contract a leg is eaten by fees and 100 pay, for example KXPRESNOMR-28-PHEG: one contract -$0.0022, 100
       contracts +$0.0069.
     - The test book: the old walk gives 0 pairs.
   - After: the walk goes on while a pair costs under one dollar before fees, and keeps the run of stretches that locks
     in the most after both orders' fees. The test book gives 100 pairs and about +$0.021.
     - A dear level behind the best is not taken.
     - A book that loses at every size still gives nothing.
     - In src/components/bet-gaps.tsx, worth() shows no "at stake" line when the walk keeps no paying run.
   - The one-figure question stays with the owner. This round only reports check.sizes.
7. **The gap record logs a Kalshi ladder by what its pairs on offer lock in as one order a leg**
   (src/lib/audit20/gap-rows.ts ladderLogRow, called by bets.server.ts recordGaps; same register entry).
   - Before:
     - A ladder was logged only when ONE contract a leg paid after the round-up.
     - Its dollars were the size on offer times that one-contract figure.
     - Its outlay was the price without fees.
     - The page has shown the size-on-offer figure (audit19 ladderLocked) since audit19, so the record and the page
       disagreed.
   - After:
     - With a size on offer, the row's dollars are ladderLocked, and its outlay is the pairs less those dollars (price
       plus both fees).
     - Without a size (Polymarket), the row is logged as before.
   - Test: audit19's own example (40c ask, 42c bid, rate 0.035, 50 on offer). Before the change it is not logged. After,
     it is logged at $0.15 with an outlay of 49.85.
   - Spells already written stay as written.

### Edges and test records

8. **The register amendment came before the code** (research/register.json, src/lib/test-ledger.ts).
   - Upgrades 6 and 7 change which cross and ladder rows reach gap_log and arb_sightings, so the record
     2026-12-06-h10-gap-sightings is amended first, in its own commit:
     - the defect, the rule, when it takes effect, and what is unchanged;
     - lookahead: none;
     - expected: more cross and ladder spells, and larger ladder dollars;
     - a test-ledger row (running, descriptive).
   - The test-ledger, test-list and test-figures tests pass with it (23 of 23).
9. **The outside marks keep to a 45 s share of the exchanges' run** (function-limits BETS_SHARES.outside; ledger.server.ts
   runBets).
   - Before: `markOutside(sql, end)` could take everything left of the run's deadline.
   - The kept notes from 10:39Z to 12:39Z asked 5-21 questions in 5-13 s each. The bets lane took 110.8 s at 12:00Z and
     100.7 s at 13:00Z.
   - After: `share(BETS_SHARES.outside)` caps it at 45 s, more than three times the longest stretch seen. The rest of
     the run keeps its time when an exchange answers slowly.
   - Test: function-limits asserts the share is within OUTSIDE_RUN_MS.
   - Not verified: the parts trail (jobs/bets-parts.ts, audit19) was null on every note read, because the notes were
     written before audit19 deployed. The brief's question, which part is slowest, waits for a day of parts.
10. **The outside marks' "left for later (exchange refused)" reads as the exchange's pause** (collector-budget.ts
    OUTSIDE_REFUSAL in pauseWords).
    - Before: the deployed lanes check replays the 11:30Z note as "failed: bets", because of this clause (see the readout
      above). That one window keeps `reEnable.ok` false.
    - After: the kept 11:30Z note, read from kv at 13:33Z, reads degraded with no fresh failure.
    - A real failure word beside it, such as "strategy failed: Upstream 500", still fails the step, and "outside: Kalshi
      refused the request" still fails it.
    - Test: audit20 "the 11:30Z bets note".
11. **One no-real-fetch suite for the round** (scripts/audit20-suite.test.mjs runs src/lib/audit20/audit20.test.ts; the
    child env drops NODE_TEST_CONTEXT).
    - It covers the lock split, the holds route, the weather batch and keep, the walk, the ladder rows, the outside share
      and the 11:30Z replay.
    - Each test passes before and after the deploy, because none reads a results file or assumes another round's merge.

### Added after the owner's yes (integrator, 2026-12-24)

12. **Formulas: the gaps list shows one figure, the board's** (bets-strategy.ts LIST_CONTRACTS, crossAtSize and
    pairContracts; bets.server.ts betGaps and the live check; bet-gaps.tsx; audit16/gap-recompute.ts).
    - Before: the list costed a pair as a one-contract order a side (crossLegs), while the board (bets-board.ts crossGap)
      used pairBest at 100 contracts. At 13:00Z the two disagreed on 23 of 123 pairs (check.sizes: listPays 6, boardPays
      29). For example, KXPRESNOMR-28-PHEG read -0.22c on the list and +0.69c on the board.
    - After:
      - The stored list's figure is pairBest at 100 a side, the board's own function.
      - The live figure is one order a side of up to 100 contracts, limited by the depth the walk finds: the walk's
        paying pairs, else the size at the best prices.
      - The one-contract figure is kept as `net1` / `live.net1` and appears only as a hover note ("Eaten by fees on one
        contract a side ..."). The ladder and field rows lose their visible "one contract/one set alone is eaten" text
        the same way.
      - The gap check's new `oneFigure` field counts gapped pairs where list and board differ. It should be 0.
      - The check's "list net" now compares against the 100-contract SQL figure. `sizes` stays as the evidence of the
        one-contract figure.
    - Test: audit20 "the gaps list and the board give the same figure on every pair". On a fixed grid of more than 500
      gapped quotes, the list, crossGap and pairBest agree to 1e-12, some pairs are eaten on one contract yet pay, the
      gap check's oneFigure.differ is 0, and the hover note is the only "eaten on one contract" text.
    - audit19's test that grepped the old visible wording now greps the hover note.
    - Ladder and field sizes are unchanged. They already show the size on offer, which is audit19's figure.
    - The gap record is unchanged: it logs the walk, not the list's figure.
13. **Edges and test records: the register-wide false-discovery entry for the edge page's family** (register
    2026-12-24-audit20-register-wide-fdr; test-ledger row "not yet run").
    - The entry uses 2026-12-14-m6-register-wide-fdr's rule unchanged, over the register up to the entry before this
      one.
    - Expected answer, written first:
      - m between 600 and 700;
      - J about 180 and P about 55, against 0.05 x J of about 9;
      - BH survivors 1 (2026-12-02-cheap-stock-jump arm B), possibly 0.
    - No count was run, and nothing was re-scored. The 2026-12-14 count stays as written.
    - Run it locally with no network, after the entry merges. That needs a copy of scripts/m6-register-fdr.mjs with
      this entry's ID and cutoff (the next round's job, or the integrator's).
14. **Data: a route to clear www.nasdaqtrader.com's self-pause once** (src/lib/audit20/halts-clear.ts and
    halts-clear.server.ts; `/api/collect?only=halts-clear`).
    - Before: the 06:07Z pause on kv halts-state could only be lifted by a hand edit of the database, or by
      source-watch's one more try after 7 days.
    - After: a cron-secret route, modelled on weather-forward-clear:
      - It answers only in the database window, and is dry unless `&dry=0`.
      - The write must name the pause it clears (`&since=` the stored time to the minute). It removes only `paused`, by
        compare-and-set on that pause's time, and keeps lastTry, lastOk and the notes.
      - It logs the clear to kv `halts-state:cleared`.
      - It refuses a second clear, because the owner's yes is for one.
      - The readers' stop-on-refusal rule is untouched: a new refusal pauses both the halts feed and the symbol files
        again.
    - Tests (PGlite):
      - dry writes nothing;
      - a write with no time, or a wrong time, clears nothing;
      - the named write clears only the pause and logs it;
      - a new pause after that is not cleared, and its write is refused as a second clear;
      - greps confirm both readers still return early on a stored pause and write one on a refusal.
    - This round cleared nothing. The integrator runs it.

Each part has at least two upgrades:
- data: 1-3 and 14;
- grading: 4-5;
- formulas: 6-7 and 12;
- edges and test records: 8-11 and 13.

## Nasdaq Trader's pause (brief item)

What happened:
- At 06:07Z the halts reader got one web-page answer (1 of 45 that day). answerVerdict counted it as refused and stored a
  manual pause on www.nasdaqtrader.com.
- The pause covers both halts and listings. Only a hand-clear lifts it, and source-watch gives it one more try after 7
  days (RETRY_DAYS).
- Since then every stocks run says "stopped short: listings ... halts ... paused since 2026-12-24T06:07 (answered with a
  web page)".

Should one HTML answer count as a refusal? Corpus-first:
- The stored answers are the feed (200, XML) and the halt-codes page (200, HTML). They show that the host serves HTML at
  a 200 for a page that is not the feed, so a 200 HTML answer is a real "this is not the feed" answer.
- No stored answer shows a refusal as HTML at 5xx. The net meter counted the 06:07Z answer as a failure, not a refusal.
- So: a single HTML answer at 5xx is a transient, and a 200 HTML answer stays a refusal. That is upgrade 3's patch.

This round did not lift the pause (the owner's yes is for the integrator to run upgrade 14's route once). Its body was not stored, so it cannot be judged directly. After upgrade 2 deploys,
`holds["halts-state"]` shows what was stored. After the patch, the next pause carries its own sample.

## Ladder walk past the best price (brief item)

Upgrade 6 walks past the best price on the books the check already reads. A walk on the stored list (no books) would
need two orderbook requests a pair, up to about 60 a check. That raises a request rate, which this round may not do, so
it was not built (owner question 1).

## Dry-run routes (for the integrator after the deploy; all read-only)

- `/api/collect?only=lanes-check&windows=8&since=2026-12-24T10:02:46Z&takeovers=7` should print:
  - `holds: {"halts-state": {...}}`, the stored pause with `since` 2026-12-24T06:07 and its why;
  - the 11:30Z bets check with `now.status: "degraded"` and `wouldBackOff: false`;
  - `reEnable.ok: true`, unless a newer window fails for its own reason.
- `/api/health?detail=1` should print:
  - `jobs.shadow.lastLock` and each lane note's "host lock:" clause, with grade's own-queue wait as ", X s more behind
    the run's own requests to the same host" and the cross-lane "waited" figure well under the run time;
  - `jobs.sinceOn.undeclaredHosts`: no host added by a window starting 13:30Z or later;
  - `takeovers.real: 0`;
  - bets notes whose outside clause asks in 45 s or less, and whose `parts` are filled in, with outside marks as one
    part;
  - on the next day, Kalshi `dayByPath` lower for `/events?series_ticker&status` and `/markets?event_ticker&status`,
    with `/markets?tickers` up by about one request a weather refresh.
- `/api/collect?only=audit1&family=gap` should print:
  - `check.sizes` as before (listPays, boardPays, disagree: the one-contract evidence);
  - `check.oneFigure: {checked: <gapped>, differ: 0}`;
  - `check.mismatches: []`. A "list net" mismatch would mean the list and its 100-contract SQL twin parted.
- The gaps list: a cross pair's after-fees cell reads the 100-contract figure. A pair whose one contract is eaten shows
  the hover note only.
- Nasdaq Trader clear (upgrade 14; the integrator runs it, in the window, after the deploy):
  - Dry: `/api/collect?only=halts-clear` (or `&dry=1`) should print `ok: true`, `dry: true`, `wrote: false`,
    `mayClear: true`, `paused: {status, at: "2026-12-24T06:07...", why: "answered with a web page instead of the feed"}`,
    `clearedBefore: []`, and `text` "clears www.nasdaqtrader.com paused since 2026-12-24 06:07 UTC (...); both readers
    ask again at their next allowed run ...".
  - Write: `/api/collect?only=halts-clear&dry=0&since=2026-12-24T06:07` should print `ok: true` and `wrote: true` with
    the same plan.
  - After it: the next stocks run's note drops "stopped short: listings ... halts ... paused", and lanes-check's
    `holds["halts-state"]` is null.
  - A second write prints `ok: false`, `error` "already cleared once, at ...". A write with another time prints "the
    stored pause is from ..., not ...". Outside the window it answers 409 "outside the database window".
  - If the host answers with a web page again, the pause comes back. Until audit20-halts.patch lands, a 5xx page also
    re-pauses.
- kv: a `weather-markets-kept` row appears after the first Weather refresh, with each shown event's tickers, `at` and
  first close.

## Owner questions

1. Should the gap check walk the books of stored-list pairs (about 60 more Kalshi orderbook requests a check, partly paid
   for by the Weather batch saving about 12 a refresh)? This round does not raise any rate without a yes.
2. Answered: the integrator chose one figure, the board's (upgrade 12). Should ladders and fields also cap at 100 a
   side? They show the whole size on offer today.
3. Answered: the Nasdaq Trader pause is cleared once by the integrator (upgrade 14). Apply audit20-halts.patch before
   or after the clear? Before is safer, because a 5xx page would then not re-pause.
4. The Nasdaq amber patch is still pending your answer and was not applied.

## Not verified

- No host added since audit19 deployed: needs a window that starts after the deploy.
- The parts trail and the slowest bets part: the parts trail was null on every note read, because the notes predate
  audit19.
- Weather request savings in dayByPath: needs a day after the deploy.
- That the 06:07Z answer was a 5xx: its body was not stored. The net meter's "1 failure, 0 refusals" is the only
  evidence.
- How the gap record's rows change live: needs a day of checks after the deploy.
- The false-discovery count itself (upgrade 13): registered, not run.
- The halts-clear route on the live database: tested on PGlite only, and not run (the integrator's step).

## Skipped (low value)

- Kalshi venue "39 just closed and not yet asked": a timing artefact of the read. It clears on the next pass.
- Re-pacing the grade lane's own Yahoo requests: 10-14 s of in-run queue in a 3-5 s run hurts nothing.

## Ranked next-round list by part

- Data:
  1. Read the first post-deploy windows for undeclared hosts and the halts hold.
  2. Apply audit20-halts.patch after sig6 merges.
  3. Keep the body sample of every manual pause across the sources, not only halts.
- Grading:
  1. dayByPath a day after this deploy, to confirm both weather paths fell.
  2. The next shape is `/markets/*/orderbook` (250 a day). Batch it only if a multi-market book form is in the repo.
- Formulas:
  1. Owner question 1 (walking stored-list books).
  2. Read check.oneFigure after the deploy, and decide whether ladders and fields cap at 100 (owner question 2).
- Edges:
  1. Run 2026-12-24-audit20-register-wide-fdr (a copy of the m6 script with its ID and cutoff) and show its date on the
     edge page.
  2. Read a day of bets parts and give the slowest part its own share.
  2. A lanes-check line that names the clause behind each "would back off".

## Changelog lines

- fix: One refused question in the outside marks no longer fails the whole exchanges' run, so a single exchange pause cannot keep the lanes from switching back on.
- data: The host lock now tells a run's wait behind its own requests apart from its wait behind other lanes.
- model: The cross-exchange gap list now counts a pair at the size on offer even when the first contract alone is eaten by Kalshi's round-up.
- model: The gap record logs a Kalshi ladder by what its pairs on offer lock in, with both fees in the outlay.
- feature: The Weather board prices all its contracts in one exchange request instead of one for each event.
- fix: The outside marks now keep to their own share of the exchanges' run, so a slow exchange cannot take the rest of its time.
- model: The cross-exchange gaps list now shows one figure, the board's: a pair costed as one order a side of up to 100 contracts.
- data: The Nasdaq Trader pause can be cleared once by hand through a checked route, and a new refusal still pauses it again.

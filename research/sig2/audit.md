# sig2: buy signals and indicators audit, round 2 of 20 (2026-12-23)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 2 of the signals
track. Brief: sig2-brief.md, from sig1's ranked list. Branch `builder/sig2`, from refs/remotes/origin/main df8c4fa0
("audit15-a changelog", with sig1 merged under it). Not advice: no orders, no sizing.

Reads: inside two windows, through read-only routes with the cron secret. The answers are kept outside the repo.
- 08:32Z: `/api/jobs?scorecard=1` and `/api/jobs?screener=census`.
- 12:30Z: `/api/jobs?mode=ratings6-insider-grade&dry=1`, plus `/api/collect?show=screener4-best-day&limit=2` and
  `show=screener3-opps-day&limit=3`.

No refused host was asked and no browser was opened. Nothing was written to the store, and no workflow was started.
Every test here replaces `fetch` with one that throws, and the new suite also runs under scripts/no-real-fetch.mjs.

## The answer

**Still no stock buy signal has a graded live session.** The first one is the 5-session Best buys grade, due about
12-30. This round fixed, before any grade, three ways that grade could have been wrong, each under an amendment
registered first (commit sig2-a):

1. **Splits.** Listings outside the $1B+ scan are graded from their own stored closes, and those are never re-based
   after a split. A 1-for-10 reverse split would have read as a +900% gain. A name whose two closes span a stored
   split is now left out, counted and named. Before this, the test fixture's reverse-split name was graded at +900%.
   Now the session grades on the other 9 names, and REV is named as left out at a split.
2. **"Liquid" from one session.** At 08:32Z only 2,622 of 23,440 stored packs held 5 or more volumes. On 12-22,
   65 of the 268 "liquid" Opportunities names were outside the $1B+ scan, so their reading rests on a pack, most with
   one session of volume. Now "liquid" needs a median of 5 stored sessions.
3. **Tier A of Best buys** counted a passing rule's firing whatever session its list was built for. It now counts only
   for its own session. This was latent: tier A is empty.

A descriptive survivorship read is registered as well. Names with no horizon close are counted beside each hit rate,
with their excess to their last stored close. It is never part of a verdict.

**New idea scored: FINRA short-volume share (sig-12), VOID.** Before costs, the low-minus-high spread is +0.01% a week
(t 0.23 over 203 weeks): no edge, as expected. After the registered 1% for both legs, it is −0.99% and −0.98% a week
in the two halves. The registered placebo reached its void line on all 200 paths, so the entry decides nothing. This
is a method finding about the whole family (break-it check 9): a placebo on a costed spread always "reaches". The
answer is no edge either way, and nothing is shown for it on the site.

The display lines the brief listed are fixed: insider filings, the Opportunities record gate, the explosive-board pills
and the $0.0001 placeholder rows. One more was found and fixed: the rule-flag line on the price-target card.

## 1. Inventory (sig1's table, updated)

sig1's table (research/sig1/audit.md section 1) stands. The rows below changed this round. Live counts are written
and graded rows at 08:32Z, and they moved at most one session since sig1's 07:00 read.

| Signal shown | What changed this round | Live record (08:32Z) | Display vs verdict now |
|---|---|---|---|
| Every stock BUY (Screener), its liquid arm | "liquid" needs 5 stored volumes (amendment 2); a pack spanning a split is unlabelled (amendment 1) | screener2-wide-day 2 written, 0 graded | matches |
| Opportunities (Screener) | split rule; five-volume liquid; unlabelled read; record figures gated at 10 sessions | screener3-opps-day 2 written (343 and 375 rows), 0 graded | **figures were shown from the first graded session** (fixed, upgrade 6); the unlabelled count sits beside the figures |
| Best buys (Screener and Record card) | split rule; five-volume liquid; tier A session check; unlabelled read | screener4-best-day 1 written (12-22: top 10, all $1B+ scan names; pool 269, 66 outside the scan) | matches; the card adds "Not in the hit rate: …" from 10 graded sessions |
| learn5 best-buy formula | split rule in its labels and readiness | learn5-formula-day 0 rows (waits for the laggard list) | matches |
| Insider buying (Insider filings tab) | | ratings6 insider clusters: dry run 12:30Z, 0 clusters after 12-22 | **"not used in any pick or ranking" was false** (fixed, upgrade 5) |
| Explosive board, "Tested signals" sort and pills | | n/a | **"calls-heavy · tested", "passed"** for passes in part that do not survive the correction (fixed, upgrade 7) |
| Buy and sell rules on the price-target card (rule-sweep) | | n/a (rule-forward record) | **"Passed on history only" did not carry the correction** (adjusted p 0.361) (fixed, upgrade 9) |
| Every stock list, sub-penny rows | $0.0001 placeholders read as prices (audit15's rule, now applied here) | n/a | fixed, upgrade 8 |
| FINRA short volume (sig-12, registry: Signals) | scored this round: VOID | none (no firing rule) | the registry row reads the ledger's "void"; nothing is shown as a signal |
| Insider clusters (ratings6) | | 0 clusters fired after 2026-12-22 (dry run 12:30Z); Form 4 source fresh (1,111 rows, 85 names in 7 days) | n/a |
| Likely laggard (learn2) | | no dry mode; "no list before START" until the first January session | as sig1 |

All other rows read as sig1 found them, and the 12:30Z reads changed none.

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| 1. Splits in pack-based labels | No label checked for a split. Both stores are now read (marketstack_splits through the queue's Marketstack spelling, and Yahoo's list in dividend_profiles). A pack re-read long after a disagreement (mergePack `reseed`) is re-based, but a scan-fed pack is not, and nothing marks which is which. So every split name is left out, the conservative way | **fixed** (amendment 1, upgrade 1) |
| 2. Split names holding a session back | The 95% labelled readiness rule would have made a split name block its session for good | **fixed**: a split name counts as decided |
| 3. Liquidity from one session | 08:32Z census: 23,440 packs with a volume, 2,622 with 5 or more. The 12-22 Opportunities record has 65 "liquid" names outside the $1B+ scan | **fixed** (amendment 2, upgrade 2) |
| 4. Tier A firing sessions | Board asOf types: options = OCC slot day, breakout radar = radar.day, earnings record = UTC "today" (which can differ from the BUY session, and so then does not count), kalshi excluded. The learned-rule firing now carries the ratings view's day | **fixed** (amendment 3, upgrade 3). Latent: tier A is empty |
| 5. Survivorship in the hit rates | Names with no horizon close drop out of the shown hit rates | **descriptive read registered and built** (upgrade 4); no verdict changes |
| 6. Laggard coverage, K | not measurable before January: learn2-laggards has no dry mode and returns "no list before START". Packs gain one volume a session from 12-18, so 10 of 20 arrive about 2027-01-02 | new read-only route `mode=sig2-dv-coverage` counts it after deploy (upgrade 10) |
| 7. Insider-cluster grade, K | dry run 12:30Z: `ok: true`, 0 clusters fired after 2026-12-22, 0 labels would be written. Form 4 source fresh. **K = 0**: there is nothing yet to be eligible or not | reported |
| 8. Costs under $5 | 1% a round trip in the records, against the site's own 2% cost line | **left** (owner decision pending). The registration text is prepared in section 6 |
| 9. Family placebo on a costed statistic (signals-2026-12-08) | The placebo shuffles z within date but scores the **net** spread. Any costed spread is about −1% a week with t far beyond −2 on every path, so the void line is always reached (sig-12: 200 of 200 paths). The family's two earlier entries (sig-02, sig-15) are also void, with 22% to 35% of paths reaching | **reported** (next round, item 2). sig-12's verdict stands as scored: never re-scored |
| 10. Two-sided primary p of a wrong-signed spread | sig-12's primary p is 0 because the net spread is strongly negative, the opposite of the claim. Under the family's convention it "survives" BH, and it lowers sig-02's adjusted p from 0.246 to 0.123. The registered whole-register rule writes it as "needs the correction re-run" | reported. Nothing passes, because each entry's own bar is also required. Next round: family primaries in the claimed direction (one-sided) or void as p = 1, registered for unscored entries only |
| 11. Display vs verdict re-check | Five lines read "passed", "tested" or "not used" against their verdicts (upgrades 5-9) | fixed |
| 12. Placeholder closes | screener_rows built a price, moves and a reading from a $0.0001 close outside the scan | fixed (upgrade 8) |

## 3. Upgrades (10), before and after

The "before" evidence is from running the new tests against the code without this round's changes
(research/sig2/failing-first.log: 7 of 9 tests fail). The "after" evidence is the same tests passing.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | A reverse split can never read as a gain in Best buys, Opportunities, the every-stock record or the formula | no split check. In the fixture, the 1-for-10 name REV (close 10, then 100 on the new share base) is graded as a +900% name, and nothing records the split (failing-first: splitUnlabelled expected ['REV'], actual undefined). With the split read but no "decided" rule, the 95% readiness would hold the session at 9 of 10 | REV is left out and named (splitUnlabelled ['REV']). The session grades on 9 names at once at 5, 20 and 60 sessions, with mean +9.5% = 10% − 0.5% cost (sig2.test.ts) |
| 2 | "Liquid" means a usual $1M a day, not one heavy session | a name with 4 stored volumes of $50k, $50k, $50k and $2M reads liquid, so it is tradable and can be in the top 10 | `liquidityFor(2_000_000, "session")` gives null (not tradable); thin and very-thin still read from one session; `liquidityFor(…, "usual")` gives liquid |
| 3 | Tier A only counts a firing made for the BUY's own session | every board and learned-rule firing counted, whatever session (`firingSession is not a function`) | `passingFor` keeps only firings of the session; a 02:00Z read the evening after a close maps to that close's session; a firing with no day does not count |
| 4 | The hit rate says how many names it leaves out, and how they did to their last close | names with no horizon close vanish from the record (`unlabelledOf is not a function`) | the Opportunities record and the Best card say "Not in the hit rate: 2 names with no close on the horizon day (to their last stored close: −51.50% vs SPY after costs, 1 read); 1 left out at a split." Described only (sig2.test.ts) |
| 5 | The insider tab no longer denies its own use | "They are not used in any pick or ranking here." | "Two or more insiders buying in the open market adds one point to a stock's order in the Screener's Opportunities and Best buys; that reading is untested." |
| 6 | The Opportunities record shows no figures from a handful of sessions | figures from the first graded session | "Record so far: N sessions graded, too few to show figures yet (from 10 sessions, …)", the same gate as Best buys (RECORD_SHOW_MIN) |
| 7 | The explosive board's tested pills say what passed | "calls-heavy · tested", "high tight flag · tested", "passed"; sort note "passed on history first"; fold hint "two signals passed" | "calls-heavy · passed in part, not after correction", "high tight flag · passed in part, not after correction" (passWord). The hover adds the correction sentence; the sort note says "passed part of a history test … Neither pass survives the site-wide check" |
| 8 | A $0.0001 placeholder is no price on the every-stock list | a listing whose stored close is $0.0001 gets a price, moves, a liquidity and a BUY/NOT reading | close, moves, volume, liquidity and verdict are null, with audit15's PLACEHOLDER_NOTE as the reason (sig2.test.ts pins the rule) |
| 9 | The price-target card's rule flags carry the correction | "Passed on history only; flags are not yet proven forward." | adds "It does not survive the whole-register correction for the 500 parts tested across the site (adjusted p 0.361), so it could be a chance pass." |
| 10 | The volume coverage behind the laggard list and the insider grade can be counted live without a write | no route counts it (sig1's "not verified") | `GET /api/jobs?mode=sig2-dv-coverage`, read-only, window only: stocks by stored volumes (0, 1-4, 5-9, 10-19, 20) and the eligible count (10 of 20 and $1M) against the 300 minimum |

Also (not counted): sig-12 is scored and its ledger row reads the results file, where it read "not yet run" before.
The learn5 formula's readiness takes split names as decided, the same as upgrade 1.

## 4. Registrations and scored results

Registered first, at 2026-12-23T12:11Z, in commit "sig2-a" (research/register.json and their test-ledger rows; patch
sig2-a.mbox). That was before any affected outcome existed and before the sig-12 script read an outcome:
- **2026-12-23-sig2-pack-label-splits.** An amendment to screener2 (and its 60-session description), screener3,
  screener4 and learn5's formula labels. No label existed.
- **2026-12-23-sig2-liquid-five-volumes.** An amendment to the same records' liquid reading. Sessions already recorded
  are graded as written.
- **2026-12-23-sig2-best-tier-a-session.** An amendment to screener4's tier A, which was empty.
- **2026-12-23-sig2-unlabelled-last-close-read.** Descriptive, with no verdict.
- **2026-12-23-sig2-sig12-scoring-choices.** The procedure for 2026-12-08-sig-12-finra-short-volume. Expected answer: no edge.

**Scored: 2026-12-08-sig-12-finra-short-volume, VOID** (src/lib/sig2/sig12-results.ts; scripts/backtest-sig12-shortvol.mjs).
- Data: 3,866 of 3,899 stocks, 1,381 FINRA sessions from 2021-05-27 to 2026-11-24, 203 weekly formations scored,
  median 2,117 names. Survivors only, and no $300M floor.
- Net spread, bottom minus top tenth, 5 sessions, after 1.0%: −0.99% a week (t −12.6) and −0.98% (t −11.6).
- Gross, over all 203 weeks: +0.01% (t 0.23).
- Long-only bottom tenth vs all, after 0.5%: −0.56% and −0.49%.
- At 1 session: −0.95% net. At 20 sessions: −1.07% net (Newey-West lag 3).
- By price band, all negative net: under $5 −0.87% (t −2.0); $5-20 −1.13%; $20+ −0.93%.
- Placebo: 200 of 200 paths reach |t| > 2 in each half, so the verdict is VOID. Deflated Sharpe: 0.
- FINRA weekly ATS share: not in the cache and not fetched, as stated.
- **Read: no edge before costs, as expected. The verdict decides nothing** (break-it check 9).
- FINRA's terms allow personal non-commercial use (research/api-audit-2026-12-08.md). No FINRA host was contacted:
  the files were already on this machine.

**BH, family signals-2026-12-08 (q 0.10, 25 primaries; unscored ones count as p = 1).** Nine entries are now scored:
- sig-02, 04, 09, 12, 15, 19 and 25 are void;
- sig-03 and 17 did not pass.

Entered with the family's own convention (a void entry's primary p kept, as models4's familyBh keeps sig-02's), sig-12's
two-sided p of 0 is adjusted to 0 and "survives" BH. sig-02's adjusted p moves from 0.246 to 0.123, still above 0.10.
**No entry passes:** sig-12's own bar (net spread above 0) is not met, and its verdict is void.

The p is 0 because the spread has the wrong sign. That is break-it check 10: a void or wrong-signed entry should enter
as p = 1. Either way nothing passes.

**Whole register:** m goes from 500 to 501 with this part, and no surviving part changes. The stored correction file
(m6-register-fdr-results.ts) is not regenerated here; that is the integrator's.

**Second new idea (known-session insider buys against stocks that swing as much): skipped.** It has no history: stored
Form 4 rows start 2026-08 with 14 purchase events, and the forward record (ratings5 insider clusters) already covers
it.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

- `GET /api/jobs?mode=sig2-dv-coverage` (new, read-only). It returns `stocks` (scan stocks with a close on the newest
  SPY day), the `stored` histogram, `eligible` (10 of 20 sessions and $1M) and `minNames` 300. **Report `eligible`
  each day from 12-28. That is K for the laggard list's first January run.** If it is under 300 on 2027-01-02, the
  next round amends before the list.
- `GET /api/jobs?mode=ratings6-insider-grade&dry=1`: at 12:30Z today, before this deploy, it gave `clusters: 0`, so
  K = 0. Re-run after the first cluster.
- `GET /api/jobs?mode=learn2-laggards`: it has no dry mode, and before START it returns "no list before START". The
  first scheduled January run's note gives "N of M eligible".
- `GET /api/jobs?screener=grade` (the scheduled grader; do not run it by hand outside its workflow). After the first
  5-session Best grade (about 12-30), read `GET /api/collect?show=screener4-best-day-5&limit=1`. The outcome carries
  `splitUnlabelled` (normally `[]`) and `unlabelledLast` (rows of [symbol, last day, excess]).
- `GET /api/collect?show=screener3-opps-day&limit=1` after the first build following the deploy: the share of
  "liquid" rows outside the $1B+ scan should fall from 65 of 268 (12-22). It rises again as packs pass 5 volumes.

## 6. Owner questions

1. **The STRONG wording** (pending since sig1): keep it as an ordering word, or drop it from badges? Not acted on.
2. **A re-read at the site's own costs** (2% a round trip under $5): register it? Not registered. The prepared text,
   to enter only on a yes, is:
   > id 2026-12-2x-sig3-own-cost-reread; describes 2026-12-21-screener4-best-buys-forward,
   > 2026-12-20-screener3-opportunities-forward and 2026-12-20-screener2-wide-indicator-forward. Read: every graded
   > session's names re-costed at the site's own cost line (2% a round trip under $5, 1% from $5 to $10, 0.5% at $10
   > or more), shown beside each registered figure as "at the site's own costs". Decides nothing. The registered
   > costs, figures and judgements are unchanged. Expected: lower means for any record with names under $10; no
   > verdict.
3. **The family placebo** (break-it check 9): should the next round register, for the family's unscored entries only,
   a procedure amendment that scores the placebo on the gross statistic? Scored entries stay as scored.

## 7. Not verified

- Nothing was deployed. Every "after" comes from tests on in-memory Postgres or pure code.
- No page was seen rendered.
- The dv-coverage route has not been called live (it is new).
- How many of the 65 outside-scan "liquid" names of 12-22 rest on one session is not counted. The record keeps
  liquidity, not its basis. The census's 2,622 of 23,440 packs with 5 or more volumes says most do.
- Marketstack's split rows depend on the queue's spelling (toMs), and Yahoo's list on dividend_profiles having been
  read for that name. A split stored in neither is missed, as before.
- sig-12 has no $300M floor (no point-in-time share counts), and its bars are survivors only.

## 8. For the integrator

- No file another builder (tabs35, weak2) changes was edited. research/register.json, src/lib/test-ledger.ts and
  src/lib/results-files.ts take appends only, so keep both sides.
- Family BH (models4-signals-results.ts familyBh) and the whole-register correction (m6-register-fdr-results.ts) are not
  regenerated here. Section 4 has the recomputed family BH: no entry passes.
- src/lib/formulas2/formulas2.test.ts: its sub-cent row used $0.0002, which audit15's placeholder rule (now applied on
  the every-stock list, upgrade 8) no longer shows. The sub-cent case now uses $0.006, and $0.0002 is asserted as a
  placeholder (no price, move, reading or liquidity). CI shard 1 caught this on the first push.
- src/lib/changelog.ts: the lines are below.

## 9. Ranked next-round list

1. **Read K from `sig2-dv-coverage`** each day from 12-28. If eligible is under 300 on 2027-01-02, register an
   amendment to the laggard list before its first January run (for example, 5 of 10 sessions until packs fill).
2. **The family placebo on gross, and one-sided primaries** (owner question 3, break-it checks 9 and 10). These would
   be registered for the 16 unscored entries of signals-2026-12-08 only.
3. **The first Best buys grade (about 12-30).** Check splitUnlabelled, unlabelledLast and the 95% readiness on live
   data: the first live test of this round's amendments.
4. **The own-cost re-read**, on the owner's yes (question 2).
5. **The liquid basis in the record.** Store the dv basis beside liquidity in each recorded row, so later rounds can
   count one-session readings directly (an additive field; needs an amendment if it changes any reading).
6. **The earnings-record board's asOf is UTC "today"**, not a session. If it is ever a passing rule, its firings will
   not count for tier A on the right session. Give it its session day.
7. **STRONG** (owner question 1).
8. New questions, each expected "no edge": FINRA weekly ATS share (needs a new read, checked against refused-hosts
   first), and short-interest change against same-volatility stocks.

## Skipped as low value

- The known-session insider history test: there is no history (section 4).
- Re-running sig-02 and sig-15 under a gross placebo: that would re-score scored entries, which is not allowed.
- A per-row "one-session liquidity" badge on the Screener: amendment 2 removes the case.
- Regenerating the whole-register correction file for one void part: the integrator's call.

## Checks

See the hand-back for exit codes.

## Changelog lines

- fix: A stock split can no longer show as a huge gain or loss in the Screener's Best buys and Opportunities records. A name whose two prices span a split is left out of that day's grade and named.
- fix: "Liquid" in the Screener now needs a typical $1M a day over at least five stored sessions. One busy day no longer makes a thinly traded stock count as tradable.
- model: Best buys only lets a tested rule lift a stock into its top tier when the rule fired on that same session.
- feature: The Best buys and Opportunities records now say how many names have no closing price on the grading day, and how those did up to their last price. This is shown beside the hit rate and is not part of it.
- fix: The insider filings page no longer says insider buying is unused. Two or more insiders buying adds a point in Opportunities and Best buys, and that is untested.
- fix: The Opportunities record waits for 10 graded sessions before showing figures, as Best buys does.
- fix: The explosive board's "tested" pills now say "passed in part, not after correction", the same as the rest of the site.
- fix: Listings with a $0.0001 placeholder price no longer show a price, moves or a BUY reading in the every-stock list.
- fix: The buy and sell rule flags on a stock's price-target card now say their test does not survive the site-wide check for chance passes.
- data: FINRA's daily short-sale volume was tested as a 5-day signal on history. There was no edge before costs, and the test's own check came back void, so it is not used anywhere.

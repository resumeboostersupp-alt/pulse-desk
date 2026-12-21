# bets10 audit: betting and NFL, next round (owner: "Please continue upgrading everything")

Builder bets10, branch builder/bets10, base origin/main 5181bd77 (tabs21 landed 2026-12-21 02:56Z). Reads through
/api/jobs and /api/health with the cron secret, GitHub logs and the live check artifact of run 50711876360
(2026-12-21 02:06Z, build c78f9d2a). Nothing was asked of Kalshi or any refused host; the site was not opened in a
browser. No register entry was written (research/register.json is in learn7's diff this round).

## Value ranking (done in this order)

1. Item 1, closed verdicts with no result: decides how fresh and complete every bets record is.
2. Item 4, a per-question cost to buy now: the one figure that tells a reader a question costs more than any edge.
3. Item 5, layout shift on the betting tabs: 18 betting loads over 0.1 in the newest live check.
4. Item 2, NFL closing-line value: a described line, read once the core refreshed (see below).
5. Item 3: done by learn7 (see "Not done").

## Item 1: results waiting

Read (/api/jobs?bets=record&keys=bets5, byKind):

| Read | Polymarket history: written / graded / open / closed, no result | Kalshi history: closed, no result |
|---|---|---|
| 2026-12-21 02:10Z | 4,702 / 2,031 / 1,810 / 640 (221 more with a result in, graded by the next verdicts run) | 57 |
| 2026-12-21 02:45Z | 4,770 / 2,327 / 1,878 / 565 (0 with a result in and ungraded) | 55 |

What the grading queue says (/api/health 02:09Z): "6 closed bets on Polymarket have waited over an hour for this site
to ask about their result ... 1,234 closed bets wait on Polymarket to settle (in review, disputed or still trading past
their date)"; Kalshi: none on us, 977 on Kalshi. bets-grade.yml run 50715032768 (02:33Z): three calls, "graded 270 of
600", "32 of 596", "0 of 300", about 6 s each.

Cause, as far as the stores can tell from here: not the result source and not the id mapping. Every waiting market is
asked in time (6 of 1,234 on us), so the wait is Polymarket's: it keeps a market trading past its end date until the
result is posted, and the grader then re-asked an "open" market only every six hours (RECHECK_HOURS.open), so a result
posted an hour after an ask waited about five more hours for the site to learn it. The 221 rows with a result in and no
grade were one verdicts run behind (the 02:06Z bets5-verdicts run was still in progress); the next read had none. The
"waiting" count in byKind also counts markets whose live end date moved later (not closed at all); the new read below
says how many.

Fixed (1 commit, failing-first in src/lib/bets10.server.test.ts):
- bets-guard.ts recheckSql(col, closesCol): an "open" answer within FRESH_OPEN.hours (24) of the market's own close
  (bet_grade_checks.closes_at, the close the exchange gave) is asked again after FRESH_OPEN.recheck (2) hours; later
  "open" answers keep six hours; pending one hour; missing and failed no wait (unchanged). Used by gradeBets' queue and by
  the health split (overdueSql), so "waiting on us" means the same thing. Same batches, pace and per-call cap (300 a
  venue); no new grading step (lanes.test.ts: 0 starved grading steps).
- The owner route /api/jobs?bets=record now returns `waiting`: every closed verdict with no result, by exchange, kind and
  state (moved = the live list now closes it later; never asked; or the last answer: open, pending, missing, failed), with
  counts by hours since the written close (<6 h, 6-24 h, 1-3 d, 3-7 d, over 7 d), mean asks, the longest since an ask, and
  the oldest five ids. Read only.

No row was re-graded or re-scored: only rows still ungraded get a result, as before.

Integrator after deploy (one read, then again a day later):
`curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/jobs?bets=record&keys=bets5" | jq .waiting`.
Rule: "open" or "pending" mostly under 24 h = Polymarket's own settling time (expected to fall with the new recheck);
"moved" = not closed (the end date moved); "missing" with many asks or "over_7d" = a market Gamma no longer returns by id:
check its oldest_ids by hand (a slug or id mapping fix for the next round); "never asked" over a few = the queue (on us).

## Item 4: what buying a share costs now

Every line of the Kalshi, Polymarket and Bets market boards (bet-board.tsx MarketLine) now reads "bid/ask · costs X¢ to
buy · spread Y¢ · resting ... · depth": X is half the spread plus the one-contract taker fee at the ask (Yes) or at
1 - bid (No), the dearer of the two (bets-board.ts costNow). The hover gives both sides and the learn6 study's widest price
error: in every price band on both exchanges a side won within 0.9¢ of its marked price (LEARN6_MAX_EDGE, checked in the
test against research/learn6/bets-why.json). The spread chip no longer repeats its own "(N after fees)" figure; the
opened market keeps "Spread after fees" (round trip). Words on the line: three removed, four added.

## Item 5: betting tabs over 0.1 layout shift (live check run 50711876360)

| Load | Shift | What moved | Cause | Done |
|---|---|---|---|---|
| nfl/players phone, wide | 0.498, 0.175 | the players view | the matchups header drew from one line, "Reading this week's matchups…" | desk.tsx: the NFL desk's place held (28rem phone, 18rem wide); nfl-desk.tsx is learn7's file |
| nfl/standings phone, wide | 0.349, 0.204 | Power ratings | same | same |
| nfl/all phone | 0.264 | the folds | same | same |
| nfl/more phone | 0.109 | | same | same |
| politics/all wide | 0.393 | everything under the trade tape | "Big money moving on Polymarket politics" grew 41 -> 585 px from "Reading…" | FeedBlock `hold`; the tape holds 72rem phone, 34rem wide |
| politics/money phone | 0.37 | House floor card, Related | the tape grew 60 -> 1,224 px | same |
| bets/record phone | 0.325 | Strategy view | the report card grew 20 -> ~1,200 px from "Reading the report card…" | the Bets card draws its frame at once and holds 7rem a row on a phone, 3.75rem wide (4 rows an exchange) |
| kalshi/record phone, wide | 0.306, 0.118 | Strategy view | same | same |
| kalshi/markets wide | 0.262 | The crowd's favourites | the market board grew 174 -> 6,504 px from "Loading the stored Kalshi list…" | the loading line holds a screen's height (100dvh) |
| polymarket/markets wide | 0.168 | The crowd's favourites | same | same |
| bets/markets wide | 0.167 | same | same | same |
| bets/all, kalshi/all wide | 0.19, 0.188 | the folds below | Today's opportunities grew 194 -> 1,806 px from "Reading the stored list and the record…" | the loading line holds a screen's height |

Not verified: the shift after deploy; the next live check reads it (each fix is a held height, so a shift that remains
is a held height that was too small or too large, readable in the trace).

Data budget (4.0 s): still over in the same run on kalshi/markets phone 5.2 s, bets/questions phone 5.7 s, kalshi/events
wide 6.0 s, kalshi/questions 4.3-4.5 s, polymarket/markets, bets/markets and kalshi/record 4.2 s. Not changed: the value
board read is 2.0 s now (timing route 03:13Z, kept copy 2.4 s, after bets9); the market board and the question list have
no timing route to say which read is slow, so a change would be a guess.

## Item 2: NFL closing-line value

Read /api/jobs?nfl=clv after the core refreshed (coreAt 2026-12-21 05:04:35Z; at 02:10Z-05:00Z the kept core was the
22:56Z one, written before accuracy2's close field, so closes was 0). 223 played games, 223 with a closing chance.

| Figure | Joined | Leaned (1 point or more off the market) | Toward | Against | Unmoved | Mean CLV | t (by week) | Weeks | Placebo pass share |
|---|---|---|---|---|---|---|---|---|---|
| Game model | 30 | 26 | 16 | 10 | 0 | +0.04 points | 0.28 | 2 | 0.20 |
| Anchored chance | 30 | 12 | 6 | 6 | 0 | -0.11 points | -5.21 | 2 | 0.15 |

Mean move of the market from the written chance to the close, every joined game: 1.27 points. 1 row waits (no close).

"Unmoved" does not dominate: 0 of 38 leaned rows. nflverse's moneylines did move between each row's write (at least an
hour before kickoff) and the close it carries, so the described line needs no caveat; a conditional clause written for
that case was reverted (commits bda3306c and c5b8e78b cancel out; nfl-clv.ts is unchanged against main). Caution for the
integrator: the t is clustered by season-week with only 2 weeks, so the anchored t of -5.2 is not meaningful (two
clusters); the registered bar needs 150 games over 12 weeks by 2028-01-10.

Second closing-line source already stored (looked for, not wired): each forward row already carries the Kalshi and
Polymarket home price at its write (nfl-data.ts ForwardRow kalshi, polymarket), and bet_snaps keeps the hot quotes of
the 100 most traded markets of each exchange every half hour (bets-hot, bets-grade.yml), which on game days include the
NFL game markets. The last stored quote before kickoff is a second closing line, from an approved source with no new
request. Using it is a different measure from the registered one (nflverse's close), so it needs its own register entry
before any row is joined: left for the next round (research/register.json was in learn7's diff during this round).

## Integrator note: learn7's mark-fill study (read 2026-12-21 04:01Z), its standard errors

Checked before anything is registered on it. The cluster standard error (bets-strategy.ts clusteredMean) is the usual
CR1 form for a mean, sqrt(G/(G-1) x sum over markets of (sum of deviations)^2) / n: no bug in the arithmetic. The tiny
errors come from the data: in both cells every market settled the same way.

| Cell | Fills | Markets | Mean | edgeC (won less price) | What it implies |
|---|---|---|---|---|---|
| Polymarket 90-98¢ | 107 | 18 | +7.37¢, se 0.19, t 38.5 | +7.37¢ | every fill won (1 - price is about 7.4¢ at its prices): the deviations are only the spread of prices paid |
| Polymarket 2-10¢ | 105 | 23 | -7.15¢, se 0.23, t -30.5 | -7.15¢ | every fill lost |

With no loss among 18 markets at 90-98¢ (about 1.3 expected at a 7% chance; none happens about a quarter of the time),
the outcome's own variance never entered the sum. A binomial floor at the band's price, sqrt(p(1-p)/markets), is about
6¢ for 90-98¢ over 18 markets, so t is about 1.2, not 38.5. The other cleared cells, Polymarket 75-90¢ (t 1.36) and
Kalshi 90-98¢ (t 0.55), are far from any bar. Conclusion: the trigger fired on count rules alone (60 fills, 15 markets,
both halves positive); no cell is evidence that quotes at the mark beat their cost.

Not registered this round: a forward test of resting quotes at the mark needs its own writer and grader (a new job
outside the full grade lane) as well as the entry, and the case for it rests on cells whose error is degenerate.
For the next bets round: (1) give clusteredMean a floor, or report "every market settled one way" instead of a t, when
all clusters' outcomes agree; (2) then, if a cell still clears, register the forward test as a new entry (described
only, no orders), with learn7's entry untouched.

## Not done, and why

- Item 3 (a register id for "Likely best back" / "Top picks"): learn7 reworded them as described only (its audit lines
  112-118: "Best back, receiver and tight end in each game, by a described-only projection"; "Likeliest names (described
  only)"; Today's "Picks scored" badge to "Described only"). A forward record would need research/register.json, which
  is in learn7's diff. Nothing left to do here.
- Item 5 data budgets: see above.
- Politics House floor card (0.056 on politics/money phone): its height depends on the week's bill count (0 in a recess);
  not held.

## Checks

- Touched tests, normally and under scripts/clock-ahead.mjs: src/lib/bets10.server.test.ts (5), accuracy2, bets-grade, bets9.server,
  bets8.server, bets4, bets6, tabs21, smoke-retry, and every src/lib test that reads desk.tsx, free-sweep, feed-panel,
  rating-report-card or bet-value.tsx (42 files), lanes: 448 pass, 0 fail both ways, after the rebase onto f7ef7d68.
- CI on builder/bets10: runs 50720079333 and 50722202685 success before the rebase; the final run is named in the hand-back.

## Changelog lines (for the integrator)

- Kalshi and Polymarket results reach the record hours sooner: a market still trading in the first day after its end
  date is checked again every two hours instead of six. You can trust that a settled question is graded soon after
  Polymarket posts its result.
- Every line on the Kalshi, Polymarket and Bets market boards says what buying one share costs right now (half the
  spread plus the fee). You can see at a glance when a question costs more to trade than any price has been wrong by
  (0.9¢ in the site's study).
- The Kalshi, Polymarket, Bets, Politics and NFL pages hold the place of what loads late, so the page no longer jumps
  when the board, the report card, the trade tape or the matchups arrive. You can start reading before everything loads.

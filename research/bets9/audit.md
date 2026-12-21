# bets9 audit: every betting tab (owner 2026-12-20: "upgrade ... all of our betting tabs")

Builder bets9, branch builder/bets9, base origin/main (b78ede2c at the start, rebased onto each newer main before
delivery). Data reads only after 2026-12-21T00:00Z, through /api/jobs with the cron secret, GitHub logs and the live
check artifact of run 50691113709 (2026-12-20 23:08Z, build a6f63f52). Nothing was asked of Kalshi or any refused host;
the site was not opened in a browser.

## Value ranking (done in this order)

1. Item 0, the Kalshi value board's slow read: the page every Kalshi visitor opens first. Highest value per hour.
2. Item 1, the 2026-12-21 judgements: decides whether any history BUY may show at all.
3. Item 3, the betting report card on Bets › Record: one table that says what each kind of BUY has done live.
4. Item 2, cross and fair with 0 graded: now counted per kind, on the owner route and on the report card.
5. Items 4b, 5 and 4 (depth unit, poll average beside each approval and ballot question, Politics fold).
6. Item 4c (NFL closing-line value): deferred, see "Not done".

## Item 0: the Kalshi value board's card read

Cause: not the database. "cards (no query)" is pure arithmetic (bet-value.ts buildCards). Its final sort called
`played(c)` inside the comparator, and `played` called `gameState` -> `nyToday`, which builds a New York date with
`toLocaleDateString(..., { timeZone: "America/New_York" })` (about 30 microseconds each). Twice per comparison, about
n log n comparisons: on Kalshi's thousands of game cards (tickers carry a game day; Polymarket's never do, so its
comparator never reached the formatter) that was seconds. Polymarket at 0.26 s was the control.

Fix (1 commit): each card's played flag is worked out once before the sort, with New York's date read once. Order
unchanged (test: 8,000 Kalshi-shaped game cards sorted the old way and the new way give the same keys).

| Read (live, /api/jobs?timing=value-board) | Kalshi total | Kalshi "cards (no query)" | Polymarket total | Both total | Both "cards" |
|---|---|---|---|---|---|
| 2026-12-20 19:09Z (brief) | 7,520 ms | 4,846 ms | 258 ms | 4,183 ms | 3,722 ms |
| 2026-12-21 00:00Z, build 814ab6f6 (before this patch) | 5,992 ms | 3,867 ms | 373 ms | 6,125 ms | 4,042 ms |
| local, 8,000 game cards, buildCards alone | | 5,651 ms -> 51 ms | | | |
| after deploy | integrator: read it (command below) | expected well under 500 ms | | | |

What remains of the Kalshi read after the fix: "stored list" 930-1,537 ms (displayBoard's cold read, kept five minutes
per server instance) and "verdicts (no query)" 871-983 ms (every stored market's verdict once per board and context,
the same work the bets5 job does). Neither is an index problem; both are cached after the first read on an instance.

Kept copy (tabs16, kv value-board:<venue>): IS being written. At 00:00Z the timing route read kept copies for all
three: Kalshi at 23:48:04Z, Polymarket at 23:38:55Z, Both at 23:39:13Z, none stale. ("kept" was null at 19:09Z only
because no page had opened since the deploy.) The kept Kalshi copy's own timings (total 6,294 ms) show the same cause.

## Item 1: the 2026-12-21 judgements (run 50697981335, dispatched 00:00:39Z, called 00:01:00Z, HTTP 200)

Read through /api/jobs?bets=record (keys bets7-judged, bets8-v3, bets8). Every cell as read; nothing re-judged.

History v2 (2026-12-20-bets7-history-v2-backtest), 107,989 observations, test from 2026-12-09, days 2026-12-02 to
2026-12-20. passed: none. "No history BUY is shown."

| Hours band | State | BUYs | Close days | Mean after fees | t | Hit | Implied | v1 replay in band |
|---|---|---|---|---|---|---|---|---|
| 6 to 24 h | too few to tell | 5,834 | 12 | -2.72¢ | -4.74 | 37.1% | 38.9% | 6,374, -2.66¢, t -5.09 |
| 1 to 3 days | too few to tell | 14,673 | 11 | -1.63¢ | -5.06 | 47.3% | 47.6% | 14,837, -1.75¢, t -5.89 |
| 3 to 7 days | too few to tell | 1,402 | 9 | -2.47¢ | -2.39 | 34.2% | 35.5% | 1,966, -2.37¢, t -3.02 |
| 7 to 14 days | too few to tell | 4 | 1 | -4.49¢ | – | 50% | 52.8% | 344, -5.05¢ |
| 14 to 45 days | too few to tell | 0 | 0 | – | – | – | – | 0 |

Control: the bets5 rule replayed, 23,521 BUYs, -2.10¢, t -7.85 (reproduces: true). Every band's mean is negative; the
state is "too few to tell" because no band reached the close-day minimum (9 to 12 days of 20).

Time decay (2026-12-20-bets7-time-decay-backtest): 60 cells, 46 eligible (60 questions in each half), passed: none.
Four cells had a positive mean, none eligible (Kalshi 10-25¢ x 14-45 d +1.6¢ t 0.39; Polymarket 10-25¢ x 14-45 d
+17.3¢ t 1.46; Polymarket 25-50¢ x 14-45 d +17.2¢ t 0.73; Polymarket 90-98¢ x 14-45 d +2.3¢ t 13.6).

History v3 (2026-12-20-bets8-history-v3-backtest): passed: none.

| Hours band | State | BUYs | Days | Mean | t | Hit | Implied | Position in band |
|---|---|---|---|---|---|---|---|---|
| 6 to 24 h | too few to tell | 109 | 8 | -0.44¢ | -0.17 | 18.3% | 18.6% | 0.33 |
| 1 to 3 days | too few to tell | 155 | 11 | +0.38¢ | 0.33 | 87.7% | 87.0% | 0.69 |
| 3 to 7 days | too few to tell | 294 | 9 | -4.06¢ | -3.40 | 16.0% | 19.7% | 0.40 |
| 7 to 14 days | too few to tell | 1 | 1 | +22.7¢ | – | 100% | 76% | 0.07 |
| 14 to 45 days | too few to tell | 0 | 0 | – | – | – | – | – |

v2 BUYs 21,913 at position 0.19 in their band, v3 BUYs at 0.46 (0 = the band's bottom).

Forward records (bets8): nothing passed, so neither writes. kv bets8-forward-record at 23:36Z: history-v2 "collecting,
0 written, none written yet"; decay "collecting, 0 written". Both close as NEVER COLLECTED on 2027-06-30 by their
entries. Correct as registered; nothing to confirm writing.

## Item 2: cross and fair, 0 graded

As read at 00:00Z (kv bets5-verdict-record 23:36Z): 16,832 rows written in all, 3,614 graded (history 3,613; fair 1,
Polymarket, -10.5¢), 923 closed and ungraded. Cross: 0 graded, 0 voided. Ladder (bets6): 0 graded. History so far:
3,613 graded, hit 40.9% vs 42.6% implied, -2.80¢ a share (t -14.8 clustered; gap t -7.4); Kalshi 1,723 at -2.34¢,
Polymarket 1,890 at -3.22¢.

What could and could not be told before deploy: the stores only say graded counts per kind; how many cross and fair rows
were written, are still open, or wait for a result (and for a pair, which leg) is in no kv row and no route. The fair
row that graded proves fair rows are written (Polymarket). Reading the writer (bet-verdict-job.server.ts): a market's row
takes its verdict's TOP edge kind only, so a fair or cross edge beside a bigger history edge is written as history (as
registered: the bets5 claim is about "sides the verdict calls BUY because..."); cross is written from the Kalshi
listing only; fair references are mostly crypto ladder, Fed and CPI levels that settle weeks out. No writer bug was
found in code, so no writer was changed: changing which kind a row is written as would change a registered population.

Built (additive, read only):
- /api/jobs?bets=record now returns `byKind`: per exchange and kind, written, graded, voided, still open, closed and
  waiting for the market's result, closed with the market's result in but the other leg's missing, pairs with no other
  leg, first and last written, last close.
- The report card's bets rows carry the same written / still open / waiting counts in words ("None written yet" where
  a kind has never been written), from the learn5-card job.

Integrator, after deploy (one read): `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)"
"https://pulse-desk-kappa-two.vercel.app/api/jobs?bets=record&keys=bets5" | jq .byKind`. Rule: written 0 => never
written (a cross or fair edge is rarely the top edge; that is the registered rule, not a bug); open > 0 => waiting for
markets to close, report the count; waiting_other_leg > 0 => the other leg's result is not coming (that would be a
grader fix for the next round).

## Item 3: the betting report card on Bets › Record

Built on learn5's card (report-card.ts, kv learn5-report-card, rating-words.ts), not beside it:
- Rows per exchange for every kind of BUY the boards write: history (bets5), ladder (bets6, its own record
  2026-12-19-bets6-ladder-forward), cross and fair (bets5). No v2 row: its backtest passed no band, so its record never
  collects. No time-decay row: its register entry shows it on no page.
- Each row: graded count, hit rate vs implied price, mean ¢ a share after fees with a t clustered by close day,
  calibration of the price paid against how often it won in tenths (single sides; pairs have no single price). Under
  100 graded or 20 close days: "Too few graded yet" with the count, plus what is written and waiting.
- Each row says what the board calls that kind, from ratingWords: "LEANS YES / LEANS NO · not a proven edge (its
  record is still running)"; history: "NO BET since 2026-12-20 ... it passed none on 2026-12-21"; a plain BUY YES /
  BUY NO only once that kind's own record passed.
- Bets › Record (and Kalshi or Polymarket › Record) shows the card's Bets rows for the exchange in view, first in the
  Record view. Sources › Research keeps the whole card. CARD_VERSION 2. The card is rewritten by the learn5-card call
  of learn1-ratings.yml (23:03 and 13:03 UTC), so the new rows appear after its next run.

## Item 4: every betting tab (live check 2026-12-20 23:08Z)

| Check | Finding | Done |
|---|---|---|
| Empty cells over 8% | No betting page over 8% (the worst over 8% are weather, screener, crypto, fx, undervalued, events, exploder, strategic) | nothing to fix |
| Phone pages over 40,000 px | None of the betting pages; Politics all 39,493 px, What to buy › bets 35,130 px | Politics: each group draws its 25 most traded questions until opened (item 5 adds lines there) |
| Stale prices or questions | tabFreshness 00:02Z: Kalshi and Polymarket lists 25 min old (every 30 min), Politics history 120 min (every 3 h), polls 90 min (every 6 h), NFL nflverse 68 min (every 6 h): all fresh. Boards drop rows whose close has passed (isOpen); 3,876 Polymarket markets past their end date and still open on Polymarket are not shown as open | nothing to fix |
| Close times and time zones | Politics says "(New York date)"; value cards use gameWhenText / closesText; nothing wrong found in the artifact | nothing to fix |
| Props model inputs vs their refresh | data/nfl-2026.json written 2026-12-20 (weeks through 15); nflverse read 68 min old, every 6 h | fresh |
| 4b Kalshi depth with no unit | the strategy view's Depth column (bets-strategy.tsx) printed toLocaleString of yes_bid_size_fp | now "1.4M / 1.3M contracts" (the board's depth rounding, unit after the pair) |

## Item 5: Politics poll average beside each question

Each approval and generic-ballot question on Politics › every listed question carries one line: "Poll average beside it
(not a chance of winning): Approve 42.1% on Dec 20 (41.5% on Dec 14), 12 polls, VoteHub · Disapprove ...", from the
kept daily VoteHub average (poll_daily, bets8). The subject named in the title is matched when the average has one.

## Not done, and why

- Item 4c, NFL closing-line value and the projection model's calibration per market: deferred. It needs a register
  entry first (vig, held-out weeks), then a join of three stores (props-book rows, the Odds API lines, nflverse closing
  lines) that nfl2 did not reach either. Not started rather than half built; no edge wording changed.
- Item 2 writer fix: no bug found in code; the per-kind counts that would show one need the deploy (above).
- The Kalshi read's remaining ~2 s (stored list, verdicts) on a cold instance: cached per instance; low value now that
  pages open from the kept copy.
- What to buy › bets: 28,825 words in the first render and 35,130 px on a phone: under the brief's 40,000 px line; left
  for a tabs round.

## Register

No new register entry: nothing in this round claims an edge or scores a test. No verdict, pass bar or scored entry was
touched.

## Integrator after deploy

1. `/api/jobs?timing=value-board&venue=kalshi`: "cards (no query)" should read well under 500 ms (was 3,867 ms).
2. `/api/jobs?bets=record&keys=bets5 | jq .byKind`: cross and fair written / open / waiting (item 2 rule above).
3. After the next learn1-ratings.yml run (or `/api/jobs?mode=learn5-card` in the write window): kv learn5-report-card
   version 2 with bets-<venue>-ladder rows and `pending` on every bets row.

## Changelog lines (for the integrator)

- Kalshi › Opportunities works its board out in a fraction of the time: the cards no longer reread New York's date
  thousands of times while sorting (3.9 s of a 6 s read on 2026-12-21). You can trust the page to open quickly.
- Bets › Record now opens with a report card of every kind of BUY the board writes (history, ladder, cross, fair), per
  exchange: graded count, hit rate against the price's own chance, cents after fees with t, and how many are still open
  or waiting. You can see at a glance that no kind has a proven edge yet, and none is called a plain BUY.
- The 2026-12-21 judgements are in: the history v2 and v3 backtests and the time-decay grid passed no band or cell, so
  no history BUY is shown and their forward records stay empty. You can trust that a history BUY never appears.
- Politics shows the kept daily poll average (VoteHub, dated) beside each approval and generic-ballot question, and each
  group starts with its 25 most traded questions. You can compare a price with the polls without leaving the question.
- The strategy view's order-book depth now reads in contracts ("1.4M / 1.3M contracts"). You can tell what the figure
  counts.

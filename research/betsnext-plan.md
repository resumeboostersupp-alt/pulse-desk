# betsnext plan: the betting tabs, back end and front end (2026-12-14)

Owner, verbatim: "Let's also upgrade all of our betting tabs and really take those to the next level on the back end and
the front end". Absorbs betsread2. Branch builder/betsnext from builder/integrator c0dfff7e. Read from the code on that
commit and the deployed /api/health (read 2026-12-14 ~04:35Z); no exchange was contacted from this Mac.

## 1. Where the tabs stand (what already exists, so it is not rebuilt)
- Lists: Kalshi and Polymarket "Every open question" (bets.tsx) with Most traded / Closing soon / Biggest moves / Most
  sure / Likely paying most / Closest to even, category, watch list (browser only, 200 max).
- Board (bet-board.tsx): movers (24h, and 1h on Polymarket), newly listed, closing in a day, highest volume; filters
  (closing within, spread, $ traded, on both exchanges, site model), search, sort, paging.
- Events (bet-value.tsx): event cards with a day path, outside view, media coverage chip and filter, money on the table,
  record cells with 95% bounds and N.
- Drawer (bet-detail.tsx): every outcome with live quote and size at the best price, rules, a month of the leader's
  price (Kalshi candlesticks / Polymarket prices-history, read at open), the other exchange's quote.
- Arbitrage/gaps, Mispriced, Record and proof, Best bets with registered tests, betsread's plain headline line.

## 2. Against the best tools (public features only)
| Need of a serious bettor | Kalshi / Polymarket own UI | Analytics sites (Polymarket Analytics, Dune boards, oddschecker-style comparison) | Pulse Desk now |
|---|---|---|---|
| Price, chance, 24h change, volume, close time on one card | yes | yes | yes, but two card layouts (Kalshi vs Polymarket differ) |
| Price chart with volume and range buttons | yes (1H..ALL, volume) | yes | price only, leader only, 30 days, no volume, no news markers |
| Order book depth / spread / liquidity | full book | top-of-book + liquidity score | best price size only; spread filter; no depth figure |
| Rules + resolution source | yes | link | rules text; source not separated; one-venue bets often lack the settlement sentence |
| Event grouping (all outcomes of one event) | yes | yes | yes for fields; ladders partly |
| Same question on several venues, best price | n/a | core feature | word-for-word match only; precision never measured |
| "Why did it move" | comments/news feed | some | media per bet (betsread), not aligned to price jumps |
| Calibration of the crowd by category | no | some (Brier by category) | record cells by price band; not by category with N on the tabs |
| Watch list, alerts | account-based | some | browser watch list; no alert |
| Freshness of every figure | live | varies | stored list read every 30 min; per-bet age only partly shown |
| Settled/played items out of the way | yes | yes | Kalshi played games sort last (betsread); Polymarket past-end-date not labelled |

## 3. Back-end gaps found in the code (with causes)
1. **Grading backlog (493 Kalshi + 118 Polymarket waiting >1 day; 3,117 / 2,080 graded in the day).** Causes, in order:
   a. Grading has a **12-second share** of the bets step (function-limits BETS_SHARES.grade = 12,000 ms) and is skipped
      outright when the step has under 6 s left ("grading skipped: out of time"). actionsgreen counted 177 skips a week:
      the collector is starved (66 of 362 runs skip steps). 12 s fits roughly 4-8 exchange batches of 60/40.
   b. The queue is **random per venue** (`order by random()`, 300 a venue a run): a bet can go unasked for many runs by
      chance, and there is no memory of when a bet was last asked.
   c. What the exchange says about an unsettled market ("open", "pending": in review, disputed, waiting for the figure)
      is **read and thrown away** (bets-guard Verdict), so health cannot tell "we have not asked" from "the exchange has
      not settled it yet", and the >1 day count mixes the two. Kalshi economics/weather markets and disputed
      Polymarket questions legitimately settle days after their close.
   d. Health counts the wait from `min(closes_at)` of the written marks; gradeBets uses the live close when the bet is
      still listed. A Polymarket market whose end date moved later is counted as waiting though it is not due.
2. **"6,005 closed Polymarket bets still listed"**: actionsgreen showed these are open on Polymarket (it keeps markets
   trading past the scheduled end until resolved) and re-worded the health line. Left for betsnext: the tabs still show
   them as "closes <past date>" and they can sort into "Closing soon". They need their own state on the card
   ("past its end date; Polymarket has not resolved it yet") and to sort after open questions, as played Kalshi games do.
3. **Tick capture**: bet_snaps keeps the stored reads of the most traded bets for 30 h (day path); bet_ticks only for
   tracked pairs. No per-bet freshness stamp is shown on every card. Price history for the drawer is read live from the
   exchange at open (Kalshi daily candles; Polymarket 12-hour fidelity), no volume.
4. **Depth**: only the size at the best price. Polymarket's book is one request per token; Kalshi's per market.
5. **Cross-venue matching**: word-for-word question+outcome; precision and recall never measured.
6. **Refresh speed**: the whole list every 30 min inside the DB window; no faster lane for the most traded.

## 4. Grading fix that does not depend on the shared collector (integrator's question)
- **Its own job**: `/api/jobs?mode=bets-grade` runs gradeBets alone for up to 50 s (inside the DB write window, under
  the same `grade-run` claim so the collector and the job never grade at once, same batches, pauses and refusal
  rules: one reader per exchange host at a time). A new workflow `bets-grade.yml` calls it at :02 and :32 up to 3 times,
  stopping at :06 (the Watch starts at :07; smalldeals-backfill at :01 talks to the SEC only). Capacity goes from ~12 s
  a half hour (when not skipped) to up to ~150 s a half hour, never skipped by collector starvation.
- **Queue by last asked** (migration 0109 `bet_grade_checks`: venue, id, asked_at, verdict, exchange close): never
  asked first, then the oldest ask; the random order goes. Each asked market's verdict is written (open / pending /
  missing from the reply), so a bet the exchange has not settled is not asked again for 1 hour (pending) or 6 hours
  (open past its date), and health can split the wait.
- **Health and alert**: "waiting on us" = closed >2 h, no result, not asked in the last hour (or last ask failed).
  Target zero; the alert (watch) fires when any bet waits on us over 1 h. "Waiting on the exchange" (asked within the
  hour, exchange says pending/open) is shown with the exchange's own word, never as a fault.
- The collector's grade step stays as a fallback: it runs only when the job has not graded in the last 65 minutes.
- **Should the lanes be switched on?** Not for grading: with the job, grading no longer needs them. The lanes were left
  off because five lanes would read Yahoo from several places at once (one reader per host) until the shared quotes job
  lands. Recommendation: keep them off until that is confirmed; then start the shadow week (lanes on, grading on the
  collector = the default), compare, then grading="lanes" is unnecessary: the job owns grading. Integrator decision.

## 5. Ranked plan (by value to a bettor x certainty; stages, each failing-first, patch + hand-back)
**Stage A (back end, grading/closing)**: items of section 4; Polymarket past-end-date state on cards and lists, sorted
after open ones; per-bet "price read N min ago" on every card and drawer. Migration 0109.
**Stage B (betsread2 + display bugs)**: flat sparkline grey (rounded-cents compare; 6.7¢→6.7¢ was drawn green from a
sub-cent float difference); spelled-out Kalshi team cities ("Los Angeles C" → "Los Angeles Clippers", by league from
the ticker); country-leader questions marked "not news"; the 35-day window that leaves "Fed decision in January" with no
articles; the three wrong-article patterns left at v5 (volleyball on men's college basketball, award-push on champion
questions, price stories older than a one-day question); settlement sentence for one-venue bets (widen bet_rules to every
listed bet with a rule, no new request: the bets run already reads rules_primary / description).
**Stage C (front end, one layout)**: one card + drawer layout across venues (question, the plain headline, price as
chance, 24h change, volume, close time / state, freshness, coverage chip); drawer chart with volume bars and news
markers (coordinate with charts builder's bet chart on builder/charts: take its 1D/5D/All once merged); liquidity
figure (dollars within 2¢ of the best price on each side) from the book the drawer already reads; resolution source line
split from the rules; filters "liquid", "new", "closing soon", "biggest movers" on both venue lists; phone layout.
**Stage D (signals, registered first)**: (1) crowd calibration by category from our own graded record (bet_marks x
bet_results): per category and price band, N, observed vs priced, 95% bounds; shown "not tested yet" until a registered
test passes; (2) cross-venue gaps after both fees (exists: shown with its test status); (3) mood-vs-price gap from
sentiment4's stance output once it ships (consume, do not build). Cross-venue match precision: hand-label 100 matched
pairs (same settlement?) and register the bar (>= 0.95) before labelling.
**Stage E (faster refresh for the most traded)**: a free Actions job that re-reads the top 200 by volume every 10 min
in the DB window and writes bet_snaps (one request per 100 on Polymarket; Kalshi through the deployed server only).
Deferred until A-C are live: it adds requests to both exchanges.

## 6. What is not done here / owners
- Mood line and stance per bet: sentiment4 owns it; "what moved it" consumes its output when it lands.
- Correctness checks: dataaudit4 owns; their findings on bets are read, not duplicated.
- Bet chart range buttons and other-venue line: charts builder (builder/charts, not merged at c0dfff7e).
- No orders, sizing or advice wording anywhere. Migrations 0109+, additive.

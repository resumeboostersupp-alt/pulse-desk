# Tests on the two exchanges' trade archive: design, build plan and site use (2026-12-02)

```
SOUND
After fixes, all three entries are sound to register. As drafted, none is. I checked the files by hand and computed no outcome statistic.

ENTRY 1 (atlas): sound once the anchor rules change.
- As drafted it has two look-ahead leaks. Kalshi deadline questions get their anchor from close_time only when the close lands on a whole minute. Polymarket game moneylines fall back to end_date, which on these files is a placeholder set 7 days after kickoff.
- Its placebo assumes the markets are independent, which they are not.
- Its freshness rule lets a single trade set the price.

ENTRY 2 (discover, then confirm): sound once the fixes are in. Expect low power.
- The mechanical short list and the Holm bar are honest for the number of cells carried.
- Three things break it as drafted: the run order lets the atlas and entry 3 read the confirm half first; the placebo counts the wrong thing; and the clusters for crypto, financial and politics are too fine.
- Expect most cells to be too thin to confirm. NFL game cells will have about 25 dates per half, so they cannot meet the 40-cluster bar. The new power gate drops such cells from the short list before any result is read.

ENTRY 3 (same question on both exchanges): sound once game times come from Polymarket's kickoff. The 00:00 New York anchor does not work for MLB: Kalshi MLB markets open at 08:00 ET on game day, and Polymarket moneyline end_dates are kickoff plus 7 days. The Fed part stays report-only.

Price recovery is RIGHT as stated. I checked 26 Polymarket rows in 7 transactions and 9 Kalshi rows by hand; see the faults list.

FAULTS
F1 LOOK-AHEAD, Kalshi non-scheduled anchors. Rule (c) uses close_time when it is on a whole minute, and rule (d) drops odd-second closes that have no date in the text. In a deadline series an odd-second close means the thing happened (a 'yes'), so (c) and (d) keep the late 'no' markets and drop the early 'yes' ones. That alone makes 'yes' look overpriced. FIX: anchors for non-scheduled series come only from text written in advance (a date in the title, else a YYMMMDD code in event_ticker). close_time is never used as an anchor. A market with no text date is dropped whatever its close second. 'Open at T' (close_time > T) is kept, because a forecaster at T knows the market is still open.
F2 LOOK-AHEAD, Kalshi 'scheduled series' test. Whether a series counts as scheduled is decided from realised close-time shares (at least 95% on a whole minute), and those shares are partly made by early 'yes' closes. FIX: scheduled = the k_classify categories weather, economics, crypto and financial only. Their anchor is the series' most common New York close clock, at or after close_time (hourly ladders round up to the whole hour). Entertainment, politics, mentions, companies, other and outrights use the F1 text anchors.
F3 LOOK-AHEAD, Polymarket game anchors (checked on the files). Late-2025 moneylines put end_date at kickoff plus 7 days: nfl-kc-nyg-2025-09-21 ends 2025-09-29T00:20Z, nba-lal-gsw-2025-10-05 ends 2025-10-13T00:30Z, mlb-det-bos-2025-09-28 ends 2025-10-05T19:05Z. Their own spreads and totals end at kickoff (nfl-kc-nyg-2025-09-21-spread-away-4pt5 ends 2025-09-22T00:20Z; EPL ends at kickoff, 19:00Z). So the 'kickoff-dated leagues: fall back to end_date' rule gives post-game prices for moneylines. The atlas's NFL 1d deciles (10% at .02 or below, 10% at .95 or above) already show this. FIX: kickoff = end_date if its New York date equals the slug date; else end_date - 7d if that New York date equals the slug date; else drop. Never fall back to end_date. This also gives the exact kickoff, so G becomes kickoff - 1h, with window [kickoff - 25h, kickoff - 1h).
F4 LOOK-AHEAD, the 'started before T' guards use future data: Kalshi close_time < T+1h, Polymarket last fill < T+1h. FIX: Polymarket uses the F3 kickoff. Kalshi games use a kickoff lookup taken from the Polymarket rows for the same league, date and team pair (text and schedule only). Where none exists, Kalshi G = 00:00 New York on the ticker date, and only for NFL, NCAAF, NBA, NHL, NCAAMB and WNBA. Kalshi MLB has no G without a lookup, because its markets open at 08:00 ET on game day (KXMLBGAME-25AUG22COLPIT opened 08:00 ET). Non-US Polymarket leagues (Oceania and Asia soccer, cricket, esports) get G only with an F3 kickoff; otherwise they get 1d only.
F5 POST-EVENT PRICES in Polymarket deadline questions. end_date can be a placeholder or be moved after the event. On the files, 'Will Netflix (NFLX) hit $85 before 2026??' (end 2025-12-31T23:59:59Z) still traded No at 0.999 on 2026-01-01T08:22Z. FIX: parse the date in the question. If it differs from end_date by more than 1 day, anchor on the question date and count the change. In entry 2, drop rows whose question date is before T: the event is decided and only waiting to settle. Show them in the atlas as their own row, 'decided, awaiting settlement'.
F6 CONFIRM HALF READ EARLY. The build plan runs entries 1, 2 and 3 in parallel. The atlas's full-period z values and entry 3's per-exchange log loss would show results from entry 2's confirm half before its short list is hashed, and any bug fix after that point can be steered. FIX, strict order: freeze the stage-A snapshot; run the integrity gate; run entry 2 DISCOVER, then hash the short list; run entry 2 CONFIRM; only then run atlas stage B and entry 3.
F7 PLACEBOS ASSUME INDEPENDENCE. Bernoulli(price) draws per market ignore one-winner fields, ladders and slates, so they understate false positives where the dependence is. Entry 2's criterion ('any one cell confirmed in more than 10 of 200 seeds') measures the wrong thing. FIX: Kalshi events whose market prices sum to 0.8 to 1.2 draw ONE winner per event, in proportion to price; the rest draw independently. Polymarket draws one cluster-level shock per cluster and day (a Gaussian copula with within-cluster correlation 0.3, fixed in advance), and the result is also reported at 0. Entry 2 placebo: the share of 200 seeds in which ANY cell is forecast-confirmed must be 10% or less, or the entry is void. Confirm p-values come from a wild cluster bootstrap (Rademacher weights on cluster residual sums, 9,999 draws, fixed seed), not from a normal z.
F8 CLUSTERS TOO FINE. Crypto, financial and stock ladders share a price trend across days, and politics shares one election across many end dates. FIX: cluster crypto, financial and stocks by ISO week; politics and world by calendar month; everything else by category and the New York date of the anchor. Entry 2 also excludes anchors from 2024-10-15 to 2024-11-15 in politics on both exchanges; that window is reported separately.
F9 FRESHNESS. One trade in the window was enough, and the 30d window is 7 days long, so one small stale trade could set the price. Polymarket 'trades' are rows written per maker: one NFLX taker order wrote 11 maker rows plus 1 summary row. FIX: require at least 2 distinct transactions (Polymarket tx hash; Kalshi distinct created_time) in the window; in-window volume of at least $100 maker-side USDC or 20 Kalshi contracts; and the last fill no more than 24 h before T for 1d, G and S, or 72 h for 7d and 30d.
F10 PRICE RECOVERY, checked by hand, no change needed. Polymarket, 26 rows in 7 transactions (files trades_300000000_300010000 and trades_150000000_150010000): amounts use 6 decimals; price = usdc/shares; summary rows (taker 0x4bfb41...) give the incoming order's real average price. In mint matches the makers buy the complementary token at 1-p: makers bought Up at 0.38 and 0.39 while the summary row shows the taker buying Down at 0.6169 = 1 - 0.3831. A mixed transaction averages exactly: 18.36/28 = 0.6557. The step-20 block-time interpolation matched exact block times to 0.1 s. Token-to-outcome joins gave the expected outcome labels. Kalshi, 9 rows: yes_price + no_price = 100, taker_side is set, and the ticker date is the US Eastern game date (KXNFLGAME-25SEP21KCNYG closes 2025-09-22T03:29Z, which is 23:29 ET on Sep 21). The token-order assumption still needs the gate.
F11 INTEGRITY GATE ILL-DEFINED. 'A fill in the final 6 hours before their last fill' is always true, because the last fill counts. FIX: take resolved markets with at least 5 fills in the 48 h before their last fill. Gate: the VWAP of the last 10 fills on the outcome labelled winner is at least 0.90 in 97% or more of markets, and at least 0.90 for the labelled loser in 1% or fewer. It must also hold at 95% or more within each top category, or that category is not scored.
F12 FEES AND TAKER PRICE. The Polymarket fee column is real data, but its unit has not been checked (my reading: it is in the asset the order owner receives). Kalshi fees varied: 0.035 on index series, maker fees from 2025, and the pre-2023 schedule is unverified. FIX: hand-check 100 summary rows with a non-zero fee before freezing. TRADE-CONFIRMED needs a positive return under BOTH the recorded fee and the conservative rule (Polymarket 0.05·P(1-P); Kalshi the general 0.07 formula throughout). Only taker trades in the last 24 h before T count, never the whole 7-day window. A Polymarket sell of the other token is ignored, so its taker count is a floor.
F13 SEEN AND PUBLISHED. Becker, who built the archive, has published analysis of it that covers long shots and taker losses. A long-shot cell that confirms is therefore a replication of a published in-sample finding, not a new discovery, and the site must say so. The Kalshi fills test saw whole series (weather, economics, crypto 5 pm) in bands 2 to 20 and 80 to 98. Excluding those series from those bands in entry 2 is right; keep the whole-series exclusion even though it is broader than the 5 pm events the test used. Polymarket after 2025-12-19 is cut correctly.
F14 POWER. A median split per category leaves sports with about 5 months per half. NFL game cells get about 130 games and about 25 game dates per half, so they cannot reach 40 clusters. Many Kalshi economics and politics bands will have fewer than 40 events. FIX: stage A writes a power table from prices and weights only. A cell's minimum detectable lean is 2.58·sqrt(sum of w²·p·(1-p))/(sum of w) on its confirm-half rows. A cell whose lean would have to exceed 8 points is not eligible for the short list. Ties in |z| are broken by more events, then by alphabetical cell id.
F15 EXTREME BANDS. A confirmed lean at 0 to 5 or 95 to 100 pays pennies, and on Polymarket it is often a decided market waiting to settle (F5). FIX: for extreme bands, entry 2 needs the trade return to clear its bar after a 5% a year capital charge over (anchor - T). The site may never call such a cell 'easy money'.
F16 MEMORY FILTER. Mapping only markets whose snapshot volume is above 0 can silently drop markets that do have trades, because the volume field is a snapshot. FIX: count trades whose ticker is not mapped. That count must be 0; otherwise rebuild the map from the set of tickers seen in trades (586,025 markets). Polymarket workers must also write per-category drop counts.
F17 COST: fine. A Kalshi pass with about 1.2 GB peak, plus 3 Polymarket workers at about 0.7 GB each plus roughly 130 MB more for 5 horizons of accumulators, fits in 8 GB. Do not run alongside vitest. Wall time for stage A is about 10 to 15 minutes; stage B, the bootstraps and 200 placebo seeds take minutes.

BUILD PLAN
Throwaway scripts go in the scratchpad atlas folder. Nothing in the repo changes until the entries are registered. No more than three heavy processes run at once, never alongside vitest.

0. FREEZE. Freeze k_classify.mjs, classify.mjs and blockts_step20.bin, plus a new anchors.mjs. It holds:
   - Kalshi title and ticker date rules, with no close_time fallback;
   - the Polymarket kickoff rule: end_date if its New York date equals the slug date, else end_date - 7d if that matches;
   - the question-date parser;
   - the team alias table and the kickoff lookup.
   Before hashing:
   - check 200 random anchors per category by eye against titles;
   - hand-check 100 Polymarket summary rows with a non-zero fee to confirm the fee's unit.
   Record every sha256 in the register.

1. INTEGRITY GATE (Polymarket). Use the defined version: last 10 fills, the winner at 0.90 or more in 97% of markets, the loser at 0.90 or more in 1% or fewer, per category.

2. STAGE A SNAPSHOT, no results read.
   Kalshi:
   - Build the ticker map from the markets with volume above 0. Count trades whose ticker is not mapped; the count must be 0, else rebuild the map from the tickers seen in trades.
   - Per market and horizon, keep typed-array accumulators: window sum(count x price), window contracts, distinct created_time count, last fill and its age, contracts traded before T, and taker yes/no sums in [T-24h, T).
   Polymarket:
   - Run 3 workers as worker.mjs does, adding per-horizon accumulators for 5 horizons and the distinct-transaction counts (a tx hash differs from the previous one), plus taker-buy sums per token from the summary rows in [T-24h, T).
   - Then merge.
   Write the per-market rows with no result column, the drop counts, the per-category median dates and the power table (MDE). Hash them all. About 10 to 15 minutes of wall time; about 1.2 GB for Kalshi and 3 x 0.8 GB for Polymarket.

3. ENTRY 2 DISCOVER, then hash research/archive-shortlist.json, then ENTRY 2 CONFIRM, with wild cluster bootstraps and the 200-seed dependence-aware placebo. Each takes seconds to a few minutes in memory.

4. Then ENTRY 1 stage B with its placebo, and ENTRY 3 (match.mjs, then same-question.mjs).
   They write src/lib/archive-atlas-results.ts, archive-confirm-results.ts and archive-same-question-results.ts.

5. The verify battery and live check, then the changelog, under the standing deploy rules.

SITE USE
As the design proposes, with these corrections.

PICKS BOARD:
- The atlas line ('Bets like this came true N in 100, priced P, M past bets') takes the cell for the question's exchange, category, nearest horizon and band.
- Kalshi game questions use horizon G only where a kickoff or a 00:00 anchor applies. Otherwise they use 1d.
- Polymarket questions whose own date has already passed show 'decided, awaiting settlement' instead of a record.
- Cells flagged 'seen' add '(includes bets used in an earlier test)'.
- Cells whose finding matches Becker's published long-shot result add '(repeats a published finding on the same data)'.

'Leans <side>' TAG:
- Only for TRADE-CONFIRMED cells, under both fee rules.
- Extreme bands (0 to 5, 95 to 100) never get the words 'easy' or 'safe money'. They state the payout: 'wins pay about 3 cents per dollar; one loss costs 97'.

FORECAST-ONLY CELLS: a muted note, with no arrow.

'MAY BE WRONG' LIST, adding:
- every category with more than 10% anchor drops;
- the Kalshi election window shown separately;
- 'Kalshi MLB has no game-day record unless matched to a Polymarket kickoff'.

PREDICTION BOX: always the exchange price.

IF NOTHING IS CONFIRMED, the header says: 'Searched N kinds of bet across two exchanges' full history (Kalshi 2021-2025, Polymarket 2023-2025); none was reliably mispriced on later data after costs. The price is the best forecast we have.'

ANSWER SO FAR
No new outcome has been read. Here is what the published results say.

POLYMARKET.
- Nothing has been shown to be off in a known direction.
- The safe picks are the extremes, and they pay almost nothing. At 1 day out (7,081 bets, Dec 2025 to Jun 2026), bets priced under 10 came true 1.3 times in 100 (priced 1.6). Bets priced 90 or more came true 96.5 in 100 (priced 97.1).
- Every correction tried so far has failed on later data: the fitted adjustments, pulling toward 50, cheap 'yes', and dividing by the field total.
- The only hints (politics favourites at 90+ slightly too high, sports long shots under 10 slightly too high) are within what chance gives across 60 cells.

KALSHI.
- Never audited.
- The fills test found cheap 'yes' (2 to 15 cents) overpriced before May 2025, and the lean gone after it.
- Buying 'no' at 85 to 98 as a taker earned nothing after the fee.

ONE-LINE ANSWER TODAY: very cheap bets almost never win and very expensive ones almost always do, but there is no money in that. No kind of question has yet been shown to be mispriced on fresh data.

The corrected archive tests are the first fair check on 2.5 years of Polymarket and 4.4 years of Kalshi data. My expectation is that they mostly give the site an honest 'came true N in 100' record, and at best one or two small leans on Kalshi long shots. Becker, who built the archive, has already published analysis of long shots on this data, so a confirmed lean there is a repeat of a known finding, not a new discovery.

NOTES
Checks run in this pass. Each is price and timing only; none reads a result field.

- sk_check.mjs: 26 Polymarket rows in 7 transactions.
  - Decimals, which token is the outcome, mint-match complements, and summary-row average prices are all consistent.
  - Interpolated block times equal the exact times.
- sk_kcheck.mjs: 9 Kalshi rows.
  - yes + no = 100.
  - The ticker date is the US Eastern date.
  - MLB markets open at 08:00 ET on game day.
- sk_ends.mjs:
  - NFL, NBA and MLB moneyline end_dates are kickoff plus 7 days, while spreads and totals end at kickoff. This contradicts the atlas claim that end_date is kickoff for NBA and NFL moneylines in this period.
  - EPL ends at kickoff.
  - Up/down end_date is the interval end.

Scripts are in /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/atlas/ (sk_check.mjs, sk_kcheck.mjs, sk_ends.mjs).

Nothing in the repo was edited, there was no network access, and nothing was committed.

Open item for registration: the Polymarket fee column's unit is unverified. Hand-check it before freezing, as entry 2 requires.
```

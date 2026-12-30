# kpm round 151 (rounds 151, 152 and 155 in one): where the BUYs on Kalshi and Polymarket go wrong (2026-12-30)

This round changes no BUY. It says what may be read, builds the map that will read it, counts what every BUY rests on, and
ranks what to mend.

## 1. Which outcomes may be read now (written before anything else, with no outcome read)

The rule is 2026-12-29-algo20-open-test-contracts-rule: nobody but a test's own judge reads how a contract ended while an
open forward test holds it, and where it is not clear whether one is held, it is. Counts of rows and of graded rows are not
a reading.

"Kept" is the number of rows the site has written down for that kind, on both exchanges together, from the job log of
2026-12-30 21:36 UTC and the page's stored view of 13:09 UTC.

| Kind of BUY | Where a visitor meets it | Rule (version) | Kept since | Kept | Settled | Held by | Until | Free to read now |
|---|---|---|---|---|---|---|---|---|
| Both sides for under a dollar across the two exchanges | boards, question cards | bet-verdict.ts `crossEdge` (bets5); on the page only where kpm5's rule check accepts the pair | 2026-12-14 | in the 90,646 of all three board kinds | 0 | 2026-12-14-bets5-verdict-forward | 2027-06-30 | none |
| History at this price | nowhere as a BUY since 2026-12-21: shown as NO BET; still written down | `historyEdge` (bets5), stopped on the page by bets7 | 2026-12-14 | nearly all of the 90,646 | 63,664 | the same | 2027-06-30 | none of the kept rows. Three finished studies of earlier days may be quoted (section 2) |
| Outside fair value | boards, question cards | `fairEdge` (bets5) on the references of bet-models | 2026-12-14 | in the 90,646 | 34 | the same, and 2026-12-08-bm-flags-{crypto,fed,econ,weather,sports}-forward | 2027-06-30 | none |
| Ladder: an easier question dearer than a harder one | boards, question cards | bets6.ts `ladderEdges` (bets6) | 2026-12-20 | not in the log | 32 | 2026-12-19-bets6-ladder-forward | 2027-06-30 | none |
| History, second version, and time decay | nowhere | bets8.ts | 2026-12-20 | 0 | 0 | 2026-12-20-bets8-history-v2-forward and its decay entries | 2027-06-30 | none kept. The studies behind them may be quoted |
| Our own chance: player props | Kalshi, once its test has passed. Not shown today | buys14 on bp13 | 2026-12-28 | not read | not read | 2026-12-28-bp13-props-after-fees-forward | first look 2027-02-17 | none. bp13's study of earlier days may be quoted |
| Our own chance: weather | the same | buys14 on bp13 | 2026-12-28 | not read | not read | 2026-12-28-bp13-weather-after-fees-forward | 2027-03-31 | the same |
| Best bets, lock-in | What to buy and bet on | best-bets.ts | 2026-12-13 | 182 rows, 82 bets | 0 | 2026-12-12-bestbets-lockin-forward | 2027-06-30 | none |
| Best bets, outside view | the same ("Our lean") | best-bets.ts on outside-view.ts version 1 | 2026-12-13 | 158 rows, 89 bets | 26 | 2026-12-12-bestbets-outside-forward and 2026-12-12-bet-outside-view-forward | 2027-06-30 | none |
| Best bets, model flag, price saving, news and price apart | the same | best-bets.ts | 2026-12-13 | 0 | 0 | the three other 2026-12-12-bestbets entries | 2027-06-30 | nothing exists |
| What to bet on, ranked references | the same | top-picks.ts bands A and B | 2026-12-10 | not in the stored view | not read | 2026-12-08-picks-bets-forward | 2027-06-30 | none |

**So nothing is free today, for any kind.** The three ways an outcome could be free were each looked at:

1. *Settled bets of a finished test.* The one finished forward test that bought on both exchanges is
   2026-12-01-cheap-yes-forward, read once on 2026-12-30. It is not the record of a kind of BUY above, and its contracts are
   ordinary daily-marked ones, which 2026-12-08-favourite-longshot-bands-forward also holds. Its stored result may be
   quoted; its bets may not be opened again.
2. *Bets from before any record began.* No BUY was written down before 2026-12-08, so there is no earlier BUY to read. What
   exists from before is plain price history, and the studies of it are finished.
3. *Studies already scored.* Their stored results may be quoted and never scored again. Section 2 quotes them.

The first day a judge speaks about any kind of BUY is **2027-02-17** (our own chance on player props), then 2027-03-31
(weather), then **2027-06-30** for everything a visitor sees as a BUY today.

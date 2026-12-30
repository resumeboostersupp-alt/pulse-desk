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

## 2. What finished studies already say (quoted, not scored again)

| What was tried | On | Result a share after fees |
|---|---|---|
| The history rule exactly as the boards had it, replayed | prices of 2 to 20 December 2026, 23,521 BUYs | -2.10¢, t -7.85 (research/bets9/audit.md) |
| The same with its record split by time to close: 6 to 24 hours | 5,834 BUYs | -2.72¢, t -4.74; right 37.1%, its prices said 38.9% |
| 1 to 3 days | 14,673 BUYs | -1.63¢, t -5.06 |
| 3 to 7 days | 1,402 BUYs | -2.47¢, t -2.39 |
| Cheap Yes at 2 to 20 cents, bought at the asking price | 300 settled bets on each exchange | asked 12.3¢ and 12.5¢; right 5.7% on Kalshi and 7.3% on Polymarket, before any fee |
| Our own weather chance after fees | bp13's earlier days | about -4.3¢ |
| Our own player-prop chance after fees | bp13's earlier days | about +0.2¢ |

The history study was judged "too few to tell" (9 to 12 of the 20 close days it asked for), not "failed"; no part of it passed.

## 3. The map

Registered alone before its programs (2026-12-30-kpm151-where-buys-go-wrong). Two programs, `src/lib/kpm151/map-a.ts` and
`map-b.ts`, on made-up BUYs: they agree on every count and to 1e-9 on every figure; a fault hidden in old prices is found
and ranked first; a fault that is gone in the days kept aside is not listed; at most 1 of 20 sets without a fault lists
anything. Then run once on what is free: **no row is free, so the map is empty.** It waits for the judges' days.

Settled by the programs where the entry left it open, before any real row was read: a unit closes on the last close day
among its BUYs; "units a day" is units over the kind's close days.

"Own chance" is one kind with two tests. On 2027-02-17 only player props may be read; weather is left out as still held.

## 4. What the BUYs rest on (facts, no endings)

Read from the live site at 22:00 UTC on 2026-12-30 (Best bets and What to bet on: made at 21:39), and from the kept view of 13:09 UTC.

**A visitor sees no BUY on either board.** 0 on Kalshi, 0 on Polymarket, 0 on Both, out of the 20,000 most traded
questions the boards read. At 13:08 UTC the Both board had 1. In the same half hour the recorder wrote "1539 buys on the
board". They are the first rule's BUYs, nearly all "history at this price", which the page has turned into NO BET since
21 December. So the count of 55,940 BUY rows on Kalshi games (algo27, algo28) is a count of rows a visitor was not shown as BUYs since then.

What a visitor does see as advice is Best bets ("Our lean") and What to bet on:

| | 13:09 | 21:39 |
|---|---|---|
| Rows listed in Best bets | 40 | 40 |
| of them lock-ins | 21 (kpm5 has since corrected how these are found) | 0 |
| of them outside view | 19 | 40 |
| Outside-view rows that rest on one source | 19 of 19 | 40 of 40 |
| ... on PredictIt | 15 | 33 |
| ... on the options market | 4 | 7 |
| Rows whose Kalshi price is over 45 minutes old | 4 of 5 | 14 of 15 |
| Bets that close more than a year away | 12 | 24 |
| Yes at under 2 cents | 4 | 8 |
| The same person and side listed two or three times | 2 | 7 |
| What to bet on: rows where our chance beats the price only in the middle of its range, not at its near end | 5 of 5 | 7 of 7 |
| Outside chances for the boards' BUY rule | 6 | 7 |

Faults of fact, each seen in the code and in those stored lists:

1. **The outside view reads the day's first chance.** `bet_refs` keeps the first reading of each bet and day and never a
   later one. Best bets sets it beside a price a minute old. Four coin rows had a newer chance on the same page:

   | Row | Side | Chance used | Newest chance held | Left after the fee, as listed | On the newest chance |
   |---|---|---|---|---|---|
   | Bitcoin 48,000 to 50,000, Dec 31 (13:09) | No | 51.5% | 47.1% | 2.3¢ | -2.2¢ |
   | Bitcoin above 48,000, Dec 31 (13:09) | Yes | 71.2% | 66.5% | 1.9¢ | -2.7¢ |
   | Ethereum above 1,500, Dec 31 (21:39) | No | 12.6% | 6.4% | 7.6¢ | 1.3¢ |
   | Bitcoin above 48,000, Dec 31 (21:39) | No | 28.8% | 23.8% | 6.7¢ | 1.6¢ |

   All four gaps shrank and two vanished. This is a difference between two readings, not a result.
2. **Best bets prices Kalshi from the slow list.** For 8 of its 15 Kalshi rows the site already held a price from 21:33
   when the list was made at 21:39, and used one from 19:08 or 19:38. The prices themselves had moved by 0.1¢ at most. The
   larger harm: a pair is only looked at when its two reads are under two hours apart. The Kalshi reads were 2 hours or more
   behind, which is the likely reason that the 152 matched pairs of 13:09 were 0 at 21:39.
3. **PredictIt's last trade is taken as a chance read now** (`crowd-sources.ts` takes both kinds `contractChance` gives; that
   function's own note says a last trade can be days old and must not be counted). Its fields of candidates are not made
   to add up to one either.
4. **The record does not write what the page shows.** It keeps the first rule's largest edge. A BUY shown for its outside
   chance, on a question where history has the larger edge, is written as "history"; where the two disagree, not at all.
5. **The board's BUY rule lets an outside chance be 24 hours old** beside a price that must be under 45 minutes old. Its
   limit of 180 minutes is held against the time of the step, not of the reading. The age is said in the BUY's reason when it is known.
6. Inputs: no BUY or lean today rests on a chance of our own, so line-ups, injuries, weather and score are in none of them.
   Fed, inflation, weather and sports had 0 outside chances at both times.

`/api/jobs?mode=kpm151-buys` counts all of this over every BUY and every rule BUY at once, whenever there are some.

## 5. Mended now

- Both tabs: "How good are these BUYs so far", a line a kind, in place of the one long sentence that stood there.
- Best bets: a row says when its outside figure is an hour or more older than its price, and, where the site already held
  a newer price or chance, what is left of the gap on those. The rows, their order and their record are untouched
  (2026-12-12-bestbets-outside-forward keeps its rule).

Left alone on purpose: which reading the outside view uses, the pair's two-hour rule, last trades, what the record writes.
Each would change what an open test collects, so each needs its own entry (the two briefs).

## 6. The ranked list

"Touches" is rows a visitor saw at 21:39. "Costs" is what is known without an ending. No row here says that a mend will make BUYs right more often; its measure will.

| # | Fault | Touches | Likely cost | Mend | Needs | Round | It worked if |
|---|---|---|---|---|---|---|---|
| 1 | Outside view on the day's first chance | 7 of 40; 4 could be checked | 4 to 6 points of chance on each of the 4; 2 gaps gone | Newest chance and newest price at the same moment | New entry and version 2 beside version 1 | 156 (brief written) | Age between chance and price under 60 minutes on 95 in 100 rows; then its own forward test against version 1 on the same questions |
| 2 | PredictIt alone, last trades counted, fields not adding to one | 33 of 40 | Not known; long shots look dear there and so cheap here | Quotes only, field scaled to one, a source alone said as such | Same entry as 1 | 156 | No last trade in any row; then the same test |
| 3 | The record is not of what is shown | every BUY shown beside a history edge | The judge would read other BUYs than the visitor's | A second record of BUYs exactly as shown | New entry; nothing asked of an exchange | 157, moved up from 228 (brief written) | "Shown, not written down" is 0 in the count route |
| 4 | Nothing to call: 6 or 7 outside chances for 20,000 questions, none of our own | all of both boards | No BUY, so nothing to be right about | Coins first (settle daily, option prices already read), then weather | Entry per model; days to fill | 158-160 coins (from 182-184), 161-163 weather (from 176-178) | Questions with a chance under an hour old: from 7 to 200; then calibration in tenths on 300 settled |
| 5 | Kalshi prices hours old | 14 of 15 Kalshi rows; all pairs | 0.1¢ on the 8 checked; pairs lost outright | Best bets reads the newest price held; reading plan on | Entry for the pair rule; the owner's switch for the plan | 164 (from 208) | Kalshi rows over 45 minutes old: from 14 of 15 to under 3 of 15 |
| 6 | One bet listed two or three times | 7 names in 40 rows | Counts one opinion as several | One row with both prices | Entry (it changes the top 20) | 165 (from 200) | No name and side twice where the two rules are one bet |
| 7 | Chance beats the price only in its middle | 7 of 7 | Negative at the near end by 1.4¢ to 3.0¢ | Say "good up to N cents", N from the near end | Words only; the rule stays | 218 | Every row carries its limit |
| 8 | Outside chance up to 24 hours old in the BUY rule | 0 today | Not known | Age limit by family | Entry; it would make fewer BUYs, so the owner decides | after 157 | No chance older than its limit |
| 9 | History takes the cheap end of each price group | 0 shown | Part of the 2.1¢ | None: do not bring this kind back without a pass | - | drop | - |

**Planned rounds.** Done here: 151, 152, 155. Cannot be done before the judges: 153 (BUYs we never gave), 207 (monthly
recalibration) and 246-249: move behind 2027-02-17. 154 (price one could get) needs no ending: join it to 218. Move up: 228
(record), 182-184 (coins), 176-178 (weather), 208 (price age). Later: 156-175 (games) after algo29, because no BUY on a
game is shown today and past game states were not kept. Drop unless a permitted source turns up: 174 and 175 (tennis, fights, e-sports).

For algo29: its ground, the 55,940 rows, is the recorder's. Knowing the score changes no BUY a visitor sees today.

## 7. What was seen that should not have been (rule 9 of the algo20 entry)

While reading code, the builder met two running figures of open tests: a comment at the top of src/lib/bets7.ts (first graded
BUYs of 2026-12-14-bets5-verdict-forward) and a note inside entry 2026-12-30-kpm5-cheap-yes-below (2026-12-12-bestbets-outside-forward).
Neither is repeated here, neither set a number, and no frozen part was changed. The registered bars are the same round figures for every kind.
src/lib/bp13/map.ts holds two more such sentences ("on the rows graded so far"), which its own round wrote.

## Changelog lines

- feature: Kalshi and Polymarket tabs: a short table, "How good are these BUYs so far", says for each kind of BUY how many are on the board, written down and settled, and on which day we will know whether they were right. Until then it says "too early to say".
- fix: Best bets: when an outside chance is an hour or more older than the price beside it, the row now says so. Where we already held a newer price or chance, it says how much of the gap is left. On December 30 we checked four Bitcoin and Ethereum rows this way: all four gaps shrank and two were gone.
- data: We wrote down, before any result, how we will look for the places where our Kalshi and Polymarket BUYs are wrong too often. Every settled BUY still belongs to a running test, so nothing is read yet; the first answer comes on February 17, 2027.

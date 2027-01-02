# What happened to our picks, round 1: the map, the marks, the keeper and the sums (2027-01-01)

**Short answer.** Nothing here says how any pick did. No price after a pick and no result of one was looked at. This round found every
list on which the site names a stock, fixed what "exploded" means before looking, built a keeper so that no more lists are lost, and
proved the sums on made-up prices with two programs.

**The one thing that cannot wait:** what visitors saw as stock BUY since 28 December is held for four sessions only and then written
over. The keeper should be on before the answer for the session of 4 January is stored (the night to 5 January, UTC).

Entry: `2027-01-01-proof1-what-happened-to-our-picks`, alone in its commit, before the code. Exact sums: `research/proof/rules.md`.

## 1. Every place that names a stock

"Record" means one row a session, written once. "Since" is the first day a record can exist by its code; the first day it does exist comes
from the counts (section 3).

### Shown to visitors

| List | Words | Since | Where it is kept | Price kept? | Lost for good |
|---|---|---|---|---|---|
| Stock BUY, older rule, $1 billion and more | BUY, STRONG BUY | 15 Dec, shown to the session of 24 Dec | record `signals1-day` | close | which were STRONG; reasons |
| Stock BUY, older rule, other listings | BUY, STRONG BUY | 21 Dec, shown to 24 Dec | record `screener2-wide-day` | close | reasons |
| **Stock BUY, stricter rule** | BUY, Leans up | shown from 28 Dec | **one stored value, last four sessions, written over** | close | every session that has rolled out; that of 24 Dec is gone already |
| Best buys, first ten | Best buys | 22 Dec (older rule); stricter since 28 Dec | older: record `screener4-best-day`; stricter: **nowhere**, worked out when the page opens | older: close | the order shown since 28 Dec |
| Opportunities | two or more readings agree | 21 Dec; stricter since 28 Dec | older: record `screener3-opps-day`; stricter: **nowhere** | older: close | the list shown since 28 Dec |
| Undervalued | passes the value check | 14 Dec | table `value_rows`, **written over each build**; the month's list stays in `value1-month` | month: close | every daily list but the newest |
| Explosive board, all three parts | fuel, spark and confirmation | 9 Dec | record `explosive-board-day` | price and band | which parts; the first version's one session (7 Dec) is another rule |
| Explosive, Today's 10 | most likely to move big, **either way** | 14 Dec as its own record, 10 Dec as Picks rows | record `explosive-top-day` | **no** | the price shown and the reasons |
| Swing, top 20 | strongest of the combined ranking | 9 Dec | record `swing2-top20-day` | close | reasons |
| Swing setups | a setup | 9 Dec | record `swing-setups-day` | close | nothing |
| Under $10, Today's 10 | strongest runs of the cheap group | early Dec | one row a stock, `cheap-b` | close | nothing |
| Under $10, setup's top fifth | most parts of the setup for it | 14 Dec | record `under10-setup-day` | close | nothing |
| Model rating | Leans up | mid Dec | record `learn1-wl-day` | close | nothing |
| The formula's ten | the formula's top ten | late Dec | record `learn5-formula-day` | close | nothing |
| Buying windows | a window opened | 7 Dec | one row a window, `buying-window` | anchor price | nothing |
| Monthly Picks | the month's picks | Dec | one row a stock, `picks-buy` | close | nothing |
| Top-ranked stocks, monthly | the month's strongest tenth | Dec | record `model-portfolio` | no | the price shown |

The times: every record has the time it was written. None says when a visitor first saw it; the time of writing is used, and where it was
written again the later one. That can only make the start later, never earlier.

### Kept for a test, shown nowhere

The stricter BUY's own record (begins with the first session of January), the older rule's lists after 24 December, the steadier list, the
ten fastest growers, and the other scores behind Today's 10. They are told apart everywhere and are never called something we suggested.

### Not counted as a suggestion

Lists of stocks to avoid; notes and alerts that describe a day (short squeeze watch, news spikes, several readings at once, unusual trades,
Congress trades); weekly lists that only feed a study of big moves. Coins, futures and currencies come in a later round. Kalshi and
Polymarket are no part of this.

## 2. What "exploded" means, in plain words

From the first price a person could have got after the list was up (the next session's open; its close where we hold no checked open):

| Within | Exploded up | Exploded down |
|---|---|---|
| 1 session | +15% | -13.0% |
| 5 sessions | +25% | -20.0% |
| 21 sessions (a month) | +40% | -28.6% |
| 63 sessions (three months) | +75% | -42.9% |

The falls are the same size as the rises: a stock that falls 28.6% needs +40% to come back. The count with the same percent both ways
stands beside it. Up 40% and back again still counts as up, and is also named as given back. A stock that stops trading stays in the
count. One stock on one list is one pick until it has been off that list for five sessions.

## 3. How many picks

Read from the live site in its allowed minutes on 1 January, names only:

| List | Session | Names |
|---|---|---|
| Stock BUY as shown | 28 Dec | 47 |
| Stock BUY as shown | 29, 30 and 31 Dec | 0 each. On 31 Dec the reason given is SPY under its 200-day average; that day's rule lets no stock through |
| Older rule, background | 31 Dec | 555, of them 199 of $1 billion or more and 247 that trade $1 million a day or more |
| Best buys, Opportunities as shown | 31 Dec | 0 and 0 (older rule, background: 10 and 37) |
| Undervalued, passes the value check | 31 Dec | 400, none of them a BUY |
| Swing setups | 31 Dec | 184 |
| Under $10, the setup's top fifth | 31 Dec | 219 |
| Monthly Picks | December | 20 |

**Counted on 2 January** with `mode=pick-counts` (counts only; no price after a pick was read). In all 2,668 different stocks were on some list, 2,400 of them on a list visitors could see. 5 have left the exchanges since. Buying windows: 383 openings of 281 names, 4 to 31 December.

| List | Seen | First and newest | Lists | Picks | Stocks | With a price | Left the exchanges |
|---|---|---|---|---|---|---|---|
| Stock BUY | shown | 2026-12-28 to 2026-12-31 | 4 | 47 | 47 | 47 | 0 |
| Stock BUY by the older rule, companies of $1 billion or more | shown to 2026-12-24, background since | 2026-12-15 to 2026-12-31 | 12 | 438 | 436 | 438 | 0 |
| Stock BUY by the older rule, every other listing | shown to 2026-12-24, background since | 2026-12-21 to 2026-12-31 | 8 | 407 | 407 | 407 | 0 |
| The stricter BUY's own record | background | none | 0 | 0 | 0 | 0 | 0 |
| Best buys, first ten | shown | 2026-12-31 to 2026-12-31 | 1 | 0 | 0 | 0 | 0 |
| Best buys by the older rule, first ten | shown to 2026-12-24, background since | 2026-12-22 to 2026-12-31 | 7 | 31 | 31 | 31 | 0 |
| Opportunities, two or more readings agree | shown | 2026-12-31 to 2026-12-31 | 1 | 0 | 0 | 0 | 0 |
| Opportunities by the older rule | shown to 2026-12-24, background since | 2026-12-21 to 2026-12-31 | 8 | 107 | 107 | 107 | 0 |
| Undervalued, passes the value check | shown | 2026-12-31 to 2026-12-31 | 1 | 400 | 400 | 400 | 0 |
| Undervalued, the month's record (top fifth) | shown | 2026-12 to 2026-12 | 1 | 470 | 470 | 470 | 0 |
| Model rating, leans up | shown | 2026-12-18 to 2026-12-31 | 9 | 0 | 0 | 0 | 0 |
| Best buys, the formula's ten | shown | none | 0 | 0 | 0 | 0 | 0 |
| Explosive board, all three parts lined up | shown | 2026-12-07 to 2026-12-31 | 17 | 432 | 391 | 432 | 0 |
| Explosive, Today's 10 | shown | 2026-12-14 to 2026-12-31 | 13 | 84 | 81 | 0 | 0 |
| The other scored names of the same model | background | 2026-12-09 to 2026-12-31 | 16 | 887 | 762 | 0 | 0 |
| Swing, the top 20 | shown | 2026-12-09 to 2026-12-31 | 13 | 73 | 70 | 73 | 1 |
| Swing setups, five families | shown | 2026-12-09 to 2026-12-31 | 16 | 1598 | 979 | 1598 | 3 |
| Under $10, Today's 10 | shown | 2026-12-02 to 2026-12-31 | 21 | 187 | 187 | 187 | 1 |
| Under $10, the setup's top fifth | shown | 2026-12-14 to 2026-12-31 | 13 | 500 | 441 | 500 | 1 |
| Model picks score, the month's BUY list | shown | 2026-12 to 2026-12 | 1 | 20 | 20 | 20 | 0 |
| Top-ranked stocks, monthly | shown | 2026-11 to 2026-12 | 2 | 21 | 21 | 0 | 1 |
| The ten fastest growers | background | 2026-12-28 to 2026-12-28 | 1 | 10 | 10 | 10 | 0 |
| The steadier list | background | none | 0 | 0 | 0 | 0 | 0 |

Most picks will be too early to judge: the oldest record is from early December, so no list has 21 sessions behind it for more than its
first days, and none has 63.

## 4. What is built

- **The keeper** (`src/lib/proof1/keep.server.ts`, table `pick_days`, migration `0424_pick_days.sql`), off. It runs at the end of the
  Screener's own lap. Once a session it copies seven lists as they stand on the page: stock BUY, Best buys, Opportunities, Undervalued,
  Today's 10, the Explosive board and the Swing top 20, each name with its price and the reasons the page gave. A list once kept is never
  changed. No host is asked. On its first run it also saves every BUY session still in the store, marked as copied late.
- **Size:** about 33 KB a session, 0.7 MB a month before the database packs it. Worked out from the lengths of names and reasons, most of
  it Undervalued's 400 names; not measured on the live table.
- **The counts route**, above. Its statements take no result and no later price; a test turns every stored result round and the counts
  stay the same.
- **The sums**, twice: `src/lib/proof1/after.ts` and `research/proof/second/after.py`.

Best buys' order is worked out from the rules that have passed, which asks whether the rating rule has been judged. The page always did
that. The keeper calls the same ranking, and keeps and returns nothing of it. Two page functions were split in two for this (the ranking
apart from the report card), so that the keeper never reads a report card; the pages do the same as before.

## 5. The proof on made-up prices

Cases with answers worked out by hand: a split; the same step with no split stored ("in doubt", own line); a real doubling settled by
hand; a stock that stops trading, nobody knows why; one bought for cash; one that goes silent; up 40% and back; a fall past the fair line
and not the same-percent one; down first, then up; missing days at the start and at the end of a window; no trade at all; a payout; a
changed ticker; a ticker another company took over; one stock on two lists; too early; bought at the close.

The second program was written from the rules page alone by a separate writer who did not see the first. On 169 stored picks and 8,942
more made up by chance, **no difference**. The page was then made clearer in four places that writer had named; neither program was changed. What
both programs cannot show: that the rules page itself is right, and that real prices have no trouble nobody thought of.

## 6. Open tests

27 open tests hold these lists; the entry names each. Nothing of theirs changes: no rule, day, list, row, grader or judge. Telling what
single picks did is an early look at part of their answers, closest for the Explosive board, Today's 10 and its chances, which ask how
often big moves come. So: no pass or fail word, and no average, until each has been judged on its own day.

## 7. Not verified

- The keeper and the route have run on made-up rows only. The first live run shows whether every reader works.
- The size a month is worked out, not measured.
- First days in the map are from the code, not from the stored rows.
- Whether the opening prices pass the site's own check. Until they do, round 2 starts at the close.
- What was on the page before a list was first recorded cannot be known.

Skipped as of low value: keeping the lists that already stand in full in a record; keeping a page at every refresh instead of once a session.

## 8. Steps for the integrator

1. Apply migration 0424 with the release. Without it the switch does not go on, and nothing else is touched.
2. In minutes :00 to :09 or :30 to :39: `pick-keep-make&dry=1` (writes nothing). Look at `failed`: it should be empty.
3. `pick-keep-on`, then `pick-keep-make`. `kept` should name the BUY sessions of 28 to 31 December. Do this before the night to 5 January (UTC).
4. `pick-counts`. Put its figures in section 3. It holds no result.
5. Two sessions later, `pick-counts` again: each copied list should have one row a session.

## Changelog lines

- data: (true only when the keeper is on) Each list of stocks is now kept as it was shown, once a day, with the price and the reasons, so that we can later say what happened to every one.
- data: We found that the daily Undervalued lists and the order of Best buys since 28 December were not being kept. Those days cannot be brought back.
- model: Before looking at any price we fixed what counts as a stock that exploded: up 40% within a month, for one, and a fall of the same size counted beside it. Stocks that fell, stopped trading or were taken off a list all count.

## For the owner

You asked whether the stocks we suggest have exploded. We do not know yet, and this round did not look. It set the rules first, so that the
answer cannot be bent afterwards: what a pick is, from which price, how big a move counts, and that falls are counted as strictly as rises.
It also found that some lists were being written over, among them the stock BUYs people see now. A small store that keeps them is ready and
waits to be switched on. The next round reads the prices. Expect a modest answer: the lists are a few weeks old, so most picks are too
young to judge, and stocks that were not on our lists have to be counted beside them before a big riser means anything.

What you can now do: nothing new on the site yet. When the keeper is on, no pick can quietly disappear.

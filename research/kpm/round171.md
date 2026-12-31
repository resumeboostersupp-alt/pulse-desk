# kpm171: prices that go missing: why a bet leaves our price list (31 December 2026)

Register: `2026-12-31-kpm171-listings-that-leave`, entered alone, before the code and before any live count of its own. A count and
one alarm limit, not a test. No result and no later price of ours was read. The live site was not opened: what is said below comes from the code,
from one stored answer (07:00 UTC) and from the times the exchanges settle.

## In short

| Question | Cause | How sure | Mend |
|---|---|---|---|
| 338 listings "gone" after an hour | No fault found in the list. It holds open bets only, and the count was read wrongly: gone by the time of the call, 1.5 hours or more after the showing, out of thousands | The rule of the list: certain, from the code. That most of the 338 were over: likely (about 85%), not measured | The count now says out of how many. A log says why each one left. Both parts of the log are off |
| No Kalshi coin in the first run | The rule itself. At 04:31 UTC Kalshi's 5 p.m. questions had 17.5 hours left; a row needs 12 to 15 | Certain for that run | None needed. A second cause may cost Kalshi rows every day; it is now counted |
| The older outside pass pays for lists of games that are over | Its order: never asked first, then the soonest to close, and Kalshi closes a game 48 hours after its start | The order: certain. How many of the 9 a day: not measured | Left as it is. The gain is not clear |

## (a) Listings that are gone

**What is asked.** `price-after-buy-counts` takes every price stored around a showing (`bet_snaps`, kept 30 hours, up to about 1,700 bets an
exchange) and looks each bet up in the list of open bets (`bets`). No row there: "gone".

**When a bet leaves that list.** Four doors, all in the half-hourly refresh:

| Door | When | Can it act within an hour of a price? |
|---|---|---|
| Event read again | The event is in the exchange's answer and this bet is not among the open ones | Yes |
| End of a pass | Kalshi's list was walked to its end without it | Hardly: a pass takes hours |
| Exchange says closed | Polymarket asked by name, over a day past the closing time | Rarely |
| Two days unread | Not read for two days | No |

So nearly all that go within hours go because the exchange no longer lists them as open. The list is not rebuilt, and a missing price is
no reason to go: a bet that has ever traded stays without a quote. The join is by exchange and id, the same id on both sides, so no
wrong join of names was found.

**What was wrong is the reading of the number.**
- 338 is counted hours later, not after one hour: "gone" means not listed when the route was called.
- It counts one bet once for each showing (four here), sports bets and all, whether or not it could ever have been compared.
- 17 "kept controls" do not stand in the stored answer. It holds 8 controls in three groups. 13 more had no later price.
- With full lists the four showings hold about 6,800 prices for one exchange and 13,600 for both. 338 is then 2 to 5 in 100. The true base was not stored; now it is.

**One real weakness of the count.** Its entry says that a bet to compare with is picked by what was known at the showing. The code
also wanted it to be still listed when the count runs. Bets that ended in between were left out. A second switch lets the count take
their question and closing time from the log. The cut before an event's end stays.

**Who else reads the list and could lose the same rows.**

| Reader | Loses rows? |
|---|---|
| `2026-12-13-m5-btc15-vs-exchange-forward` | Yes, all. It wants a finished 15-minute question to be still listed. Known since 26 December; `2026-12-26-bp4-btc15-exchange-quote-forward` replaced it. Not touched |
| `price-after-buy-counts` | Yes, bets to compare with (above) |
| Late-favourite record (`bet_late`) | A bet that ends early has no exit price, and is counted as such |
| Records of BUYs, cards, coins, lines; their judges | No. Each keeps its own row and is graded by id |
| Records that read the list beside their own marks (bets7, bets8, value record, stances) | The mark stays. A fee, category or group can be missing if it was not kept with the mark. Most have a fallback; how often it is used was not counted |
| Boards, Best bets, cards on the page | The bet goes. That is right: it is no longer open |

**A pause.** A bet its exchange pauses also leaves and comes back only when its event is read again, hours later on Kalshi. It cannot be
bought meanwhile. The log counts those that come back.

## (b) Coins

- The record writes a question once, with 12 to 15 hours left and a price at most 30 minutes old.
- In winter Polymarket's daily questions (noon in New York) are written from 02:00 to 05:00 UTC, Kalshi's (5 p.m.) from 07:00 to 10:00.
  The first run was at 04:31. None for Kalshi was right. Room was not the reason: 36 rows of 400.
- **The second cause, not measured.** The record sees the list, the re-read of the most traded and the matched questions. It does not see the
  prices of the reading plan or of the coin places, which ask for Kalshi coins on purpose. Kalshi's list takes hours to walk, so many of
  its coin questions may pass their three hours without a price young enough. The route counts them as `onlyAnotherStoreHasOne`.
- Letting the record see those prices would add rows to a running record. Its entry speaks only of a price "read at most 30 minutes
  before" and names no store, but the rows would change, so it is **left out and named**. No row before 8 January counts, so a new version entered before then
  would cost nothing.

## (c) The older outside pass and The Odds API

- One list costs one credit and is paid for before the reader sees that the game is over.
- **What a better order would save:** at most about 9 requests a day, 270 a month. That is the whole use, page views and the connection check among it (on 30 December 6 of 12
  were this pass).
- **What it would cost the record:** other questions, so other rows. The entry fixes "most traded first"; the present order came
  later. It would need a new entry that closes part of the old one.
- **New since 04:00 UTC today:** kpm166's record keeps every other game on each of those lists. It takes nothing from card2's reads on time. If
  these requests end, that record loses most of its lines.
- The three leagues that matter are read on time by card2 already (3 a day).
- **So no entry was written.** The room gets tight, though: 279 in 30 days, 93 for card2 and 32 for the NBA make 404, and card2 stops at
  390. In a full month its last days may go without. The route now says how many games were over when asked.

## The guard

One row on the health page while the log is on. Amber when, for an exchange, more than 5 in 100 of the bets that are not sports and not past their
close have left within 60 to 100 minutes of a price (200 bets at least); when more than 5 in 100 of those that left in a day are back
(100 at least); or when the count is over three hours old. A bet that is gone and not in the log counts against us. Sports are left out because
whole evenings of games end at once. The limits were fixed before the first live count.

## Tests

- The refresh runs against a made-up exchange with the log off and on: the same list, the same requests, the same number taken off. Each door is
  written down once.
- The compared bet that left: with the switch on, the group is the same as if it had stayed. A bet on our own question is still never taken.
- All touched tests pass today and with the clock 120 days ahead.

## Routes, in order, after the release (migration 0412; first ten minutes of a half hour)

1. `/api/jobs?mode=prices-missing`: works with everything off.
   - `listings.goneAfter`: expected after 1 hour 1 to 8 in 100 on Polymarket and under 2 on Kalshi; more after 3 hours and most after 24.
   - `coins.kalshi.settling`: the hours each question can be written. Call it once **between 07:00 and 10:00 UTC**: `now.onlyAnotherStoreHasOne` and
     `now.tooOldEverywhere` say what the second cause costs. Expected: more than half of Kalshi's not yet written fall in these two.
   - `games.byDay`: `over` of `games`. Expected: most.
2. `/api/jobs?mode=prices-missing-on&what=log`, one refresh later again `prices-missing`: `byDoor` (expected: over 90 in 100 "event read again" among
   those within an hour), `back` (under 1 in 100).
3. `/api/jobs?mode=price-after-buy-counts`: `listingsRead` beside `listingGone`.
4. When the log has run a day, and before 14 January: `/api/jobs?mode=prices-missing-on&what=controls`. Write the day here.

Off again: `prices-missing-off` with the same `what`.

## Not verified

- Nothing ran on the live site. What the 338 were is a conclusion, not a count, and cannot be counted now: their facts are gone.
- Size of the log: 5,000 to 20,000 rows is a guess. Rows go after three days.
- That a pause is rare. Whether Kalshi's answer ever leaves out an open bet of an event it lists: `back` would show it.
- "About 9 a day" and "20 of 20 games" are card2's figures, taken as they are.

## Changelog lines

- data: Our price list holds open bets only. A bet leaves it when its exchange no longer lists it as open, most often because the game or question is over. We can now count which bets leave, how soon and why. The count is off until we switch it on.
- fix: One of our own counts made it look as if most bets were lost from our price list within an hour. They had left it some hours later, and the count did not say out of how many. Now it does.
- data: A new check on our health page warns us if many bets leave the list long before they close, or leave and come back.

# kpm2-hot1: a set shown as a lock-in that was not one (2026-12-30)

Shown at 07:02 UTC on Kalshi's money lists: "#1 Netflix movie in Mexico, Dec 21 to 27: locks in $54.36 on $16.64 after fees, 327%", checked at 05:09.

| Outcome | Ask | Bid |
|---|---|---|
| Dr. Seuss' The Grinch | 13¢ | none |
| Bad Day; Daddy's Home 2; Ever After; Krampus; Nobody; Real Steel; Rio; Rio 2; Steps | 1¢ each | none |

Why: the check needs an outcome that covers everyone not named, and it took the film "Nobody" for one. Nothing on the list pays if another film is first. A second fault would let the same happen elsewhere: a Kalshi outcome closed and waiting for its result was taken as one that cannot win.

The rule now: only a stored final No means an outcome cannot win; one that has won ends the set; everything else that could win must be in the set and trading, with an ask and a size; the list must hold "Other" or its like. Neither exchange states that one of the listed outcomes must win (Kalshi's flag says at most one does), so a list without such an outcome is never a lock-in.

Kept copies, so that none is served after the deploy:
- `related-gaps:all`, `related-gaps:kalshi`, `related-gaps:polymarket`: a set of this kind without the new rule's number is dropped when read.
- `value-board:<exchange>` is not read any more; the page keeps its copy under `value-board-2:<exchange>`.
- `top-picks-view` (Best bets): sets are judged again when it is served.
- `bet-gaps-last`: holds no set of this kind.
- Any kept set last checked more than 45 minutes ago is not shown.

Not changed: bets against every outcome of a field ("Bids over $1") need only that at most one wins. On Polymarket that check has no size to read; it still lists such a field. Left as it is, and named here.

Records: see register 2026-12-30-kpm2-lockin-set-rule.

## Changelog lines
- fix: Kalshi and Polymarket: a set of bets is called a lock-in only when one of its outcomes must win and every one can be bought now. A film chart was wrongly shown as locking in $54.36 on $16.64; it did not have to pay.
- fix: Lock-in sets last checked more than 45 minutes ago are no longer shown as money you can take.

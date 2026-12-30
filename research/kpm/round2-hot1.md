# kpm2-hot1: a set shown as a lock-in that was not one (2026-12-30)

Shown at 07:02 UTC on Kalshi's money lists: "#1 Netflix movie in Mexico, Dec 21 to 27: locks in $54.36 on $16.64 after fees, 327%", checked at 05:09.

| Outcome | Ask | Bid |
|---|---|---|
| Dr. Seuss' The Grinch | 13¢ | none |
| Bad Day; Daddy's Home 2; Ever After; Krampus; Nobody; Real Steel; Rio; Rio 2; Steps | 1¢ each | none |

Why: the check needs an outcome that covers everyone not named, and it took the film "Nobody" for one. Nothing on the list pays if another film is first. A second fault would let the same happen elsewhere: a Kalshi outcome closed and waiting for its result was taken as one that cannot win.

The rule now: only a stored final No means an outcome cannot win; one that has won ends the set; everything else that could win must be in the set and trading, with an ask and a size; and the exchange itself must say that one of the listed outcomes wins when no named one does. A label is never enough: "Nobody", "Other", "None", "Field", "Draw" and "Tie" can all be names. Polymarket flags such an outcome (`negRiskOther`); on Kalshi a sentence of that outcome's own rules has to say it and resolve to Yes. Sets worded another way are lost on purpose.

Live at 07:30 UTC, all exchanges: 399 one-winner lists looked at, 271 of them under $1 with no catch-all label and already set aside. Sets of this kind shown before: 1, the film chart. After: 0. Pairs across the two exchanges: 21 before and 21 after; each names the same person on both. None of the 57 matched questions is matched on a word such as "Other".

The same claim elsewhere: the sum check on an opened event said "one of these must win, so one Yes of each pays exactly $1" and turned green under $1. It now says at most one wins, and has no green. Bets against every outcome do not use the word list. The base-rate line "one of n listed outcomes must win" does not read it either; it belongs to a registered record and is left as it is.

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

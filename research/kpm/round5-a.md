# kpm round 5, part A: pairs called lock-ins that nobody had checked (2026-12-30)

What a visitor can now trust: "lock-in" is said of a pair across Kalshi and Polymarket only when the page's own rule check
accepts the two listings as the same bet.

## What was wrong

Best bets sets a matched pair aside when the stored rules do not show one bet (no source stored for a listing, different
sources, closes over a day apart, a dead or idle book). Pairs the regular gap check had kept at live prices came into the
same list by another way and were never put to that check.

Read from the live site on 2026-12-30, stored list of about 13:35 UTC:

| Place | Shown as locking in money | Accepted by the rule check |
|---|---|---|
| Best bets | 21 of 21 "true lock-ins" (rows 1 to 21) | 0 |
| Today's opportunities, both exchanges | 5 cross-exchange sets | 0 |
| Event cards | 1 (the French presidential election) | 0 |
| Board calls | 2 BUYs on a "locked gap" among the 60 matched rows read (Democratic nominee: Slotkin, Emanuel) | 0 |

Why the 21 were set aside: 16 because no source is stored for one listing, 4 for a dead or idle book, 1 because the sources
and closing dates differ. Not accepted does not mean the two pay on different things. For most, the site only lacks a source.

## What changed

- One check for every place: `src/lib/pair-check.ts` (the rule) and `pair-check.server.ts` (the stored facts). A pair nobody
  checked is not accepted.
- Best bets: such pairs leave the ranked list and its count. They are named in one line under the header, each with its reason.
  A list stored before the deploy is corrected when it is read.
- Today's opportunities and event cards: only accepted pairs are lock-in sets. A gap between the stored prices is still shown,
  not in green, and says "Not a lock-in" with the reason. It no longer lifts its event up the list.
- "Provably wrong right now" and the gaps list: not counted, listed apart, with the reason.
- Market boards and event cards: no BUY rests on such a pair. The market is judged without its other exchange and the
  reason is said. The forward records keep the rule they registered.

## Sets on one exchange

- **Two questions that differ only in a deadline** were matched on their words and their rules never compared. They could
  reach every list above as lock-ins. The same rule now applies: shown apart, not called a lock-in. None was on the Best bets
  list when it was read.
- "One Yes of every outcome" has had its own rule check since round 2. Ladder rungs, thresholds and "bids over $1" rest on one
  question's own outcomes, so no second rule has to agree. They are unchanged.

## The records

- Entry `2026-12-30-kpm5-lockin-pairs-unchecked` in `research/register.json`, committed before the code, amends
  `2026-12-12-bestbets-lockin-forward`. No row changed. No outcome was used.
- Kept pairs are written without listing ids, so they could never be graded: the verdict never held one. The count of rows
  written does.
- The record takes the top 20 rows. While 21 unchecked pairs stood first, no row for any other reason could be written. More
  outside-view rows a day are to be expected from the deploy on. Time tells the two parts apart.

## Not verified

- The page itself in a browser: the bet tabs ask the exchanges from the machine that opens them, so only rendered parts were
  tested. To be looked at on the live site after the deploy.
- Page speed on the live site. Added per value board read: one stored value, and when pairs are kept, one read of their
  listings by id.

## Changelog lines

- fix: Best bets was wrong to list pairs across Kalshi and Polymarket as "true lock-ins". On 30 December all 21 were pairs our own rule check had not accepted as the same bet, so both sides could have lost. They are off the ranked list and named apart, each with its reason.
- fix: Today's opportunities, the event cards, the market boards and the list of provably wrong prices now follow the same rule. A gap between two listings we cannot confirm as one bet is never called a lock-in or a BUY, and the reason stands beside it.

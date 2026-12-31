# Round kpm173: old Kalshi prices on Best bets, and its rows without a most to pay

Register: 2026-12-31-kpm173-old-prices-and-unused-chances (committed alone, before the code). Two switches, both OFF.

**What it gives the owner once it is on:** more of the Kalshi prices on Best bets are minutes old in place of an hour or more, with not one request more to Kalshi; and a row about news and price says what we know about its chance, where we know anything.

## A. Why the prices are old

Stored counts of 31 December, 10:08 UTC: 40 rows, 31 Kalshi prices, 19 of them over 45 minutes old, median 82 minutes, 5 of them among the first 15 rows.

| possible cause | found |
|---|---|
| Not in a list that is asked by name | **Yes, the main cause, by the code.** The half-hourly requests by name take the 150 most traded, 50 that close within a day, matched pairs, and listings with a chance. A row "news and price apart" need be none of these. |
| Cut off by a cap | **Yes, the reason it stays so.** At 09:03, 09:33, 10:03 and 10:33 UTC both requests were full: 200 of 200 and 200 of 200 names. The reading plan had 10 to 24 places for everybody else. |
| So the price comes from | the walk through Kalshi's whole list, which takes more than one run. Best bets takes such rows up to two hours old. |
| A refusal | No, not in the 10:03 run read. |
| An old store winning over a newer one | None found: the later time wins in every merge. The counts route checks it on the site. |
| A price that did not change | Not a cause: the age is the time of the reading, not of the last change. |

These causes are read from the code and from counts. The 19 rows are not known by name; how they divide is what the counts route says.

**The mend.** Two sources that are already paid for:
1. The regular gap check of the two exchanges sends requests by name with places left (typical: 35 to 41 names in one, up to 60 in another, of 100). Old names of the page's list go in after the check's own names and after the coin names of card3.
2. The Politics board reads six pages of Kalshi's event list in the half-hourly run and used only three subjects. Those same pages are now listened to for the names on the list.

The prices are kept in values of their own and read by the page's Best bets list alone. The reading plan was not used, because its prices go into running records.

**Proof that nothing more is asked:** `src/lib/kpm173/places.server.test.ts` runs the real gap check against made-up exchanges with the switch on and off, with 40 and with 190 coin names, and with a refusal: the same requests in the same order, every old name in its old place, never over 100, and every table the same. For the Politics pages the proof is by reading the code (one asking line, as before), not by counting.

**What it cannot do.** When coin names fill the places (likely about 5 to 14 UTC) and a listing is not in the six pages, its price cannot be fresher without asking more. The row then says so, as it already did: "read 82 minutes ago" and "Old price: look on Kalshi first." No price's time is ever changed.

## B. The rows without a chance

All rows with "no chance of ours" are of one kind, "news and price apart": the code gave that answer for the whole kind and never looked. (25 in the stored count.)

| the site holds | done |
|---|---|
| A fresh outside view worked out in the same run | used, first |
| Our own coin chance | used, second |
| An old outside view | not used, counted |
| A bookmakers' line, or a chance of ours written down earlier | not used, counted |
| Nothing | the row goes on saying "We cannot say what to pay: we have no number for this." |

A chance is used only within 60 minutes of the price, under 60 minutes old, and while the question runs. No new chance is worked out. How many of the 25 have one is NOT known: expected 0 to 8, most of them "costs too much".

## Two readers

Two fresh readers, one after the other, given made-up rows in the page's own words. Both read right: do not pay today's price, whose number it is, not proven, old is old, no promise. After the first, "They can be wrong too." was added behind the other sources' number; the first had not been shown the "Pay at most" line, the second had.

Both found the heading "Best bets right now" misleading above rows that say leave them (an owner's question already). Also said, not mended here: "Good up to 27¢" stands before "too much"; "our doubt is bigger than the gap" is hard; which way the price or the news moved is not said; a share paying $1 is not said on the row.

## Routes, in order (minutes 0 to 9 of a half hour; after a half-hourly run has finished on the new code)

1. `/api/jobs?mode=best-places`: counts, both switches off. Expect `oldByRow` nearly all "divergence", `whyOld` mostly "waits for a place" or "on no list", `laterReadHeldButNotUsed` 0, and `noChance.held` with the truth about B. Before the first run it says that nothing is kept yet.
2. `/api/jobs?mode=best-places-on&what=prices`: expect `on: true`.
3. One full half hour later, route 1 again: expect `lastRuns.gapCheck` or `lastRuns.politicsList` filled and `over45Min` lower. If `asked` is 0 and `roomBeforeOurs` is 0, the coin names filled the places.
4. If `limitsWith` in route 1 differs from `limitsWithout`: `/api/jobs?mode=best-places-on&what=chances`.
5. After a day: route 1 in three half hours, one of them between 14 and 22 UTC (register, "readOnce").

Undo: `/api/jobs?mode=best-places-off&what=prices` (also removes the kept prices) and `...-off&what=chances`.

## Not verified

- Nothing was read from the live site. The cause's split, the number of held chances and the gain are unknown until route 1 is read.
- The Politics walk's part on real pages. How many of the listings stand in its six pages is not known.
- The rows with real names on the real page.

## Left out on purpose

- Items 3 to 7 of the brief: options figure at 12 to 24 hours left (it would change a running coin record), the "$100 becomes about" line, the heading (owner), one more reader for round 170's sentences, the height at 390 wide.
- Giving rows about news a greater weight in the reading plan: its prices go into running records.

## Changelog lines

- fix: Once switched on, older Kalshi prices on Best bets are read again in empty places of requests we already send. We ask Kalshi nothing more. A price that is still old says so.
- fix: Once switched on, a Best bets row about news and price also says how likely the bet looks, if we already hold a fresh number for it. If we have none, it still says so.

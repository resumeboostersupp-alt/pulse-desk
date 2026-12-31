# kpm170: Best bets told short, one plain line on the whole list, and a newer number where the outside one is old

Register: 2026-12-31-kpm170-own-coin-chance-for-an-old-figure (a rule, no pass or fail), entered alone and before its code. It covers item 3 only
and is behind a switch, off. The rest is the same list told shorter: no row, order, price or limit changes, so it has no switch and
shows after the deploy wherever one row a bet is on. No request to an exchange is added. No result of a bet was read.

## Pixels and words, ten made-up rows

| | Before | After, closed |
|---|---|---|
| Whole section at 390 wide | 5,672 | 2,040 |
| The ten rows alone | 4,947 | 1,523 |
| Whole section at 1,280 wide | 3,164 | 1,548 |
| Words in the ten rows | 1,355 | 438 |
| Words in the section | 1,621 | 617 |

The same ten rows of round 164, drawn from the page's own code and styles. The live rows have longer names and were not measured.

## What a visitor sees

- **Closed row:** the bet, where and at what price, the most to pay, and "Not proven". A tap on "Why" opens everything the row said before.
- **Not behind a tap:** an old price, a set that fails if only a part can be bought, how long a set ties money up, a cheap Yes, a name that
  does not match its rule, and a row that looks like another one, by its number.
- **Above the list, once:** "Not proven yet. You can lose all you pay." Then how many single bets have a price we call low enough and what holds for
  the others. With the counts of 08:03 UTC it reads: "Right now no single bet in this list has a price we call low enough." Then what the order means.
- The notes on what is left out moved, unchanged, behind "How to read this list, and what is left out".
- **Today card:** its three rows use the same words and give the most to pay.
- **Why two rows are apart:** the last day, the hour, the exact number, taking office or winning, an announcement, a draw, the source, or the closing
  day is named, taken from the rule check's own sentence. At most two are named. A sentence we do not know keeps the older words.

## Old outside figures (item 3)

From two stored answers with names (01:31 and 05:33 UTC), 11 of 12 rows with an old figure are Bitcoin or Ether questions that end the same
day. The twelfth is the party that wins in 2028. The 08:03 answer has counts only, so its six rows are not known by name.

- **Which source is late:** the options market's figure. It is not worked out with under 12 hours left, by its own rule. At 01:31 it was missing with about
  15 hours left too. A likely reason: the options that end first are under a day away and fail that reader's checks, and the list's reader has no
  second way, while the card's reader has one. That was read in the code, not seen live. Mending it would change a running record, so it is left and named.
- The row then keeps the day's first figure. It said No on Bitcoin above 50,000 is right 51 times in 100, beside a price of 18 cents. That looks like a bargain and is only old.
- **Is a newer number held?** Yes, our own coin chance, worked out twice an hour. Behind the switch the row uses it: same place, same side, the most to
  pay from the near end of its range, and the words say that it is ours and not proven. Most such rows should then say that they cost too much.
- PredictIt's newest answer is already used. Manifold's time is that of the last trade there; reading it again does not make it newer, so it is not used.

The route `best-newer` counts the old figures by source and gives the limits with and without our chance, switch on or off.

## Old prices (item 2)

Not worked on. The stored answer says 2 of the first 15 (target: under 3) but not which rows, so which reader missed them cannot be told from here.

## Three fresh readers

No code, no key. Reader one saw closed rows, reader two opened ones, and reader three the closed rows after the words were changed. All three were right on every
row: site, side, the most to pay and the price's age. Round 164's six unread sentences were read by reader two, who found no short line that contradicts a long one.

Changed after readers one and two: "safe price" (sounded like no loss), "too dear", whether the fee is in, which row looks the same, and that a set can fail.
Changed after reader three, and read by nobody since: "It fails if you can buy only one side", now above the "$100 becomes" line; "No tip. It costs less here than on the
other site"; "plus fee" after "falls to".

Still weak, by all three: the heading "Best bets right now" reads as "buy these", and "$100 becomes about $102" reads as a promise. The heading was
not ours to rename; the second sentence is card3's.

## Tests

The three records and the two stored lists: round 164's test passes unchanged, and a new one compares list and record with and without a coin chance held.
All touched tests pass today and with the clock 120 days ahead.

## Routes, in order, after the release (first ten minutes of a half hour, after one half-hourly run)

1. `/api/jobs?mode=best-one`: as before; `notShownAfter` must be 0.
2. `/api/jobs?mode=best-newer`: `old.bySource`, `chancesKept`, `limitsWithout` beside `limitsWith`. Expected: the options market is the largest source, and
   most limits go from "none: old figure" to "doubt".
3. If so: `/api/jobs?mode=best-newer-on`. Off again: `best-newer-off`.

No migration: 0414 is not used.

## Not verified

- Nothing ran on the live site. Not the height with real names, nor how many old rows have a coin chance of ours.
- Our chance leans on the site's coin price, up to 40 minutes old when the chance is made. Its range allows for a small difference, not for a jump.

## Changelog lines

- feature: Best bets is much shorter. Each row now shows the bet, where it is, the price, the most to pay and that it is not proven. Tap "Why" for the rest.
- feature: One line above Best bets now says how many bets have a price we call low enough. When there are none, it says so. It also says that first in the list does not mean safe.
- feature: The three best bets on Today now use the same easy words and say the most to pay.
- fix: When two bets look the same but are not, Best bets now says which row it means and what differs, such as the last day or who decides.
- data: Some Bitcoin and Ether bets were set beside a number many hours old. They can now use our own newer number, which is not proven. This is off until we switch it on.

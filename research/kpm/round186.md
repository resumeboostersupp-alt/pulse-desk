# Round kpm186: from a listed bet to a card

Register: `2027-01-01-kpm186-game-bet-places` (alone in its commit, before the code, expected answer first). One switch, OFF.

**What it gives the owner once it is on:** bets on coming games that failed only because we did not know how many shares were for sale, or because the price was old, can be checked properly. Every card stays PRACTICE ONLY, $0 of real money.

## 1. Where the bets go

One look, 1 January 2027, 03:02 UTC, from the counts routes that are live. Empty: that step cannot be counted with what is live now; `card-funnel` (new) counts it.

| exchange and kind | listed | read by us | chance of ours | may have a card | price fresh | size known | inside the limit | card |
|---|---|---|---|---|---|---|---|---|
| Kalshi, everything | 13,556 open | | | | 1,986 of 13,556 under 45 min; 365 of those with both prices | | | |
| Polymarket, everything | 4,211 open | | | | 3,790 under 45 min; 2,535 of those with both prices | none: the list has no sizes | | |
| Hockey, both | | | yes, made every half hour | **0: the switch that shows it is OFF** | | | | 0 |
| Bitcoin and Ether, both (02:40 UTC) | | 211 | 211 | 211 | 59: 136 were old, 16 one-sided | not reached | 0: 37 too dear, 22 under 2 or over 95 cents | 0 |
| Who wins, Kalshi | 1,743 | | 0 without a list of odds | 0 | 0 | | | switch off |
| Who wins, Polymarket | 101 | | 0 without a list of odds | 0 | 2 before the start | none | | switch off |
| Basketball | | | 0: teams need ten results first | 0 | | | | switch off |
| Football, baseball | | | | 0: closed by their entries | | | | 0 |
| Weather | | | | switch off | | | | 0 |

Over the days kept:

| | N | found |
|---|---|---|
| Cards written since 03:30 UTC on 31 December (23.5 h) | 1 | a coin bet |
| Coin bets, 51 half-hourly looks in the logs | 8,925 (a bet counts again at each look; 0 to 249 a look) | old price 3,018; outside 8 to 24 hours 2,088; too dear 1,860; one-sided 915; under 2 or over 95 cents 755; our chance old 189; spread too wide 84; too few shares 5; **card 11**, never more than 1 a look, all the one card above |
| Hockey chances before the start | 134 looks at bets, 7 games | price on average 77 minutes old; the limit is 45 |
| Hockey chances during the game | 610 looks at bets, 8 games (03:31 UTC) | price on average 103 minutes old; the limit is 20 |

Largest losses, in order:
1. **The switch for showing our hockey chance.** It shuts all three hockey kinds. It is the integrator's, already planned; nothing here turns it.
2. **Old prices.** Our own hockey bets are on no list that is asked by name; Kalshi's whole list takes 1.5 to 4.4 hours to walk.
3. **No size on Polymarket.** Always missing in its list, so every Polymarket game bet stops there (hockey, basketball and bookmakers' odds alike).
   **For coin bets "old" mostly means something else.** At 03:09 UTC the gap check asked Kalshi for 121 coin bets by name and kept 33 prices; on Polymarket 29 of 39. An answer without a price on both sides is not kept, so the older stored price stays and the card step says "old price" (133 of 211 in that look). Most likely nobody offers both sides on those bets, and no reading mends that. Likely, not proven: a bet that had stopped trading would look the same.
4. **The price itself.** Most of what is left is too dear. That is the rule working; it stays.

## 2. What was built

The gap check (about minute 8 of each half hour) sends Kalshi two lists of up to 100 names, Polymarket one list of up to 100 and then one order-book request for the names on it. The check itself uses at most 60 of each 100. Coin bets (card3) and, on Kalshi, old Best bets prices (kpm173) stand behind them. **Bets on coming games now stand behind all of those, in what is still empty.**

- Which: a kind whose registered rule already allows a card, 30 minutes to 24 hours before the start; by the bookmakers' odds only 15 to 110 minutes before, as the card is made right after the check.
- Order: first those that would be a card if only size or age were good, then the soonest start, then the most room.
- At most 40 names on each exchange. That cap is ours.
- The repo's notes name the book request's rate limit (500 in 10 seconds). **They name no limit on how many names one such request may carry**, and none was looked up. It never carries more than the list before it, at most 100, which the coin places already allow.
- A newer answer stands for price, size and time together. Next to a later read without a size, our size counts only if the price is the same and our answer is at most 45 minutes old. If the price has moved, the size is unknown and there is no card.
- Only the cards on games read these answers. No board, BUY, lean, price history, record or chance does.

**Requests:** before, 2 to Kalshi, 1 or 2 lists to Polymarket and 1 book request, plus the check's own single books. After: the same. `src/lib/kpm186/places.server.test.ts` runs the real check against made-up exchanges with the switch on and off, and with a refusal: the same requests in the same order, every older name in its old place, never over 100, every table and list the same.

**No rule changed.** Limit, range, age, $25 at the price, one card a game and the day's most are word for word as they were.

## 3. How many cards a day

**Expect 0 to 2 more a day on days with hockey, and 0 on most days.** This is the range written in the entry, a judgement and not a count: the stored rows that would count it can only be read on the site, by the new route. What speaks for a low number: a hockey card needs a price about 10 cents and the fee away from our chance, and none of the 134 stored looks before a start was a BUY at 4 cents (many of those had an old price, so this proves little). From odds and basketball: 0 until their own switches are on, and for basketball until late January.

The real count: `days` in `card-funnel` gives, for each day kept, `insideAtAnyAge` and `gamesAtAnyAge` (most cards there could have been, one a game) beside `insideTheLimit`.

## 4. Limits

- During a game: nothing gained. The card needs a price under 20 minutes old and is made 27 minutes after this check.
- A card made at minute 5 rests on a price from minute 8 of the half hour before. It ends when that price is 45 minutes old, about 12 minutes before the next look.
- When Kalshi refuses, the check ends before Polymarket is asked, and no game bet gets a size in that half hour. This happened at 02:38 UTC, not at 03:09.
- Games get what the older names leave. At 03:09 UTC that was 23 places on Kalshi (49 after the coins, 26 of them used for Best bets). On Polymarket, 39 coins and at most 60 names of the check's own leave at least 1; how many exactly is not stored.

## 5. What joins with kpm185

kpm185 gives our chance for Polymarket's hockey and basketball spreads, which name no team. Without it, hockey before the start has few or no Polymarket bets to ask about and this helps Kalshi's old prices only. Both change `kpm157/store.server.ts` and `card7/cards.server.ts`, on lines next to each other:
- `store.server.ts`, `readNow`: keep kpm185's `questionsOf(s.rows, kept, spreads?.events)` and its `write` argument, and this round's `list: await withGameAnswers(sql, q.list, now)`.
- `card7/cards.server.ts`: keep kpm185's filter inside: `await withGameAnswers(sql, r.lines.filter((l) => !l.byRule || byRule).flatMap(...), now)`.
- `card-funnel` calls `questionsOf` without kpm185's second map, so until one line is added it counts those spreads as read but without a chance.

## 6. Routes, in order (minutes 0 to 9 of a half hour)

1. `/api/jobs?mode=card-funnel`: counts. Look at hockey's `butForTheAge`, `butForTheSize`, and at `days`.
2. The hockey show switch, if not yet on (your own plan).
3. `/api/jobs?mode=game-places-on`: expect `on: true`.
4. An hour later `/api/jobs?mode=game-places`: `names.hockey` filled on a day with games; `lastRun.asked` above 0, `prices` close to it, `withBothSizes` likewise. `asked` 0 for both: no game within a day, or the older names filled the places. `prices` 0 with `asked` above 0: a refusal.
5. `card-funnel` again: `sizeKnown` above 0 on Polymarket.

Undo: `/api/jobs?mode=game-places-off` (also removes the kept names and prices). No migration. Storage: five small stored values replaced at each run (the switch, the answers, and the names kept by each of the three card steps), at most about 150 kB in all, so about 0 MB a month more. The entry speaks of one value, the answers; the lists of names were not mentioned there.

## 7. Not verified, left out

- Not run against the live site or a real exchange. The funnel's own numbers are not known until it is deployed.
- Left out as low value: cards during a game (would need a new request), more names for football and baseball (closed), a size from any other source.

## Changelog lines

- feature: Practice cards can now be checked for more hockey games, because we look up how many shares are for sale. Real money stays at $0. (Only once the switch is on.)
- data: We can now count, for each kind of bet, how many are listed and at which step the others fall out before a card.

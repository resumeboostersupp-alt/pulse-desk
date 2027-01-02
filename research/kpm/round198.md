# kpm round 198: closed bets that take every seat (2 January 2027, UTC)

No migration. One switch, off. One register entry: `2027-01-02-kpm198-ask-old-bets-less-often`, entered alone, before the code. Requests to Kalshi and Polymarket can only fall. No BUY, card, list, bar or judge's day changes. Nothing here has run live. No ending, win, loss or sum was read.

## 1. Result

- **The queue on Kalshi grows, by about 90 bets a day on average.** 526 waited on 14 December, 2,266 on 2 January. It dips from day to day (1,209 on 29 December, 2,207 an hour after the 2,266), but each week ends higher. Polymarket's goes up and down and does not grow.
- **The likely reason:** Kalshi settles some bets at a part of a dollar, for example when a player did not play or a game was called off. That is final and neither yes nor no. Our queue takes it for "not settled yet" and asks again every hour, for 120 days. Seen in other records (rounds sig12 and algo2), **not yet counted here**.
- **Built, off:** old bets are asked about less often, and bets paid out in part are set aside by name. On a made-up queue of today's size, questions fall by 55 in 100 and requests by 42 in 100, if nine in ten of the never-ending bets are of that kind. If none is, by 34 and 23.
- **The seat switch of kpm197 is most likely not needed by day.** See section 6.

## 2. The queue

Closed bets waiting on each exchange, from saved copies of the health page:

| | Kalshi | Polymarket |
|---|---|---|
| 14 December, 16:33 | 526 | 575 |
| 19 December, 20:28 | 850 | 1,296 |
| 22 December, 19:07 | 1,106 | 712 |
| 24 December, 23:01 | 1,295 | 719 |
| 28 December, 16:34 | 1,647 | 947 |
| 30 December, 19:00 | 1,870 | 830 |
| 31 December, 08:37 | 2,215 | 667 |
| 2 January, 13:35 | 2,266 | 723 |
| 2 January, 14:31 | 2,207 | 1,182 |

- Over the same days Kalshi settled 2,500 to 10,700 of our bets a day. So about one closed bet in 70 is added to the pile and stays.
- 300 names a call and three calls make 1,800 questions an hour. The calls of 11:33, 12:03 and 13:33 were full. That only fits if most of the 2,266 are asked each hour ("closed, not settled") and few every six hours ("still trading").
- **We are late with none.** At 14:00 and at 14:31 no bet had waited over an hour past its turn.
- **Names Kalshi no longer returns: none.** The daily archive check (src3) looks for Kalshi names missed twice or more and asked in the last three days. Its last run found 0. So gone names are not what fills the queue there. For Polymarket no such count exists yet.

**Not counted yet: kind, days since closing and times asked, for each answer.** No route gives them; the new one does, from its first call after the release. I did not read the database directly, because the brief allows the count routes only.

## 3. The rule

| Kalshi or Polymarket last said | Today | New |
|---|---|---|
| closed, not settled: first 3 days | 1 hour | 1 hour |
| the same: day 3 to 7 | 1 hour | 3 hours |
| the same: after a week | 1 hour | 6 hours |
| name not returned | no wait | as the three lines above |
| paid out in part (Kalshi) | 1 hour | 7 days, set aside by name |
| still trading | 2 or 6 hours | no change |

Two exceptions keep the older wait of one hour:

- **21:00 to 24:00 UTC, every day.** Every last day for an ending in the register ends at midnight UTC.
- **Day 29 to 31 after the close.** Two records write a row off when no ending is stored after 30 days.

A bet paid out in part is asked at once when it passes 120 days; today's rule writes it as void then, and still does. Nothing else is written for it, because an earlier void would change what running records read.

Kalshi's own expected settlement time is not used. It is kept only while a bet is on the open list and is deleted with it. With six hours as the longest wait it would save little.

The order stays: those we are late with first, then those never asked, then the longest ago.

## 4. Requests before and after

Two made-up weeks, 264 closed bets an hour on Kalshi, three calls a half hour:

| Made-up queue | Questions | Requests | Half hours before 21:00 with 20 empty places |
|---|---|---|---|
| 2,300 wait, 9 in 10 of those that never end paid in part | 604,800 to 274,778 | 6,048 to 3,501 | 0 to 90 in 100 |
| 2,300 wait, none paid in part | 604,800 to 400,111 | 6,048 to 4,663 | 0 to 72 in 100 |
| 3,500 wait, none paid in part | 604,800 to 452,740 | 6,048 to 4,923 | 0 to 53 in 100 |
| few wait | 388,806 to 272,852 | 4,637 to 3,439 | 93 to 84 in 100 |

- At today's full queue the grading job sends up to 432 requests a day to Kalshi. That would become about 250 to 333.
- No call carries more than 300 names an exchange, and there is no extra call.
- In all four, no ending given more than two hours before a midnight was stored before that midnight the old way and after it the new way. The longest delay was 6.0 hours, always for a bet over three days old. For younger bets the average did not get later; single ones moved by up to 1.5 hours either way, and 2.5 with 3,500 waiting, because they are asked in another minute.
- In the last row empty places get fewer: the second and third call often have nothing left to ask, so they send nothing.

## 5. Who reads endings, and why none gets one later than its entry allows

| Reader | What its entry allows | Why it holds |
|---|---|---|
| Practice cards and BUYs shown (kpm157, kpm159, card1, card2, card7, card13) | stored before a named day, two weeks or more after the last close (about a week for card2, card7) | the older wait holds for three hours before each midnight |
| Outside view, versions 1, 2 and 3; the ladder and what is added to it; stories about a bet (audit35); value tests (bet-value) | the same, stored by a named day | the same |
| Best bets list; the day's picks | written off when nothing is stored 30 days after the close | the older wait holds from day 29 to 31 |
| Three paper trades on news (bets14, weak1, weak2) | an ending within 48 hours of the entry, if there is no price | the older wait holds for the first 3 days |
| The order test at 91 to 99 cents (bets13) | no ending 30 days after the close: left out, when it is read | day 29 to 31, and it is read much later |
| BUY verdicts, our own ranges' flags, coins, bookmakers' lines, weather, Bitcoin, history with time to the close, trades against the price, outside sources, the kind map, where BUYs go wrong, the first price after a chance (kpm193) | what is stored when it is read; no hour is named | at most six hours later for a bet over 3 days old; today a still-trading bet already waits that long |
| History by price (bets7) | knows an ending only from the moment it was stored | later, never earlier |
| Cheap "yes" and thin quotes (algo22) | the first 300 or 1,500 in the order stored | both are read and closed |
| Second look at stored results (audit23) | uses places left empty | same rule; it may find more places |
| Kalshi's archive (src3) | names missed twice or more and asked in the last 3 days | both stay true with six hours |
| Pages: settled lately, My day, alerts for a bet somebody follows | none | up to six hours later for a bet over 3 days old |

**One case is not covered to the letter.** A record that is read during the day, with no day named for its endings, could miss an ending given in the six hours before, for a bet over three days old. Before 21:00 that can be up to six hours instead of about one and a half. No entry names an hour that this breaks.

## 6. Is `grading-room` still needed?

Most likely not by day: places come free by themselves in about 7 to 9 of 10 half hours. In the three evening hours the queue can be full again, and those are the hours before most hockey games. So: turn on this round's switch first, leave `grading-room` off, and look at `roomy` and at hockey's "price too old" after two days. If the evening stays full, `grading-room` is the right tool for it. The two work together.

## 7. What you can see

- `/api/jobs?mode=grading-waits` (with the secret, minutes 0 to 9 and 30 to 39): the queue by exchange, last answer, age, times asked and kind; how many closed on each past day; the names set aside; calls, questions, questions asked again, requests and `roomy` calls a day for 14 days; Kalshi's word for the state of bets not settled. It counts with the switch off too, so there is a "before".
- Data status has a new line, "Closed bets we ask about": how many can still get a yes or no, of all that wait.
- The health page names bets paid out in part apart from those that wait.

## 8. For the integrator

1. Deploy. In the next window call `mode=grading-waits` and keep the answer. `queue.kalshi.bySaid` and `byAge` answer point 1 of the brief. `lastCall` appears after the first grading call; "paid out in part" there says whether the reason in section 1 is right.
2. After half a day: `mode=grading-waits-on`. It can be turned on at once if the count of bets paid out in part is large.
3. After the next half hour: `bySaid` has "paid out in part". After a day: `days` shows fewer questions and requests. `/api/health` must go on saying that no bet waits on this site's grading.
4. To undo: `mode=grading-waits-off`.
5. Leave `grading-room` off until then.
6. Files shared with others: `package.json` (test list), `src/routes/api/jobs.ts`, `src/lib/bets.server.ts`, `src/lib/bets-guard.ts`, `src/lib/bets-health.ts` and `.server.ts`, `src/lib/bets-board.server.ts`, `src/lib/data-status/registry.ts`, `src/lib/audit13/grading-backlog.server.ts`.

Storage: one stored value under 10 kB, replaced at each call. 0 MB a month.

## 9. Not verified

- Why the Kalshi bets wait. It is inferred from the growth and from two older rounds.
- The queue by kind, age and times asked: waits for the new route.
- How long that route and the new Data status count take on the live database.
- The savings: from a made-up queue, not from live calls. Polymarket was not modelled; most of its waiting bets are probably still trading, where nothing changes.

## 10. For the owner to decide

- Turn on the switch? It costs nothing and sends fewer requests. Our advice: yes, after the first count.
- Later, and only with an entry of its own: should a bet paid out in part be written down as "neither" at once, and not after 120 days? It would clear the list, but running records would then read those rows earlier.

## 11. In plain words

After a bet closes we ask the exchange how it ended. About 90 a day on Kalshi never get a yes or a no, most likely because Kalshi paid them out in part, for example when a player did not play. We kept asking about all of them every hour, so the pile grew to more than 2,200 and took every seat in our requests. We can now ask about old ones less often and put those paid out in part on a list of their own. That frees seats for fresh hockey prices and sends fewer requests. It is off until you say yes.

## Changelog lines

- feature: Data status has a new line, "Closed bets we ask about": how many closed bets still wait for an ending, and how many can still get a yes or no.
- data: (HELD) We ask Kalshi and Polymarket less often about old bets that are not settled. New ones are asked about as often as before, and we send fewer requests.
- fix: (HELD) Bets that Kalshi paid out in part, for example because a player did not play, are no longer counted as waiting for a result. They have a list of their own.

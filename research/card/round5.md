# card5: 15-minute Bitcoin questions after fees, and why the answer needs half a year

31 December 2026. Register: 2026-12-31-card5-btc15-after-fees-forward (entered alone, before any code). It takes algo30's rounds 32 and 33 together.
No ending of any window was read, and no exchange and no page of the site was asked. Off when deployed. Real money stays at $0.

## 1. The question and the expected answer

On Kalshi's 15-minute Bitcoin question: does buying the side our own chance favours make money after the fee, at a price a person could have got?

**Expected, written first: it does not pass (95%), and most likely it plainly loses (70%), 2 to 5 cents for each contract that pays $1.** The price follows
Bitcoin second by second. Our chance rests on a slower price, from another source than the one that settles the bet.

## 2. "In weeks" was wrong

The brief and algo30 hoped for an answer in weeks, because about 48 windows a day are written. Days needed to see a true gain 80 times in 100:

| Gain for a contract that pays $1 | 20 buys a day | 15 buys a day | 10 buys a day |
|---|---|---|---|
| 1 cent | 1,260 | 1,680 | 2,520 |
| 2 cents | 315 | 420 | 630 |
| 3 cents | 140 | 187 | 280 |

- A sum, not a measurement. It treats buys in a day as apart; if they hang together, more days are needed. Each such bet wins or loses about 40 cents, so a few cents drown for a long time.
- At a price near 50 cents, 3 cents a contract is about 6 cents for each $1 put in.
- **So the day is 8 July 2027**, on windows of 1 January to 30 June (181 days). That sees 3 cents if there are about 15 buys a day or more. A true gain of 2 cents would often be missed, one of 1 cent nearly always.
- It asks for at least 1,800 buys on 120 days, about 10 buys a day. With fewer it says "too few to tell".
- The day also lies after the tests of the BUYs on the boards (read by 1 July 2027), which could hold such a contract.

## 3. The rule

| Step | What |
|---|---|
| Which windows | They start on or after 1 January 2027, 00:00 UTC, and after the switch |
| Our chance | The one the site already writes; unchanged; never takes a price as input |
| First price | Bid, ask and the number on offer, out of the answer already asked for. No added request |
| Called | Our chance leaves at least 2 cents after the fee; price 5 to 95 cents; bid and ask at most 10 cents apart; 10 contracts on offer |
| Later price | Only then: the same question is asked for once more, 20 to 120 seconds later |
| Bought | At the later price, if it still leaves 2 cents and 10 are on offer. Otherwise nothing, and the reason is counted |
| Judged | Once. Whole days are the unit. t at least 2.5, both halves above zero, and the correction over the whole register |
| Words | "Passes", "loses money", "did not pass" or "too few to tell" |

The judge waits until both older tests of these windows have had their one read. Their rules, rows and days are as they were: the window's own row is written first, and the new record looks at it afterwards.

## 4. Counts

**What a stored list says** (13 December): Kalshi listed 15-minute questions on Bitcoin, Ether and gold. The Bitcoin one stood at 39 and 40 cents. No other coin was in that list with 15 minutes.
Polymarket's short coin questions are in its past files; whether the stored list holds them now is not known here.

**What the site must count** (`btc15-buys-status`). Expected, written before any of these counts was seen, but after the code:

| Count | Expected |
|---|---|
| Windows a day | 46 to 48 |
| With a price under 2 minutes old | 95% or more |
| With a bid and an ask at most 10 cents apart | 95% or more; the middle one 1 to 2 cents apart |
| Called | 30 to 60%, so 14 to 29 a day |
| Bought, of those called | 50 to 70%, so 7 to 20 a day |
| Fee for one of ten contracts | 1.8 cents at 50 cents, 0.7 at 10 or 90 |

If buys stay under 10 a day in the first two weeks, the test will end as "too few to tell". Changing the rule then needs a new entry and new windows.

**Requests:** at most one more to Kalshi a called window, at most 48 a day, through the site's one paced line. The last count written down in the code was 7,498 a day (22 December), so well under 1% more.
**Time:** the Bitcoin step of the bets lane takes about 21 seconds longer when a window is called.

## 5. Other coins

Not built. Ether is listed, but the site keeps no 15-minute chance and no price for it. It would need its own request, chance and entry. It also moves with Bitcoin, so it
adds far fewer days than its count suggests. Worth it only if Bitcoin is not plainly losing.

## 6. Would a card be fair?

**No, not for 15 minutes.** The site looks twice an hour, about 8 to 10 minutes into the window. A visitor would see it 2 to 32 minutes later: most of the time it is already over.
Nobody can read, check the coin's price and think in the rest.

- **Shortest fair wait with today's prices: 8 hours.** card1 measured it: with 2 to 6 hours left our chance moves more than 8 points within 15 minutes in 31% of cases.
- A price that is live on the visitor's own screen could shorten that. By how much is not measured.
- Even a pass on 8 July would show that the rule paid on paper, not that a visitor could follow it.

Prepared words, shown nowhere: "Bets that end in 15 minutes get no card here. By the time you have read one, the price has moved. We only test whether they would have paid."

## 7. What changed

- A record of its own (`btc15_buys`, migration 0405), its judge, its switch, its counts, a row on the health page while it runs, and a line on the calendar of the Tests page.
- Two older tests that held the exact wording of the Bitcoin step now also allow it to hand on the answer it got. Nothing else in them changed.

## 8. Routes, in order, after the release

1. `/api/jobs?mode=btc15-buys-status`: windows, prices and other coins of the last 14 days. `written` must not say that the migration has not run.
2. `/api/jobs?mode=btc15-buys-on`: before 1 January 2027, 00:00 UTC, if it can be. Later is allowed; the windows missed are lost.
3. `/api/jobs?mode=btc15-buys-status` after the first two runs of 1 January: one or two windows written.
4. `/api/jobs?mode=looks&dry=1&id=2026-12-31-card5-btc15-after-fees-forward`: counts only until 2027-07-08.

## 9. Not verified

- Nothing ran on the live site or against Kalshi. The names of the fields for the number on offer are those the site's list reader uses.
- That the bets lane has 21 seconds to spare twice an hour. Look at its time in the first runs.
- That Kalshi's fee for this question is the usual 7%. The one stored view of it used that rate.
- Our starting price is not the bet's target price. How far apart they lie is counted.

## Changelog lines

- data: A new test starts on January 1: would buying Kalshi's 15-minute Bitcoin bet by our own chance have made money after fees? Each buy is written down at a price read a second time, 20 seconds later. We expect it to lose. The answer comes on July 8, 2027.
- feature: The Tests page lists that test among the next answers. We first hoped for an answer in weeks, but a gain of 3 cents a contract takes about half a year to see.

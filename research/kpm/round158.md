# Rounds 158 to 160: our own chance for the daily Bitcoin and Ether questions (30 and 31 December 2026)

Register: 2026-12-30-kpm158-coins-own-chance-history, -forward, -buy-shown. Entered first, alone in their commit, before a coin
price was read. The two programs of the chance and the comparison of the five candidates were committed before the one read of
the part kept aside.

## The questions (part 158)

From the boards' stored rows at 00:00 UTC on 31 December 2026 (19,961 stored bets, 550 of them about coins or found by a coin's name):

- 187 ask where Bitcoin or Ether ends at a set time, and both readings take them: 89 on Kalshi, 98 on Polymarket. By time left:
  3 with 1 to 6 hours, 60 with 6 to 24, 105 with 24 to 72, 19 with 72 to 168.
- By kind: Kalshi Bitcoin 46 above, 1 below, 22 between; Kalshi Ether 12 above, 8 between; Polymarket Bitcoin 49 above, 2 below,
  18 between; Polymarket Ether 19 above, 1 below, 9 between.
- The recogniser that feeds the option prices takes 115 of them, 112 with 12 hours to 30 days left. It reads one lead outcome a
  question; ours reads every outcome.
- Left out by name: 156 "touches at any time", 91 other coins, 9 "which is reached first", 4 "up or down". The rest are not about a
  price at a set time. One real one is "not sure" because the second reading does not know its wording (a 3:30 a.m. options expiry).

How each kind settles, from its own rule:

| Exchange | Question | Price | Moment |
|---|---|---|---|
| Kalshi | above, below or between, daily and by the hour; end of the year | CF Benchmarks' index (BRTI, ERTI), plain average of 60 seconds | the 60 seconds before the hour named, New York time (5 p.m. for the daily ones, midnight for the year) |
| Kalshi | "Where will Bitcoin end today?" | the same | the 60 seconds before 11:59 p.m. |
| Polymarket | above, and price ranges | Binance, Bitcoin or Ether against Tether | the close of the one-minute candle at 12:00 noon New York time |
| Polymarket | up or down | Chainlink, 60-second average against an earlier one | left out |
| both | "what price will it hit", highest, lowest | any minute of the period | left out |

The two readings share nothing: one is made of patterns and works the time out from the words, the other cuts the text into words
and asks whether it states the closing time. On 476 real titles (292 to be read, 184 to be left) both gave the right answer on
every one. What each should be came from the exchange's own ticker or was worked out by kind of title. The wordings were seen while
the readers were written, so this says they read today's wordings, not next year's; a new wording is "not sure" and gets no chance.

## The chance (part 159)

Stored hourly prices, May 2024 to 2 December 2025; made-up levels; no bet's price, no option price. Fitted on the time before March
2025, chosen on March to mid-July 2025, read once on 16 July to 2 December 2025 (140 days, 206,080 cases).

On the choosing part the miss (log loss) was 0.3650 for the plain bell curve, 0.3638 with the hour of the week, 0.3610 with recent
swing, 0.3610 with fat ends, 0.3561 with all three. All three together was chosen. The smallest gain the last part could show was
0.0046.

On the part kept aside: 0.3528 against 0.3609, a gain of 0.0081 (error 0.0029, t 2.8), in both halves and for both coins
(Bitcoin 0.0074, Ether 0.0087). By hours left: 1 to 6 hours 0.0153 (t 3.7), 8 to 24 hours 0.0098 (t 3.1), 36 to 72 hours 0.0018
(t 0.7), 96 to 168 hours -0.0007 (t -0.2). So the gain is within a day; for longer times it is no better than the plain curve.

Is it right as often as it says? The chance of the less likely side, said and came true, in 100:

| Hours left | under 2 | 2 to 10 | 10 to 20 | 20 to 35 | 35 to 50 |
|---|---|---|---|---|---|
| 1 to 6 | 0.3 / 0.4 | 5.1 / 6.2 | 14.6 / 16.4 | 27.6 / 28.9 | 43.7 / 44.2 |
| 8 to 24 | 0.4 / 0.4 | 5.3 / 6.6 | 14.7 / 17.1 | 27.5 / 30.1 | 43.4 / 43.9 |
| 36 to 72 | 0.7 / 0.5 | 5.5 / 5.8 | 14.8 / 16.4 | 27.7 / 29.5 | 43.8 / 43.7 |
| 96 to 168 | 1.0 / 0.5 | 5.5 / 6.3 | 15.0 / 15.8 | 27.8 / 29.1 | 43.9 / 43.3 |

All four groups pass their bars, so all four may be shown as untested. Far from the price it is a little low, not high: what it calls
5 in 100 came true 6 to 7 times in 100 with a day or less left. The plain curve was much worse there (5.4 said, 8.1 came true with 1
to 6 hours left). Prices fell in that stretch, so unfolded the chances of ending above were up to 4 points too high (75 said, 71
came true). Ranges 1% wide were within 3 points wherever there were 500 cases or more.

What was expected beforehand: a gain of 0.002 to 0.010 (it was 0.008), all three chosen (yes), 96 to 168 hours not calibrated (it was).

## Live (part 160)

Off until switched on. Twice an hour, in the BUY job, no request added: a chance with its range for every question both readings
take, kept as one stored value with the minute of the coin price behind it; and once a question, 12 to 15 hours before it settles, a
row beside the bid and ask (coin_chances, migration 0397). The judge reads how they ended on 2027-04-20, 07-20 and 12-31 only.
A group "Coins" beside Props and Weather can call a BUY only after that record has passed; today it answers nothing and no call
differs. On the bet stands one sentence: "We think this happens about 4 times in 10 (untested)."

For practice cards: coinCard in src/lib/kpm158/show.ts gives side, our chance with its range, the highest price still worth paying
after the fee, or no card with the reason.

Every question the record holds is also asked for its result by the grading job, in the same queue and number of places.

## Not known

- Whether it beats a price. Nothing here says so, and it is not expected to.
- How far the site's coin price (Yahoo's, some minutes old) lies from CF Benchmarks' index or from Binance's Tether price. The range
  allows 0.15% for it; it was not measured.
- Bitcoin and Ether only. Other coins have no hourly history here. The site already reads Coinbase; its hourly candles for Solana, XRP
  and Dogecoin would be the source for a later test. No reader was built.
- The live chances use half-hourly stored prices; the test used hourly candles. The sum is the same; the prices' source is not.

## Changelog lines

- feature: Bets on where Bitcoin or Ether ends at a set time can now show our own chance, worked out only from the coin's past prices. It is marked untested, and it changes no call.
- model: Our coin chance was tested on 140 days it had not seen. With up to a day left it missed by less than a plain bell curve, near the price and far from it. It has not been shown to beat the price of a bet.
- data: Once per question, 12 to 15 hours before it settles, our coin chance is kept beside the exchange's price. The first answer is due on 20 April 2027.

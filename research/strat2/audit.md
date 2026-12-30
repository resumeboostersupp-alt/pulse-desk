# strat2: Treasury bonds of fixed length, and four questions on them

2026-12-30. Register entries: 2026-12-30-strat2-bond-line-check (passed) and 2026-12-30-strat2-bond-batch (did not pass).

## A slip found after scoring, written down before anything was read again

Question 4 on the fund VUSTX showed a lead of 0.59 points a month over its own usual four days, while the bond line showed none. The fund books a
whole month's interest on one day: 193 of its 194 payments to June 2002 fall inside the four days. Its adjusted price therefore puts a month of interest
into them. That is bookkeeping, not a gain a buyer of those four days made: a holder is paid for each day held. The first reading stays in results.json.
The fund is read once more with each payment spread evenly over the days since the one before (a payment of 1% or more of the price, a yearly gain paid
out, stays on its day), into q4-fund-second.json. **Whatever it shows, no verdict can change**: question 4 failed on the line itself.
The same booking lowers the daily correlation of point 6 in the line check (0.87 for VUSTX, 0.96 for TLT). Monthly figures hold one payment each and are not touched.

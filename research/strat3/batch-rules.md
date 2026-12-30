# Three questions on currencies: a draft. NOT REGISTERED, NOT RUN

The line check failed on two bars, so nothing below was asked and no gain of any rule was worked out. Kept so that a later round need not write it again. The programs named below were written and are kept outside the repository.

Written 2026-12-30, before any question met a result. Days, G, P and rates are those of line-rules.md. Program one: `src/lib/strat3/batch.ts`. Program two:
`research/strat3/second/batch.py`, from this page alone. Prices are taken by the closes bench (research/strat1/closes-rules.md), unchanged.

## The world handed to the bench

- `kind` "currency"; `days` every published day, its moment 22:00 UTC of that day; `asOf` the last; `cash` null, because every line below is already the gain over cash; no doubts, `ended` false.
- **Month end** M: the last published day of a calendar month that has a later published day in a later month. A call at M(i) has hold = M(i+1) - M(i) in places, so the bench buys on the day after one month end and sells on the day after the next.
  Calls are made at month ends 1999-02 to 2026-09.
- **Seven currencies**, in this order: EUR JPY GBP CHF CAD AUD NZD.
- **The broker's part**: 0.005 x d/365 is taken off every line each day, d the calendar days since the published day before. So always holding pays it too.
- A line is 100 on the last published day of January 1999 and is multiplied by 1 + its gain each day after. Lines:
  - "others": mean of the seven G, less the broker's part. "dollar": minus that mean, less the broker's part.
  - "EUR+" and so on: G less the broker's part. "EUR-": minus G, less the broker's part.
  - "carry": at each month end from 1999-01 on, rank the seven by their policy rate of that month (percent; on equal rates the one earlier in the order above counts as higher). Three highest are owned, a third each, and three lowest owed, a third each,
    from the day after that month end to the day after the next: the first day's gain with the new set is that of M + 2. Gain = mean G of the owned - mean G of the owed - the broker's part. On that first day 0.00025 x the sum of |new weight - old weight| over the seven is taken off too
    (old weights 0 the first time). This line is 100 on M(1999-01) + 1 and has no row before. After the last month end the set stays.

## The questions

**Q1. The dollar when its interest is above the average.** At each month end: if the US policy rate of that month is above the mean of the seven (by more than 1e-9), call "dollar"; else call "others". One call a month.

**Q2. Carry only when markets were calm.** VIX closes (`xasset-cboe-VIX.csv`, columns DATE as month/day/year, OPEN, HIGH, LOW, CLOSE), only days on or before the published day M.
V = mean of the closes of M's calendar month; calm when V is below the mean of the V of all earlier calendar months from 1990-01 (each of those over its whole month). Calm: call "carry"; else nothing.
Two calls on a name that does not exist, "span", at the first and last month end of the question, make the bench's usual move cover every month asked about.

**Q3. Against the crowd of leveraged funds.** `strat3/cftc-tff-currencies-2026-12-30.json`, the CFTC's Traders in Financial Futures, futures only: a list of weekly rows, `report_date_as_yyyy_mm_dd`, `cftc_contract_market_code`
(099741 EUR, 097741 JPY, 096742 GBP, 092741 CHF, 090741 CAD, 232741 AUD, 112741 NZD). n = (`lev_money_positions_long` - `lev_money_positions_short`) / `open_interest_all`.
A week is **known** from the later of `:created_at` and `:updated_at` when that is after 2022-09-14T00:00Z. Older weeks were loaded in bulk, so their moment is not in the file: known 7 days after the report date (00:00 UTC), except
weeks dated 2013-10-01 to 2013-10-29, known from 2013-11-09, and weeks dated 2018-12-24 to 2019-03-05, known from 2019-03-09 (government shutdowns: the CFTC published them late).
At a month end, per currency, take the weeks known at the day's moment, by date. The newest is w; if w is dated more than 21 days before the day, or fewer than 156 known weeks come before it, no call.
Share = the part of the 156 weeks before w whose n is below w's. Share at least 0.9: the funds are crowded in, call "XXX-". Share at most 0.1: crowded out, call "XXX+". Else nothing.
"span" calls as in Q2, at the first month end at which any currency could be judged and at the last.

## Costs

0.05% a round trip, the bench's own for these pairs, on top of the broker's part. A name's cost is 0.0005 x (round trips) / (calls), one figure for the question; a round trip is an unbroken run of the same name on neighbouring month ends. "carry"'s monthly changes are inside its line. "others" and "dollar" are made even each day at no cost: kind to the rule and to holding alike.

## Judged

Against cash, and against the chosen line's own usual move over all days of the span, which is always holding what the rule holds, mixed as the rule mixes it. For Q2 that is plain carry, held in every month.
Lead after costs, error, t and one-sided p from the bench; a question's p is the largest of its opponents'.

**Passed** when all hold: t at least 2 against both; the mean lead above 0 against both in both halves (decision days in order, cut at place floor(n/2)); ahead of both in the mean on the second prices (below);
and p survives Benjamini-Hochberg at 5% over the three and every other test in the register.
**Cannot tell**: not passed, and against the opponent it did worst with, mean + 1.645 errors is still at or above 1 point a year (1/12 of a point a call). **Did not pass**: all else.

## The second prices

The same decisions from 2007-01 on, with Yahoo's closes (line-rules.md, point 5) in place of the Fed's rates. A published day counts only if all seven have a close that day within 5% of the Fed's price; days that do not count have no row, and the next gain runs from the last day that counts,
with d the calendar days between and the rates of its own last day. Lines begin at 100 on the first such day; "carry" keeps its sets by date, begins at 100 on that first day too, and pays for its first set on the next day that counts. The cost is worked out from this section's own calls and runs. Q3's and Q2's span starts at the first month end of this section on which the rule could decide. Only the side counts.

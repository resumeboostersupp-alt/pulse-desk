# Four questions on Treasury bonds: the rules, exactly

Written 2026-12-30, after the lines were checked (line-check.json) and before any question met a result. Lines, days, cash and
gaps are those of line-rules.md. Program one: `src/lib/strat2/batch.ts`. Program two: `research/strat2/second/batch.py`, by the
writer of the second line program, from this page alone. Prices are taken by the closes bench (research/strat1/closes-rules.md), unchanged.

## The world handed to the bench

- `kind` "currency" (weekdays, one close a day). `days`: every published day, 1962-01-02 to 2026-12-01; its moment is 23:00 UTC of that day,
  after the yields are out. `asOf`: the last. `cash`: the cash line. `ended` false, no doubts.
- A name's rows are its line's level, 100 on its first day. Names: "2", "5", "10", "long". Q3 has a made-up name, below.
- A decision is taken on day a and `seenAt` is the moment of day a. The bench then buys on day a+1 and sells `hold` days later.
- **Month end** M(1), M(2), ...: the last published day of each calendar month; December 2026 has none. For the month-end questions a
  call at M(i) has hold = M(i+1) - M(i) as places in `days`, so a position runs from the day after one month end to the day after the next.
  Calls are made up to the month end of 2026-10.

## Costs

0.1% for one round trip on what is traded, as in the two older entries on long Treasuries. The bench takes one cost a call, so a name's cost is 0.001 x (round trips the rule makes) / (its
calls), worked out from the decisions alone. Opponents pay nothing.

## Q1. Steep curve

Slope at a month end = the 10-year yield less the 13-week bill as a yearly yield, 100 x 365 r / (360 - 91 r), r the newest bill rate on
or before that day as a fraction. Decide only when 120 earlier month ends have a slope: the first is 1972-01. Own the 10-year for the
month if the slope is above the mean of all earlier month ends' slopes; else nothing.
A round trip: each unbroken run of months owned. Judged against: the 10-year's own usual move, and cash.
The bench works out the usual move between its first and last call. The rule has bought nothing since 2022, so two calls on a name that does not
exist, "span", are handed over too, at the first and the last month end on which the rule could decide (2026-10): refused, and the usual move covers every month the
rule was asked about. They are not decisions and not in the cost.

## Q2. The length that gains most if the curve stays

From the first month end on which 2, 5, 10 and long are all published (1976-06). For each, the gain over 365.25/12 days if today's curve
is still there then: the formula of line-rules.md with y and z both from today's yields, the length left n - 1/12. Long is the 20-year where
published, else the 30-year. Own the one with the largest gain (a tie, to one part in a thousand million: the shorter). One call a month.
A round trip: each unbroken run of the same choice. Judged against: the mean of the other three lengths (the bench's group), and the chosen length's own usual move.
The mix alone would be a poor judge: moved to other months by lot, the same choices beat it 23 times in 100, only because longer bonds are owned more often. So both must be beaten.

## Q3. More of the short bond

At a month end with 252 gains of the 2-year behind it (the first is 1977-06): amount k = the standard deviation of the last 252 daily gains of
the 10-year over that of the 2-year's, both less cash that day. From the day after, until the day after the next month end, the made-up name
"short" gains each day: c + k (g2 - c) - (k - 1) x 0.005 x d / 365, with c cash's gain, g2 the 2-year's and d the calendar days. It starts at 100
on the day after the first decision. So the money borrowed costs the bill rate and half a point a year. One call a month on "short".
Round trips: 1 for the first, then half of |k - the k before| each month, added up.
Judged against: the 10-year held the same days. It is handed to the bench in the place of `cash`.
Shown beside it, not judged: the same without the half point.

## Q4. The last four days of the month

Only months from 1962-02 to 2002-06, before the fund an earlier test used. T = the month's last published day. Decide on T-5, so the bench buys the
long bond on T-4, hold 4, sold on T. One round trip a call. Judged against: the long bond's own usual four-day move, and cash.

## Judged

For each question and opponent: the bench's lead after costs, its error, t and one-sided p. The question's p is the largest of its opponents' p.

**Passed** when all hold: t at least 2 against every opponent named; the mean lead above 0 against every one in both halves (the decision days in order, cut at
place floor(n/2): earlier ones are the first half); the same rule on real funds ahead of the same opponents in the mean (below);
and its p survives Benjamini-Hochberg at 5% over the four and every other test in the register.
**Cannot tell**: not passed, and against the opponent it did worst with, the top of the one-sided 95% range (mean + 1.645 errors) is still at or above 1 point a year (1/12 of a point a call).
**Did not pass**: all else; a lead of 1 point a year is ruled out.

## The same rule on funds a visitor can buy

The same decisions, taken from the yields as above; the fund's adjusted close stands for the line. Q1: IEF, calls from 2002-08. Q2: SHY, VFITX, IEF and TLT for 2, 5,
10 and long, from 2007-01 (SHY's daily chart). Q3: SHY and IEF in place of the 2- and 10-year, k from their own last 252 gains, from the first month end that has them.
Q4: VUSTX, calls from 1986-06 to 2002-06. A fund's rows are those on published days. The cost a call is
worked out the same way, from this section's own round trips and calls; a run under way at the first call is one round trip. A fund has a gain on a published day only when it has rows on that day and
on the published day before. On 8 days since 2007 the yields were published and no share traded; "short" on funds skips those days and the ones after them (16 days of about 4,700). Known, and left. Too few years to pass or fail anything alone: only the side counts.

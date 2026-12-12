# Politicians' trades, round 4: "what recent trades point to" (design, fixed 2026-12-12)

Owner, 2026-12-09: "Can you add a stock recommendation field in the politicians tab based off the most recent trades".
Standing decision, 2026-12-08: "Rank all, label honestly": a ranked reading may be shown with its honest badge and
record; firm wording only after a registered test passes; no orders, sizing or advice.

This file fixes the rule (version 1) BEFORE any outcome of it was computed. Nothing below was chosen by looking at
returns: no price was read while writing it. What was known when it was written: the six scored House tests
(copying buys, 3+ members, fast disclosures, sales, members' records, members' own choices), all "no edge" or "too
few to tell". The prior for this score is therefore NO EDGE, and the page says so until its own test says otherwise.

The code is `src/lib/congress-lean.ts` (`leanScores`, `leanLists`); the page and the history script both call it.

## Rows read

House Periodic Transaction Report rows that are a buy, a sale or a partial sale of a STOCK (House asset codes ST, PS,
RS) and carry a ticker, exactly the rows the tab's "Stocks only" view and its per-stock sums use. Options, funds,
bonds and crypto are left out (an option's direction is not in the row). House only (the Senate waits for the owner).

Time is the DISCLOSURE date (the House index's filing date), never the trade date: a trade counts from the day a
reader could have seen it. As of day D the rule reads only rows made public on or before D.

## The score of one stock on day D

Window: rows made public in the 90 days to D (D-89 .. D). Dollars: each row's band midpoint (an open band, "Over
$50,000,000", counts its low end; an unread amount counts as the lowest band's midpoint, $8,000).

1. Each member counts ONCE per stock. Their side is the sign of (buy midpoints - sale midpoints) over the window:
   above zero a buyer, below zero a seller, exactly zero neither.
2. A member's weight is the product of six parts. "Lead row" = the member's row on their side with the largest band,
   then the newest disclosure.
   - size: 0.5 + 0.5 * log10(net midpoint dollars / 8,000), kept between 0.5 and 2 (about $8K = 0.5, $80K = 1,
     $800K = 1.5, $8M and up = 2);
   - recency: 1 when the member's newest row on their side was made public in the last 30 days, else 0.5;
   - speed (lead row): disclosed within 10 days of the trade 1.15; 11 to 45 days, or no trade date, 1; past the
     45-day limit 0.85;
   - who chose (lead row, congress-who.ts): the member, the spouse or joint 1; a dependent child 0.75; a managed
     account (the filing says someone else runs it) 0.4;
   - committee overlap (lead row, the site's own committee-to-sector map): 1.2, else 1;
   - new position: a buyer with no buy of this stock made public before the window in the stored record (2022 to
     now) 1.1, an addition 1; a seller whose lead row is a full sale 1.1, a partial sale 1.
3. Score = sum of buyers' weights - sum of sellers' weights, +1 when 3 or more members are net buyers on rows made
   public in the last 30 days, -1 when 3 or more are net sellers on those rows. Rounded to 2 places.

## The words

- score >= +1: "net buying" ("Members are buying"); score <= -1: "net selling" ("Members are selling");
- between: "light buying" above zero, "light selling" below zero, "mixed" at exactly zero.
- The counts and amounts in the sentence are the 90 days' (the same members and rows the score counts), with the
  last 30 days' count beside them.
- The sentence never says "buy". It reads "Our lean: members are buying (BADGE)".

Wording note, 2026-12-12, after the first render and before any test outcome: the first draft worded the sentence
on the last 30 days while the score counted 90, so a row could read "1 buyer" beside a score built from four, and a
stock with one buyer and one seller read "split" inside the most-bought list. The words now follow the score's own
window and sign. The score, the weights, the lists and their order are unchanged (the draft is in
congress4-register.patch as first saved).

## The lists

"Most bought by House members lately": the 10 highest scores above zero. "Most sold lately": the 10 lowest below
zero. Ties: more members on that side (90 days), more midpoint dollars on that side, the newer disclosure, the ticker.
Filters on the page (party, committee, own choice only, minimum members, minimum dollars, sector) re-rank a filtered
view for reading; the registered test is of the unfiltered list.

A confirming chip, never part of the score: insiders at the company buying too (stored Form 4 rows). Built in a
later stage; it changes no rank.

## The badge

Read from the score's own registered test (`leanBadge`):
- no scored result yet: "untested", with the line that the simpler versions were tested and found no edge;
- scored and not passed: "did not pass its test";
- firm wording for a list only when that list's own pre-declared part passed.
The tab's first block (the six tests' line) stays above the field and is never hidden by it.

## The test of this exact score (register 2026-12-12-congress-lean-history)

Formation days: the last NYSE session of each month, 2022-03-31 onward (the first with a full 90-day window in the
2022-2026 record). On each day D: the top 10 by score among scores above zero, read with disclosures up to D only
(a month with fewer than 5 such stocks is skipped and counted). Entry: each stock's close on the first NYSE session
after D, which is after every disclosure counted. Exit: the stock's own bar 21, 63 and 126 sessions after entry.
Return: close ratio - 1, less 0.30% costs. The month's figure is the equal-weighted mean over the names with both
bars (names without are dropped and counted). Against (a) SPY over the same dates and (b) the equal-weighted mean of
EVERY stock with a counted row in D's 90-day window, entered and exited the same way with the same cost (the expected
result of picking at random from the same disclosures); a seeded 2,000-draw random-10 placebo is printed beside it.
The "most sold" list is tested the same way as a caution list (claim: it trails SPY).

Statistic: the mean of the monthly figures with a Newey-West (Bartlett) t, lags = ceil(H / 21). A buy part (one
horizon) PASSES when: the mean excess over SPY is above 0 with t >= 2.0; the mean excess over the all-disclosed mean
is above 0 with t >= 2.0; both halves of the months have a mean excess over SPY above 0; at least 36 months; and
both of its p-values (one-sided, normal) survive Benjamini-Hochberg at q = 0.10 across the family of 9 (3 horizons x
2 benchmarks for the bought list, 3 horizons for the sold list against SPY). A sold part passes on the mirror rule
against SPY (mean below 0, t <= -2.0, both halves below 0, 36 months, BH). Firm wording for the bought list needs the
63-session buy part; for the sold list the 63-session sold part. Verdict: passed (all three buy parts), passed in
part (any part), did not pass. Survivorship is stated: prices are today's listings only.

### Result (scored 2026-12-12, after the entry and the rule were saved)

Did not pass: none of the 6 parts. Most bought vs SPY after 0.30% costs: -0.03% at 21 sessions (t -0.07, 55 months),
-1.02% at 63 (t -1.48, 54 months), -3.01% at 126 (t -2.94, 51 months); vs the average disclosed stock +0.43%, +0.05%,
-0.91%. Most sold vs SPY: -0.33%, -0.79%, -0.54% (t -0.82, -0.79, -0.45). Look-ahead rows 0; price coverage at 63
sessions 85% (above the 60% void line; the missing names are mostly delisted, so the figures lean kind). The numbers
live in src/lib/congress-lean-results.ts, written by `npm run backtest:congress-lean`; the register entry is unchanged.
Every reading on the page carries "did not pass its test".

## The forward record (register 2026-12-12-congress-lean-forward)

Each week the top 10 of each list are written down with the score before any later close exists, entered at the
first close after the writing, and graded against SPY 21, 63 and 126 sessions later with the same cost. Shown on the
tab and in the picks page's record list. Built in a later stage of this round; the entry fixes its rule now.

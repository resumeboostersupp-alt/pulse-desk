# buys7: the ten fastest revenue accelerations, forward, in shadow (accurate BUY ratings, round 7, 2026-12-28)

Answer: nothing is proven and nothing on the site changes. From the first deploy a list of ten is kept every 5 sessions and
graded 60 and 120 sessions on. The expected answer is "does not pass". A verdict takes years.

## 1. What is new

buys2 found one lead by looking: the ten companies whose revenue growth sped up most were ahead of other companies from 2019
on (60 sessions +4.2%, t 2.7; 120 sessions +7.7%, t 3.9), and ahead of SPY without reaching t 2. Those dates are used up, and
that test priced today's listings only. A record kept from now on fixes both: nothing in it has been seen, and a company that
fails stays in it.

## 2. What is registered

`2026-12-28-buys7-ten-fastest-forward-60` and `-120`, in their own commit before any code. The framework takes one statistic
an entry, so each horizon has its own entry and its own looks; one list serves both.

| | 60 sessions | 120 sessions |
|---|---|---|
| Looks | 2029-12-31, 2032-01-31, 2034-01-31 | 2031-06-30, 2033-01-31, 2035-01-31 |
| Separate stretches needed | 10, 20, about 28 | 8, 11, about 15 |
| Years to t 2 against SPY if the past gain were real | about 12 | about 9 |

So even a real gain of the past size has less than an even chance of passing by the last look. Lists are weekly because that is
the grid the lead was measured on; they overlap, so only whole 60 or 120 session stretches count as evidence.

## 3. Rules that matter

- A report counts from the session after it was filed, and only from a copy read before that session's close. A later
  restatement never changes a written list. A missing quarter leaves the company out; an older one never takes its place.
- A company that stops trading is graded at its last stored close, the money then held as cash while SPY runs on. A changed
  ticker is followed. Each case is counted. At a look the figures are printed again with every stopped company at a total loss.
- No store holds a takeover price a share. The rule takes one if a reader adds it; until then a bought company is graded at its
  last close.
- One case is left out and counted: a rise of more than 3 times between two stored closes with no stored split.
- The job's note and the kept card hold counts only.

## 4. Where the figures come from

The SEC's quarterly data files that buys2 used arrive months late, so on a December session no November report would be in them.
The list reads the site's kept copy of each company's own filings (8 quarters; 7 are needed), which the site already renews
weekly and after each reported quarter. The formulas are the same code. The 2009 history load is not used: it keeps
twelve-month sums, from which one quarter's growth cannot be worked out.

Today (Actions run 52214763054, counts only, 2026-12-28 03:30Z): 5,442 kept copies, 3,884 of them with the newest four quarters
in a row. The list needs 7 in a row, a filing at most 70 sessions old and the tradability floor, so its own count is lower and
only the deployed dry route gives it. The rule needs 100 companies before a list is written.

## 5. Checks

Nine tests on both clocks. Ten break-it changes, each caught: a same-day filing let in, a copy read after the close, a missing
quarter, an older quarter in place of a missing one, a split ignored, a split counted twice, a stopped company dropped, a second
write, a changed ticker not followed, an unfinished stretch read.

## 6. After the deploy

1. In the database window: `/api/jobs?mode=buys7-dry`. Expect `ok: true`, ten names, `counts.ok` of 100 or more. It writes nothing.
2. After the next 23:03 UTC run of learn1-ratings.yml, the learn5-card note ends "ten fastest accelerations (shadow):
   <session> written (10 names; ...)". The next evening it says "next list <session>".
3. If it says "waits: N of M tradable companies have a report that can be read", the kept copies are too few or were all read
   after the close; read `counts.left` in step 1 for the reason.

## 7. Not verified

- The names and the exact count for the newest session: that needs the deployed route.
- How often the kept copy and the SEC's quarterly files disagree on the pattern for one company.

## 8. Next rounds

1. Read `counts.left` after four lists; if many are left out for "copy read after the close", move those companies' weekly read
   to the morning (the reader's order, not this rule).
2. Compare the kept copy's reading with buys2's rows for the third quarter of 2026: same company, same quarter, no return read.
3. A stored takeover price a share from merger filings the site already lists; it also helps every other forward record.
4. Give the other forward stock records the same stopped-company rule under new entries; today they leave such names unlabelled.

## Changelog lines

- model: A new test now keeps the ten companies whose sales growth is speeding up fastest, about once a week, and will grade them against SPY over the next 60 and 120 trading days. It is hidden and changes no rating; a verdict takes years.
- model: In that test a company that fails or is bought is graded at its last price instead of being left out, so the result cannot look better by forgetting the losers.

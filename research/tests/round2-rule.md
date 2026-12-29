# tests round 2: only what was known. The rule, written before any stored row was read (2026-12-29)

Not advice. Nothing here reads how a contract or a stock ended: the reader drops `graded_at`, `hit` and `outcome` on the line that reads a row.

## The question

Did any test, stored forward row or live prediction use something that was not public yet at the moment it was made?

## What counts as a leak

A row has a **moment**: the time it was written, or the earlier time its test says it stands for (the close of its session, the start of its month, the time
the market still had to run). An input has a **public time**: the first moment anyone outside could have read it. A leak is an input whose public time is later than the
row's moment, or a row written after the outcome it forecasts had begun.

- The moment is the EARLIER of the two when both exist. A row written on Tuesday for Monday's close may only use what was public at Monday's close, unless its test starts counting from a
  later price.
- An input with no stored time is not called clean. It is called "cannot be shown from the row", and the code is read instead.
- A price at a close used to decide a trade AT that same close is a leak when the test counts gains from that close, and is named as its own kind ("same close"), because the entry may
  have said so openly.

## Which rows are traced

For every kind of stored row (a "kind" is the `kind` column of the forward table):

1. **All rows:** every time-like value in the row is compared with the row's own write time by one reader that knows nothing about the kind. Each path (the place in the row) that is ever
   later than the write is listed and then explained by hand as a future event (a due day, a kick-off, a close still to come) or called a leak.
2. **Twenty rows, by hash:** the twenty lowest of sha256("tests2|" + kind + "|" + subject + "|" + slot). All of them when there are fewer.
3. **Forced rows**, all of them, counted apart from the twenty: slot on a half day (2026-11-27, 2026-12-24); slot or write on a day the clocks changed (2026-11-01, none is expected, as the
   forward table starts later: the change is then checked in code on made-up and historical days); the first row after a pause (a gap of more than three times the kind's median gap between
   write days, and at least two days); the rows whose write is latest against their slot.
4. History studies keep no rows. For each passed one the script is read and a sample of its inputs is rebuilt where the inputs are in the repository. Where they are not, it says so.

## Expected answers, before reading

- Live rows written from contracts (Weather, Props, crowd): **no input after its write.** Several rounds stamped these and found none.
- Session records written after the close: inputs after the session's close but before the write do exist (filings, news, lists built late). sig1, sig3, sig4 and sig6 mended the ones they
  found; I expect **one to three more** of the same shape in kinds those rounds did not open.
- History studies on stocks: every one uses today's list of companies (known, said on the pages), and some use the day's close to decide and to buy (known since 12-02). I expect **no new one that
  turns a pass around**, and one or two passed studies whose dates of filings or earnings come from a calendar with no "known since" day.
- Settings: most passed studies chose on an earlier half and judged on a later one. I expect the leaks to be in entries that judged a second time on years already seen, and that they said so.

## Added before the second read (filings, bet prices, listings)

`round2-other-tables.mjs` traces three stores outside the forward table. Expected: no filing used in a session that had closed when the SEC accepted it (the entry session is made from the
acceptance time); no daily bet price taken after its bet's closing time; names that left a list written up to a few days after the day they left, which matters only if a test treats the
day they left as known on that day. Bet prices are dropped as each row is read.

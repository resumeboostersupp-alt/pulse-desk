# Marketstack: the accuracy comparison that gates display

Written 2026-12-12, before any Marketstack row was read (marketstack2 round, stage B). The method, the bands and the
pass bars below are fixed in `src/lib/marketstack.ts` (`compareTicker`, `judge`, `PASS`, `gate`); the results table at
the end is filled from the deployed server once the comparison has run. A Marketstack figure is shown on a page only
when its field has passed here AND the display switch is on (research/marketstack-terms.md, section 3).

Method only. The provider's agreement bars publishing "the results of any testing" of its service without consent
(section 9(a)), so the results are kept privately and never in this repository, which is public.

## What is compared

| | Marketstack | Against | Counts as agreeing |
|---|---|---|---|
| Closes | the stored daily close with every later split undone (`splitAdjusted`: close divided by the split factors after that day; dividends left in) | Yahoo's chart closes, one year, daily (already on today's share basis) | within 0.5% for a close of $5 or more, 2% under $5: the price check's own bands (price-consensus.ts) |
| Splits | the `split_factor` on the daily rows | Yahoo's split events for the year | an event in the other source within 4 days with the same factor (2%) |
| Dividends | the `dividend` on the daily rows | Yahoo's dividend events for the year | an event in the other source within 4 days, the same amount (2%, or half a cent) |
| Closes, witness | as above | Alpaca's daily bar (IEX feed, split-adjusted) | within twice the band. NOT part of the gate: IEX is one exchange of sixteen, so its last trade is not the official close |

An event that only one source has counts as a disagreement, whichever source it is. Days are compared only where both
sources have a row.

## The sample

200 US tickers x 250 sessions. The tickers are the first 200, in a fixed pseudo-random order (`sampleKey`, a hash of
the symbol with a fixed salt), of those whose 15-year history is stored. History is stored most traded first, so the
first comparison is a sample of the most traded names; `/api/jobs?marketstack=accuracy-again` runs it again when
more of the list is stored, and the old verdict stands until the new one is written. Ten tickers a pass: one Yahoo
chart request each (the host the site already reads, through the shared polite queue; a refusal pauses the comparison
for a day and nothing else is tried) and one Alpaca request for the ten. No Marketstack request is made.

Foreign listings: no second source the site may read carries their closes end of day, so they are not in the gate.
They are shown under the closes verdict; say so on the world-exchanges tab ("compared on US listings").

## Pass bars (set before the data)

| Field | Enough compared | Disagreements at most |
|---|---|---|
| Closes | 20,000 ticker-days across 150 tickers | 1% |
| Splits | 10 events across 150 tickers | 5% |
| Dividends | 200 events across 150 tickers | 5% |

Too little compared is "not shown yet", never a pass. A field that fails stays hidden and the others are judged on
their own. The bars are not to be moved after a result is seen: a change is a new dated section here, with the reason.

## What each consumer uses

| Consumer | Basis |
|---|---|
| Graded records (every registered test's grading) | Yahoo, unchanged (`screen_days`). Marketstack is never a grading basis. |
| Swing ranking's year of closes (`closes_daily`) | Yahoo wherever Yahoo has the day; a session Yahoo's read does not hold is added from Marketstack (source `marketstack-eod`) only after closes pass and `step=fill` is switched on. A Yahoo row is never changed. |
| Price check, market closed | Alpaca and Yahoo as before; Marketstack's close for the last session is a third witness only when no other print is from after the close. It is last in the order, so it is never the price shown while another source has one. |
| Long charts, listings without another source, dividends, splits | Marketstack, labelled "Marketstack, end of day", each only after its field passes |
| Indexes, bonds, commodities, fund holdings | stored only; each needs a comparison of its own before its tab shows it |

## Results

Not run yet. After the step has stored 200 histories, `/api/jobs?marketstack=status` returns `accuracy.table`; paste
it in the private folder with the date, never here.

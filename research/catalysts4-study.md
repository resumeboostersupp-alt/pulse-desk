# catalysts4 stage B: which catalysts move stocks most (event study), 2026-12-13

Register: 2026-12-13-catalysts4-event-study (size record + H1 size tests, BH q = 0.10) and
2026-12-13-catalysts4-after-the-news (direction after the news, costs), both committed before the scorer existed.
Scorer: scripts/catalyst-study.mjs (pure parts scripts/catalyst-study-lib.mjs, fixtures scripts/catalyst-study.test.mjs).
Results: src/lib/catalyst-study-results.ts. Run offline on the builder's machine from data/cache (git-ignored):
`CATALYST_STUDY_CACHE=<main checkout>/data/cache node --max-old-space-size=6144 --experimental-strip-types scripts/catalyst-study.mjs`
(about 12 s).

## The answer, bluntly

- Only one catalyst type has dated history on this machine: earnings reports (2010-01 to 2026-11, 73,815 reports,
  3,674 stocks). Beat/miss is about one year deep (2,203 reports matched to a surprise row).
- Earnings reports are the measured "exploder": in every size group the two-session move reaches 25% about 6 to 17 times
  as often as an ordinary two sessions of stocks the same size. Under $10: 6.6% of reports vs 0.60% of ordinary
  windows. Smaller and cheaper stocks move more. About 40% of the move (median) came in the 5 sessions before.
- 10 of 12 tested cells passed H1; the two that did not are thin beat/miss cells. No placebo cell passed.
- Direction after the news: nothing passed. Buying after a 10%+ jump lost about 1% vs SPY over 20 sessions after
  costs; shorting after a 10%+ drop made +0.38% by quarter mean (-0.07% per event): did not pass. Beat/miss parts:
  too few quarters (5 and 4; the bar is 8).
- Every other identified type (FDA, trial, M&A, offering, reverse split, halt, 13D, index, short report, ...) has
  NO dated history stored. The table names them. The SEC filing-history step (below) starts filling 8-K item,
  offering, 13D, tender, merger-vote, late-filing and delisting history with no extra request once switched on.

## Deviation (found before any outcome was computed)

SPY was read from data/cache/entry-oc-yahoo-SPY.json: the register names below-line-swing-yahoo-SPY.json, which is
not a Yahoo chart file. Same source and series. Stated in the results file's notes.

## Limits

- Survivors only (every price file is a stock still listed in 2026): big falls are understated.
- Size is 20-session average dollar volume (and price), not market cap: no cap history is stored; the archive's
  cap field is the download-day cap (checked: AAPL shows the same $5.1T on its 2010 and 2020 rows).
- The archive mostly does not say before-open or after-close, so the window is close before to close after.
- Clustered by calendar quarter; events within a quarter are not independent beyond that.

## Results

| Event | Bucket | N | 25%+ | ordinary | 10%+ | median | up of 25%+ | before | held 5/20 | vol | test | placebo |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Earnings report (any) | traded under $1M a day | 8294 | 3.7% | 0.59% | 23% | 4.3% | 49% | 46% | 82%/74% | 1.4x | passed (BH p 0) | - |
| Earnings report (any) | traded $1M-$10M | 18188 | 4.9% | 0.32% | 28% | 5.4% | 44% | 40% | 83%/73% | 1.7x | passed (BH p 0) | - |
| Earnings report (any) | traded $10M-$100M | 26232 | 3.1% | 0.18% | 23% | 4.7% | 39% | 39% | 86%/76% | 1.8x | passed (BH p 0) | - |
| Earnings report (any) | traded $100M+ | 21101 | 1.5% | 0.09% | 15% | 3.8% | 34% | 40% | 88%/78% | 1.8x | passed (BH p 0) | - |
| Earnings report (any) | price under $10 | 14799 | 6.6% | 0.60% | 33% | 6.5% | 51% | 43% | 81%/70% | 1.7x | passed (BH p 0) | - |
| Earnings report (any) | price $10+ | 59016 | 2.3% | 0.14% | 19% | 4.2% | 35% | 40% | 87%/77% | 1.8x | passed (BH p 0) | - |
| Earnings beat | traded under $1M a day | 0 | - | 0.59% | - | - | - | - | -/- | - | too few to tell | - |
| Earnings beat | traded $1M-$10M | 3 | 0.0% | 0.32% | 0% | 3.9% | - | 45% | -/- | 1.7x | too few to tell | - |
| Earnings beat | traded $10M-$100M | 99 | 1.0% | 0.18% | 7% | 3.7% | 100% | 38% | 100%/100% | 1.6x | did not pass (BH p 0.1984) | - |
| Earnings beat | traded $100M+ | 1644 | 1.6% | 0.09% | 16% | 4.2% | 48% | 39% | 85%/78% | 1.8x | passed (BH p 0) | - |
| Earnings beat | price under $10 | 15 | 0.0% | 0.60% | 20% | 5.9% | - | 30% | 100%/100% | 1.6x | too few to tell | - |
| Earnings beat | price $10+ | 1731 | 1.6% | 0.14% | 16% | 4.1% | 50% | 39% | 85%/78% | 1.8x | passed (BH p 0) | - |
| Earnings miss | traded under $1M a day | 0 | - | 0.59% | - | - | - | - | -/- | - | too few to tell | - |
| Earnings miss | traded $1M-$10M | 0 | - | 0.32% | - | - | - | - | -/- | - | too few to tell | - |
| Earnings miss | traded $10M-$100M | 35 | 0.0% | 0.18% | 14% | 3.4% | - | 38% | 100%/100% | 1.5x | did not pass (BH p 1) | - |
| Earnings miss | traded $100M+ | 333 | 1.8% | 0.09% | 21% | 4.5% | 17% | 41% | 82%/73% | 1.9x | passed (BH p 0.0048) | - |
| Earnings miss | price under $10 | 6 | 0.0% | 0.60% | 17% | 7.0% | - | 44% | 100%/100% | 1.2x | too few to tell | - |
| Earnings miss | price $10+ | 362 | 1.7% | 0.14% | 20% | 4.4% | 17% | 41% | 83%/74% | 1.9x | passed (BH p 0.0054) | - |

After the news (20 sessions, vs SPY, after costs):

| Part | events | quarters | mean net (by quarter) | event mean | share > 0 | 5-session mean | placebo mean | under $10 | $10+ | verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| A: long after a beat | 1502 | 5 | -0.50% | -0.50% | 45% | -0.60% | -1.24% | 4.52% | -0.55% | too few to tell |
| B: short after a miss | 315 | 4 | -1.17% | -1.17% | 49% | -1.07% | -0.55% | 8.98% | -1.36% | too few to tell |
| C: long after a reaction of +10% or more | 7396 | 26 | -1.03% | -1.24% | 46% | -1.02% | -1.56% | -1.61% | -1.20% | did not pass |
| D: short after a reaction of -10% or worse | 7916 | 24 | 0.38% | -0.07% | 52% | -0.31% | 0.70% | -2.79% | 1.19% | did not pass |

counts {"listed":217144,"repeat":392,"noPriceFile":42569,"noRow":98978,"incomplete":1390,"events":73815,"surpriseMatched":2203,"surpriseUnmatched":25,"surpriseNoPrice":16}
base {"dv2":{"windows":1389976,"share25":0.0018},"p1":{"windows":3109628,"share25":0.0014},"dv3":{"windows":1148378,"share25":0.0009},"dv1":{"windows":941405,"share25":0.0032},"p0":{"windows":809532,"share25":0.006},"dv0":{"windows":439401,"share25":0.0059}}
files {"levels":44,"entry-oc":224,"cheap":3899,"notEquity":103} symbolsWithPrices 3900 symbolsWithEvents 3674 surpriseRows 2244

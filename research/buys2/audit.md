# buys2: company figures as a BUY reason (accurate BUY ratings, round 2 of 20, 2026-12-27)

Answer: neither company-figure idea that could be tested earns a BUY. No shown rating, word or bar changes this round.

## 1. Coverage (read before any return)

Reader status 2026-12-27 19:32Z: on, not paused; 5,489 companies, filing lists read for all, figures for 4,319 (110 on 12-21).

learn7's selection span (2024-02-15 to 2025-06-18, 280,996 stock-dates, funds included), share with each input under the
per-input join: share change 57%, asset growth 57%, accruals 57%, debt to assets 35%, gross profitability 33%, F-score 29%,
interest cover 29%. Five of seven are at 30%, so learn7's trigger (two) was met.

Liquid companies only (close $5 or more as traded, $20M a day or more; `research/buys2/counts.json`):

| Year | Companies a date | Revenue row | Revenue BUYs a date | 3+ quality inputs | Value inputs |
|---|---|---|---|---|---|
| 2013 | 588 | 72% | 47 | 0% | 0% |
| 2014 | 648 | 71% | 61 | 0% | 0% |
| 2015 | 700 | 70% | 44 | 0% | 0% |
| 2016 | 726 | 70% | 45 | 0% | 0% |
| 2017 | 775 | 71% | 71 | 0% | 0% |
| 2018 | 859 | 78% | 104 | 76% | 0% |
| 2019 | 866 | 90% | 73 | 90% | 0% |
| 2020 | 937 | 90% | 72 | 91% | 0% |
| 2021 | 1,029 | 91% | 263 | 90% | 0% |
| 2022 | 1,057 | 91% | 113 | 90% | 0% |
| 2023 | 1,141 | 91% | 105 | 92% | 0% |
| 2024 | 1,255 | 91% | 114 | 94% | 0% |
| 2025 | 1,426 | 91% | 152 | 94% | 0% |
| 2026 | 1,561 | 84% | 236 | 93% | 0% |

Every row counts from the filing's acceptance or later, never from the period's end. Value is 0% because the store never
kept twelve-month profit, cash flow, revenue or equity in dollars. The share of all 5,489 companies is lower than these
shares because smaller and foreign companies are the ones without figures.

## 2. learn7's quality and value model: did not pass

Run once, unchanged (Actions run 52161147220). wl-1 was reproduced first. Kept filings inputs at both horizons: asset growth
and the filed-earnings surprise.

| Horizon | Report dates | AUC | Top less bottom tenth after costs | t | Log-loss gain on the champion | t |
|---|---|---|---|---|---|---|
| 5 sessions | 72 | 0.556 | -0.65% | -1.9 | 0.0003 | 0.3 |
| 20 sessions | 65 | 0.535 | -0.50% | -0.7 | 0.0012 | 0.3 |

The champion stays. Asset growth ranked with a PLUS sign (high growth did better, t 3.6 and 3.4 in the selection span), the
opposite of the published direction that the waiting quality entry uses.

## 3. Revenue growth speeding up: did not pass at 60 and 120 sessions, too few to tell at 250

Register 2026-12-27-buys2-revenue-acceleration-buy; expected answer written first (does not pass) and right. Run 52165112221,
once, after the counts were committed. Net of 0.5%. Confirmation = dates from 2019.

| Sessions | Period | Dates | Stretches | BUYs | v SPY | t | v other liquid companies | t | Beat SPY: BUYs / any |
|---|---|---|---|---|---|---|---|---|---|
| 60 | 2013-2018 | 266 | 22 | 16,628 | -0.44% | -0.8 | +0.66% | 1.8 | 48% / 45% |
| 60 | 2019-2026 | 386 | 32 | 52,605 | -0.33% | -0.6 | +1.02% | 2.1 | 43% / 42% |
| 120 | 2013-2018 | 254 | 11 | 15,536 | -0.24% | -0.3 | +1.53% | 2.2 | 48% / 44% |
| 120 | 2019-2026 | 374 | 16 | 48,754 | -0.83% | -0.8 | +1.47% | 1.7 | 41% / 40% |
| 250 | 2013-2018 | 228 | 5 | 12,369 | -0.39% | -0.2 | +2.55% | 2.2 | 45% / 42% |
| 250 | 2019-2026 | 348 | 7 | 43,019 | -0.96% | -0.4 | +3.06% | 1.5 | 37% / 37% |

Corrected over the whole register (718 cells) every adjusted p is 1. Read plainly: these companies did somewhat better than the
average liquid company in both periods, but the average liquid company trailed SPY by more than that, so buying them lost to SPY.

- SPY's closes include dividends and the stocks' do not. Adding SPY's dividends back lifts the 2019-on figures by 0.36, 0.75
  and 1.69 points (to about +0.0%, -0.1% and +0.7%). None is clear. That line was worked out afterwards from SPY alone, because
  the run's own "price-only" columns repeat the main figure: the runner held only the dividend-adjusted SPY file (fixed for
  the next run; the stored `raw` figures must not be quoted as price-only).
- Survivorship: prices cover today's listings. Of BUY-pattern company-quarters 24% belong to companies that later stopped
  filing (27% of all ok quarters) and 35% have no price series (39% of all). The gap is similar for both, so it does not
  explain the lead over other companies; the level against SPY may be flattered.
- 250 sessions: 7 separate stretches from 2019; 8 are needed. The eighth fills during 2027.

### A lead, not a result

The ten fastest accelerations on each date (described only, one of five side looks at four horizons): 2019 on, 60 sessions +2.9% v SPY
(t 1.6) and +4.2% v other companies (t 2.7); 120 sessions +5.4% (t 1.9) and +7.7% (t 3.9). 2013-2018: about level with SPY (t -0.2 and 0.2), +0.8% (t 0.8) and
+2.2% (t 1.2) v other companies. It never reached t 2 against SPY, it was picked out after looking, and ten names a date can be
carried by a few. These periods are used for it. Only a forward test, registered before its first session, can judge it.

## 4. Quality and value at 60, 120 and 250 sessions: waiting for history

Register 2026-12-27-buys2-quality-value-buy. Trigger: both scores for half of liquid companies in every year 2013-2025. Not
met: no figures before 2018, no value levels at all. The history now has a route (section 5). After release and the switch,
about 4,300 reads at the reader's own pace: roughly 4 days beside the weekly list reads. Then push `quality` as the step in
`research/buys2/run-steps.txt` to builder/buys2-run; the run checks the trigger itself.

## 5. What was built

- The reader read each company's filing list ONCE, so no 10-Q or 10-K filed after about 12-21 would ever have entered the store.
  Lists are now read again after 7 days, and figures again when a new 10-Q or 10-K is there. About 780 requests a day, same
  pace, same host, same gate; it takes up to 50 s of each half hour from the document reads.
- `filing_history` (migration 0365): figures as known on every day a company filed, from June 2009, from the companyfacts file
  the reader already reads. A restated figure appears only from the day it was filed (tested: cutting off later filings
  changes no earlier day). Adds the missing value levels. Off until `/api/jobs?mode=filings-history-on`; dry route
  `/api/jobs?filings=history-dry` asks nobody anything. Table cap 150 MB.
- `scripts/buys2.mjs`, `src/lib/learn/buys2.ts`, `scripts/learn7.mjs`, `.github/workflows/buys2-run.yml`.

## 6. Defects found and not changed

- Earlier studies put price floors and the under-$5 cost on today's share basis. Among liquid companies the wrong side of $5 is
  small: 816 of 661,808 company-dates would be wrongly left out and 2,192 wrongly let in. Not measured for cheaper or thinner stocks.
- The clean panel's 8,815 series hold 4,924 that are not in the filings store (funds, and companies without a match). A study
  whose "any stock" base is the whole panel compares against funds too.
- 2026-12-14-filings-c1-fundamental-sorts waits for figures from 90% of companies; 79% have them and foreign filers without US figures
  may keep it from 90%.
- The figures keep the FIRST filing of each distinct value, so a figure changed and later changed back keeps the changed value.
  Frozen definition; left alone.

## 7. What each period has now been used for

- 2013-2018 and 2019-2026: this entry at 60, 120 and 250 sessions on revenue growth, with floors 0 and 25%, slowing, ten fastest, and 20 sessions.
- 2024-02 to 2025-06: learn7's selection span. 2025-06 to 2026-11: learn7's report span.
- Quality and value at 60 to 250 sessions: no return read yet in any period.

## 8. Rule slips

- Two `registeredAt` stamps run ahead of their commits: the traded-close addendum says 19:46Z (committed about 19:40Z), the
  history-source addendum 19:55Z (committed about 19:47Z). Both were committed before any count or return was read.
- learn7's script was written, uncommitted, when the first two entries were committed. It is learn7's own registered test.
- One CI run on builder/buys2 went red (52175773602: the two new results files were missing from src/lib/results-files.ts). Fixed; the next run covers it.
- One full local typecheck was started on the loaded Mac; the reboot ended it unfinished. CI did the typecheck.

## 9. Next rounds, re-ranked

1. buys17 laggard veto and buys5 abstain: the average liquid company trailed SPY, so leaving losers out is worth more than another reason to buy.
2. Forward test of the ten fastest accelerations (new; register before its first session; shadow only).
3. buys2 again when the history is in: quality and value, already registered.
4. buys8 survivorship: 35 to 39% of company-quarters have no price series; it limits every history verdict.
5. buys4 events and buys15 revisions: the filed-earnings surprise and the earnings drift were kept by the screen at both horizons (sue t 2.4, drift t 3.9 and 2.7).
6. buys3 horizon and cost, buys16 entry timing, buys14 regime.
7. buys9 combine only after two inputs have passed alone. Then buys18, buys19, and the rest in order.

## Changelog lines

- model: Tested on 2013 to 2026: buying liquid companies whose sales growth is speeding up did not beat SPY after costs, so it is not used as a BUY reason.
- model: A stock model given companies' own quality and value figures did no better than the current one, so the current ratings stay as they are.
- fix: Company filing lists are now read again every week, so new quarterly and yearly reports reach the site's company figures instead of stopping at the first read.

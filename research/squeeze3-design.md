# Squeeze-v3: from "will it move" to "which way" (design, 2026-12-08)

Owner 2026-12-08: "upgrade our buy signals and short squeeze identification". Written before any squeeze-v3 figure
existed. Register entries: `2026-12-08-squeeze-v3-direction-history` and `2026-12-08-squeeze-v3-forward`.

## The gap

The edge ledger (research/edge-ledger-2026-12-08.md) found that the squeeze scores find **big moves both ways**: the
rebuilt score's likely group reached +25% within 10 sessions 7.5% of the time against 2.6% for all stocks, and fell 25%
4.5% of the time against 1.7%. Squeeze-v2 passed on calibrated chances of +25%/10 sessions, but a chance of a big move is
not a direction; explosive-downside (2026-12-07) found no simple price filter that separated the rises from the falls
inside the exploder's top tenth. A user reading "squeeze likely" today cannot tell a coming squeeze from a coming
collapse.

## Targets (separate, never one "explosive" label)

- `UP25_10`: some close of t+1..t+10 at least 25% above the close of t.
- `DOWN25_10`: some close of t+1..t+10 at least 25% below the close of t.
- `BIG`: either one. `SIGN` (defined only on BIG rows): 1 when the first close to cross a line crosses +25%, 0 when it
  crosses -25% (one close cannot cross both).

The direction question is P(SIGN = 1 | BIG, evidence at t): "if it moves big, which way?". It is what a reader of a
squeeze card needs, and it is judged only where a big move happened, so a model cannot look good by predicting calm.

## Candidate direction evidence, point in time, with its publication lag

| Evidence | Why it could say "which way" | In history? | Lag / as-of |
|---|---|---|---|
| Short interest change between FINRA settlement dates (`siChg` = ln(shares now / shares at the report before)) and days-to-cover change | Shorts still adding is fuel; a fall in shares short means the covering is already done | yes (data/cache/explosive/finra, 131 reports) | usable 8 NYSE sessions after settlement (as v1/v2) |
| Rising short interest INTO strength (`siIntoStrength` = siChg x sign of the 20-session return) | Shorts fighting a rise are the squeeze; shorts adding into a fall are right so far | yes | as above |
| FINRA daily short-sale volume share: level and trend (5 vs 20 files), and the trend while price rises vs falls (`svFight` = trend x sign of the 5-session return) | Short sellers pressing into strength vs riding a fall | yes (data/cache/squeeze-shortvol, 1,381 files from 2021-05) | the 20 files before t (history); newest 20 stored live |
| Price path: 5- and 20-session returns, close above the 20-session high on 2x volume, a 10% gap up, three up closes | Ignition already under way vs a stock already falling | yes (cached daily bars) | close of t |
| Price level (ln close) | Sub-$5 heavily shorted names tend to keep falling (dilution, delisting) | yes | close of t |
| Catalyst within 10 sessions | A report can start either move | yes (Nasdaq earnings calendar cache) | calendar known at t |
| Reg SHO threshold lists (Nasdaq Trader, NYSE) | Persistent fails: delivery pressure on shorts | NO history read (live since 2026-12-07; www.nasdaqtrader.com is a different host from the refused api.nasdaq.com and is read already for halts and the threshold list) | daily list, next session |
| SEC fails-to-deliver | Same as above | NO: sec.gov only from the deployed server (owner D1) | twice monthly, about 2 weeks late |
| Options: call/put volume, skew; implied borrow from put-call parity (sig-16) | Dear borrow = crowded short; call demand = ignition | NO usable history: stored chain reads span days, not years, and carry no open interest | daily |
| LULD up halts | Ignition | NO history (live read only) | intraday |
| Float and shares outstanding | Fuel size relative to float | NO point-in-time share counts on this machine | SEC, server only |
| Dilution risk: S-1, S-3, 424B, ATM filings | A heavy short with an open shelf tends to fall, not squeeze | NO (deployed SEC reader only) | filing date |
| Insider buying (sig-11) | Insiders buying a shorted stock | NO (deployed SEC reader only) | Form 4, 2 business days |

Everything marked NO is shown live as labelled, untested context with its source and as-of, never in the v3 score, and
listed as a missing input for its owner (feeds3/feeds4 or the deployed SEC reader).

## Model

Sixteen parts (src/lib/squeeze-v3.ts, used by the script and the page): `dtc` (v2's days-to-cover rank part), `siChg`,
`dtcChg`, `svLevel`, `svRise`, `svMissing`, `ret5`, `ret20`, `brk20`, `gap10`, `up3`, `rvol2in5`, `siIntoStrength`,
`svFight`, `catalyst`, `lnPrice`. Clips fixed in the file. One walk-forward logistic regression (squeeze-v2's
fitLogisticMulti: Newton-Raphson, L2 1.0, at most 50 iterations), refitted monthly on rows whose outcome window ended
before the month. A monotone GBM was considered and not used: with about 300 big movers a month the logistic has 17
coefficients to learn, the GBM hundreds, and the page needs weights it can show.

Two fits:

1. **Direction** (the question): SIGN on BIG rows. Comparators on the same rows: the base rate (training share of BIG
   rows that went up) and the same logistic on v2's eleven parts (does the new evidence add anything over v2's?).
   Also reported: v2's registered UP25_10 chance used as a direction score (expected near AUC 0.5).
2. **Up chance**: UP25_10 on all rows, v2's eleven parts plus the direction parts, against v2's own walk-forward chance
   and the base rate (Brier).

## Judged on

- AUC of P(SIGN) among out-of-sample big movers (date-block bootstrap), Brier gain over the base rate and over the
  v2-parts direction fit (monthly means, Newey-West t), both halves.
- Brier gain of the up chance over v2 and the base rate (monthly, both halves).
- A placebo (whole part vectors shuffled within each date) must not pass.
- Accept "no better than v2" as a result and say so on the page.

## Forward record

From the first session after this design is merged: every stock the squeeze view scores with all v3 parts read gets its
frozen P(SIGN) written after the close (kind `squeeze-v3-day`), graded 10 sessions later on UP25_10 / DOWN25_10.

## On screen

- Explosive tab squeeze panel, Under $10 and the stock page: the SETUP / IGNITION badge (v2's, already shown), each
  evidence line with source and as-of (already shown), and the v3 line "if it moves 25%, which way": shown as
  "untested" until the history verdict passes, and the words "finds big moves both ways" beside every squeeze score
  until it does. v1, v2 and v3 side by side while the forward test runs.

# bbsqueeze stage b: two Bollinger squeeze tests, registered, scorer ready, NOT yet run (hand-off to models6)

Owner 2026-12-14: "lets add a bollinger band component as well to our predictive modeling and give me a list of stocks in the swing trads tab that displays stocks with the tightest bollinger bands".

## Registered before any outcome (research/register.json, family bbsqueeze-2026-12-14)
- `2026-12-14-bb-squeeze-expansion-history`: does a squeeze (20-day band width in the narrowest 20% of the stock's own previous 250 widths, the list's own definition) come before a BIGGER absolute move over 5 / 10 / 20 sessions than stocks on the same date with the same 20-day volatility (sigma deciles), scaled by sigma x sqrt(h)? Bar per horizon: dev AND held-out mean difference > 0 with NW t >= 2, held-out ratio >= 1.05, BH q = 0.10 over the family's four judged members.
- `2026-12-14-bb-squeeze-direction-history`: a squeeze break above the upper band WITH the trend (above the 50-day average, 63-day return above SPY's), entry next close, 10-session hold, 0.5% round trip, vs SPY; must also beat the unfiltered break-ups on held-out. H = 20 reported only.
- Dev = signals through 2024-11-29; held-out = signals from 2024-12-02 with labels complete by 2026-12-01. Survivorship (today's listings only) stated in both entries.
- Earlier verdicts untouched: `2026-12-06-indicator-direction-baselines` (%b NO EDGE), `2026-12-08-swing-setups-history` (V tight-range breakout did not pass).
- Test-ledger rows: both `notYetRun` in src/lib/test-ledger.ts.

## What is built (branch bbsqueeze, patch bbsqueeze-b.patch)
- `src/lib/bb-squeeze-tests.ts`: both scorers, pure; choices the entries left open are written at the top of the file (fixed before any outcome).
- `src/lib/bb-squeeze-tests.test.ts`: synthetic fixtures only (a world where quiet spells precede busy ones scores D > 0; steady noise does not; event detection, entry/exit, cost; weekly cohorts; the verdict rule with BH).
- `scripts/backtest-bb-squeeze.mjs`: reads `BB_CACHE` (cheap-stocks-yahoo-*.json + exploder/yahoo-SPY.json), writes one JSON with the register hash, a data-list hash and the commit. Smoke-run ONLY on a synthetic fake cache (30 generated files); never on the real cache.

## Why not run here
The registered data (data/cache/cheap-stocks-yahoo-*.json, about 3,900 files) is not in the repository; it lives only in the main checkout on the builders' Mac, and the binding rule puts walk-forward backtests in GitHub Actions, not on the Mac. The Actions job needs that cache (an export with a hash, or the deployed store through an authenticated job route): that is models6's backtest job. Do not let an Actions job read Yahoo itself (a second reader of the host).

## For models6 (or the integrator)
1. Give the job the cache (export or route); run `BB_CACHE=<dir> node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-bb-squeeze.mjs out.json` once; keep out.json as the stored run.
2. Write the verdicts into the register's scored list / test-ledger (exact wording per entry's `display`); no re-run with other settings.
3. Page: src/components/bb-squeeze.tsx shows "Not tested yet" beside "Quiet spells often end in a bigger move" and links both entries. If an expansion horizon passes: replace that chip with the tested line from the entry's display rule. Direction words only if the direction entry passes (then a forward record before any row is shown as tested).
4. mustAlsoReport items the script does not compute yet: earnings inside the hold (saved Nasdaq calendar) and the share of squeezes by sector; add them from out.json's rows in the job, reported not judged.

# dataaudit11: formulas upgraded, figures displayed correctly (2026-12-19)

Owner, verbatim: "make sure all of our formulas are upgraded and all of our data is being displayed correctly".
Branch builder/dataaudit11 from main ff6f7bd2. dataaudit2-10 rows are not repeated. Formula table:
research/dataaudit11-formulas.md. Every fix has a test in src/lib/dataaudit11.test.ts (G2 also in
data-status/run.server.test.ts) run on the base first, where it failed (logs kept outside the repository).

Evidence, read from the deployed site with the cron secret on 2026-12-19 (reads only): /api/jobs?marketstack=status,
/api/jobs?catalysts5=status and all 35 parts of /api/jobs?catalysts5=part (4,141 series, 10.2 million bar-days; scored in
memory, only counts kept), and the live check's report of run 50532051832 (512 page loads).

## Stage A: fixed here

| # | Sev | Where | Shown / did | True | Fix |
|---|---|---|---|---|---|
| M1 | high (research inputs) | catalysts5/export.server.ts seriesOf (the export the catalysts5 study and learn1's challenger A2 read) | close = adj_close where the row had one, else the traded close; the store has adj_close only on later rows, so a series switched basis mid-way: NFLX 1,155 -> 114 on 2025-05-08, AVGO 1,706 -> 170 on 2024-07-12, 139 such switches and a 22-session window from 2023-05-01 on 20+ later reverse-splitters | one share basis | msSeries: the traded close divided by the later split factors (splitAdjusted, the basis closes_daily and the charts use; it passed the Yahoo comparison at 0.78%), volume on the same basis |
| M2 | high (shown) | marketstack.ts badRunDays / cleanAdjusted: long charts (olderBars), Marketstack-only listings' charts (marketstackCloses), the closes fill, the export | another listing's prices inside one stored series: WEX near 5,000 (its own price about 150) for weeks at a time from 2026-02-25, alternating; AMX x40, TFII x17, BIOX x280-360, RCI x8, FCNCA and WTM at a thousandth for days; AZN.XLON and RIO.XLON at a hundredth on 2023-10-26 (pence read as pounds) | left out | a stretch that opens with a 5x step from the last kept close, stays that far, and comes back within 25% inside 60 sessions is dropped; a real move (no return) stays. On the export as stored, 80 of 4,141 series have such stretches (1,955 bar-days) |
| M3 | medium (research inputs) | export | 91 listings with a suffix; the foreign ones (EQNR.XOSL, 0005.XHKG, prices in NOK, HKD) are not marked, and learn1's A2 adds them as new US stocks | marked | `foreign: true` on a listing with a Marketstack exchange suffix (WORLD_SUFFIX); US class shares (BRK.B, BIII.U) are not |
| V1 | high (shown) | outside/sec-facts.ts valuation, the stock page's "Company figures from its filings" (and the MCP fundamentals tool) | market value = price x filed share count, P/E = price / filed TTM EPS: after a 2-for-1, half the market value, half the P/E, half P/S and P/B, double FCF yield, until the next report | both on the price's share basis | the count is multiplied by the splits after its date and the profit a share divided by the splits after the newest report's filing day (splitMultiple, the Undervalued tab's rule; splits from marketstack_splits and the Dividends tab's Yahoo splits, as the holdings batch reads them) |
| F1 | medium (text vs registered rule) | value/score.ts METHOD_WORDS | "F-score 5 or more with a safe Z is quality passes" | registered 2026-12-14-value1-value-score-forward: Z >= 1.81 (Altman's safe line is 2.99) | the text says "Z of 1.81 or more (Altman's grey zone included)"; the rule is unchanged |
| G2 | medium (watch) | Data status | no check notices a reader that stops filling one column | dataaudit10 G2 | registry `nulls` probes on six stores (Marketstack daily rows, SEC filings incl. accepted_at, insider trades, short interest, the Undervalued build, the bet lists incl. fee_rate): each check stores the empty share per column (migration 0260, data_status.null_shares) and shows it on the row; amber when a share is 20 points over the median of the last week's checks (three or more, 30 rows or more). Amber findings are now drawn amber, not red |

## Found, not changed (owner or other builders)

| # | Sev | Owner | Where | Evidence | Suggested |
|---|---|---|---|---|---|
| O1 | high | learn1 (models) | learn1 stage 2, challenger A2 (2026-12-19-learn1-wl-challenger-a2-history) | the real Actions run replaced 2,727 series and added 903 from the M1 export: its inputs held fake 90% falls at the basis switches and 91 foreign/class listings as US stocks; its verdict (did not pass, not promoted) stands as registered, but it was read on broken inputs | a new register entry re-running A2 on the fixed export with foreign listings left out (never a re-tune of the scored entry) |
| O2 | high (shown) | tabs7 (Dividends) / owner | Dividends, "Highest yield now" | the top eight rows on the live check are impossible yields from bad payment rows: GMEX 1,571,267% ($8,618.40 on a $0.548 stock), PARA 44,248%, SLTE 1,078%, RBNE 714%; they are flagged "check the figure" (25% or more) and, by design, never hidden, so they lead the sort | owner decision: sort "check the figure" rows after the others in the yield view (still listed), or keep |
| O3 | medium | integrator | the export reads only the stored pack, not marketstack_eod's newer daily rows (barsOf reads both) | a series' newest days are in the export only once they reach the pack | read both, as barsOf |
| O4 | medium | owner | GSK.XLON: 2025-04-01 after a 531-day gap, the level drops to a fortieth and stays (a unit change, or a different listing) | not a stretch that comes back, so M2 keeps it | a per-listing currency/unit check against a second source for the 60 foreign listings |
| O5 | low | live-check owner | scripts/smoke-lib.mjs table capture | of 997 tables captured on the desktop loads, 594 hold only empty strings (173 distinct tables): tables inside closed folds have no innerText, so the report cannot be used to check folded figures | read textContent, or open folds before reading |
| O6 | low | owner | Altman Z for non-manufacturers | the 1968 model is applied to every non-Finance sector; Z'' (6.56/3.26/6.72/1.05) is the textbook model for them | a new register entry if Z'' is wanted (the gate is registered) |
| O7 | low | owner | 52-week range | three readings (closes over 365 days, intraday over 252 bars, closes over 252 bars) | one definition |

## Not verified here

- The live effect of M1-V1-G2: after the integrator deploys. M2's drop rule was run on the export as stored (mixed basis);
  on the fixed basis the basis-switch stretches vanish and only the other-listing stretches should remain.
- Typecheck and full tests: on CI (builder/dataaudit11).

## Skipped as low value

- Signal card Reads MACD seed (first close vs SMA): fades within about 100 closes.
- Portfolio yearly swing population vs sample variance: 0.2% at 252 days.
- Cboe expected move, sessions/252 vs calendar/365: within 1-2%.
- A page-by-page re-render of every tab against its rows: the live check's report does not hold folded tables (O5);
  the unfolded figures were scanned for units, signs and impossible values, and O2 was the one class found.

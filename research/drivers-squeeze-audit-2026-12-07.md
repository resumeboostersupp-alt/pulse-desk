# Drivers and short-squeeze audit, 2026-12-07

Owner 2026-12-07: "Let's try to upgrade our drivers and short squeeze indicators". Coverage below is counted on the
caches this machine holds (3,899 charted US stocks); live rows exist only for the Explosive and Under $10 lists.

## Short squeeze inputs

| Input | Source | Fresh | Coverage | Test status |
|---|---|---|---|---|
| Shares short, change vs report before | FINRA consolidated short interest (api.finra.org) | twice a month, ~1 week after settlement | 3,887 of ~3,900 (report 2026-11-13) | in v1/v2/rebuilt scores |
| Days to cover (rank) | same | same | 3,887 | in all three scores; alone: no edge for direction (2026-12-06-explosive-h1-days-to-cover) |
| Short-sale share of daily volume, 5 vs 20 sessions | FINRA daily files (cdn.finra.org CNMSshvol) | daily, evening | 99.95% of history rows; live: squeeze rows only (20 files kept) | NEW in the rebuilt score (weight slightly negative) |
| Close above 20-session high on 2x volume | daily chart (Yahoo via the board / Under $10 readers) | each session | every charted row | in v2 and rebuilt scores |
| 2x volume day in 5 sessions | same | same | same | in v1/v2/rebuilt |
| Short % of shares outstanding | FINRA over SEC shares (server reader) | SEC filing dates | Under $10 rows with SEC shares | context only: no point-in-time share counts here |
| Reg SHO threshold lists | Nasdaq Trader (sweep reader), NYSE | daily | all listed | context only (no history read) |
| Earnings within 10 sessions | Nasdaq calendar | daily | stored catalysts | v1/v2 parts |
| Short interest over float | none free | — | 0 | hidden; owner decision (paid: Ortex, S3) |
| Borrow fee, utilization | none free (IBKR FTP unreachable) | — | 0 | hidden; owner decision (paid: Ortex, S3, IBKR account feed) |
| Fails to deliver | sec.gov (refused from this machine) | — | 0 | hidden |

Tests: v1 2026-12-07-squeeze-setup-history passed in part; v2 2026-12-07-squeeze-v2-history passed in part (3 of 4
targets, +10%/5 failed calibration); **rebuilt 2026-12-07-squeeze-rebuilt-history PASSED** (likely group +25%/10 after
costs 7.5% vs 2.6%, t 5.7 early, 5.1 late; also falls 25% more often, 4.5% vs 1.7%).

## Drivers inputs

Price readings (20-session change, 20-session average, 52-week high, up 10% in 5, volume 2x with the day's sign, gaps,
dollar volume, sector fund vs SPY, reverse splits): daily charts, every charted row; each tested on its own
(2026-12-07-drivers-readings-history: none passed). Options call share: OCC, two years (top fifth passed at 20
sessions). Analyst forecasts, insider trades (api.nasdaq.com), dilution and filings (server SEC reader), headline tone
(Yahoo RSS), fundamentals: no free history here, so "being tested" forward (2026-12-07-drivers-readings-forward,
2026-12-07-sec-fundamentals-history). Macro and regime: market-wide, never counted.

Tests: the count of signals did not pass (description only); the ensemble 2026-12-07-drivers-ensemble-history no
edge; **weighted lean 2026-12-07-drivers-weighted-history DID NOT PASS** at 5 or 20 sessions (direction hit vs base rate
negative in both halves; called side trailed the same-day average after a 0.5% cost in every half). One flaw found
after scoring and recorded in the results file: the registered hit measure counts flat closes against down calls; the
verdict does not rest on it.

## Owner decisions (paid only)

- Short interest over float, borrow fee and utilization: Ortex or S3 Partners (paid). Not bought.
- Fails to deliver and point-in-time share counts: free from SEC, but only from the server (sec.gov refuses this
  machine); a server collector would let "short % of shares" enter a later test.

# ratings5: two more buy-ratings audits, to find edges (2026-12-22)

Owner, 2026-12-22: "Do two more buy ratings audits. The goal is to Find edges". Brief: ratings5-brief.md.

**Answer: no edge survived.** Six cells were written down with their pass bars, the whole-register false-discovery
check and their power before any outcome was read (register commit c2f82003, pushed 16:37Z; the scorer came after it
in 06f45068; both are kept on builder/ratings5-run, whose head cf318a2d ran; the rebase onto main renamed them
c0012325 and 98b419ad). Each was scored once (Actions run 51113481724 on builder/ratings5-run at cf318a2d, 17:11Z). None passed.
Nothing is shown as an edge. The nearest miss is shorting the likely-laggard list for 120 sessions. It gained 4.27%
per list after borrow against SPY in the later period (t 3.53), but the bar for one survivor among 608 cells is
p ≤ 0.000082. Its p was 0.00021, so it does not pass (BH-adjusted 0.063).

Files: research/ratings5/edge-results.json (the artifact, unchanged), research/ratings5/edge-run.log,
src/lib/ratings5/edge-results.ts (the same JSON, for the page and the ledger).

## 1. The test bed

**One jump rule.** pipeline13's price checks (`src/lib/pipeline13/price-checks.ts`, `JUMP = 3`, `skipForRatings`) and
ratings4's `src/lib/ratings4/newest-jump.ts` (`JUMP_TIMES`) now share one threshold: `JUMP_TIMES` is pipeline13's
`JUMP`, and ratings5's test bed (`src/lib/ratings5/edge.ts`, `R5.jump`, `jumpFree`) takes `JUMP_TIMES`. A close-to-close
move of more than 3x either way, with no listed split that day, cuts the window ("left.jump" in each cell: 23 to 43
laggard windows, 0 spin-off windows, 7 notice windows). No registered grader starts skipping rows because of this
change: the threshold was already 3 in both places. It is now one constant, so no amendment was needed.

**Inputs.** ratings4's repaired inputs, through the learn export (body version 4) and the encrypted caches, as learn8
used them: 6,179 stocks, 1993-01-29 to 2026-12-01. Foreign listings were left out.

**Survivorship: what moved, and what is not measured yet.** The only stored source with delisted prices is the Tiingo
research store. It runs on the deployed server only, under an internal-use licence, and shows totals only. Today it
holds 396 tickers of a 2,400 target (17%). Its own registered tests wait for 2,400, about 2027-05. So the brief's
question, how much each earlier "passed in part" shrinks, is registered as a measurement with no pass or fail
(2026-12-22-ratings5-survivorship-measure). It says plainly that it is an interim look at those registered tests. It
is built (`src/lib/ratings5/survivor.ts`, `survivor.server.ts`, `/api/jobs?mode=ratings5-survivor`,
`.github/workflows/ratings5-survivor.yml`, dispatch only). **It has not run.** The route must be deployed and the
workflow dispatched by the integrator. Until then the only measured sizes are the ones already published:

| Earlier "passed in part" | Published survivorship sign (edge ledger 2026-12-08) | Moved by this audit |
|---|---|---|
| Rule sweep B12 / B14 / B17 (buy wild or fallen stocks) | the average survivor on the list earned 1.45% a month, about twice the market | not measured yet (ratings5-survivor, groups B12, B14, B17) |
| Rule sweep B20 | same list | not measured yet (group B20) |
| Under $10 strongest 20-session run (arm B) | any cheap survivor averaged +2.1% per 20 sessions, about 30% a year | not measured yet (cheap arm B) |
| Heaviest call buying | optioned stocks only; survivorship small but not measured | not in the measurement (no option history for failed names) |

What the dispatched call should print (HTTP 200): `{"ok":true,"done":true,"note":"N names (M still trade); SPY from the
Tiingo store","totals":{...}}`. Here N is about 395 and M is the number still trading. `totals.fallenRuleOn.monthly.groups`
holds four rows (B12, B14, B17, B20), each with `shrink`, `se`, `flattered` and `stoppedShareOfFlags`, and `cheap.armB`
holds one. A second call prints `"already measured"`. Outside the window it prints HTTP 409. Whether these totals may
be shown on a page is the owner's decision (Tiingo licence). The audit will carry them once run.

For the short cells here, survivorship works the other way. A list of today's listings is missing the companies that
later failed. That flatters buys and **understates shorts**. LAG-SHORT's figures are therefore, if anything, too low.
That is a reason to follow it forward, never a reason to lower its bar (see section 5).

## 2. The candidates (registered before any outcome; nothing retried)

Excluded with reasons in the registration: PEAD and earnings-day retries (failed in learn3 and pead-history), the
filings-b2 guidance cells (waiting), sig-11, the Tiingo tests, call buying (already in two forward records), buybacks
(not separable in the stored filings), spin-off children (no stored first day), and the combination rating (ratings4
AVOID).

Costs: learn2 costRT (the larger of 0.5%, 1% under $5, 1% under $5M dollar volume, 0.75% under $20M). Shorts also pay
borrow: 3% a year on borrowable names (≥$5 and ≥$5M), 10% a year for NOTICE. Earlier means selection dates or
2011 to 2018 (SPIN) or 2019-04 to 2022 (NOTICE); later means report dates, 2019 onward or 2023 onward.

| Idea | Data | Registration | Earlier net | Later net (t) | Gap over shorting any stock | Placebo (200 shuffled-date paths) | By year (all dates, net a list or period) | Capacity (median $ volume) | BH-adjusted (608 cells) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| Likely laggards, short, 20 sessions | learn2 walk-forward laggard list (chance under the date's 10th percentile), 463 list dates 2016-10 to 2026-06, about 249 names a date | 2026-12-22-ratings5-edge-family LAG-SHORT-20 | -0.08% (t -0.38) | +0.01% (t 0.02) | +0.42% (t 1.15) | 6% reached it | 2016 +0.4%, 2018 -1.0%, 2022 -1.3%, 2023 +0.8%, 2025 -0.0% | $34.4M | 1 | did not pass |
| Likely laggards, short, 60 sessions | same | LAG-SHORT-60 | +0.97% (t 1.84) | +1.45% (t 1.68) | +1.37% (t 1.61) | 0% | 2018 -2.0%, 2022 -1.8%, 2023 +4.2%, 2025 +1.3% | $34.4M | 0.93 | did not pass |
| Likely laggards, short, 120 sessions | same | LAG-SHORT-120 | +2.86% (t 2.95) | **+4.27% (t 3.53, p 0.00021)** | +3.07% (t 2.79) | 0% | 2018 -1.8%, 2020 +5.7%, 2022 -0.4%, 2023 +8.6%, 2024 +2.2%, 2025 +5.5%, 2026 +6.4%; newest 12 months +5.1%; at twice the borrow +2.84% (t 2.35) | $34.4M | **0.063** | did not pass (the whole-register count) |
| Spin-off parents, buy, 120 sessions | odd Marketstack split ratios (289 of 2,837 ratios), 208 events 2012 to 2026 | SPIN-120 | -4.97% (t -2.21) | -1.94% (t -0.55) | – | 76% | most years negative | $59.4M | 1 | did not pass |
| Spin-off parents, buy, 250 sessions | same | SPIN-250 | -10.37% (t -1.84) | -1.80% (t -0.29) | – | 74% | most years negative | $58.3M | 1 | did not pass |
| Listing-rule notices (8-K 3.01), short, 60 sessions | stored filings, first notice in 180 days, 391 events 2019-07 to 2026-08 | NOTICE-60 | -10.21% (t -1.20) | +3.47% (t 1.19) | – | 93% | 2019 -25.5%, 2020 -47.7%, 2024 +5.7%, 2026 +9.6% | $6.1M (45% under $5M) | 1 | too few to tell (25 later months, 36 needed) |

The registered power calculations said a lone survivor needs z of about 3.8. Only LAG-SHORT-120 came near. Its
later-period p (0.00021) is 2.5 times the lone-survivor bar (0.000082). The run's verdict names only the whole-register count as
the failed condition. It also shows both later halves above zero (+4.18%, +4.36%), the newest 12 months above zero,
the placebo (0 of 200), capacity, and the gap over shorting any stock. It is a near miss, not an edge. It is not re-run, re-cut or re-scored.

## 3. Forward tests started

| Forward test | Registration | Started | First grade date |
|---|---|---|---|
| Three or more insiders buying in the open market within 10 sessions (C20, C60 against SPY after costs) | 2026-12-22-ratings5-insider-cluster-forward | 2026-12-22 (only clusters known after 16:31Z count) | the first 60-session label can exist on about 2027-03-22; its grader must be written before then; judged once at 150 graded clusters or on 2027-12-31 (void under 40) |

No history cell survived, so no history-to-forward test was started.

## 4. Before costs only: what cheaper execution would need (2026-12-22-ratings5-before-costs-breakeven)

Arithmetic on published figures only. Break-even = the round-trip cost at which the later-half figure sits 2 standard
errors above zero, with se = later gross / later t. Nothing changes a verdict.

| Row | Later gross | se | Break-even cost | Cost the ledger charged | Can cheaper fills carry it? |
|---|---|---|---|---|---|
| Heaviest call buying, 20 sessions | +0.48% | 0.22% (from the after-cost -0.02%, t -0.09: rounding gives 0.16% to 0.29%) | about 0.04% a round trip (rounding range -0.11% to +0.16%) | 0.5% | No: even a perfect close-auction fill costs more than that |
| Under $10 arm B, 20 sessions | +2.2% (t 2.64) | 0.83% | about 0.53% a round trip | 1.0% (and the list is survivors only) | Only with fills at about half the assumed cost on $1 to $10 names, before the survivorship measurement, which can only lower it |
| Rule sweep B20 | +0.84% a month (t 2.11) | 0.40% | about 0.09% per changed name (0.30% per changed name took 0.15% a month) | 0.30% per changed name | No: it already rebalances monthly and changes three quarters of its list |

The commodity direction row already includes its 0.10% futures cost and was corrected to "not yet testable", so it has
no break-even here.

## 5. What is not verified, and what is left for ratings6

- **The survivorship measurement has not run.** It needs the route deployed and `ratings5-survivor.yml` dispatched
  once, by the integrator, inside the write window. Its totals go in this audit. Showing them on a page waits for the
  owner (Tiingo licence).
- **Insider-cluster grader**: to be written and registered before 2027-03-22.
- **LAG-SHORT-120** is the nearest miss in the register's edge searches. A survivor-only universe understates shorts,
  so a forward record is the honest next step. It must be a new registration, made before any grade exists: for
  example a short reading of the already-running laggard forward record (2026-12-20-learn2-laggard-forward), at 120
  sessions after borrow against SPY, with its own pass bar. It may not lower this family's bar or re-cut its dates.
  That registration is ratings6's to write. None is written here, because the brief starts forward tests only for
  survivors.
- **NOTICE-60** was too few to tell. It cannot be re-run on history with a shorter span (a new knob). It fills only as
  notices accrue.
- The spin-off flag is a proxy (odd split ratios). 289 of 2,837 stored ratios read as spin-offs. A true spin-off
  calendar is not stored.
- Not verified on the live site: the What works section renders from the bundled results file. It was not loaded in a
  browser from this Mac, by rule.

## 6. What works page

New section "Every idea we searched for an edge" (`src/components/edge-search.tsx`, worded by
`src/lib/ratings5/words.ts` from learn8's and ratings5's results files). It sits below the edge summary. It shows 12
ideas tested on past prices after costs, none survived. 11 are folded under "Tried and failed: ignore for trading",
one is "Too few cases to tell" (listing-rule notices), and the insider clusters are under "Followed forward only".
Each line shows the later net and t from the file and links to its register entry. No figure is typed in the
component.

## Changelog lines

- data: Six more edge ideas tested on past prices after costs (likely laggards sold short at 20, 60 and 120 sessions; spin-off parents at 120 and 250; listing-rule notices sold short): none passed, so nothing is shown as an edge
- feature: What works lists every idea searched for an edge (12 tested, none survived), with each one's later result after costs and a link to its test
- model: One jump rule: the ratings, the price checks and the research test bed all treat a close more than 3x from the one before as unconfirmed
- data: A forward record of three or more insiders buying within 10 sessions starts today; the first result can exist around 2027-03-22

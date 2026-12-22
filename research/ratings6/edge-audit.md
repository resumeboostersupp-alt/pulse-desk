# ratings6: the second edge-finding audit (2026-12-22)

Owner, 2026-12-22: "Do two more buy ratings audits. The goal is to Find edges". This is the second of the two. The brief
is ratings6-brief.md.

**Answer: no edge.** ratings5's nearest miss, shorting the likely-laggard list for 120 sessions, was attacked with ten
break rules. The rules were written down before any code. It broke on two of them:
- **Harsher spread and borrow (A4).** The later-period gain fell from +4.24% to +1.25% a list (t 1.03).
- **The dates before the walk-forward (A7).** It made -0.14% a list over 100 dates, 2014-10 to 2016-09 (t -0.13).

It keeps ratings5's verdict, "did not survive". Its only remaining route to an edge is its forward reading. That
reading was registered first, in its own commit, and its first list is due in January 2027.

The widened search was four dividend cells. No cell survived: three are void and one did not survive. Nothing is shown
as an edge, and there is no owner question, because no survivor's forward test has passed. No forward test has graded
anything yet.

Survivorship: **the attack and the dividend cells ran on survivors only.** They used today's listings from the learn
export. ratings5-survivor ran at 18:30Z (Actions 51136687762) and stopped as registered. The Tiingo and Marketstack
stores hold no SPY series, so how much the missing failed companies move these figures is still not measured. For a
short, survivorship understates the gain, because failed companies fell. For a buy, it overstates the gain.

## 0. Order of commits (builder/ratings6, and the run branch)

| Commit | What | When (UTC) |
|---|---|---|
| d1f3e85a (on main as 3381c310) | Four registrations: the forward reading, the attack, the dividend family and the graders' procedural record (research/ratings6/register-entries.json). The integrator applied this as ratings6-a. | 18:19 push |
| cdeaf9de (was 58651632 before the rebase) | The same four entries, unchanged and in order, appended to research/register.json, with their test-ledger mappings | after a |
| 7c960bd9 (was 01c575f7; the run branch e7a68757 sits on 01c575f7) | The scorer (scripts/ratings6.mjs, src/lib/ratings6/study.ts) and the run workflow | after the append |
| e7a68757 (builder/ratings6-run) | The one run, push-triggered, Actions run 51137345830 | 18:33 push; scored 18:46:52 |
| a74f1431 (was 58499a1c) | The two forward graders and their jobs | 18:39 |
| a8a61cbb (was c91ec8fe) | The run's artifact (research/ratings6/results.json, run.log, src/lib/ratings6/results.ts), the ledger and What works reading it, the stale-source note and the SHA pins | after the run |

The run's data came from:
- the learn export, body version 4, through builder/models6-data and builder/models8-data, as ratings5 used it;
- one new encrypted cache, builder/ratings6-data (f72a51e2). It holds the ex-dividend dates and amounts of the 2,488
  Yahoo monthly charts on the build Mac (data/cache/monthly-full-raw, events.dividends). It is OpenSSL aes-256-cbc,
  pbkdf2 200k, with a canary and SHA256SUMS.

No market-data host was asked. No order, size or advice.

## 1. The attack on LAG-SHORT-120 (2026-12-22-ratings6-lag-short-attack)

Independent code (scripts/ratings6.mjs attack()) reran the learn2 walk-forward: the same 40 refits, 2016-10-07 to
2026-11-09. It did not reuse ratings5's laggard selection. The base result has 463 held-out list dates: 243 earlier and
220 later.

| Check | Break rule (registered) | Result | Broke? |
|---|---|---|---|
| A1 rebuilt code; BASE ranks among ALL eligible rows, not only those with a 120-session outcome (ratings5's look-ahead) | later t < 2 or mean ≤ 0 | later +4.24% a list, t 3.53, 220 dates; earlier +2.91% (t 2.97). ratings5 had +4.27% (t 3.53) | no |
| A2 inputs known in time: earnings one session later, indRel63 held at 0, walk rerun | the same | +4.21%, t 3.55. Alignment: 2,000 sampled rows, 0 differ | no |
| A3 overlapping windows: circular block bootstrap, 24-date blocks, 10,000 reps | share ≤ 0 above 0.0228 | 0.0002 (48-date blocks: 0). The later period holds 9.2 separate 120-session windows | no |
| A4 Roll spread + 0.10% impact; borrow tiered 3/6/12%, plus 15%/30% at FINRA days to cover ≥5/≥10 | mean ≤ 0 or t < 2 | **+1.25%, t 1.03** | **yes** |
| A5a without its most helpful stock | t < 2 | t 3.49 (+4.19%) | no |
| A5b without its most helpful month (2025-04) | t < 2 | t 3.46 (+3.99%) | no |
| A5c names clipped at each date's 1st and 99th percentiles | t < 2 | t 3.53 | no |
| A6 top dollar-volume tercile | mean ≤ 0 | +4.34% (t 3.01); middle +4.35%, bottom +4.10%; closes of $20 or more +3.95% (t 3.25) | no |
| A7 the 100 dates before the walk-forward, one fit on later dates only | mean ≤ 0 | **-0.14%, t -0.13**, 2014-10-14 to 2016-09-30 (fit on 352 dates) | **yes** |

What the attack found:
- **ratings5's look-ahead was real but immaterial.** It ranked the laggard tenth only among rows that had a 120-session
  outcome. Ranking among all rows gives +4.24% against +4.27%.
- **The gain is not one outlier and is not from thin names.** It holds in every dollar-volume tercile.
- **It is mostly cost and borrow.** With realistic hard-to-borrow fees, the gain is under 2 standard errors.
- **It did not exist before 2016-10.** That fit used later labels, so it is generous to the short, and it still made
  nothing.
- **The bootstrap is less reassuring than it looks.** A 0.0002 share from 24-date blocks rests on about nine separate
  windows.

Laggards per later date: 165 eligible borrowable names after the price and cost screen. ratings5 reported about 249
names before the screen.

Verdict: **broken (A4, A7)**. LAG-SHORT-120 stays "did not survive". Its ten checks count as ten cells at p = 1 in
the family. A choice of mine, disclosed: an A7 that could not be scored would have counted as a break. It was scored,
so the choice did not matter.

### The forward reading, registered first (2026-12-22-ratings6-lag-short-forward)

This reads the running list of 2026-12-20-learn2-laggard-forward, with the list rule unchanged:
- **Names:** the borrowable names of each monthly list, meaning close of $5 or more and stored cost under 1%.
- **The short:** S = SPY's 120-session return − the names' mean return − their mean cost − 3% a year borrow × 120/252.
- **The baseline:** S_any, the same short on the list's own stored placebo names. GAP = S − S_any.
- **Statistics:** Newey-West lag 5.
- **Judged:** at 24 lists or on 2029-12-31; too few to tell under 12.
- **Pass:** mean S > 0 with t ≥ 2, GAP > 0 with t ≥ 2, both halves > 0, and whole-register BH at 5%.

The grader is src/lib/ratings6/lag-short(.server).ts, run as /api/jobs?mode=ratings6-lag-short-grade. It writes
estimates kind ratings6-lag-short and kv ratings6-lag-short-record / -verdict. Nothing has been graded. The first list
is written in January 2027 and graded about July 2027; 24 lists come about early 2029.

## 2. The forward record

Read once from `/api/jobs?scorecard=1` (the Track record's own read-only scorecard) at 19:00:10Z on 2026-12-22, plus
`/api/collect?show=<kind>&limit=3` for the three kinds the scorecard does not list yet. Both were read with curl and
the cron secret, inside the window. "Against base" is the record's own registered baseline. Where nothing is graded,
it is "not yet". "On track" means it is writing as registered and its grader exists and runs. Dates from learn8's
table assume one graded session a day.

| Forward test (register id) | Kind | n so far (written / graded) | Against base | On track? | Grade date | Grader or recorder |
|---|---|---|---|---|---|---|
| Best buys top 10 (2026-12-21-screener4-best-buys-forward) | screener4-best-day | 0 / 0 (first session is the 12-22 close) | not yet | yes, first row due tonight | 5-session rows from about 12-30; judged about 2027-04-19, latest 2027-06-30 | screener-best.server.ts, running |
| ratings4 buy challengers (2026-12-22-ratings4-buy-challengers-forward) | ratings4-challenger-day | 0 / 0 | not yet | yes, starts with Best buys | as Best buys | ratings4, running |
| Formula against Best buys (2026-12-21-signals1-best-buys-formula-challenger) | (shares Best buys) | 0 shared sessions | not yet | yes | about 2027-03-19, latest 2027-09-30 | running |
| Signal card BUY/SELL (2026-12-14-signals1-indicator-rule-forward) | signals1-day | 5 / 0 | not yet | yes | about 2027-04-16, latest 2027-06-30 | signals1-grade, waiting (none due) |
| Screener BUYs outside the scan (2026-12-20-screener2-wide-indicator-forward) | screener2-wide-day | 1 / 0 | not yet | yes | about 2027-04-16, latest 2027-06-30 | screener-grade, waiting |
| Opportunities (2026-12-20-screener3-opportunities-forward) | screener3-opps-day | 1 / 0 | not yet | yes | about 2027-04-16, latest 2027-06-30 | screener-grade, waiting |
| Stock model ratings (2026-12-14-learn1-wl-model-forward) | learn1-wl-day | 2 / 0 | not yet | yes | about 2027-04-19, latest 2027-06-30 | learn1-grade, waiting |
| Likely laggards (2026-12-20-learn2-laggard-forward) | learn2-laggard-list | 0 / 0 (lists from 2027-01) | not yet | yes | about early 2029, latest 2029-12-31 | learn2-laggard-grade, running |
| **Likely laggards as a short (2026-12-22-ratings6-lag-short-forward)** | ratings6-lag-short | 0 / 0 | not yet | yes, from this round | first about 2027-07; judged at 24 lists or 2029-12-31 | **new: ratings6-lag-short-grade** |
| **Insider clusters (2026-12-22-ratings5-insider-cluster-forward)** | ratings6-insider-cluster | 0 / 0; Form 4 store freshness not verified | not yet | grader now exists; source coverage is view-driven (section 2) | first 60-session label about 2027-03-22; judged at 150 or 2027-12-31 | **new: ratings6-insider-grade** |
| Kalshi 91-99c resting orders (2026-12-08-kalshi-dear-maker-tapes-forward) | none | 0 | not yet | **no: no recorder** | not before a recorder exists | not built (section 2) |
| Model picks: stocks monthly (2026-12-08-picks-stocks-monthly-forward) | pick | no monthly list yet | not yet | yes | at 24 graded months | running |
| Model picks: movers (2026-12-08-picks-movers-forward) | pick | 8 sessions / 0 | not yet | yes | 2027-06-30 | running |
| Model picks: bets (2026-12-08-picks-bets-forward) | pick | 11 / 5 | won 4 of 5 against an average cost of 57% (+22.6¢ a share after fees) | yes; too few to read | 2027-06-30 | running |
| Buying windows (2026-12-07-buying-windows-forward) | buying-window | 203 / 0 | not yet | yes | spring 2027, latest 2027-12-31 | waiting |
| Explosive top 10 / fuel-spark / v4 | explosive-top-day, explosive-spark-day, explosive4-day | 6, 3, 27 / 0 | not yet | yes | about 2027-03-23 to 03-30 | waiting |
| Explosive board (size, not direction) | explosive-board-day | 10 written, 6 waiting, 0 with a hit or miss | not a direction claim | yes | 60 sessions | grading |
| Earnings movers (2026-12-13-catalysts4-explode-next-forward) | c4-explode | 545 / 25 (1 hit) | too few | yes | next two earnings seasons, latest 2027-09-30 | grading |
| Undervalued score (2026-12-14-value1-value-score-forward) | value1-month | 1 list / 0 | not yet | yes | 2028-06-30 | waiting |
| Earnings beat chance (2026-12-02-earnings-beat) | earnings-beat | 13 / 0, 1 overdue | not yet | **no: not grading**; its Nasdaq source is held off (refusal since 12-08) | – | stopped by the refusal; not switched (rule) |
| Analyst and insider rows (Nasdaq) | analyst-insider | 498, nothing since 12-08 | – | **no: stopped**, same refusal | – | not a test of the insider clusters, which read SEC Form 4 rows |
| Coverage spikes (media, not a buy rating) | coverage-spike-day | 12 / 0, 3 overdue | not yet | **no: not grading.** No grader exists in the code; only a writer (coverage.server.ts) | – | not fixed here (section 6) |

The remaining about 60 kinds the scorecard lists are bets, sports, coins and models5 records, outside buy ratings. Of
those, crowd, game, props-agree and props-book read "behind": 156, 15, 6 and 13 overdue rows. Their own steps grade
them, and none is skipped for time. They are not touched here.

In short: no buy-side stock record has a graded session. The only buy-side record with graded rows is the bets picks,
at 5.

### Graders and recorders built or fixed

- **The insider-cluster grader (2026-12-22-ratings5-insider-cluster-forward)** was written before its first possible
  grade (~2027-03-22).
  - Code: src/lib/ratings6/insider-grade(.server).ts, /api/jobs?mode=ratings6-insider-grade.
  - It reuses ratings5's isPurchase and clustersOf unchanged.
  - A purchase's known session is the later of reactionSession(accepted_at) and reactionSession(first_seen). Without
    an acceptance time, the session after the filed day is used.
  - Eligibility and the baseline use closes_daily (close ≥ $1, median 20-session dollar volume ≥ $1M, no foreign
    listings).
  - Nets are graded at 20 and 60 sessions against SPY after learn2's cost. It writes estimates kind
    ratings6-insider-cluster and kv ratings6-insider-record, and judges once into kv ratings6-insider-verdict. BH is
    left to the integrator, as for ratings5's survivor.
- **The lag-short grader** is described in section 1.
- **Both graders are pinned.** graders.test.ts hashes each register entry and fails CI if one changes. That is how
  "refuses to run if this entry's SHA-256 changed" is enforced: the deployed code cannot read the register.
- **Both run inside learn2-laggards.yml**, after learn2's two calls, in the write window: 23:33 and 13:33 UTC, with
  scripts/wait-db-window.sh. They are not in the collector, so the grade lane is untouched. Both refuse outside the
  window (409) and take dry=1.
- **The insider source, checked at the coordinator's request.** The grader reads insider_trades, which comes from the
  SEC's own Form 4 files, read on the server by the company page's insider panel (src/lib/insider-filings.server.ts
  → history/sec-filings.server.ts keepInsider). It does not read the Nasdaq analyst-insider rows, which have been red
  since the 12-08 refusal.
  - **Coverage is view-driven.** A company nobody opens is not read, so clusters are found only among companies
    somebody looked at. That is a selection on what users opened, not on outcomes. It is disclosed here and the
    registered rule is not changed. Whether the store is fresh has **not been verified**: no route on this Mac reads
    insider_trades.
  - The grader now reports its source every run: the newest first_seen, rows and names in the last 7 days, and
    "stale" when the newest row is more than 3 days old. In that case its note begins "no clusters collected: source
    stale since <day>", never a quiet 0.
- **No Kalshi 91-99c maker recorder, deliberately.** 2026-12-08-kalshi-dear-maker-tapes-forward needs four things:
  - a paper resting order at the best bid, written before any later trade is read;
  - live membership of the H9 series and the fee schedule in force at each fill;
  - a per-New-York-day quote sampling rule, registered before the first order;
  - a budget slot in the bets lane.

  Kalshi is a refused host from this Mac, so nothing here can check the stored quotes against the exchange. bets12
  judged this worth a round of its own. For buy ratings it is low value: the cell is a prediction-market queue, not a
  stock rating. Its n stays 0.

## 3. Widened search (2026-12-22-ratings6-dividend-family)

The brief named six areas.

| Area | Decision (registered) |
|---|---|
| Prediction-market prices | Not testable on history. Quotes are stored only from 2026-12-06, and the Becker archive is on the Mac only, with no ticker map. |
| Congress by committee | Already tested: 2026-12-07-congress-trades-history, headline -0.76% (t -2.02), and no sub-test passed. Not re-run. |
| Short-interest changes | Already failed: learn3 SHORT, -0.98% a month (t -3.27) and -2.03% (t -3.39). |
| Dividend initiations and raises | **Tested: four cells** |
| Index additions | No index-change data is stored. |
| Implied vs realised move | Options IV is forward-only, from about 2026-12-04. sig-07 is registered and not run. |

The whole-register family is 623 cells. The bar for a lone survivor is p ≤ 0.00008.

| Cell | Later period after costs (vs SPY) | Gap over any dividend payer that session | Later p | BH-adjusted | Placebo share | Verdict |
|---|---|---|---|---|---|---|
| DIV-INIT-120 (first dividend in two years, 120 sessions) | -3.25% (t -1.38, 47 quarters, 320 events) | -2.34% (t -0.98) | 0.916 | 1 | 0.965 | void |
| DIV-INIT-250 | -1.38% (t -0.28, 44 quarters) | -1.48% (t -0.30) | 0.610 | 1 | 0.81 | void |
| DIV-RAISE-60 (raise of 10% to 100%, 60 sessions) | -0.36% (t -1.03, 175 months) | +0.13% (t 0.40) | 0.849 | 1 | 0.32 | void |
| DIV-RAISE-120 | -0.33% (t -0.49, 171 months) | +0.06% (t 0.11) | 0.687 | 1 | 0.085 | did not survive |

"Void" here is the registered placebo condition: too many shuffled-date paths reached the later t. Every cell is
negative after costs. Before costs, the raises earned about +0.2% at 60 sessions against a cost of about 0.6%.

**Two faults in this run, disclosed. Neither is re-scored, and neither can turn a negative cell positive:**
1. **The earlier period was empty.** It was registered as 1995-01 to 2009-12, and the run scored no event in it, so
   every cell failed its earlier-period condition. The first scored events are 2011-12 (raises) and 2014Q1
   (initiations, which need two years of history). I registered the split without checking where the daily panel's
   stocks begin.
2. **Raises dated before a stock's first stored close were entered on that first close** (scripts/ratings6.mjs
   entryM). The 2011 bucket holds 675 events, most of them at 2011-12. The 60-session mean of that bucket is -0.26%
   and the 120-session mean is -3.22%, so the fault lowers the RAISE-120 figure. Its size without the fault was not
   computed: that would be a re-score.

A corrected rerun would need a new registered study, with a 2012-2018 / 2019-on split and a guard that skips events
before the series begins. I judge it low value. The sizes are near zero before costs, the published effect is much
weaker after 2000, and both faults are recorded here.

## 4. What works, across ratings1 to ratings6

The rounds were signals1 (the first audit, counted here as ratings1), then ratings2 to ratings6. Status as of 2026-12-22:
- **No stock BUY rating has a graded live session.** The first grades land about mid-April 2027 (Best buys and the
  formula at 60 sessions; 5-session Best buys rows from about 12-30).
- **Proven edges: none.**
- **Closest, none proven:**
  - The best-buy formula: +3.1% over 20 sessions against SPY after costs with ties level (learn8). It is judged on its
    live record from about April 2027.
  - The likely-laggard list as names to avoid. As a short it broke under realistic borrow and did not exist before
    2016 (this audit), so its use is as a list to avoid buying, which is what the running forward test grades.
  - Kalshi 91-99c resting orders passed in part on history. They have no forward recorder.
- **Tried and failed: ignore for trading.**
  - learn8's six cells.
  - ratings5's six cells. LAG-SHORT-120 was the nearest, and it is now broken.
  - ratings6's four dividend cells.
  - Earlier registered failures: momentum in every form, published factor sorts, congress trades, short-interest
    change, the pre-holiday session on SPY, the fund timing rule's matched-risk test, the picks engine, likeliest
    winners on Kalshi and Polymarket, NFL and weather models.
- **Edge before costs only:** heavy call buying, Under $10 strongest run, the commodity direction model, B20.
- **Being tested forward:** Best buys, the formula challenger, the Screener records, the Signal card, the
  ratings4 challengers, learn1 ratings, likely laggards (list and short), insider clusters, and about 150 other running
  entries. Most are judged in 2027.

The page's "Every idea we searched for an edge" (src/components/edge-search.tsx, worded by src/lib/ratings5/words.ts)
now reads ratings6's results file:
- the attack's breaks are on the LAG-SHORT-120 line;
- the four dividend cells are under "Tried and failed";
- the laggard short's forward reading is under "Followed forward only".

The headline is computed: "16 ideas tested on past prices after costs, none survived."

**Owner question: none.** No survivor's forward test has passed. None has graded anything.

## 5. For the integrator: dry runs after deploy

Inside the window, with the cron secret:
- `/api/jobs?mode=ratings6-lag-short-grade&dry=1` should print `ok: true`. The note should say 0 lists graded, the
  first due in 2027, and nothing is written. Outside the window it answers 409.
- `/api/jobs?mode=ratings6-insider-grade&dry=1` should print `ok: true` and
  `source: { newestFirstSeen, rowsLast7Days, namesLast7Days, stale }`.
  - The cluster count is that of clusters fired after 2026-12-22, likely 0 to a few on the first run. labelled
    should be 0, because no 20-session label can exist before about 2027-01-22.
  - If stale is true, the note begins "no clusters collected: source stale since …". Please report that line. It is
    the first live check of the Form 4 store's freshness.
- learn2-laggards.yml will then call both without dry=1 at 23:33 and 13:33 UTC. 200 or 409 is accepted.

## 6. Not verified, and left

- **Not verified:**
  - The insider store's freshness and coverage (no route here reads insider_trades).
  - Both graders against the live database. They are tested on pure parts and made-up rows only, and the server parts
    are typechecked by CI only.
  - How far survivorship moves any figure: the survivor measure has no SPY series.
  - The forward-record counts are one read at 19:00:10Z. Rows written after it are not counted.
- **Left:**
  - coverage-spike-day has no grader at all (a media record, not a buy rating). It needs its own grader, written against its registration.
  - BH at judging time for both forward graders (integrator, as for ratings5).
  - The Kalshi maker recorder (its own round).
  - A corrected dividend study, only if someone thinks it worth a registration (section 3).
  - changelog.ts (integrator).

## 7. Deliberately skipped as low value

- A corrected rerun of the dividend family: near-zero effect before costs; the faults are disclosed.
- The Kalshi 91-99c recorder: not a stock rating; needs its own round and a host this Mac may not contact.
- The congress-by-committee and short-interest areas: already tested and failed. Re-running them would add cells, not
  information.
- A dry-run route naming a SPY series for the attack's survivorship: no SPY series is stored in the survivor stores,
  and the attack is stated as survivors-only.
- Exchange-level splits for A6: exchanges are not in the export.

## 8. Changelog lines (for the integrator; kind, English, one per line)

- model: The likely-laggard short, our nearest miss, was attacked with ten checks written down first; it broke under realistic borrow costs and did not work before 2016, so it stays "did not survive".
- data: Four dividend ideas (first dividends, raises of 10% or more) were tested after costs against the whole register's false-discovery check; none survived.
- feature: The likely-laggard lists are now also read as a short, forward, against random names of the same day; the first result is due in mid-2027.
- feature: The insider-buying clusters record now has its grader, which says when the SEC Form 4 store behind it is stale instead of showing zero.
- fix: What works lists the attack's breaks and the dividend results from the run's own file.

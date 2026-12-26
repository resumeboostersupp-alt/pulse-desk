# bp1: beat the price, round 1 of 20 - the full audit (2026-12-26)

Owner, 2026-12-26: "Can we do 20 rounds on beating the price. Do a full audit then upgrade weaknesses". This round
builds no model, registers nothing and changes no record. Its ranked list (section 7) is the plan for bp2 to bp20.
Focus gap: G1 (our own registered chances beat the market price, out of sample). Not advice: no orders, no sizing.

## What was read

| Read | When (UTC) | Notes |
|---|---|---|
| The whole `estimates` table through the read-only backup route (`/api/jobs?backup=page&table=estimates`, cron secret) | 2026-12-26 14:00:11 to 14:01:36, inside the :00-:09 window; the clock was checked before every page | 20 pages, 98,187 rows, kept outside the repository |
| research/register.json (562 entries), every models1-8 and weak1-8 audit, the 12-02/12-08 model audits, the beat-the-crowd plan, the weather-bias note, the models6-9 summary, the edge ledger | | read only |
| The Props and Weather code paths (props.functions.ts, props.ts, ledger.server.ts collectCrowd) | | read only |

Not done: no outside host, no refused host, no browser, nothing written to the store, no workflow started, no
registration. No registered forward challenger's outcome was read (oursNws, oursObs, oursEns, oursInj, oursInj2, the
late rows, Best bets, Polymarket picks, the props-book pairs and the props gate's exam units are counted only). The
props gate's exam rows were filtered out by phase before any outcome was touched; only LEARN units (weeks 9-12, the
gate's own fit set, already used by models7) were read for section 4.

Scripts (offline, on the exported rows): `research/bp1/inventory.py` (the scores, the Murphy split, the disagreement
table, the encompassing regression and a leave-one-day-out blend) and `research/bp1/disagree.py` (where the gap sits).
Both reproduce models1's registered inventory to the digit on the 12-25 export (Props 0.2173 / 0.2089 on 3,596 rows;
Weather 0.1228 / 0.1006 on 980), so the 12-26 figures below use the same rules: first made row per ticker, graded,
0 < price < 1; t is the mean paired Brier difference clustered by due UTC day (CR1); ten equal-width bands for the
Murphy split. Every figure in sections 2 to 4 is descriptive and in-sample; none is a verdict.

## 1. Inventory: every place the site makes its own chance or pick against a price

| Product (tab) | Our chance | Register entries / versions | Rows graded (12-26 14:00Z) | Ours vs price (Brier, gap with 95% CI, day-clustered) | Calibration (REL ours / price; RES ours / price) | Status |
|---|---|---|---|---|---|---|
| **Props** (Kalshi NFL player yards / receptions) | props.ts propChance (box-score history, count + Normal blend) + logit recalibration a -0.193, b 0.836 fitted 11-30 | 2026-12-02-props-model-gate; challengers weak3 per-stat recal, weak4 injury v1, models3 late v1, models5 v2 + late v2, src4 Sleeper | **3,596** on 15 due days (886 first rows waiting) | **0.2173 vs 0.2089; +0.0085 [+0.0020, +0.0150], t 2.6**; log loss 0.624 vs 0.601 | REL 0.0028 / 0.0030; RES **0.0299 / 0.0383** | trails the price; beats the base rate (0.2458) |
| **Weather** (Kalshi daily high / NYC low ranges) | weather.functions.ts: Open-Meteo blend + 21-day station shift, Normal over each range | 2026-12-14-weather-correction-cli-forward; challengers weak3 sharpened k 0.65, weak4 wx-obs-v1, models1 wx-nws-v1, models2 station-shifted voices, models3 wx-ens-v1, models4 obs-trail read | **1,051** on 27 due days (54 waiting) | **0.1229 vs 0.0997; +0.0232 [+0.0137, +0.0328], t 4.8**; log loss 0.387 vs 0.315 | REL 0.0025 / 0.0006; RES **0.0168 / 0.0378** | trails on every station and every day but 4 of 27 |
| Props gate (volume model stacked on the T-6h price) | gate-v1 (models7), b frozen 0.06768 | 2026-12-02-props-model-gate (+ models7 freeze, models8 exam reader, src4/src5/src6 amendments) | LEARN 1,876 (fit set); exam units exist (28 graded) and were not read | not scored until after the Super Bowl (2027-02-16) | | expected NOT to pass (models7's own expected answer) |
| Props vs sportsbook (Bovada, power de-vig) | not ours: the book's chance | 2026-12-02-props-sportsbook-line | 23,973 props-book rows graded; not read (decided at 1,500 units or 2027 week 8) | models9's 12-14 descriptive read: book minus crowd +0.0002 (SE 0.0009) on 383 | | running |
| Props usage and matchup agree | agree-v1 | 2026-12-07-props-usage-matchup-forward | 1,092 | not ours vs price (a nudge test); models1: 0.2408 vs base 0.2507 | | running |
| Weather forward voices (NWS, NBM, HRRR at 17Z) | each voice's Normal(centre, 2.5) | 2026-12-02-weather-forward-nbm; models2 station-shift | 586 | models1: HRRR said 47% happened 14% (+2.8 F cold), NBM +1.2 F cold | | judged at 300 station-days |
| Economy "Our pick" | the named outside source's chance | 2026-12-02-our-pick-rule; 2026-12-24-models1-economy-no-copied-pick | 17 first rows with a source, 0 graded | too few | | dark in practice |
| Climate (monthly temperature / rain) | climate reader; weak4 / weak7 rain versions | weak4-rain-month, weak7-rain-normals (2027-06-30) | 30 (11-30 and 12-01 only) | 0.1189 vs 0.0640, too few | | **our Climate chance has not been written since 2026-11-29** (51 first rows since, none with ours; cause not checked) |
| Politics | outside sources only | our-pick-rule | 0 of 32 first rows carry a chance | none | | no view of its own (by design) |
| NFL games (likelier team) | **the price itself** (the line's favourite) | 2026-12-07-sports-exchange-favourites-forward; nfl-game-model-forward / anchored (2028-01-10) | 53 | not an own chance | | frozen own model lost on history: log loss 0.6335 vs market 0.6089 on 2,219 games |
| Bitcoin 15 minutes | btc-estimate.ts pAbove, written about 7 min before the close | 2026-12-12-m5-btc15-forward; **2026-12-13-m5-btc15-vs-exchange-forward** | 1,345 | **cannot be scored: no exchange quote is stored on any btc15 row** (fields: low, mid, high, line, side, price, pAbove, secondsLeft) | calibrated vs outcomes (models9: said 58.1, happened 57.5) | the registered test against the exchange can never pair as built |
| Polymarket / Kalshi picks; Best bets (outside view) | betsmodel references; outside sources | 2026-12-08-picks-bets-forward; 2026-12-12-bestbets-outside-forward (both judged 2027-06-30) | 9 and 14 graded; not read | forward, money after fees | | running |
| Price-only corrections (favourite-longshot, shrink, stretch, bands) | a correction of the price | better-than-price, polymarket-shrink, kalshi-longshot-fills, h9 maker, likelier-side, bets7/8 v2-v3, favourite-longshot-bands-forward (2027-06-30) | | every history version did not pass or flipped sign by period | | not ours by the owner's rule unless a registered pass |
| Stock lists vs SPY (Best buys, Opportunities, squeeze, explosive / commodity direction) | each list's rule | sig track entries | 0 graded sessions (first Best buys grade after the 12-30 close; Picks 01-04) | n/a: a return test, not a Brier test | | history: no direction edge after costs (direction AUC 0.53; commodity 10-session direction does not survive the whole-register correction) |

No arbitrage record exists in the store (no kind writes one).

### 1a. Where ours is worse (Props, 3,596 rows)

| Cut | Rows | Ours | Price | Gap (t) |
|---|---|---|---|---|
| receiving yards | 1,859 | 0.2106 | 0.2078 | +0.0028 (1.4) |
| rushing yards | 1,003 | 0.2010 | 0.1886 | +0.0124 (1.8) |
| receptions | 734 | 0.2567 | 0.2391 | +0.0176 (2.4); REL **0.0163** vs 0.0022, RES 0.0096 vs 0.0132 |
| price under 0.10 | 481 | 0.0708 | 0.0652 | +0.0056 (3.2) |
| price 0.10 to 0.25 | 517 | 0.1745 | 0.1796 | **-0.0051 (-1.0): ours better** |
| price 0.25 to 0.40 | 497 | 0.2344 | 0.2339 | +0.0005 (0.1) |
| price 0.40 to 0.60 | 1,826 | 0.2611 | 0.2468 | +0.0143 (3.0) |
| price 0.60 and up | 275 | | | +0.012 to +0.023 |
| written 120 h or more before the close | 2,298 | 0.1995 | 0.1959 | **+0.0036 (0.9)** |
| written 72 to 120 h before | 940 | 0.2450 | 0.2313 | +0.0136 (1.7) |
| written 48 to 72 h before | 358 | 0.2596 | 0.2331 | +0.0265 (3.9) |
| halves by due day | 1,327 / 2,269 | | | +0.0064 (2.5) / +0.0097 (1.8) |

Three Sundays (12-08, 12-15, 12-22) hold 2,763 of the 3,596 rows: the Props sample is closer to four slates than to
15 independent days.

### 1b. Where ours is worse (Weather, 1,051 rows)

Every station trails: Chicago +0.0343 (t 2.4), Miami +0.0294 (2.0), NYC low +0.0248 (3.0), Los Angeles +0.0227 (2.2),
Boston +0.0194 (1.7), Austin +0.0175 (1.6), Washington +0.0143 (1.9). Every price bucket trails (+0.008 under 0.10 to
+0.15 at 0.60 to 0.75). 1,009 of 1,051 rows were written 36 to 48 h before the close, so horizon cannot be split.
Ours says 0.5 or more on 14 rows; the price does on 85 (and is right: 0.54 to 0.70 happened). Our ranges are flat
because our centre is far off (models1: 1.72 F against the price's 1.28 F), not because the spread is mis-set
(widening made Brier worse, models1).

## 2. Diagnosis: why we trail

### 2a. The price already contains everything ours knows (encompassing)

Fitted on all graded rows: outcome ~ a + bP x logit(price) + bO x (logit(ours) - logit(price)). bO > 0 would mean ours
carries information the price lacks. Standard errors are day-block jackknife.

| Group | bP | bO (SE) | t | Leave-one-day-out blend of ours into the price |
|---|---|---|---|---|
| Props | 0.99 | 0.16 (0.17) | 1.0 | weight 0.15 chosen; gain over the price -0.0002 (t -0.4) |
| Props, receiving yards | 1.02 | 0.29 (0.15) | 1.9 | |
| Props, rushing yards | 1.00 | 0.08 (0.26) | 0.3 | |
| Props, receptions | 0.94 | 0.00 (0.21) | 0.0 | |
| Weather | 1.12 | 0.02 (0.09) | 0.2 | weight 0 on every held-out day |

Reading: **for Weather, ours adds nothing the price does not already hold** (the blend picks weight zero on every
day). For Props, ours adds little and unreliably; receiving yards is the only stat with a hint (t 1.9, in-sample).
This agrees with models8's held-out pooled read ("move ours toward the price": t 1.96 against a bar of 2.0, did not
pass). The blend is a diagnostic only: a chance that reads the price is never "ours".

### 2b. The gap sits almost entirely in the rows where the price is far from ours

| Group | Rows | Ours at least 0.12 BELOW the price | Ours at least 0.12 ABOVE | Within 0.12 |
|---|---|---|---|---|
| Props | 3,596 | 443 rows (12%): **94.5% of the gap**; said 0.31, price 0.51, happened 0.53 | 590 rows (16%): 3.4% of the gap; said 0.51, price 0.33, happened 0.42 | 2,563 rows (71%): 2.1% of the gap; at parity |
| Weather | 1,051 | 157 rows (15%): 57.8%; said 0.23, price 0.47, happened 0.52 | 165 rows (16%): 35.5%; said 0.32, price 0.11, happened 0.10 | 729 rows (69%): 6.7% |

By disagreement size, Props is at parity below 0.12 apart (gaps -0.0005, -0.0010, +0.0023, all |t| < 1) and loses
heavily at 0.20 or more apart (316 rows, +0.0812, t 6.2). Weather is the same from 0.12 apart (+0.05 to +0.09).

Reading for Props: **the loss is the price seeing a bigger role than the box scores show** (a teammate out, a
starter returning, a promotion), and ours, built only from the player's own past games, does not. When ours is the
more optimistic side, the truth falls between the two (0.42 between 0.51 and 0.33), so ours is not badly wrong there.
Reading for Weather: the price's centre is right and ours is off by 2 F or more on a third of station-days; both
directions lose.

### 2c. Stale and static inputs

- Ours does not move between writes: 5,940 of 6,042 repeat Props rows of the same contract (98%) carry an identical
  chance, while the price moves (median 1 cent, 90th percentile 3.5 cents). Ours is a function of the season record
  and the threshold only.
- The first row of a contract wins and is written at the 00:08Z ledger, mostly 120 h or more before the close: that
  is where ours is closest to the price (+0.0036, t 0.9). Later-written rows lose more (+0.0265 at 48-72 h): the price
  gains news, ours does not. models4: the price 120 h out already beats ours by 0.0092; Kalshi's own quote gains
  0.0024 from 36 h to 2.5 h.
- The season record's staleness (stuck at week 12 from 12-01 to 12-20) cost 0.0026 (models1); fixed by nfl2's copy;
  current-record rows still trail (+0.0064, models4).
- Weather: forecast 37-60 min old and the station shift 147-300 min old at the write (models1); a later write hour
  does not explain the centre gap (models2).

### 2d. Calibration: small overall, large for receptions

- Props overall: REL 0.0028 vs 0.0030: calibration is not the gap. But **receptions** REL 0.0163 vs the price's 0.0022:
  most of receptions' +0.0176 gap is calibration. Ours is too spread out on receptions (said 0.13, happened 0.34; said
  0.66, happened 0.48). weak3's per-stat recalibration (receptions c 0.68) is the registered fix (forward, 2027-02-15).
- Ours under-says yes by 3.5 points (t 3.0 by day); the price by 4.5 points (t 4.5). This is not a stable bias of the
  price: on the gate's LEARN units (weeks 9-12, T-6h, 1,792 units) the price OVER-said yes by 1.7 points (SE 0.5, 4
  weeks). Do not build on a "yes is underpriced" idea.
- Weather: REL 0.0025 vs 0.0006: ours is over-confident in the 40-60 band (said 0.44, happened 0.34), about 0.002 of
  the 0.023 gap.

### 2e. Murphy split, both groups (ours / price)

| | REL | RES | UNC | Brier |
|---|---|---|---|---|
| Props | 0.0028 / 0.0030 | 0.0299 / 0.0383 | 0.2449 | 0.2173 / 0.2089 |
| Weather | 0.0025 / 0.0006 | 0.0168 / 0.0378 | 0.1375 | 0.1229 / 0.0997 |

Props: resolution is 78% of the price's; Weather: 44%. **The gap is resolution: information, not shape.**

### 2f. Sample size and the whole-register bar

The register-wide correction counts about 500 cells (m6-register-fdr: 214 scored cells, 286 unscored at p = 1). A
lone new pass must reach a BH-adjusted p at or below 0.05, i.e. a raw p near 1e-4, about **t 3.7 to 3.9**. Scaling the
current day-clustered errors (Props SE 0.0033 on 15 due days, Weather 0.0049 on 27):

| To show ours BEATS the price by | Props due days, t 2 / t 3.8 | Weather due days, t 2 / t 3.8 |
|---|---|---|
| 0.003 | 73 / 262 | 288 / 1,040 |
| 0.005 | 26 / 94 | 104 / 374 |
| 0.010 | 7 / 24 | 26 / 94 |

About 13 more Props due days remain before the Super Bowl (weeks 17-18 and the playoffs), about 28 in all. **No Props
or Weather "beats the price" verdict that survives the whole register is reachable this NFL season unless ours turns
an 0.0085 deficit into a 0.010 surplus.** Challenger-against-ours tests (paired with our own chance, so far less
noisy) are reachable: models1's wx-nws-v1 showed a 0.0025 gain at t 2.0 on 137 station-days.

## 3. The ceiling: where beating the price is possible, and where it is hopeless

| Product | Verdict | Evidence |
|---|---|---|
| Weather, day-ahead ranges | **Hopeless with free model output.** The price encompasses ours (bO 0.02, SE 0.09); the best price-free centre we have built (wx-ens-v1, shifted voices + NWS) misses by 1.57 F against the price's 1.18 F (models3); every station, every bucket, 23 of 27 days trail. Realistic target: halve the gap. | 2a, 1b, models1-3 |
| Weather, settlement-day ranges with the observed high so far | **Possible but untested.** The only weather idea where we could hold information the price is slow to use. Registered 12-08 twice (sig-13 intraday observed; s4 observed-in-reference), never run: there are no same-day rows. Honest prior: small, because weather traders watch METARs. | register |
| Props, overall | **Parity is plausible; a register-surviving win this season is not.** At parity on 71% of rows (within 0.12 of the price) and on early-written rows; 94.5% of the loss is role news the price has. Fix that and ours could tie; beating by 0.01 would need information the sportsbooks lack. | 2b, 2c, 2f |
| Props, rows where ours is above the price | **The one place both carry information** (truth between the two: 0.42 vs 0.51 / 0.33). Not a pick: in-sample, and acting on it reads the price. | 2b |
| Props, receptions | **A fixable calibration fault**, worth about 0.012 on receptions (about 0.0025 overall). | 2d |
| Bitcoin 15 minutes | **Unmeasured; expected hopeless.** Written about 7 minutes before the close, when the exchange's quote tracks the spot. The registered comparison has no quote to pair. | 1 |
| NFL games | **Hopeless with free data**: market 0.6089 vs model 0.6335 log loss on 2,219 games; "ours" today is the price. | nfl-game-model-history |
| Economy releases | **Unknown; thin markets and official nowcasts make it the most plausible non-sports niche**, but 17 own rows and 0 graded, and on history the Cleveland nowcast was 8.9 points off. | 1, model-audit-12-02 |
| Price-only corrections (favourite-longshot, shrink, stretch, longshot fills) | **Refuted on history** (all did not pass or flipped sign around May 2025); one forward test judges 2027-06-30. Not ours by rule. | register |
| Politics, Climate | No own chance (Politics, by design); Climate's writer silent since 11-29. | 1 |

## 4. Ideas already tried or refuted (do not re-propose)

Registered and lost or did not pass: better-than-price corrections (stretched, banded, by category); Polymarket shrink
(t -0.80); Polymarket cheap yes; Kalshi longshot fills (sign flips by period); H9 maker 91-99c (passed in part, BH
0.23); likelier side a day out (taker -9c, t -4.3); bets history edge v2/v3 and time decay; outside-view base-rate
ladders (0 of 12 cells); bet-story stance trade (-4.68c, t -3.20); weather corrected pick vs the crowd's pick (LOSES,
t -3.99 / -3.27); weather bias correction vs the crowd (lost, t -9.2 / -6.1; passed only vs uncorrected); isotonic
weather calibration (t 0.69); models8 shrunk Platt recalibration of ours (t 0.37) and of btc15 (t -1.34); models8
"move ours toward the price" (t 1.96 vs 2.0, BH 0.69); free-data NFL game model (log loss 0.6335 vs 0.6089).

Refuted in-sample on stored rows, never registered (rightly): Props recency half-life 4/6, current team only, usage
(targets x catch rate), home/away, opponent defence, usage trend, strikes listed (models1, models4); Weather
inverse-variance voice weights, a wider spread, spread widened by voice disagreement, shifting the NWS figure,
adding our centre to the voice mean, a later write hour as the cause (models1-6); stale inputs as the cause of the
Props gap (weak2: lag 0 still +0.0059).

New this round, descriptive (do not register): **"act only where we disagree most"** is refuted on current rows (Props
0.20+ apart +0.0812, t 6.2; Weather 0.12+ apart +0.05 to +0.09); **a leave-one-day-out blend of ours into the price**
gains nothing (Props -0.0002, Weather weight 0); **"Props yes is underpriced"** reverses between weeks 9-12 at T-6h
(-1.7 points) and December (+4.5).

Registered and still running (judged later; do not duplicate): wx-nws-v1 (2027-02-15), wx-obs-v1 (02-15), weak3
sharpened k 0.65 (02-15), weak3 per-stat Props recal (02-15), weak4 injury v1 / models3 late v1 / models5 v2 and late
v2 (02-15), models8 pooled forward (02-15), the props gate (02-16), wx-ens-v1 (02-28), station-shifted voices
(03-31), obs-trail read (01-20), current-record read (01-12), Sleeper drop list, sportsbook line (1,500 units),
usage/matchup (400 units), role news (150 events), btc15 vs exchange (500 pairs, cannot pair), favourite-longshot
bands and late favourite drift (2027-06-30), picks and Best bets (2027-06-30), NFL game model and anchored (2028-01-10).

Registered, never run: sig-01 (corrected bucket chances vs price at 18:00 local), sig-05 (5+ book consensus vs the
exchange, game winners), sig-08 (longshot by category and horizon), sig-13 and s4 (settlement-day observed high),
devig two-way NFL history.

## 5. What the data says to do (summary)

1. Props: give ours the role information the price has (teammate out, last games' snap and target share), price-free.
2. Props receptions: fix the shape (calibration), price-free.
3. Measure cheaply: one read-only route instead of a 98,000-row export each round.
4. Weather: stop expecting a day-ahead win; keep the registered challengers writing; test the settlement-day niche.
5. Put the missing yardsticks in place (btc15's exchange quote; Climate's silent writer; Economy's 17 rows).

## 6. Owner questions

1. **Sportsbook lines as an input to our own Props chance.** Props trails because the price knows role news; the
   sportsbooks are where that news shows first. The models rounds dropped a sportsbook blend because "it is a price".
   Does that stand? (If yes, our Props chance can at best tie; if no, the result is no longer independent of a price
   and would be labelled so.)
2. **Game-line implied team points** (a price) are inside gate-v1. May a price-free "ours" use them, or must ours stay
   box-score only?
3. **A settlement-day Weather write** (about 13:00 local, the observed high so far) for sig-13 / s4: one more Weather
   board read per station-day on hosts the server already reads. Yes or no?
4. **The Kalshi 15-minute Bitcoin quote stored on btc15 rows**, so the registered 12-13 comparison can pair: one more
   exchange read per window from the server. Yes or no?
5. **NOAA's NBM station text (percentiles per station)** would be a new host. Weather's centre is the whole gap and
   this is the best free centre we know of. May a later round ask for it (one read a day)?
6. **What counts as success for the track.** With the whole-register bar (about t 3.8), a "beats the price" verdict is
   out of reach this season. Is "a registered challenger beats our current chance" (closing the gap) the milestone you
   want reported each round?

## 7. Ranked weakness plan for bp2 to bp20

Expected gains are on the Brier gap to the price (Props 0.0085, Weather 0.0232); "vs ours" is the challenger test's
cell. Every test: registered before its code and before any outcome; expected answer first; BH across the whole
register; never reads the price into our chance; no re-score of any entry.

| Rank | Round | Weakness | Expected gain | Data needed | Registered test (pass bar; sample) | Cost |
|---|---|---|---|---|---|---|
| 1 | bp2 | **Props role blindness**: 94.5% of the gap is rows where the price is 0.12+ above ours | recover 25-50% of that loss: gap -0.002 to -0.004 | nflverse weekly snaps, targets, carries (already read by nfl2 / nfl-injury-benefit; no new request); the stored injury report (weak4 / models5 v2 team-week rule) | props-role-v1: share of the last 2-3 games' snaps / targets / carries plus the injured teammates' share handed out, written as `oursRole` on every Props crowd row. Vs ours: mean d > 0, t >= 2 by due day, both halves > 0, >= 2,000 rows on >= 10 due days; secondary cell the "price above ours by 0.12+" rows. Read on or after 2027-02-16 (after the gate decides, so no exam-week outcome is read early) | medium (one builder; ledger write + suite) |
| 2 | bp2 or bp3 | **No cheap scoreboard**: every round exports 98,000 rows (about 80 MB) to score two groups | none directly; every later round reads one route; fewer heavy DB reads | stored rows only | read-only `?mode=bp-scoreboard` (window only): this audit's tables (ours vs price with CI, Murphy split, disagreement shares, by stat / station / bucket / hours), never a forward challenger's outcome; unit-tested against inventory.py's numbers on a fixture | low |
| 3 | bp3 | **Receptions shape** (REL 0.0163 vs 0.0022) | about +0.012 on receptions, +0.0025 overall | stored rows; season file | already registered: weak3 per-stat recal (02-15). New: the models6 plan's refit read on current-record rows (on or after 01-12), plus props-count-v1 (negative binomial on targets x catch rate for receptions, gate-v1's tail) as a forward challenger vs ours; bar as rank 1, >= 800 receptions rows | low-medium |
| 4 | bp4 | **Ours is static and written once** (98% of repeat rows identical; first row wins 120 h out) | indirect: the late versions (v1/v2) are the registered tries; make them speak | stored injury reads | none new: verify props-inj-late2 rows on 12-27 and every game day (>= 80% of rows), and that v2 agrees with v1 where both speak (models5's plumbing bar) | low |
| 5 | bp5 | **Weather challengers silent** (wx-nws 52 rows, wx-ens 0 until the 12-26 fix) | keeps the only registered Weather tries alive (each expected 0.001-0.003 vs ours) | none | none new: models5-check / models8 read on the 12-27 ledger: nws and ens on >= 80% of rows; Boston / Miami NWS reasons | low |
| 6 | bp6 | **Weather centre**: 1.72 F vs 1.28 F; our Open-Meteo grid is not station-calibrated | centre to about 1.4-1.5 F: gap -0.005 to -0.010 (still behind the price) | NBM station percentiles (new host: owner question 5) | wx-nbm-station-v1 vs ours, >= 300 station-days on >= 30 days, t >= 2, both halves; expected: helps vs ours, still trails the price | medium; owner-gated |
| 7 | bp7 | **Settlement-day niche untested** (sig-13 / s4) | unknown, prior small (0 to 0.01 on same-day rows) | a same-day write (owner question 3); METAR already read by wx-obs | run the registered sig-13 / s4 as written (n >= 300-400 station-days per half); no new entry | medium; owner-gated |
| 8 | bp8 | **btc15 has no price to beat** | measurement only; expected: the exchange better | the Kalshi 15-min quote at the write (owner question 4) | the registered 2026-12-13-m5-btc15-vs-exchange-forward as written (500 pairs) | low; owner-gated |
| 9 | bp9 | **Climate chance silent since 11-29** (G4) | restores a scored group (thin markets: 0.1189 vs 0.0640 on 30 rows says ours is far off) | stored rows; the climate reader | find and fix the writer (failing test first); no verdict change | low |
| 10 | bp10 | **Economy own chance on 17 rows** | unknown; the most plausible non-sports niche | the named sources already read | count why rows carry no source (20 s budget, source silence); then a forward read, ours vs price, >= 300 rows | low-medium |
| 11 | bp11 | **Props gate-v1 is not tried as a price-free "ours"** | if gate-v1's volume model is better than box scores (its 2025 check: 0.2153-0.2348 vs 0.25), gap -0.002 to -0.004 | frozen gate-v1 (no new data), its game term off unless owner question 2 says yes | gate-v1-free vs ours, forward, read on or after 2027-02-16; bar as rank 1 | low (model exists) |
| 12 | bp12 | **NYC low** (worst Weather t, 3.0): the low can be set at the day's edges | small, station-specific | stored rows, CLI reports | descriptive first (when the low was set vs our centre), register only if a held-out half agrees | low |
| 13 | bp13 | **Over-confidence in Weather 40-60** (said 0.44, happened 0.34) | about 0.002 | stored rows | already covered by weak3 k 0.65 (02-15); no new entry | none |
| 14 | bp14 | **Props intercept** (ours under-says yes by 3.5 points; unstable across periods) | about 0.001 | rows to 01-12 | folded into rank 3's refit read; no separate entry | none |
| 15 | bp15 | **sig-01** (corrected bucket chances at 18:00 local vs price) never run | expected NO EDGE (2a) | stored forward-voice rows | run as registered or record it as superseded by wx-ens-v1 (procedural amendment, no outcome read) | low |
| 16 | bp16 | **sig-05** (5+ book consensus vs exchange, game winners) never run | tells whether books beat Kalshi at all: the ceiling for any book-informed ours | an odds source the site already reads (no new host) | as registered (600 per half per exchange) | medium |
| 17 | bp17 | **devig two-way NFL** never run | tiny (power vs plain differ about 1.2 points on lopsided lines) | games file on hand | as registered | low |
| 18 | bp18 | **The 01-12 / 01-20 registered reads** (current-record Props, obs trail) | verdicts, not gains | stored rows | as registered | low |
| 19 | bp19-bp20 | **Judge days** (02-15 to 02-28: wx-nws, wx-obs, weak3 x2, injury versions, models8 pooled, the gate, wx-ens) | the verdicts that decide what "ours" becomes | stored rows | as registered; one round per batch; no bar moved | low each |

Deliberately not on the list (refuted or not ours): "act only where we disagree by > x" (refuted, section 4);
"blend with the price" (tried: models8 pooled did not pass; this round's blend gains nothing; its forward version is
judged 02-15); any price-only correction (favourite-longshot work judges 06-30); a "yes is underpriced" rule (reverses
by period).

## 8. Not verified

- The causes in 2b are inferred from where the loss sits (price above ours by 0.12+), not from reading role news row
  by row: no injury or snap data was joined to the rows this round.
- Encompassing standard errors are day-block jackknife on 15 (Props) and 27 (Weather) days; Props' effective sample
  is nearer four slates, so every Props t here is optimistic.
- The 886 ungraded Props first rows (12-25 to 12-29 games) are not in any figure.
- Why the Climate chance stopped after 11-29 was not checked.
- The day counts in 2f assume future days look like these; a busier Sunday shrinks the error less than a new day.
- Nothing here was run on the deployed server; every figure is from one export read at 14:00-14:01Z.

## 9. Checks

- `inventory.py` reproduces models1's registered inventory on the 12-25 export exactly (Props 3,596 rows, 0.2173 /
  0.2089, t 2.58; Weather 980 rows, 0.1228 / 0.1006, t 4.31).
- No src file changed; no test, migration, route or schedule added. The personal-information grep on this folder: 0
  hits.

## Changelog lines

- data: A full audit of where our own chances stand against the exchange price says the Props gap sits almost entirely in rows where the price sees a bigger role than a player's own past games show, and that the Weather price already holds everything our forecast knows, so the next rounds go after role news and the forecast's centre first.

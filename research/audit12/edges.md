# audit12 section C: every registered test with a ledger row (468), its verdict and forward-record state

Generated 2026-12-23 ~04:15Z from research/register.json + src/lib/test-ledger.ts verdictFor (the same reader the pages use) and the daily check stored 2026-12-22T20:00Z (kv daily-health, its forward-record items). `judge hint` is the latest date written in the entry after its registration day (a heuristic; settle rules by count are not dates). `records` are the estimate kinds the entry's text names, with their daily-check level. Nothing here re-scores or changes a verdict.

Verdict counts: running 175, did not pass 109, not yet run 76, descriptive record 35, passed in part 31, passed 18, void 13, too few to tell 10, withdrawn 1

| register id | verdict | results file | judge hint | records named (daily level) |
|---|---|---|---|---|
| 2026-11-30-published-signals | did not pass | src/lib/signal-results.ts |  |  |
| 2026-11-30-likelier-side | did not pass | src/lib/bets-backtest.ts |  | crowd:amber |
| 2026-11-30-fund-entry-exit | did not pass | src/lib/fund-timing-results.ts |  | entry:green exit:green |
| 2026-11-30-pullback-repeat | withdrawn | (forward/register) |  | entry:green |
| 2026-11-30-pullback-corrected | did not pass | src/lib/pullback-repeat-results.ts |  | entry:green |
| 2026-12-01-short-horizon-signals | did not pass | src/lib/short-signal-results.ts |  | pick:green |
| 2026-12-01-bet-trend-attention | did not pass | src/lib/bet-trend-results.ts |  | crowd:amber |
| 2026-12-01-better-than-price | did not pass | src/lib/calibration-results.ts |  |  |
| 2026-12-01-polymarket-shrink | did not pass | src/lib/shrink-results.ts |  |  |
| 2026-12-01-polymarket-cheap-yes | did not pass | src/lib/cheap-yes-results.ts |  |  |
| 2026-12-01-cheap-yes-forward | running | (forward/register) | 2026-12-02 |  |
| 2026-12-01-field-coherence | did not pass | src/lib/field-coherence-results.ts |  |  |
| 2026-12-01-turn-of-month | did not pass | src/lib/turn-of-month-results.ts |  |  |
| 2026-12-01-derisking-matched-risk | did not pass | src/lib/matched-risk-results.ts |  |  |
| 2026-12-01-lowvar-alpha | did not pass | src/lib/lowvar-results.ts |  |  |
| 2026-12-01-accuracy-audit | did not pass | src/lib/accuracy-results.ts |  | entry:green |
| 2026-12-01-below-line-swing | did not pass | src/lib/below-line-swing-results.ts |  | exit:green |
| 2026-12-01-check-flip-chance | did not pass | src/lib/flip-chance-results.ts |  |  |
| 2026-12-01-volshare-episodes | too few to tell | src/lib/volshare-results.ts |  |  |
| 2026-12-01-cut-winners | did not pass | src/lib/cut-winners-results.ts |  | entry:green exit:green |
| 2026-12-01-deep-break-exit | too few to tell | src/lib/deep-break-results.ts |  | entry:green exit:green |
| 2026-12-01-trend-age | did not pass | src/lib/trend-age-results.ts |  | exit:green |
| 2026-12-01-ten-month-fresh-markets | did not pass | src/lib/fresh-markets-results.ts |  |  |
| 2026-12-01-century-trend-yearly | void | src/lib/century-trend-results.ts |  | entry:green exam:green |
| 2026-12-01-walkforward-family | did not pass | src/lib/walkforward-results.ts |  | entry:green exam:green exit:green |
| 2026-12-02-outside-forward | running | (forward/register) | 2026-12-02 | crowd:amber entry:green game:green pick:green |
| 2026-12-02-kalshi-longshot-fills | did not pass | src/lib/kalshi-fills-results.ts |  | entry:green |
| 2026-12-02-weather-bias-correction | passed | src/lib/weather-bias-results.ts |  | crowd:amber |
| 2026-12-02-archive-calibration-atlas | descriptive record | src/lib/archive-atlas-results.ts |  | entry:green game:green |
| 2026-12-02-archive-discover-confirm | did not pass | src/lib/archive-discover-results.ts |  | entry:green |
| 2026-12-02-archive-same-question | did not pass | src/lib/archive-same-question-results.ts |  | entry:green game:green |
| 2026-12-02-swing-size-forecast | passed in part | src/lib/swing-size-results.ts |  | exam:green |
| 2026-12-02-range-calibration | passed in part | src/lib/range-calibration-results.ts |  | entry:green exam:green |
| 2026-12-02-options-implied-swing | did not pass | src/lib/options-swing-results.ts |  |  |
| 2026-12-02-portfolio-comovement | did not pass | src/lib/portfolio-comovement-results.ts |  | model-portfolio:green |
| 2026-12-02-xasset-swing-within | void | src/lib/swing-within-results.ts |  | pick:green |
| 2026-12-02-xasset-flip-recal | void | src/lib/flip-recal-results.ts |  | entry:green factor:green |
| 2026-12-02-xasset-comovement-record | descriptive record | src/lib/comovement-record-results.ts |  | entry:green |
| 2026-12-02-xasset-comovement-discover-confirm | passed in part | src/lib/comovement-search-results.ts |  | entry:green factor:green |
| 2026-12-02-xasset-swing-within-v2 | passed | src/lib/swing-within-v2-results.ts |  | entry:green |
| 2026-12-02-xasset-flip-recal-v2 | did not pass | src/lib/flip-recal-v2-results.ts |  | factor:green |
| 2026-12-02-levels-fill-odds | too few to tell | src/lib/levels-fill-results.ts |  | entry:green exam:green exit:green |
| 2026-12-02-levels-wait-or-now | passed in part | src/lib/levels-wait-results.ts |  | entry:green exam:green factor:green game:green pick:green |
| 2026-12-02-stock-fund-range-repair | passed in part | src/lib/stock-fund-range-results.ts |  | entry:green exam:green |
| 2026-12-02-stock-weekly-ranges | did not pass | src/lib/stock-ranges-results.ts | 2027-12-26 | entry:green exam:green |
| 2026-12-02-devig-method | passed | src/lib/devig-results.ts |  | entry:green game:green |
| 2026-12-02-earnings-week-swing | void | src/lib/earnings-swing-results.ts |  | entry:green exam:green |
| 2026-12-02-fomc-week-swing | did not pass | src/lib/fomc-swing-results.ts |  | entry:green |
| 2026-12-02-polymarket-onchain-atlas | void | src/lib/onchain-atlas-results.ts |  | entry:green game:green |
| 2026-12-02-bet-price-range | void | src/lib/bet-range-results.ts |  | entry:green exam:green |
| 2026-12-02-live-scorecard-tier-test | not yet run | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-02-our-pick-rule | not yet run | (forward/register) |  | crowd:amber entry:green pick:green |
| 2026-12-02-weather-corrected-pick-hit | did not pass | src/lib/weather-pick-results.ts | 2026-12-03 | crowd:amber pick:green |
| 2026-12-02-mortgage-treasury-conditional | not yet run | (forward/register) | 2027-12-31 | crowd:amber entry:green exam:green pick:green |
| 2026-12-02-props-sportsbook-line | running | src/lib/props-sportsbook-line-results.ts |  | crowd:amber |
| 2026-12-02-props-model-gate | running | src/lib/props-gate-results.ts |  | crowd:amber exam:green game:green pick:green |
| 2026-12-02-gas-weekly-3day | not yet run | (forward/register) | 2027-12-31 | crowd:amber entry:green pick:green |
| 2026-12-02-cheap-stock-jump | passed in part | src/lib/cheap-stocks-results.ts | 2027-06-30 |  |
| 2026-12-02-weather-forward-nbm | not yet run | (forward/register) | 2027-03-31 | crowd:amber entry:green pick:green weather-fwd:green |
| 2026-12-02-cheap-growth-forward | running | (forward/register) | 2027-12-31 |  |
| 2026-12-02-options-unusual-forward | not yet run | (forward/register) | 2027-10-10 | opt-base:green opt-call:green opt-put:green options-day:green |
| 2026-12-02-model-stock-portfolio | did not pass | src/lib/model-portfolio-monthly-results.ts |  | entry:green factor:green |
| 2026-12-02-entry-open-or-close | did not pass | src/lib/entry-open-close-results.ts |  | entry:green |
| 2026-12-02-entry-all-at-once-or-spread | passed in part | src/lib/entry-spread-results.ts |  | entry:green |
| 2026-12-02-entry-after-earnings-gap | did not pass | src/lib/entry-earnings-results.ts |  | entry:green |
| 2026-12-02-exploder-anatomy | passed in part | src/lib/exploder-results.ts |  |  |
| 2026-12-02-exploder-score-forward | running | (forward/register) | 2028-01-31 | pick:green |
| 2026-12-02-exploder-exit-rules | did not pass | src/lib/exploder-exits-results.ts |  | entry:green exit:green pick:green |
| 2026-12-02-picks-engine | did not pass | src/lib/picks-engine-results.ts |  | entry:green pick:green |
| 2026-12-02-price-target-12m | passed | src/lib/price-target-results.ts |  |  |
| 2026-12-02-rule-sweep | passed | src/lib/rule-sweep-results.ts |  | pick:green |
| 2026-12-02-earnings-beat | passed | src/lib/earnings-beat-results.ts |  |  |
| 2026-12-05-options-lean-history | passed in part | src/lib/options-lean-results.ts |  | entry:green |
| 2026-12-05-breakout-rules-history | passed in part | src/lib/breakout-results.ts |  | entry:green |
| 2026-12-05-breakout-rules-forward | running | (forward/register) | 2028-01-31 | breakout-day:green entry:green |
| 2026-12-05-nfl-game-model-history | did not pass | src/lib/nfl-game-results.ts |  | entry:green game:green pick:green |
| 2026-12-05-nfl-game-model-forward | running | (forward/register) |  | entry:green game:green |
| 2026-12-06-explosive-h1-days-to-cover | did not pass | src/lib/explosive-results.ts |  | entry:green |
| 2026-12-06-explosive-h2-dtc-catalyst-rvol-forward | running | (forward/register) | 2027-12-31 |  |
| 2026-12-06-explosive-h3-otm-calls-forward | running | (forward/register) | 2027-12-31 |  |
| 2026-12-06-explosive-h4-dealer-delta-forward | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-06-explosive-h5-gap-rvol-daily | did not pass | src/lib/explosive-results.ts |  |  |
| 2026-12-06-explosive-h5-gap-rvol-5min-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-06-explosive-h6-max-effect | did not pass | src/lib/explosive-results.ts |  |  |
| 2026-12-06-explosive-h8-crypto-flush-history | too few to tell | src/lib/explosive-results.ts |  | entry:green |
| 2026-12-06-explosive-h8-crypto-flush-forward | running | (forward/register) | 2028-06-30 | entry:green |
| 2026-12-06-h9-maker-taker-split | passed in part | src/lib/h9-maker-taker-results.ts |  | entry:green |
| 2026-12-06-h10-gap-sightings | running | (forward/register) | 2027-03-06 |  |
| 2026-12-06-cross-venue-lead-lag | running | (forward/register) | 2027-06-30 |  |
| 2026-12-06-large-trade-imbalance | running | (forward/register) | 2027-06-30 |  |
| 2026-12-06-paper-market-making | running | (forward/register) | 2027-06-30 |  |
| 2026-12-06-sentiment-agreement-forward | running | (forward/register) | 2027-12-31 | entry:green factor:green options-day:green pick:green sentiment-day:green |
| 2026-12-06-nfl-game-anchored-forward | running | (forward/register) | 2028-01-10 | entry:green factor:green game:green pick:green |
| 2026-12-06-explosive-board-forward | running | (forward/register) | 2027-12-31 | entry:green explosive-board-day:green options-day:green |
| 2026-12-06-indicator-direction-baselines | did not pass | src/lib/indicator-direction-results.ts |  |  |
| 2026-12-07-catalyst-range-coverage | passed in part | src/lib/catalyst-range-results.ts | 2026-12-07 | entry:green |
| 2026-12-07-catalyst-window-forward | running | (forward/register) | 2027-12-31 | cheap-base:green |
| 2026-12-07-big-calls-forward | running | (forward/register) | 2027-12-31 | big-calls-base:green big-calls-event:green entry:green options-day:green |
| 2026-12-07-props-usage-matchup-forward | running | (forward/register) | 2026-12-08 | crowd:amber entry:green factor:green game:green pick:green props-agree:green |
| 2026-12-07-squeeze-setup-history | passed in part | src/lib/squeeze-results.ts | 2026-12-07 | entry:green factor:green |
| 2026-12-07-squeeze-watch-forward | running | (forward/register) | 2027-12-31 | entry:green squeeze-watch-day:green |
| 2026-12-07-crypto-orderflow-forward | running | (forward/register) | 2027-03-07 | coin-flow-hour:green entry:green exit:green |
| 2026-12-07-after-hours-to-open-history | did not pass | src/lib/after-hours-results.ts | 2026-12-07 | entry:green |
| 2026-12-07-after-hours-forward | running | (forward/register) | 2027-12-31 | after-hours-snap:green entry:green |
| 2026-12-07-drivers-ensemble-history | did not pass | src/lib/drivers-results.ts | 2026-12-07 | entry:green |
| 2026-12-07-drivers-ensemble-forward | running | (forward/register) | 2027-12-31 | drivers-day:green entry:green |
| 2026-12-07-crypto-drivers-history | passed in part | src/lib/crypto-drivers-results.ts | 2026-12-07 | entry:green factor:green |
| 2026-12-07-crypto-drivers-forward | running | (forward/register) | 2027-06-30 | coin-drivers-day:green entry:green exit:green |
| 2026-12-07-catalyst-size-history | passed | src/lib/catalyst-size-results.ts |  | entry:green |
| 2026-12-07-catalyst-size-forward | running | (forward/register) | 2027-12-31 | cheap-base:green entry:green |
| 2026-12-07-squeeze-v2-history | passed in part | src/lib/squeeze-v2-results.ts |  | entry:green |
| 2026-12-07-squeeze-v2-forward | running | (forward/register) | 2027-12-31 | entry:green squeeze-v2-day:green |
| 2026-12-07-buying-windows-forward | running | (forward/register) | 2027-12-31 | buying-window:green entry:green |
| 2026-12-07-explosive-v2-history | did not pass | src/lib/explosive-v2-results.ts |  | entry:green exit:green |
| 2026-12-07-explosive-v2-forward | running | (forward/register) | 2028-01-31 | entry:green explosive-v2-week:green pick:green |
| 2026-12-07-explosive-lifecycle-history | descriptive record | src/lib/explosive-lifecycle-results.ts |  | entry:green |
| 2026-12-07-cheap-accel-forward | running | (forward/register) | 2028-06-30 | cheap-growth-base:green |
| 2026-12-07-sentiment-gauges-history | passed in part | src/lib/sentiment-gauges-results.ts |  | entry:green exit:green |
| 2026-12-07-headline-tone-v2-forward | running | (forward/register) | 2027-12-31 | entry:green sentiment-v2-day:green |
| 2026-12-07-attention-accel-forward | running | (forward/register) | 2027-12-31 | entry:green sentiment-v2-day:green |
| 2026-12-07-news-press-events-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-07-unusual-clusters-forward | running | (forward/register) | 2027-09-30 | entry:green model-portfolio:green unusual-cluster-day:green |
| 2026-12-07-options-ivrank-forward | running | (forward/register) | 2027-12-31 | entry:green factor:green model-portfolio:green options-card-day:green |
| 2026-12-07-options-unusual-strikes-forward | running | (forward/register) | 2027-12-31 | entry:green model-portfolio:green options-card-day:green |
| 2026-12-07-options-skew-forward | running | (forward/register) | 2027-12-31 | entry:green model-portfolio:green options-card-day:green |
| 2026-12-07-options-gex-range-forward | running | (forward/register) | 2027-12-31 | entry:green model-portfolio:green options-card-day:green |
| 2026-12-07-congress-trades-history | did not pass | src/lib/congress-trades-results.ts |  | entry:green |
| 2026-12-07-congress-trades-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-07-drivers-readings-history | did not pass | src/lib/drivers-readings-results.ts |  | entry:green |
| 2026-12-07-drivers-readings-forward | running | (forward/register) | 2027-12-31 |  |
| 2026-12-07-pm-price-ladder-history | did not pass | src/lib/pm-fair-value-results.ts |  | entry:green |
| 2026-12-07-pm-source-vs-mid-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-07-sources-worldbank-fx | did not pass | src/lib/model-sources-results.ts |  | entry:green |
| 2026-12-07-sources-owid-commodities | did not pass | src/lib/model-sources-results.ts |  |  |
| 2026-12-07-sec-fundamentals-history | running | (forward/register) | 2027-03-31 |  |
| 2026-12-07-picks-engine-harness | did not pass | src/lib/picks-models-results.ts |  | entry:green pick:green |
| 2026-12-07-outlook-5d-harness | did not pass | src/lib/picks-models-results.ts |  | entry:green |
| 2026-12-07-combined-passed-signals-history | passed | src/lib/picks-models-results.ts |  | entry:green exit:green |
| 2026-12-07-sports-exchange-favourites-forward | running | (forward/register) | 2026-12-08 | entry:green game:green pick:green |
| 2026-12-07-buying-windows-tiers-forward | running | (forward/register) | 2027-12-31 | buying-window:green entry:green |
| 2026-12-07-crypto-dev-history | passed in part | src/lib/crypto-dev-results.ts |  | entry:green exit:green |
| 2026-12-07-crypto-dev-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-07-dfs-projection-vs-salary-forward | running | (forward/register) | 2027-12-31 | entry:green game:green pick:green |
| 2026-12-07-explosive-v3-history | passed in part | src/lib/explosive-v3-results.ts |  | entry:green |
| 2026-12-07-explosive-downside-history | did not pass | src/lib/explosive-v3-results.ts |  | entry:green |
| 2026-12-07-explosive-assets-history | passed in part | src/lib/explosive-v3-results.ts |  | entry:green |
| 2026-12-07-pead-history | did not pass | src/lib/explosive-v3-results.ts |  | earnings-beat:green entry:green |
| 2026-12-07-congress-clusters-history | did not pass | src/lib/congress-signals-results.ts |  | entry:green |
| 2026-12-07-congress-fast-filers-history | did not pass | src/lib/congress-signals-results.ts |  | entry:green |
| 2026-12-07-congress-sells-history | did not pass | src/lib/congress-signals-results.ts |  | entry:green |
| 2026-12-07-congress-member-persistence-history | too few to tell | src/lib/congress-signals-results.ts |  | entry:green exit:green pick:green |
| 2026-12-07-commodity-shock-headlines-forward | running | (forward/register) | 2027-12-31 | entry:green exit:green |
| 2026-12-07-squeeze-rebuilt-history | passed | src/lib/squeeze-rebuilt-results.ts |  | entry:green |
| 2026-12-07-drivers-weighted-history | did not pass | src/lib/drivers-weighted-results.ts |  | entry:green |
| 2026-12-07-ticker-header-readings-history | did not pass | src/lib/ticker-header-results.ts |  | entry:green |
| 2026-12-07-congress-self-directed-history | did not pass | src/lib/congress-self-directed-results.ts |  | entry:green exit:green pick:green |
| 2026-12-07-big-move-either-way-history | did not pass | src/lib/model-upgrade-results.ts |  | entry:green exit:green |
| 2026-12-07-picks-boosted-trees-holdout | did not pass | src/lib/model-upgrade-results.ts |  |  |
| 2026-12-07-combined-regime-history | too few to tell | src/lib/model-upgrade-results.ts |  | entry:green |
| 2026-12-07-explosive-direction-vote-history | did not pass | src/lib/explosive-direction-results.ts |  | entry:green |
| 2026-12-07-explosive-direction-logit-history | passed in part | src/lib/explosive-direction-results.ts |  | entry:green |
| 2026-12-07-explosive-direction-commodity-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-07-nfl-role-news-history | too few to tell | src/lib/nfl-role-news-results.ts |  | entry:green game:green |
| 2026-12-07-nfl-role-news-forward | running | (forward/register) |  | entry:green game:green props-agree:green |
| 2026-12-07-history-extremes | passed in part | src/lib/history-results.ts |  | entry:green exit:green factor:green |
| 2026-12-07-history-seasonality | passed in part | src/lib/history-results.ts |  | entry:green |
| 2026-12-07-history-lead-lag | did not pass | src/lib/history-results.ts |  | entry:green |
| 2026-12-07-history-crypto-weekend | too few to tell | src/lib/history-results.ts |  |  |
| 2026-12-07-history-signals-forward | running | (forward/register) | 2031-02-28 | entry:green |
| 2026-12-07-catalyst-size-partb-net | did not pass | src/lib/mathfix-a-results.ts |  | entry:green |
| 2026-12-07-squeeze-rebuilt-placebo-v2 | passed | src/lib/mathfix-a-results.ts |  | entry:green |
| 2026-12-07-explosive-direction-trend-agree-history | did not pass | src/lib/explosive-direction-trend-results.ts |  | entry:green |
| 2026-12-08-catalyst-size-vs-implied-forward | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-08-survivor-free-rules-history | not yet run | (forward/register) |  | pick:green |
| 2026-12-08-kalshi-dear-maker-tapes-forward | not yet run | (forward/register) | 2027-12-31 |  |
| 2026-12-08-swing-scores-vs-implied-forward | not yet run | (forward/register) | 2027-12-31 |  |
| 2026-12-08-coverage-spike-forward | running | (forward/register) | 2027-12-31 | coverage-spike-day:green entry:green |
| 2026-12-08-swing-setups-history | did not pass | src/lib/swing-results.ts |  | entry:green exit:green |
| 2026-12-08-swing-setups-forward | running | (forward/register) | 2027-12-31 | entry:green exit:green swing-setups-day:green |
| 2026-12-08-sig-07-earnings-realized-vs-implied | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-08-sig-10-earnings-announcement-premium | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-12-finra-short-volume | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-14-weekly-industry-adj-reversal | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-24-dividend-initiations | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-01-weather-prob-vs-price | not yet run | (forward/register) | 2027-06-30 | crowd:amber entry:green pick:green |
| 2026-12-08-sig-02-industry-momentum | void | src/lib/signals-family-results.ts |  | entry:green |
| 2026-12-08-sig-03-coin-xs-momentum | did not pass | src/lib/models4-signals-results.ts |  | entry:green |
| 2026-12-08-sig-04-crypto-carry-crash | void | src/lib/models4-signals-results.ts |  | entry:green |
| 2026-12-08-sig-05-sportsbook-consensus-vs-exchange | not yet run | (forward/register) | 2027-09-30 | entry:green pick:green |
| 2026-12-08-sig-06-iv-spread | not yet run | (forward/register) | 2028-12-31 | entry:green |
| 2026-12-08-sig-08-longshot-by-category-horizon | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-08-sig-09-pre2001-osap-composite | void | src/lib/models4-signals-results.ts |  | entry:green factor:green |
| 2026-12-08-sig-11-opportunistic-insider-buys | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-13-weather-intraday-observed | not yet run | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-08-sig-15-vol-managed-exposure | void | src/lib/signals-family-results.ts |  | entry:green |
| 2026-12-08-sig-16-implied-borrow | not yet run | (forward/register) | 2029-12-31 | entry:green |
| 2026-12-08-sig-17-fx-carry | did not pass | src/lib/models4-signals-results.ts |  | entry:green |
| 2026-12-08-sig-18-commodity-basis | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-19-cot-hedging-pressure | void | src/lib/models4-signals-results.ts |  | entry:green |
| 2026-12-08-sig-20-fed-futures-vs-kalshi | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-21-stress-conditioned-ranges | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-22-cpi-nowcast-vs-kalshi | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-sig-23-crypto-threshold-options-implied | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-08-sig-25-country-etf-value-momentum | void | src/lib/models4-signals-results.ts |  | entry:green |
| 2026-12-08-squeeze-v3-direction-history | passed in part | src/lib/squeeze-v3-results.ts |  | entry:green |
| 2026-12-08-squeeze-v3-forward | not yet run | (forward/register) | 2027-12-31 | entry:green squeeze-v3-day:green |
| 2026-12-08-favourite-longshot-bands-forward | running | (forward/register) | 2027-06-30 | pick:green |
| 2026-12-08-late-favourite-drift-forward | running | (forward/register) | 2027-06-30 | entry:green exit:green game:green pick:green |
| 2026-12-08-nfl-injury-benefit-forward | running | (forward/register) | 2027-02-15 | entry:green game:green nfl-injury-benefit:green |
| 2026-12-08-m4-vol-forecast-history | void | src/lib/models4-results.ts |  | entry:green |
| 2026-12-08-m4-direction-once-history | did not pass | src/lib/models4-results.ts |  |  |
| 2026-12-08-explosive4-stocks-history | passed | src/lib/explosive4-results.ts |  | entry:green |
| 2026-12-08-explosive4-assets-history | did not pass | src/lib/explosive4-results.ts |  | entry:green |
| 2026-12-08-explosive4-coins-vs-implied-history | did not pass | src/lib/explosive4-results.ts |  | entry:green |
| 2026-12-08-explosive4-forward | not yet run | (forward/register) | 2027-12-31 | entry:green explosive4-day:green |
| 2026-12-08-explosive4-implied-forward | not yet run | (forward/register) | 2027-12-31 | explosive4-day:green |
| 2026-12-08-bm-flags-crypto-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-08-bm-flags-fed-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-08-bm-flags-econ-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-08-bm-flags-weather-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-08-bm-flags-sports-forward | running | (forward/register) | 2027-06-30 | entry:green game:green pick:green |
| 2026-12-08-sw2-families-history | did not pass | src/lib/swing2-results.ts |  | entry:green |
| 2026-12-08-sw2-flagship-history | did not pass | src/lib/swing2-results.ts |  | entry:green |
| 2026-12-08-sw2-checklist-history | did not pass | src/lib/swing2-results.ts |  | entry:green |
| 2026-12-08-sw2-ensemble-history | did not pass | src/lib/swing2-results.ts |  | entry:green |
| 2026-12-08-sw2-ensemble-forward | running | (forward/register) | 2027-12-31 | entry:green swing2-top20-day:green |
| 2026-12-08-sw2-horizons-history | passed in part | src/lib/swing2-results.ts |  | entry:green |
| 2026-12-08-revgrowth-a-keeps-growing-history | did not pass | src/lib/revgrowth-results.ts |  | entry:green |
| 2026-12-08-revgrowth-b-keeps-pace-history | too few to tell | src/lib/revgrowth-results.ts |  | entry:green |
| 2026-12-08-revgrowth-c-next-quarter-range-history | passed | src/lib/revgrowth-results.ts |  | entry:green |
| 2026-12-08-revgrowth-d-year-ahead-history | did not pass | src/lib/revgrowth-results.ts |  | entry:green |
| 2026-12-08-revgrowth-extras-history | not yet run | (forward/register) |  | entry:green |
| 2026-12-08-revgrowth-forward | not yet run | (forward/register) | 2027-12-31 | entry:green revgrowth-est:green |
| 2026-12-08-explosive-board-forward-v2 | running | (forward/register) | 2027-12-31 | entry:green explosive-board-day:green options-day:green |
| 2026-12-08-picks-bets-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-08-picks-movers-forward | running | (forward/register) | 2027-12-31 | entry:green explosive4-day:green pick:green |
| 2026-12-08-picks-coins-forward | running | (forward/register) | 2027-12-31 | entry:green explosive4-day:green factor:green pick:green |
| 2026-12-08-picks-stocks-monthly-forward | running | (forward/register) | 2029-12-31 | entry:green pick:green |
| 2026-12-08-bet-media-forward | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-08-s4-weather-observed-in-reference | not yet run | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-08-s4-nbm-percentiles | not yet run | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-08-s4-extra-forecasts | not yet run | (forward/register) | 2027-09-30 | entry:green |
| 2026-12-08-s4-eia-retail-gasoline | not yet run | (forward/register) | 2027-09-30 | entry:green |
| 2026-12-08-s4-global-temperature | not yet run | (forward/register) | 2028-01-31 | entry:green |
| 2026-12-08-s4-cfb-reference | not yet run | (forward/register) | 2028-01-31 | entry:green game:green pick:green |
| 2026-12-09-tiingo-rule-sweep-sample | not yet run | (forward/register) |  | entry:green factor:green pick:green |
| 2026-12-09-tiingo-explosive4-bars-survivor-audit | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-09-unlock-tomorrow-forecast | not yet run | (forward/register) | 2027-09-30 | entry:green |
| 2026-12-09-bet-media-forward-v2 | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-12-sw2-ensemble-forward-v2 | running | (forward/register) | 2027-12-31 | entry:green exit:green swing2-top20-day:green |
| 2026-12-12-congress-lean-history | did not pass | src/lib/congress-lean-results.ts |  | entry:green exit:green |
| 2026-12-12-congress-lean-forward | running | (forward/register) | 2028-06-30 | entry:green |
| 2026-12-12-confluence-forward | running | (forward/register) | 2027-12-31 | confluence-day:green entry:green factor:green options-day:green revgrowth-est:green |
| 2026-12-12-devig-two-way-history | not yet run | (forward/register) |  | entry:green game:green |
| 2026-12-12-bet-outside-view-forward | running | (forward/register) | 2027-06-30 | crowd:amber entry:green |
| 2026-12-12-bet-outside-view-history | running | (forward/register) | 2027-06-30 | crowd:amber entry:green |
| 2026-12-13-bet-media-forward-v3 | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-12-bestbets-lockin-forward | running | (forward/register) | 2027-06-30 | best-bet:green entry:green |
| 2026-12-12-bestbets-outside-forward | running | (forward/register) | 2027-06-30 | best-bet:green entry:green |
| 2026-12-12-bestbets-model-forward | running | (forward/register) | 2027-06-30 | best-bet:green entry:green |
| 2026-12-12-bestbets-saving-forward | running | (forward/register) | 2027-06-30 | best-bet:green entry:green |
| 2026-12-12-bestbets-divergence-forward | running | (forward/register) | 2027-06-30 | best-bet:green entry:green |
| 2026-12-12-shortage-tightness-history | did not pass | src/lib/shortage-results.ts |  | entry:green |
| 2026-12-12-shortage-tightness-forward | running | (forward/register) | 2027-12-31 | entry:green exit:green |
| 2026-12-12-shortage-producers-forward | running | (forward/register) | 2027-12-31 | entry:green exit:green |
| 2026-12-13-datafound-j1-filing-reaction | running | (forward/register) |  | earnings-beat:green entry:green |
| 2026-12-13-datafound-j5-halts-descriptive | running | (forward/register) |  | halt:green |
| 2026-12-12-m5-conformal-stocks-history | passed | src/lib/models5-ranges-results.ts |  | entry:green exit:green |
| 2026-12-12-m5-conformal-assets-history | passed | src/lib/models5-ranges-results.ts |  | entry:green exit:green |
| 2026-12-12-m5-conformal-price-12m-history | did not pass | src/lib/models5-ranges-results.ts |  | entry:green exit:green |
| 2026-12-12-m5-calibration-weather-history | did not pass | src/lib/models5-calibration-results.ts |  | entry:green |
| 2026-12-12-m5-shown-ranges-forward | running | (forward/register) |  | entry:green m5-range:green m5-stock-ranges-day:green |
| 2026-12-12-m5-conformal-stocks-forward | running | (forward/register) |  | entry:green m5-stock-ranges-day:green |
| 2026-12-12-m5-chance-table-forward | running | (forward/register) |  | entry:green revgrowth-est:green swing2-top20-day:green |
| 2026-12-12-m5-btc15-forward | running | (forward/register) |  | btc15:green entry:green |
| 2026-12-13-m5-drawer-horizons-forward | running | (forward/register) |  | entry:green m5-stock-ranges-day:green swing2-top20-day:green |
| 2026-12-13-m5-btc15-vs-exchange-forward | running | (forward/register) |  | btc15:green entry:green |
| 2026-12-13-m5-conformal-assets-forward | running | (forward/register) |  | entry:green m5-range:green |
| 2026-12-13-m5-vol-panel-history | passed in part | src/lib/models5-b-results.ts |  | entry:green exit:green |
| 2026-12-13-m5-regime-history | passed | src/lib/models5-b-results.ts |  | entry:green exit:green |
| 2026-12-13-m5-ranker-history | did not pass | src/lib/models5-b-results.ts |  | exit:green |
| 2026-12-13-m5-commodity-hp-history | passed in part | src/lib/models5-b-results.ts |  | entry:green |
| 2026-12-13-m5-stage-b-forward | running | (forward/register) |  | entry:green m5-regime-day:green m5-stock-ranges-day:green |
| 2026-12-13-m5-vol-forward-pages | running | (forward/register) |  | entry:green m5-vol:green |
| 2026-12-13-catalysts4-event-study | passed in part | src/lib/catalyst-study-results.ts |  | halt:green |
| 2026-12-13-catalysts4-after-the-news | too few to tell | src/lib/catalyst-study-results.ts |  |  |
| 2026-12-13-catalysts4-explode-next-forward | running | (forward/register) | 2027-09-30 | c4-explode:green entry:green factor:green |
| 2026-12-12-sentiment3-media-score-forward | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green sentiment3-day:green |
| 2026-12-12-sentiment3-expert-blend-forward | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green sentiment3-day:green |
| 2026-12-13-sentiment3-disagreement-forward | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green sentiment3-day:green |
| 2026-12-13-sentiment3-analyst-trend-forward | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green sentiment3-day:green |
| 2026-12-13-sentiment3-priced-in-forward | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green exit:green sentiment3-day:green |
| 2026-12-12-u10explode-ground-rules | descriptive record | (forward/register) |  | entry:green |
| 2026-12-12-explosive-top10-forward | running | (forward/register) | 2027-12-31 | entry:green explosive-top-day:green pick:green |
| 2026-12-13-under10-setup-forward | running | (forward/register) | 2027-12-31 | entry:green under10-setup-day:green |
| 2026-12-13-explosive4-audit-and-volatility-rescore | descriptive record | (forward/register) |  | entry:green |
| 2026-12-13-explosive4-contraction-ablation | did not pass | (forward/register) |  | entry:green factor:green |
| 2026-12-13-explosive-fuel-spark-forward | running | (forward/register) | 2027-12-31 | entry:green explosive-spark-day:green |
| 2026-12-14-bet-media-forward-v4 | running | (forward/register) | 2027-06-30 | entry:green exit:green game:green |
| 2026-12-14-commodity-producer-next-day | not yet run | (forward/register) |  |  |
| 2026-12-14-index-yield-range-coverage | not yet run | (forward/register) |  |  |
| 2026-12-14-bet-media-forward-v5 | running | (forward/register) | 2027-06-30 | entry:green exit:green game:green |
| 2026-12-14-bb-squeeze-expansion-history | passed | src/lib/bb-squeeze-results.ts |  | entry:green |
| 2026-12-14-bb-squeeze-direction-history | did not pass | src/lib/bb-squeeze-results.ts |  | entry:green exit:green |
| 2026-12-14-catalysts5-explosion-precursors-history | not yet run | (forward/register) | 2027-01-02 | entry:green factor:green halt:green |
| 2026-12-14-catalysts5-setup-lift-history | not yet run | (forward/register) |  | entry:green |
| 2026-12-14-catalysts5-calendar-forward | not yet run | (forward/register) | 2027-12-31 | c5-cal:green entry:green |
| 2026-12-14-catalysts5-precursors-control-addendum | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-catalysts5-onset-day-addendum | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-catalysts5-data-addendum | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-bet-media-forward-v6 | running | (forward/register) | 2027-06-30 | entry:green exit:green game:green |
| 2026-12-14-m6-next-open-rescore | passed | src/lib/m6-next-open-results.ts |  | entry:green |
| 2026-12-14-m6-commodity-direction-roll-clean-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-14-cross-venue-match-precision | running | (forward/register) |  |  |
| 2026-12-14-sentiment4-bet-stance-model | did not pass | (forward/register) |  |  |
| 2026-12-14-sentiment4-bet-leadlag | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-14-sentiment4-bet-gap | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-14-sentiment4-mood-calibration | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-14-sentiment4-asset-stance-model | did not pass | (forward/register) |  | entry:green |
| 2026-12-14-sentiment4-asset-ic | running | (forward/register) | 2027-06-30 | entry:green sentiment3-day:green |
| 2026-12-14-sentiment4-event-study | running | (forward/register) | 2027-06-30 | sentiment4-events:green |
| 2026-12-14-weather-correction-cli-forward | running | (forward/register) | 2027-04-07 | crowd:amber entry:green |
| 2026-12-14-m6-register-wide-fdr | descriptive record | src/lib/m6-register-fdr-results.ts |  | entry:green |
| 2026-12-14-explosive-closes-only | not yet run | (forward/register) | 2027-12-31 | entry:green explosive-closes-day:green |
| 2026-12-14-filings-a1-lazy-prices-daily | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-a2-lazy-prices-long | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-b1-event-flags | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-b2-guidance | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-c1-fundamental-sorts | not yet run | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-d1-forward | running | (forward/register) | 2027-12-31 | entry:green factor:green |
| 2026-12-14-filings-e1-composite-candidate | descriptive record | (forward/register) |  | entry:green factor:green |
| 2026-12-14-filings-d1-forward-rows-addendum | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-filings-size-addendum | descriptive record | (forward/register) |  |  |
| 2026-12-14-m7-cheap-arms-vol-matched | passed in part | src/lib/m7-vol-matched-results.ts |  | entry:green |
| 2026-12-14-m7-cheap-arms-survivor-free | not yet run | (forward/register) |  | entry:green |
| 2026-12-14-m7-forward-judge-day-ny | descriptive record | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-14-smalldeals-forward | running | (forward/register) | 2027-12-31 | entry:green factor:green |
| 2026-12-14-m8-squeeze-rebuilt-vol-matched | did not pass | src/lib/m8-squeeze-vol-matched-results.ts |  | entry:green |
| 2026-12-14-m8-forward-size-vol-companions | running | (forward/register) |  | entry:green explosive-board-day:green squeeze-watch-day:green |
| 2026-12-12-dividend-safety-cut-forward | running | (forward/register) | 2028-07-15 | entry:green |
| 2026-12-12-dividend-portfolios-forward | running | (forward/register) | 2028-08-15 | entry:green |
| 2026-12-14-m9-explosive4-earnings-short-ablation | passed in part | src/lib/m9-explosive4-ablation-results.ts |  | entry:green |
| 2026-12-14-m9-sw2-ensemble-vol-companion | running | (forward/register) | 2027-12-31 | entry:green swing2-top20-day:green |
| 2026-12-14-m9-catalysts5-vol-companion | not yet run | (forward/register) |  | entry:green |
| 2026-12-14-m9-live-vs-history-read | descriptive record | (forward/register) | 2027-06-30 | btc15:green crowd:amber entry:green game:green pick:green |
| 2026-12-14-filings-f1-tone | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-14-smalldeals-firm-machine-labels | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-smalldeals-keyword-discovery | descriptive record | (forward/register) |  | entry:green |
| 2026-12-14-media5-lean-next-move | running | (forward/register) | 2027-03-31 | entry:green sentiment3-day:green |
| 2026-12-14-signals1-indicator-rule-forward | running | (forward/register) | 2027-06-30 | entry:green signals1-day:green |
| 2026-12-14-bets5-verdict-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-14-media6-scorer | did not pass | (forward/register) |  | entry:green |
| 2026-12-14-media6-entity-features-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-14-value1-value-score-forward | running | (forward/register) | 2028-06-30 | entry:green value1-month:green |
| 2026-12-19-catboll-squeeze-volume-break-history | did not pass | src/lib/catboll/bb-break-results.ts |  | entry:green exit:green |
| 2026-12-19-sources2-onchain-history | did not pass | src/lib/onchain-history-results.ts |  | entry:green exit:green |
| 2026-12-14-learn1-wl-model-history | did not pass | src/lib/learn/wl-model-results.ts |  | entry:green |
| 2026-12-14-learn1-wl-model-forward | running | (forward/register) | 2027-06-30 | entry:green learn1-wl-day:green |
| 2026-12-14-learn1-wl-model-history-spy-addendum | not yet run | (forward/register) |  | entry:green |
| 2026-12-14-learn1-wl-model-history-spy-addendum-2 | not yet run | (forward/register) |  | entry:green |
| 2026-12-19-learn1-wl-challenger-a1-history | did not pass | src/lib/learn/wl-challenger-arms.ts |  | entry:green |
| 2026-12-19-learn1-wl-challenger-a2-history | did not pass | src/lib/learn/wl-challenger-arms.ts |  | entry:green halt:green |
| 2026-12-19-learn1-wl-promotion-rule | not yet run | (forward/register) |  | entry:green |
| 2026-12-19-learn1-wl-challenger-b-survivorship | not yet run | (forward/register) |  | entry:green |
| 2026-12-19-learn1-wl-challenger-value-ranking | not yet run | (forward/register) |  | entry:green |
| 2026-12-19-learn2-a2-rerun-fixed-export | did not pass | src/lib/learn/learn2-arms.ts |  | entry:green |
| 2026-12-19-learn2-wl-trade-less-history | did not pass | src/lib/learn/learn2-arms.ts |  | entry:green exit:green factor:green |
| 2026-12-19-bets6-ladder-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-20-screener2-wide-indicator-forward | running | (forward/register) | 2027-06-30 | entry:green screener2-wide-day:green |
| 2026-12-20-learn2-laggard-forward | running | (forward/register) | 2029-12-31 | entry:green exit:green |
| 2026-12-20-bets7-history-v2-backtest | not yet run | (forward/register) |  | crowd:amber entry:green |
| 2026-12-20-bets7-time-decay-backtest | not yet run | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-20-learn3-second-source-rerun | did not pass | src/lib/learn/learn3-arms.ts |  | entry:green factor:green |
| 2026-12-20-learn3-laggard-where | did not pass | src/lib/learn/learn3-arms.ts |  | entry:green |
| 2026-12-20-learn3-asset-trend | did not pass | src/lib/learn/learn3-arms.ts |  | entry:green |
| 2026-12-20-bets8-history-v2-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-20-bets8-time-decay-forward | running | (forward/register) | 2027-06-30 | entry:green pick:green |
| 2026-12-20-bets8-history-v3-backtest | not yet run | (forward/register) |  | entry:green |
| 2026-12-20-learn3-event-family | did not pass | src/lib/learn/learn3-arms.ts |  | entry:green |
| 2026-12-20-learn3-combined-score | did not pass | src/lib/learn/learn3-arms.ts |  | entry:green |
| 2026-12-20-media7-scorer-v4 | passed | (forward/register) |  | entry:green |
| 2026-12-20-media7-pdufa-runup-forward | running | (forward/register) | 2027-12-31 | entry:green exit:green |
| 2026-12-20-screener3-wide-60-describe | descriptive record | (forward/register) | 2027-06-30 | entry:green screener2-wide-day:green |
| 2026-12-20-screener3-opportunities-forward | running | (forward/register) | 2027-06-30 | entry:green screener3-opps-day:green |
| 2026-12-20-value1-value-score-forward-december-marks | running | (forward/register) |  | entry:green |
| 2026-12-20-value1-value-score-forward-common-shares-only | running | (forward/register) |  | entry:green |
| 2026-12-21-screener4-best-buys-forward | running | (forward/register) | 2027-06-30 | pick:green |
| 2026-12-20-nfl2-qb-starter-from-play-by-play | running | (forward/register) | 2028-01-10 | entry:green game:green |
| 2026-12-20-learn5-wl-refit-repaired-history | did not pass | src/lib/learn/learn5-arms.ts |  | entry:green |
| 2026-12-20-learn5-wl-promotion-rule | descriptive record | src/lib/learn/learn5-arms.ts |  | entry:green |
| 2026-12-20-learn5-chance-recalibration-history | did not pass | src/lib/learn/learn5-arms.ts |  | entry:green |
| 2026-12-20-learn5-best-buy-formula | passed in part | src/lib/learn/learn5-arms.ts | 2027-09-30 | entry:green |
| 2026-12-20-learn5-formula-robustness | descriptive record | src/lib/learn/learn5-arms.ts |  | entry:green |
| 2026-12-20-lists1-scan-lists-common-shares-only | running | (forward/register) |  | entry:green pick:green |
| 2026-12-21-tabs20-history-price-screen | descriptive record | (forward/register) |  | entry:green factor:green |
| 2026-12-21-accuracy2-nfl-closing-line-value | running | (forward/register) | 2028-01-10 | entry:green game:green pick:green |
| 2026-12-21-learn6-champion-on-screened-export | descriptive record | src/lib/learn/learn6-arms.ts |  | entry:green |
| 2026-12-21-learn6-signal-inputs-challenger | did not pass | src/lib/learn/learn6-arms.ts |  | entry:green |
| 2026-12-21-learn6-bets-why-study | descriptive record | (forward/register) |  | entry:green |
| 2026-12-21-learn7-quality-value-challenger | not yet run | (forward/register) |  | entry:green |
| 2026-12-21-learn7-bets-mark-fill-study | descriptive record | (forward/register) |  | entry:green |
| 2026-12-21-audit1-dividend-marks-impossible-excluded | not yet run | (forward/register) |  | entry:green |
| 2026-12-21-signals1-best-buys-formula-challenger | not yet run | (forward/register) | 2027-09-30 | entry:green |
| 2026-12-21-signals1-indicator-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-21-signals1-empty-session-not-recorded | running | (forward/register) |  | entry:green |
| 2026-12-21-formulas1-sentiment4-session-close | not yet run | (forward/register) | 2026-12-24 | entry:green |
| 2026-12-21-formulas1-cboe-sessions-calendar | not yet run | (forward/register) | 2026-12-28 | entry:green |
| 2026-12-21-ratings2-wide-unread-session | running | (forward/register) |  | entry:green |
| 2026-12-21-pipeline7-scan-store-by-session | running | (forward/register) |  | entry:green |
| 2026-12-21-pipeline7-screener-newest-read | running | (forward/register) |  | entry:green |
| 2026-12-21-bets11-mark-fill-floored-read | descriptive record | (forward/register) |  | entry:green pick:green |
| 2026-12-21-bets11-nfl-exchange-closing-line | running | (forward/register) | 2028-01-10 | entry:green game:green pick:green |
| 2026-12-21-ratings2-opportunities-unread-session | running | (forward/register) | 2026-12-22 | entry:green |
| 2026-12-21-ratings2-scan-stock-label-closes | running | (forward/register) | 2027-01-04 | entry:green |
| 2026-12-21-pipeline7-split-basis-nearer | running | (forward/register) |  | entry:green |
| 2026-12-21-ratings2-undervalued-sell-other-listings | running | (forward/register) | 2026-12-22 | entry:green |
| 2026-12-21-ratings2-formula-tied-chances | running | (forward/register) | 2027-01-04 | entry:green |
| 2026-12-21-pipeline8-early-read-second-source | running | (forward/register) |  | entry:green pick:green |
| 2026-12-21-learn8-formula-fair-ties | passed in part | src/lib/learn/learn8-arms.ts |  | entry:green |
| 2026-12-21-learn8-rating-base-rates | descriptive record | src/lib/learn/learn8-arms.ts |  | entry:green |
| 2026-12-21-learn8-edge-scan | did not pass | src/lib/learn/learn8-arms.ts |  | entry:green factor:green |
| 2026-12-21-learn8-edge-scan-early-look | descriptive record | (forward/register) |  | entry:green |
| 2026-12-21-pipeline9-previous-session-close | running | (forward/register) |  | entry:green |
| 2026-12-21-pipeline9-holes-and-repeats | running | (forward/register) |  | entry:green |
| 2026-12-21-pipeline10-dropped-days | running | (forward/register) |  | entry:green |
| 2026-12-21-pipeline11-share-basis | running | (forward/register) |  | entry:green pick:green |
| 2026-12-22-pipeline12-same-day-shares | running | (forward/register) |  | entry:green |
| 2026-12-22-ratings4-union-long-store-wins | running | (forward/register) |  | entry:green pick:green signals1-day:green |
| 2026-12-22-ratings4-buy-challengers-forward | running | (forward/register) | 2027-06-30 | entry:green signals1-day:green |
| 2026-12-22-ratings4-newest-jump-not-rated | running | (forward/register) |  | entry:green explosive4-day:green signals1-day:green |
| 2026-12-22-ratings5-edge-family | did not pass | src/lib/ratings5/edge-results.ts |  | entry:green factor:green |
| 2026-12-22-ratings5-insider-cluster-forward | running | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-22-ratings5-survivorship-measure | descriptive record | (forward/register) |  | entry:green |
| 2026-12-22-ratings5-before-costs-breakeven | descriptive record | (forward/register) |  |  |
| 2026-12-22-sentiment5-btc-fund-flows-history | did not pass | src/lib/sentiment5/flows-results.ts |  | crowd:amber entry:green exit:green pick:green |
| 2026-12-22-formulas2-one-session-spike-not-a-price | running | (forward/register) |  | entry:green |
| 2026-12-22-formulas2-uncertain-copy-and-sub-cent-rows | running | (forward/register) |  | entry:green |
| 2026-12-22-formulas2-crowd-gap-clustered | running | (forward/register) |  | crowd:amber entry:green game:green |
| 2026-12-22-ratings6-lag-short-forward | running | (forward/register) | 2029-12-31 | entry:green |
| 2026-12-22-ratings6-lag-short-attack | did not pass | src/lib/ratings6/results.ts |  | entry:green |
| 2026-12-22-ratings6-dividend-family | did not pass | src/lib/ratings6/results.ts |  | entry:green |
| 2026-12-22-ratings6-forward-graders | descriptive record | (forward/register) | 2027-03-22 | entry:green |
| 2026-12-22-sentiment5-inputs-fresh-and-matched | running | (forward/register) | 2027-01-29 | entry:green pick:green |
| 2026-12-22-bets13-kalshi-dear-maker-recorder-rules | not yet run | (forward/register) | 2027-12-31 | entry:green |
| 2026-12-22-bets13-coverage-spike-grader-readings | running | (forward/register) | 2027-12-31 | coverage-spike-day:green entry:green exit:green |
| 2026-12-22-outside1-ladder-history | did not pass | src/lib/outside1/ladder-results.ts |  | entry:green |
| 2026-12-22-outside1-ladder-forward | running | (forward/register) | 2027-06-30 | entry:green |
| 2026-12-22-sentiment6-matching-and-asof | running | (forward/register) |  | entry:green sentiment3-day:green |
| 2026-12-22-outside2-class-history | did not pass | src/lib/outside2/class-results.ts |  | entry:green |
| 2026-12-22-outside2-matcher-corpus | not yet run | (forward/register) |  | crowd:amber |
| 2026-12-22-outside2-view-history-age-split | descriptive record | (forward/register) | 2026-12-31 | entry:green |
| 2026-12-22-outside2-ladder-forward-versions | descriptive record | (forward/register) | 2027-03-22 |  |
| 2026-12-22-datacheck2-one-basis-one-payment | running | (forward/register) |  | entry:green factor:green |
| 2026-12-22-datacheck2-pair-keys-once | running | (forward/register) |  | entry:green |
| 2026-12-22-sentiment7-no-lean-and-v3 | running | (forward/register) | 2027-01-20 | crowd:amber entry:green sentiment3-day:green |
| 2026-12-22-sentiment7-live-record | running | (forward/register) | 2027-06-30 | breakout-day:green entry:green pick:green sentiment3-day:green |
| 2026-12-22-sentiment7-event-score-change | not yet run | (forward/register) |  | entry:green sentiment3-day:green sentiment4-events:green |
| 2026-12-22-sentiment7-bet-stance-lead-or-follow | not yet run | (forward/register) |  | entry:green |
| 2026-12-22-sentiment7-corpus-pool-widened | running | (forward/register) | 2026-12-29 | entry:green |
| 2026-12-22-outside3-corpus-as-drawn | descriptive record | (forward/register) |  | crowd:amber entry:green |
| 2026-12-22-outside3-combination | not yet run | (forward/register) | 2026-12-31 | entry:green |
| 2026-12-22-outside3-disagreement | running | (forward/register) | 2027-03-22 | entry:green |
| 2026-12-22-outside3-edge-check | did not pass | src/lib/outside3/edge-results.ts | 2026-12-31 | entry:green |
| 2026-12-22-outside3-live-record-display | descriptive record | (forward/register) | 2027-03-22 | entry:green |
| 2026-12-22-outside3-v3-measure | descriptive record | (forward/register) |  | crowd:amber entry:green |
| 2026-12-23-bets14-stance-first-seen-history | not yet run | (forward/register) |  | entry:green exit:green pick:green |
| 2026-12-23-bets14-stance-first-seen-forward | running | (forward/register) | 2027-06-30 | entry:green exit:green |
| 2026-12-23-bets14-stance-model-key-amendment | descriptive record | (forward/register) |  | entry:green exit:green |

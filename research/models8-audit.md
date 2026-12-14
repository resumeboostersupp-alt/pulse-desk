# models8 audit: a third, independent check of the buy signals after models6 and models7 (2026-12-14)

Owner, verbatim: "continue auditing our buying signals and buying indicators for the best indicators", "Focus on
auditing for weaknesses and then upgrading them", "Make it four for each". Brief: `~/.config/pulse-desk/briefs/models7-brief.md`
(models8 section, findings-table rule). Branch `models8` from `builder/integrator` 0a9031da, with models7-a.patch
applied first by `git am -3` (it was NOT on builder/integrator; 11 commits applied cleanly). Written by a builder that
wrote none of models6 or models7.

## Plan (written first)

models6 covered survivorship, regimes, same-bar entry, costs by band, the register-wide correction, live access;
models7 applied a volatility-matched bar to the one correction survivor (Under $10 arm B). Not yet covered: the same
volatility question for every OTHER shown size/jump claim (squeeze, Explosive board, What to buy movers), the bets
value cards' many-cells reading, and a live read of the forward records. Order: (1) find each shown signal's
comparison group; (2) register a volatility-matched re-test for the one shown "passed" jump claim that never had one
(squeeze rebuilt) and companion bars for the running forward jump claims, before any outcome; (3) run the history
re-test once in Actions; (4) fix page wording; (5) read `/api/jobs?scorecard=1`; (6) findings table.

## What each shown signal is tested against (the survey)

| Page / signal | Registered test | Compared with | Volatility-matched? | Return leg? |
|---|---|---|---|---|
| Short squeeze watch, rebuilt score "likely" (shown as passed) | 2026-12-07-squeeze-rebuilt-history + placebo-v2 | all stocks on the same dates; random same-size groups | **no** (until H1) | no |
| Squeeze watch forward | 2026-12-07-squeeze-watch-forward | other stocks scored that session | **no** (H2 companion registered) | no |
| Explosive board forward v2 | 2026-12-08-explosive-board-forward-v2 | fixed sample of the same price band | **no** (H2 companion registered) | no |
| What to buy, big movers (top 10 explosive4) | 2026-12-08-picks-movers-forward | rest of the scored list | no; but 2026-12-12-explosive-top10-forward is the volatility-only bar for the same list | n/a (size) |
| Explosive4 (stocks) | 2026-12-08-explosive4-stocks-history | base rate; volatility-only AUC was a report line (models6 F10) | via explosive-top10-forward (running) | n/a |
| Under $10 arms A/B | 2026-12-02-cheap-stock-jump | any cheap stock | yes (models7 G1) | yes (no edge) |
| Swing setups, swing2 families, horizons | 2026-12-08-swing-setups-history, sw2-* | SPY + random stocks same dates; base rate | no | all did not pass |
| Swing combined list forward v2 | 2026-12-12-sw2-ensemble-forward-v2 | SPY and the other stocks clearing the ATR floor | no (H5) | yes |
| Catalysts explode-next | 2026-12-13-catalysts4-explode-next-forward | other four fifths AND top fifth by the stock's own past moves | partly (own past moves) | n/a |
| Catalysts5 calendar figure | 2026-12-14-catalysts5-* | controls by session, price band, tercile | partly | not run yet |
| Options lean | 2026-12-05-options-lean-history | same-day optionable average | n/a (return) | fails after 0.5% (models6 F17) |
| Kalshi/Polymarket value cards | 2026-12-08-favourite-longshot-bands-forward (judged 2027-06-30) | price after fees, BH over cells | n/a | the descriptive per-card record: H4 |

PLACEHOLDER_RESULTS

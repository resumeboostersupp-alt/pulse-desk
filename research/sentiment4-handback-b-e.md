# sentiment4 hand-back: stages b to e (2026-12-14)

Base: refs/remotes/origin/builder/integrator 3edb2b4f (stage a rebased onto it; register.json and changelog.ts conflicts
resolved by appending; changelog imported and parses). No new migrations (0112 only; nothing at 0116+ needed).

## b. Bets view, lineage, coverage alarm
- Both exchanges tab: "Coverage mood across bets" (src/components/bet-mood-board.tsx, loadMoodBoard): questions whose
  coverage leans one way while the outcome's price stayed flat or moved the other way today, and questions at 2x+ their
  usual coverage. Every row "not tested yet", links 2026-12-14-sentiment4-bet-gap and -bet-leadlag. Bet cards untouched.
- Lineage: /api/jobs?sentiment=status now carries the last 10 runs (model, pairs, scored, failed, seconds, p50
  publish-to-score latency), events with a 3+ article mood now vs the 7-day median, and the coverage check. Data status
  bet-stance row: coverage (moods in a day of events with a matched story in 7 days) and an amber slow-scoring check.
- Coverage-drop alarm: /api/health daily block gets bet-mood-coverage (amber when under half the 7-day median; needs 3
  earlier days). Scoring-stopped dead man (6 h) was in stage a.

## c. Entities and the stance-model comparison
- src/lib/sentiment4/entities.ts: universe-wide resolver on sentiment-core's matcher: share classes one entity
  (GOOG/GOOGL, BRK.A/B, ...), former names (Facebook, Square, ...), common-word tickers (ALL, IT, NOW) only in listing
  form, a longer name wins at the same place, same-word ambiguity dropped (Delta). 5 tests.
- Registered 2026-12-14-sentiment4-asset-stance-model BEFORE running; ran once (Actions run 49227982360): DID NOT PASS.
  Chosen on dev: DeBERTa-v3-large NLI aimed at the asset, rules-first, tau 0.9: holdout 0.850 (N 186), fresh 0.678
  (N 59, 0 wrong-way) vs bar 0.745; rules fresh 0.695. Licensed FinBERT-type (distilroberta, Apache-2.0): holdout 0.758,
  fresh 0.695, 6 wrong-way. ProsusAI/finbert (CC BY-NC-SA 4.0) and finbert-tone (no licence) excluded, not run.
  Asset pages keep the rule reader. research/sentiment4-data/asset-stance-check-1.md.

## d. Signal layer, indices, IC test
- src/lib/sentiment4/signals.ts (pure, on sentiment3's point-in-time daily records): buzz vs the name's own EARLIER
  records, novelty, dispersion, class and sector mood indices, movers, Spearman IC cells (t, halves, turnover, net
  long-short fifth). Registered 2026-12-14-sentiment4-asset-ic (S1 media mood, S2 new-story stance, S3 buzz-conditioned;
  5 and 20 sessions; judged 2027-06-30; S1@5 primary). Monthly IC re-check kept in kv sentiment4-ic.
- News signals card on Stocks and Crypto tabs (src/components/news-signals.tsx): indices, mood and buzz movers,
  each signal's test status and N. All "not tested yet".

## e. Event study
- Registered 2026-12-14-sentiment4-event-study (forward from 2026-12-15): rating / guidance / legal / FDA / contract
  stories about $1B+ stocks (high-confidence ticker tags), signed by the rule stance, size bands, CAR vs SPY at 1/5/20
  sessions, 0.2% cost, t over session means; pooled 5-session cell primary.
- Collector steps "sentiment4 events" (once a session, store only) and "grade sentiment4" (20 sessions; event tally;
  monthly IC re-check). Lanes, budgets and call-scorecard registered. Data status row sentiment4-events.

## Not verified
- Nothing rendered in a browser (bet tabs are never opened on a local dev server). Local tsc not run (CI typechecks).
- No IC or event figure exists yet: records start 2026-12-14 / 12-15; first grades arrive after 20 sessions.
- The mood board's join takes each event's first stored outcome; multi-outcome events show their leading outcome only.

## Integrator, on the deployed server after merge
- GET /api/jobs?sentiment=status (CRON_SECRET): lineage.runs non-empty after the :48 scoring run; coverage.level.
- GET /api/health: daily.checks includes bet-mood-coverage.
- After the next close: collector note "sentiment4 events: <day> N events"; then "grade sentiment4: ... IC re-check".
- Both exchanges tab: "Coverage mood across bets" renders; Stocks tab: "News signals" card renders.

## Owner decisions
- None new. Licensed FinBERT options are limited: ProsusAI/finbert is non-commercial (CC BY-NC-SA); using it would
  need an owner call on licence terms (not recommended; it was not run).

| Workflow | Triggers | Schedule (UTC) | Writes | Secrets (names) | Timeout min | Concurrency | Permissions | Actions pinned (uses) | Last 30 on main: pass | Median min |
|---|---|---|---|---|---|---|---|---|---|---|
| accuracy-check.yml | push/schedule/workflow_dispatch | 45 13-21 * * 1-5 ; 10 11 * * * | issues, artifact | CRON_SECRET | 45 | `accuracy-check` | contents: read | yes (3) | 30/30 | 5.4 |
| actions-upkeep.yml | schedule/workflow_dispatch/workflow_run | */15 * * * * | actions cache, dispatch | - | 5 | `actions-upkeep` | actions: write | yes (3) | 30/30 | 0.5 |
| alerts-send.yml | schedule/workflow_dispatch | 1,31 * * * * | site job route (DB/kv), issues | CRON_SECRET | 36 | `alerts-send` | contents: read | yes (1) | 30/30 | 0.2 |
| backfill-store.yml | workflow_dispatch | - | - | DATABASE_URL | 60 | `backfill-store` | contents: read | yes (2) | no run | - |
| backup-restore-drill.yml | schedule/workflow_dispatch | 41 7 3 * * | - | BACKUP_PASSPHRASE | 45 | `backup-restore-drill` | actions: read | yes (2) | 3/3 | 1.7 |
| backup.yml | schedule/workflow_dispatch | 3 6 * * 0 | site job route (DB/kv), artifact | BACKUP_PASSPHRASE, CRON_SECRET | 40 | `backup` | contents: read | yes (1) | 5/5 | 2.2 |
| bets-grade.yml | schedule/workflow_dispatch | 2,32 * * * * | site job route (DB/kv) | CRON_SECRET | 40 | `bets-grade` | contents: read | yes (1) | 30/30 | 0.4 |
| bets5-verdicts.yml | schedule/workflow_dispatch | 5,35 * * * * | site job route (DB/kv) | CRON_SECRET | 36 | `bets5-verdicts` | contents: read | yes (1) | 30/30 | 0.3 |
| bets7-history.yml | schedule/workflow_dispatch | 41 0,6,12,18 * * * | site job route (DB/kv) | CRON_SECRET | 36 | `bets7-history` | contents: read | yes (1) | 11/11 | 4.4 |
| branch-cleanup.yml | schedule/workflow_dispatch | 41 6 * * 1 | artifact | - | 15 | `branch-cleanup` | contents: write | yes (3) | 1/1 | 6.6 |
| catalysts5-study.yml | workflow_dispatch | - | artifact | CRON_SECRET | 120 | `catalysts5-study` | contents: read | yes (3) | no run | - |
| catboll-backtest.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 150 | `catboll-backtest` | contents: read | yes (3) | no run | - |
| ci.yml | pull_request/push/schedule/workflow_dispatch | 17 4 * * * | artifact | - | 5,10,20,30 | `ci-${{ github.workflow }}-${{ github.ref }}` | contents: read | yes (12) | 29/30 | 6.4 |
| collect.yml | schedule/workflow_dispatch | 7,37 * * * * | site job route (DB/kv) | CRON_SECRET | 22 | `collect` | contents: read | yes (0) | 30/30 | 1.0 |
| crypto-dev.yml | schedule/workflow_dispatch | 1 0,6,12,18 * * * | - | CRON_SECRET | 80 | `crypto-dev` | contents: read | yes (2) | 11/11 | 40.7 |
| db-health.yml | schedule/workflow_dispatch | 50 13 * * * | site job route (DB/kv), actions cache | CRON_SECRET | 4 | `db-health` | contents: read | yes (3) | 17/24 | 0.2 |
| dep-audit.yml | schedule/workflow_dispatch | 41 5 * * 1 | - | - | 10 | `dep-audit` | contents: read | yes (2) | 4/4 | 0.9 |
| explosive-snapshot.yml | schedule/workflow_dispatch | 40 23 * * 1-5 ; 55 13 * * 1-5 | site job route (DB/kv) | CRON_SECRET | 45 | `explosive-snapshot` | contents: read | yes (0) | 22/30 | 0.3 |
| filings-features.yml | schedule/workflow_dispatch | 56,26 * * * * | actions cache | CRON_SECRET | 25 | `filings-features` | contents: read | yes (4) | 30/30 | 5.1 |
| filings-score.yml | push/workflow_dispatch | - | site job route (DB/kv), artifact | CRON_SECRET | 120 | `filings-score` | contents: read | yes (3) | no run | - |
| flaky-ledger.yml | schedule/workflow_dispatch | 53 3 * * * | issues, artifact | - | 15 | `flaky-ledger` | contents: read | yes (3) | 2/2 | 0.8 |
| health-alert.yml | schedule/workflow_dispatch | 50 */2 * * * | actions cache, issues | - | 6 | `health-alert` | contents: read | yes (6) | 30/30 | 0.6 |
| health-daily.yml | schedule/workflow_dispatch | 40 13 * * * | - | CRON_SECRET | 6 | `health-daily` | contents: read | yes (0) | 16/23 | 0.2 |
| learn1-challenger.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 15,240 | `learn1-challenger` | contents: read | yes (7) | no run | - |
| learn1-model.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 150 | `learn1-model` | contents: read | yes (3) | no run | - |
| learn1-ratings.yml | schedule/workflow_dispatch | 3 23 * * 1-5 ; 3 13 * * 2-6 | site job route (DB/kv) | CRON_SECRET | 36,40 | `learn1-ratings` | contents: read | yes (2) | 5/5 | 2.8 |
| learn2-freeze.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn2-freeze` | contents: read | yes (3) | no run | - |
| learn2-laggards.yml | schedule/workflow_dispatch | 33 23 * * 1-5 ; 33 13 * * 2-6 | site job route (DB/kv) | CRON_SECRET | 38 | `learn2-laggards` | contents: read | yes (1) | 4/4 | 1.3 |
| learn2-run.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn2-run` | contents: read | yes (3) | no run | - |
| learn3-c-run.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn3-c-run` | contents: read | yes (3) | no run | - |
| learn3-repair.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn3-repair` | contents: read | yes (3) | no run | - |
| learn3-run.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn3-run` | contents: read | yes (3) | no run | - |
| learn5-run.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn5-run` | contents: read | yes (3) | no run | - |
| learn6-run.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 300 | `learn6-run` | contents: read | yes (3) | no run | - |
| live-check.yml | schedule/status/workflow_dispatch | 20 14 * * * | issues, artifact | CRON_SECRET, SMOKE_FAMILY_COOKIE, VERCEL_ORG_ID, VERCEL_PROJECT_ID, VERCEL_TOKEN | 30,60 | `live-check` | contents: read | yes (3) | 28/30 | 14.4 |
| macro.yml | schedule/workflow_dispatch | 40 12 * * 1-5 | site job route (DB/kv) | CRON_SECRET | 50 | `macro-snapshot` | contents: read | yes (2) | 14/17 | 0.5 |
| market-refresh.yml | schedule/workflow_dispatch | */5 13-20 * * 1-5 ; 0,5 21 * * 1-5 | site job route (DB/kv) | CRON_SECRET | 4 | `market-refresh` | contents: read | yes (0) | 14/14 | 0.1 |
| marketstack.yml | schedule/workflow_dispatch | 11,41 * * * * | site job route (DB/kv) | CRON_SECRET | 30 | `marketstack` | contents: read | yes (0) | 30/30 | 0.3 |
| media6-eval.yml | workflow_dispatch | - | artifact | - | 40 | `media6-eval` | contents: read | yes (5) | no run | - |
| media6-features.yml | schedule/workflow_dispatch | 32 12 * * * ; 2 13 * * * | site job route (DB/kv) | CRON_SECRET | 37 | `media6-features` | contents: read | yes (1) | 7/7 | 2.0 |
| models6-backtest.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 120 | `models6-backtest` | contents: read | yes (3) | no run | - |
| models7-backtest.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 120 | `models7-backtest` | contents: read | yes (3) | no run | - |
| models8-backtest.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 150 | `models8-backtest` | contents: read | yes (3) | no run | - |
| models9-backtest.yml | push/workflow_dispatch | - | artifact | CRON_SECRET | 150 | `models9-backtest` | contents: read | yes (3) | no run | - |
| nfl-season.yml | schedule/workflow_dispatch | 17 11 * * * | site job route (DB/kv) | CRON_SECRET | 45 | `nfl-season` | contents: read | yes (2) | 3/4 | 16.8 |
| post-deploy.yml | status/workflow_dispatch | - | dispatch | - | 40 | `post-deploy` | actions: write | yes (2) | 30/30 | 0.3 |
| proof-digest.yml | schedule/workflow_dispatch | 2 22 * * 0 ; 2 23 * * 0 | site job route (DB/kv) | CRON_SECRET | 36 | `proof-digest` | contents: read | yes (1) | 8/8 | 5.1 |
| reconcile.yml | schedule/workflow_dispatch | 33 6 * * * | site job route (DB/kv), issues | CRON_SECRET | 6 | `reconcile` | contents: read | yes (1) | 3/3 | 0.3 |
| repo-files.yml | schedule/workflow_dispatch | 17 7 * * 1 ; 37 7 1 * * | artifact | - | 10,20,40 | `repo-files` | contents: read | yes (12) | 2/2 | 5.0 |
| revgrowth-history.yml | workflow_dispatch | - | site job route (DB/kv), artifact | CRON_SECRET | 240 | `revgrowth-history` | contents: read | yes (3) | no run | - |
| rt-clock.yml | schedule/workflow_dispatch | 23,53 * * * * | dispatch | CRON_SECRET | 358 | `rt-clock-${{ inputs.chain || github.run_id }}` | actions: write | yes (2) | 30/30 | 0.3 |
| screener-grade.yml | schedule/workflow_dispatch | 3 13 * * * | site job route (DB/kv) | CRON_SECRET | 36 | `screener-grade` | contents: read | yes (1) | 5/5 | 10.4 |
| secret-history.yml | schedule/workflow_dispatch | 17 5 * * 1 | - | - | 15 | `secret-history` | contents: read | yes (2) | 4/4 | 0.6 |
| senate-ptr.yml | schedule/workflow_dispatch | 4 11 * * * | site job route (DB/kv) | CRON_SECRET | 37 | `senate-ptr` | contents: read | yes (1) | 16/16 | 0.5 |
| sentiment-asset-eval.yml | push/workflow_dispatch | - | artifact | - | 60 | `sentiment-asset-eval` | contents: read | yes (5) | no run | - |
| sentiment-eval.yml | push/workflow_dispatch | - | artifact | - | 60 | `sentiment-eval` | contents: read | yes (5) | no run | - |
| sentiment-score.yml | schedule/workflow_dispatch | 48 * * * * | - | CRON_SECRET | 50 | `sentiment-score` | contents: read | yes (4) | 30/30 | 11.9 |
| signals1-grade.yml | schedule/workflow_dispatch | 3 22 * * * | site job route (DB/kv) | CRON_SECRET | 36 | `signals1-grade` | contents: read | yes (1) | 18/18 | 0.2 |
| smalldeals-backfill.yml | schedule/workflow_dispatch | 1,31 * * * * | site job route (DB/kv) | CRON_SECRET | 40 | `smalldeals-backfill` | contents: read | yes (1) | 30/30 | 0.3 |
| smalldeals-newsrooms.yml | schedule/workflow_dispatch | 2,32 * * * * | site job route (DB/kv) | CRON_SECRET | 36 | `smalldeals-newsrooms` | contents: read | yes (1) | 30/30 | 0.9 |
| sources.yml | schedule/workflow_dispatch | 20 13 * * * | - | - | 5 | `sources` | contents: read | yes (0) | 16/23 | 0.2 |
| under-10-snapshot.yml | schedule/workflow_dispatch | 15 22 * * 1-5 ; 45 13 * * 1-5 ; 15 17 * * 1-5 | site job route (DB/kv) | CRON_SECRET | 45 | `under-10-snapshot` | contents: read | yes (0) | 24/30 | 2.3 |
| universe.yml | schedule/workflow_dispatch | 1,31 * * * * | site job route (DB/kv) | CRON_SECRET | 14 | `universe` | contents: read | yes (0) | 30/30 | 0.4 |
| value1-grade.yml | schedule/workflow_dispatch | 3 23 * * * | site job route (DB/kv) | CRON_SECRET | 36 | `value1-grade` | contents: read | yes (1) | 8/8 | 0.7 |

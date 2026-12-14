Encrypted research cache for the models8 backtests (GitHub Actions only).

finra.tar.xz.enc: AES-256-CBC, PBKDF2 (200,000 iterations, SHA-256), key from the repository's CRON_SECRET. Inside:
finra.tar.xz = data/cache/explosive/finra/*.json (FINRA short-interest reports) and data/cache/squeeze-shortvol/*.json
(FINRA daily short-sale volume files), the inputs of 2026-12-07-squeeze-rebuilt-history. The daily bars come from
builder/models6-data. Encrypted because the data is for the site's own tests and is not ours to republish. Read by
.github/workflows/models8-backtest.yml. No workflow lives on this branch.

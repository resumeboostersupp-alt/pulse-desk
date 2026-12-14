Encrypted research cache for the models6 backtests (GitHub Actions only).

bundle.tar.enc = the parts concatenated in name order; AES-256-CBC, PBKDF2 (200,000 iterations, SHA-256), key from the
repository's CRON_SECRET. Inside: cache.tar.xz (the cached Yahoo daily charts of 3,899 of today's listings,
data/cache/cheap-stocks-yahoo-*.json, plus exploder/yahoo-SPY.json, the saved Nasdaq earnings calendar
earnings-swing-nasdaq/*.json and monthly-full.json) and extras.tar.xz (below-line-swing-yahoo-*.json, 22 funds).
Encrypted because the data is for the site's own tests and is not ours to republish. Read by
.github/workflows/models6-backtest.yml on the models6 branches. No workflow lives on this branch.

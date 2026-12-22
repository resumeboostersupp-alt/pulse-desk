Encrypted research data for ratings6's dividend family (register 2026-12-22-ratings6-dividend-family), GitHub Actions only.

dividends.json.gz.enc: AES-256-CBC, PBKDF2 (200,000 iterations, SHA-256), OpenSSL `enc` format, key from the repository's
CRON_SECRET. Inside: dividends.json.gz, {symbol: {first, div: [[ex-day, amount], ...]}} for the 2,488 names of the
site's cached long-history monthly charts (Yahoo v8 chart, interval 1mo, period1=0, events=div,splits, read 2026-12-02):
ex-days and per-share amounts only, no prices. Encrypted because the data is for the site's own tests and is not ours to
republish. Read by .github/workflows/ratings6-run.yml. No workflow lives on this branch.

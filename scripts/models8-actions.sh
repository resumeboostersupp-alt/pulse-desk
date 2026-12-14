#!/usr/bin/env bash
# What the models8 Actions job runs (.github/workflows/models8-backtest.yml). One registered scorer per line; each is
# run once; a line is removed (never re-pointed at other settings) once its output is kept. The caches sit at
# data/cache/. $1 = the output directory.
set -euo pipefail
OUT="$1"
mkdir -p "$OUT"
N="node --max-old-space-size=12288 --experimental-strip-types"
git rev-parse HEAD > "$OUT/commit.txt"

# 2026-12-14-m8-squeeze-rebuilt-vol-matched (registered 09:50Z in 857e64a5, before this scorer existed).
$N scripts/backtest-m8-squeeze-vol-matched.mjs "$OUT/m8-squeeze-vol-matched-results.json" | tee "$OUT/m8-squeeze-vol-matched.log"

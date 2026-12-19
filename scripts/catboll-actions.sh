#!/usr/bin/env bash
# What the catboll Actions job runs (.github/workflows/catboll-backtest.yml). One registered scorer per line, each run
# once; a line is removed (never re-pointed at other settings) once its output is kept. $1 = the output directory.
set -euo pipefail
OUT="$1"
mkdir -p "$OUT"
N="node --max-old-space-size=12288 --experimental-strip-types"
git rev-parse HEAD > "$OUT/commit.txt"

# 2026-12-19-catboll-squeeze-volume-break-history (registered in d281d4e7, before this scorer existed).
BB_CACHE=data/cache $N scripts/backtest-catboll-bb-break.mjs "$OUT/catboll-bb-break-results.json" | tee "$OUT/catboll-bb-break.log"

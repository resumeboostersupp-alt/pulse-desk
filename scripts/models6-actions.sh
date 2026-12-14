#!/usr/bin/env bash
# What the models6 Actions job runs (.github/workflows/models6-backtest.yml). One registered scorer per line; each is
# run once on the exported cache; a line is removed (never re-pointed at other settings) once its output is kept.
# $1 = the decrypted cache directory, $2 = the output directory.
set -euo pipefail
CACHE="$1"
OUT="$2"
mkdir -p "$OUT"
N="node --max-old-space-size=6144 --experimental-strip-types"
git rev-parse HEAD > "$OUT/commit.txt"

# 2026-12-14-bb-squeeze-expansion-history and 2026-12-14-bb-squeeze-direction-history (bbsqueeze stage b hand-off).
BB_CACHE="$CACHE" $N scripts/backtest-bb-squeeze.mjs "$OUT/bb-squeeze-results.json" 2>&1 | tee "$OUT/bb-squeeze.log"
BB_CACHE="$CACHE" $N scripts/models6-bb-report.mjs "$OUT/bb-squeeze-report.json" 2>&1 | tee "$OUT/bb-squeeze-report.log"

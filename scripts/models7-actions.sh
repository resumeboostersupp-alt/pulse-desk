#!/usr/bin/env bash
# What the models7 Actions job runs (.github/workflows/models7-backtest.yml), on the models6 encrypted cache export.
# One registered scorer per line; each is run once; a line is removed (never re-pointed at other settings) once its
# output is kept. $1 = the decrypted cache directory, $2 = the output directory.
set -euo pipefail
CACHE="$1"
OUT="$2"
mkdir -p "$OUT"
N="node --max-old-space-size=6144 --experimental-strip-types"
git rev-parse HEAD > "$OUT/commit.txt"

# 2026-12-14-m7-cheap-arms-vol-matched (registered 08:18Z, commit 14183f20, before the scorer existed).
M6_CACHE="$CACHE" $N scripts/backtest-m7-vol-matched.mjs "$OUT/m7-vol-matched-results.json"

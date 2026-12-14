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

# Done (kept in src/lib/bb-squeeze-results.ts): the two Bollinger squeeze scorers, run 49216619720.
# Done (kept in src/lib/bb-squeeze-results.ts): the squeeze tests' report-only items, run 49217371269.
# Done (kept in src/lib/m6-next-open-results.ts): 2026-12-14-m6-next-open-rescore, run 49217371269.

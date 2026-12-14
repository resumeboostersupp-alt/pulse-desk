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
# The squeeze tests' mustAlsoReport items (reported, never judged; the run above stopped before this step).
BB_CACHE="$CACHE" $N scripts/models6-bb-report.mjs "$OUT/bb-squeeze-report.json" 2>&1 | tee "$OUT/bb-squeeze-report.log"

# 2026-12-14-m6-next-open-rescore (models6 audit F5): the Under $10 arms measured from the next open. Run once.
M6_CACHE="$CACHE" $N scripts/backtest-m6-next-open.mjs "$OUT/m6-next-open-results.json" 2>&1 | tee "$OUT/m6-next-open.log"

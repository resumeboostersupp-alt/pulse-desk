#!/usr/bin/env bash
# What the models9 Actions job runs (.github/workflows/models9-backtest.yml). One registered scorer per line; each is
# run once; a line is removed (never re-pointed at other settings) once its output is kept. The caches sit at
# data/cache/. $1 = the output directory.
set -euo pipefail
OUT="$1"
mkdir -p "$OUT"
N="node --max-old-space-size=12288 --experimental-strip-types"
git rev-parse HEAD > "$OUT/commit.txt"
(ls data/cache/earnings-swing-nasdaq 2>/dev/null || true) | wc -l | tee "$OUT/calendar-files.txt"

# 2026-12-14-m9-explosive4-earnings-short-ablation (registered 10:50Z in 8e5908a5, before this scorer existed).
$N scripts/backtest-m9-explosive4-ablation.mjs "$OUT/m9-explosive4-ablation-results.json" | tee "$OUT/m9-explosive4-ablation.log"

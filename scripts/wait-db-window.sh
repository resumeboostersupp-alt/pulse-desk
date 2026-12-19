#!/usr/bin/env bash
# Waits until the database's write window is open (bets6, 2026-12-19), then returns. Usage:
#   bash scripts/wait-db-window.sh FIRST LAST
# FIRST and LAST are minutes within each half hour (UTC): the job may start its calls from minute FIRST to minute LAST
# of :00 and :30. Prints the seconds it waited (0 when already inside), and never waits a whole half hour.
#
# Why: GitHub starts timed workflows late or not at all ("best effort"), and the Actions upkeep dispatches the late ones
# at whatever minute it runs. A job that only exits when it starts outside the window did nothing most of the time:
# bets-grade.yml made grading calls in 8 of its 53 runs from 12-14 to 12-19 (45 started outside minutes 0-5), so
# closed Kalshi and Polymarket bets waited on the collector's small fallback share (311 Kalshi bets waiting on this site,
# the oldest 17 days, at 2026-12-19 22:26 UTC). Waiting for the next window turns every start into a grading pass.
# WAIT_NOW_EPOCH (seconds) stands in for the clock and WAIT_DRY=1 skips the sleep, for the test only.
set -eu
first=${1:-0}
last=${2:-5}
now=${WAIT_NOW_EPOCH:-$(date -u +%s)}
sec=$((now % 1800))
lo=$((first * 60))
hi=$((last * 60 + 59))
if [ "$sec" -ge "$lo" ] && [ "$sec" -le "$hi" ]; then
  wait=0
elif [ "$sec" -lt "$lo" ]; then
  wait=$((lo - sec))
else
  wait=$((1800 - sec + lo))
fi
echo "$wait"
if [ -z "${WAIT_DRY:-}" ] && [ "$wait" -gt 0 ]; then sleep "$wait"; fi

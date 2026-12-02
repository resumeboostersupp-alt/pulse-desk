// Written by scripts/backtest-earnings-beat.mjs (register 2026-12-02-earnings-beat). Do not edit by hand.
export const earningsBeatResults = {
 "registerId": "2026-12-02-earnings-beat",
 "ranAt": "2026-12-02T23:34:21.644Z",
 "read": 600,
 "used": 550,
 "refusal": null,
 "verdict": "PASS",
 "pass": true,
 "why": "the gap was at least 2 standard errors in both halves and beat the shuffles",
 "baseRate": 0.7905,
 "newestBeat": 0.7964,
 "quarters": 2200,
 "byK": [
  {
   "k": 0,
   "n": 20,
   "beat": 0.5
  },
  {
   "k": 1,
   "n": 61,
   "beat": 0.4918
  },
  {
   "k": 2,
   "n": 167,
   "beat": 0.7425
  },
  {
   "k": 3,
   "n": 302,
   "beat": 0.9073
  }
 ],
 "typicalSurprise": 0.0739,
 "halves": [
  {
   "hiN": 153,
   "loN": 41,
   "hi": 0.915,
   "lo": 0.5122,
   "d": 0.4028,
   "se": 0.0813,
   "z": 4.96
  },
  {
   "hiN": 149,
   "loN": 40,
   "hi": 0.8993,
   "lo": 0.475,
   "d": 0.4243,
   "se": 0.0827,
   "z": 5.13
  }
 ],
 "whole": {
  "hiN": 302,
  "loN": 81,
  "hi": 0.9073,
  "lo": 0.4938,
  "d": 0.4135,
  "se": 0.058,
  "z": 7.13
 },
 "shuffle": {
  "runs": 1000,
  "below": 1
 }
};
export type EarningsBeatResults = typeof earningsBeatResults;

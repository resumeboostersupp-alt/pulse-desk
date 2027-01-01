// Written by research/tests/round3f-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs
// written apart do not agree; "planted" counts the limits each planted mistake broke. Dates judged before: no new pass.
export const round3fResults = {
 "catalyst": {
  "registerId": "2026-12-31-tests3f-catalyst-study-on-traded-prices",
  "reports": {
   "before": 73815,
   "leave": 490,
   "leaveSecond": 490,
   "leaveBoth": 490,
   "join": 34,
   "joinSecond": 34,
   "joinBoth": 34,
   "change": 1490,
   "changeSecond": 1490,
   "changeBoth": 1490,
   "toUnder10": 975
  },
  "differ": {
   "plain": [],
   "traded": []
  },
  "planted": {
   "moved": 46,
   "late": 54,
   "level": 22
  },
  "plain": {
   "verdict": "passed in part",
   "after": "did not pass",
   "all": {
    "n": 73815,
    "share25": 0.0315,
    "share10": 0.2181,
    "median": 0.045,
    "up": 0.4143
   },
   "cells": [
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 8294,
     "share25": 0.0371,
     "ordinary": 0.0059,
     "median": 0.0435,
     "z": 11.22,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 18188,
     "share25": 0.0491,
     "ordinary": 0.0032,
     "median": 0.0544,
     "z": 17.85,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 26232,
     "share25": 0.0308,
     "ordinary": 0.0018,
     "median": 0.0474,
     "z": 12.67,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 21101,
     "share25": 0.0148,
     "ordinary": 0.0009,
     "median": 0.0375,
     "z": 9.79,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "price",
     "bucket": "under $10",
     "n": 14799,
     "share25": 0.0659,
     "ordinary": 0.006,
     "median": 0.0645,
     "z": 15.44,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "price",
     "bucket": "$10+",
     "n": 59016,
     "share25": 0.0228,
     "ordinary": 0.0014,
     "median": 0.0415,
     "z": 13.4,
     "verdict": "passed"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 0,
     "share25": null,
     "ordinary": 0.0059,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 3,
     "share25": 0,
     "ordinary": 0.0032,
     "median": 0.0388,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 99,
     "share25": 0.0101,
     "ordinary": 0.0018,
     "median": 0.037,
     "z": 0.91,
     "verdict": "did not pass"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 1644,
     "share25": 0.0164,
     "ordinary": 0.0009,
     "median": 0.0417,
     "z": 7.44,
     "verdict": "passed"
    },
    {
     "type": "beat",
     "kind": "price",
     "bucket": "under $10",
     "n": 15,
     "share25": 0,
     "ordinary": 0.006,
     "median": 0.0589,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "price",
     "bucket": "$10+",
     "n": 1731,
     "share25": 0.0162,
     "ordinary": 0.0014,
     "median": 0.0411,
     "z": 7.52,
     "verdict": "passed"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 0,
     "share25": null,
     "ordinary": 0.0059,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 0,
     "share25": null,
     "ordinary": 0.0032,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 35,
     "share25": 0,
     "ordinary": 0.0018,
     "median": 0.0335,
     "z": -8.81,
     "verdict": "did not pass"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 333,
     "share25": 0.018,
     "ordinary": 0.0009,
     "median": 0.0454,
     "z": 2.69,
     "verdict": "passed"
    },
    {
     "type": "miss",
     "kind": "price",
     "bucket": "under $10",
     "n": 6,
     "share25": 0,
     "ordinary": 0.006,
     "median": 0.0698,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "price",
     "bucket": "$10+",
     "n": 362,
     "share25": 0.0166,
     "ordinary": 0.0014,
     "median": 0.0441,
     "z": 2.61,
     "verdict": "passed"
    }
   ],
   "parts": [
    {
     "id": "A",
     "label": "long after a beat",
     "n": 1502,
     "groups": 5,
     "mean": -0.005,
     "each": -0.005,
     "t": null,
     "under10": 0.0452,
     "over10": -0.0055,
     "verdict": "too few to tell"
    },
    {
     "id": "B",
     "label": "short after a miss",
     "n": 315,
     "groups": 4,
     "mean": -0.0117,
     "each": -0.0117,
     "t": null,
     "under10": 0.0898,
     "over10": -0.0136,
     "verdict": "too few to tell"
    },
    {
     "id": "C",
     "label": "long after a reaction of +10% or more",
     "n": 7396,
     "groups": 26,
     "mean": -0.0103,
     "each": -0.0124,
     "t": -1.93,
     "under10": -0.0161,
     "over10": -0.012,
     "verdict": "did not pass"
    },
    {
     "id": "D",
     "label": "short after a reaction of -10% or worse",
     "n": 7916,
     "groups": 24,
     "mean": 0.0038,
     "each": -0.0007,
     "t": 0.59,
     "under10": -0.0279,
     "over10": 0.0119,
     "verdict": "did not pass"
    }
   ]
  },
  "traded": {
   "verdict": "passed in part",
   "after": "did not pass",
   "all": {
    "n": 73359,
    "share25": 0.0313,
    "share10": 0.2175,
    "median": 0.045,
    "up": 0.4159
   },
   "cells": [
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 7964,
     "share25": 0.0362,
     "ordinary": 0.005,
     "median": 0.0432,
     "z": 10.9,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 18075,
     "share25": 0.0491,
     "ordinary": 0.003,
     "median": 0.0543,
     "z": 17.77,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 26195,
     "share25": 0.0308,
     "ordinary": 0.0018,
     "median": 0.0474,
     "z": 12.69,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 21125,
     "share25": 0.0148,
     "ordinary": 0.0009,
     "median": 0.0375,
     "z": 9.78,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "price",
     "bucket": "under $10",
     "n": 15035,
     "share25": 0.0678,
     "ordinary": 0.0064,
     "median": 0.0656,
     "z": 15.56,
     "verdict": "passed"
    },
    {
     "type": "any",
     "kind": "price",
     "bucket": "$10+",
     "n": 58324,
     "share25": 0.0219,
     "ordinary": 0.001,
     "median": 0.0412,
     "z": 12.55,
     "verdict": "passed"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 0,
     "share25": null,
     "ordinary": 0.005,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 3,
     "share25": 0,
     "ordinary": 0.003,
     "median": 0.0388,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 99,
     "share25": 0.0101,
     "ordinary": 0.0018,
     "median": 0.037,
     "z": 0.91,
     "verdict": "did not pass"
    },
    {
     "type": "beat",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 1644,
     "share25": 0.0164,
     "ordinary": 0.0009,
     "median": 0.0417,
     "z": 7.45,
     "verdict": "passed"
    },
    {
     "type": "beat",
     "kind": "price",
     "bucket": "under $10",
     "n": 15,
     "share25": 0,
     "ordinary": 0.0064,
     "median": 0.0589,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "beat",
     "kind": "price",
     "bucket": "$10+",
     "n": 1731,
     "share25": 0.0162,
     "ordinary": 0.001,
     "median": 0.0411,
     "z": 7.6,
     "verdict": "passed"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "under $1M a day",
     "n": 0,
     "share25": null,
     "ordinary": 0.005,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$1M-$10M",
     "n": 0,
     "share25": null,
     "ordinary": 0.003,
     "median": null,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$10M-$100M",
     "n": 35,
     "share25": 0,
     "ordinary": 0.0018,
     "median": 0.0335,
     "z": -9.05,
     "verdict": "did not pass"
    },
    {
     "type": "miss",
     "kind": "dollar volume",
     "bucket": "$100M+",
     "n": 333,
     "share25": 0.018,
     "ordinary": 0.0009,
     "median": 0.0454,
     "z": 2.69,
     "verdict": "passed"
    },
    {
     "type": "miss",
     "kind": "price",
     "bucket": "under $10",
     "n": 6,
     "share25": 0,
     "ordinary": 0.0064,
     "median": 0.0698,
     "z": null,
     "verdict": "too few to tell"
    },
    {
     "type": "miss",
     "kind": "price",
     "bucket": "$10+",
     "n": 362,
     "share25": 0.0166,
     "ordinary": 0.001,
     "median": 0.0441,
     "z": 2.65,
     "verdict": "passed"
    }
   ],
   "parts": [
    {
     "id": "A",
     "label": "long after a beat",
     "n": 1502,
     "groups": 5,
     "mean": -0.005,
     "each": -0.005,
     "t": null,
     "under10": 0.0452,
     "over10": -0.0055,
     "verdict": "too few to tell"
    },
    {
     "id": "B",
     "label": "short after a miss",
     "n": 315,
     "groups": 4,
     "mean": -0.0117,
     "each": -0.0117,
     "t": null,
     "under10": 0.0898,
     "over10": -0.0136,
     "verdict": "too few to tell"
    },
    {
     "id": "C",
     "label": "long after a reaction of +10% or more",
     "n": 7349,
     "groups": 26,
     "mean": -0.0096,
     "each": -0.0116,
     "t": -1.74,
     "under10": -0.0213,
     "over10": -0.009,
     "verdict": "did not pass"
    },
    {
     "id": "D",
     "label": "short after a reaction of -10% or worse",
     "n": 7817,
     "groups": 24,
     "mean": 0.0028,
     "each": -0.0017,
     "t": 0.45,
     "under10": -0.0191,
     "over10": 0.0102,
     "verdict": "did not pass"
    }
   ]
  }
 },
 "readings": {
  "registerId": "2026-12-31-tests3f-drivers-tests-on-traded-prices",
  "rows": {
   "before": 796052,
   "leave": 6140,
   "leaveSecond": 6140,
   "leaveBoth": 6140,
   "join": 89,
   "joinSecond": 89,
   "joinBoth": 89
  },
  "differ": {
   "plain": [],
   "traded": []
  },
  "planted": {
   "moved": 36,
   "late": 27
  },
  "plain": {
   "readings": [
    {
     "key": "nearHigh",
     "label": "Within 5% of the 52-week high",
     "verdict": "no edge",
     "dates": 196,
     "flagged": 95590,
     "h5": -0.001452,
     "t5": -1.51,
     "h20": -0.004777,
     "t20": -1.585,
     "net5": -0.006452,
     "net20": -0.009777
    },
    {
     "key": "farFromHigh",
     "label": "50% or more below the 52-week high",
     "verdict": "no edge",
     "dates": 196,
     "flagged": 81459,
     "h5": -0.003983,
     "t5": -2.323,
     "h20": -0.013039,
     "t20": -2.32,
     "net5": -0.008983,
     "net20": -0.018039
    },
    {
     "key": "up5",
     "label": "Up 10% or more in 5 sessions",
     "verdict": "no edge",
     "dates": 234,
     "flagged": 50834,
     "h5": 0.001625,
     "t5": 0.831,
     "h20": 0.005315,
     "t20": 1.104,
     "net5": -0.003375,
     "net20": 0.000315
    },
    {
     "key": "illiquid",
     "label": "Under $1 million a day traded",
     "verdict": "points the other way",
     "dates": 234,
     "flagged": 100589,
     "h5": -0.00319,
     "t5": -4.744,
     "h20": -0.01176,
     "t20": -6.297,
     "net5": -0.00819,
     "net20": -0.01676
    },
    {
     "key": "sectorLead",
     "label": "Sector fund ahead of SPY by 1%+ over 5 sessions",
     "verdict": "no edge",
     "dates": 220,
     "flagged": 200482,
     "h5": -0.000767,
     "t5": -0.837,
     "h20": -0.002066,
     "t20": -1.203,
     "net5": -0.005767,
     "net20": -0.007066
    },
    {
     "key": "sectorLag",
     "label": "Sector fund behind SPY by 1%+ over 5 sessions",
     "verdict": "no edge",
     "dates": 230,
     "flagged": 235178,
     "h5": 0.000449,
     "t5": 0.62,
     "h20": 0.00045,
     "t20": 0.308,
     "net5": -0.004551,
     "net20": -0.00455
    },
    {
     "key": "reverseSplit",
     "label": "Reverse split within a year",
     "verdict": "no edge",
     "dates": 234,
     "flagged": 9601,
     "h5": -0.007141,
     "t5": -2.197,
     "h20": -0.022287,
     "t20": -2.446,
     "net5": -0.012141,
     "net20": -0.027287
    }
   ]
  },
  "traded": {
   "readings": [
    {
     "key": "nearHigh",
     "label": "Within 5% of the 52-week high",
     "verdict": "no edge",
     "dates": 196,
     "flagged": 95565,
     "h5": -0.001459,
     "t5": -1.53,
     "h20": -0.004803,
     "t20": -1.622,
     "net5": -0.006459,
     "net20": -0.009803
    },
    {
     "key": "farFromHigh",
     "label": "50% or more below the 52-week high",
     "verdict": "no edge",
     "dates": 196,
     "flagged": 77286,
     "h5": -0.004245,
     "t5": -2.455,
     "h20": -0.014232,
     "t20": -2.551,
     "net5": -0.009245,
     "net20": -0.019232
    },
    {
     "key": "up5",
     "label": "Up 10% or more in 5 sessions",
     "verdict": "no edge",
     "dates": 234,
     "flagged": 49998,
     "h5": 0.001728,
     "t5": 0.878,
     "h20": 0.005468,
     "t20": 1.158,
     "net5": -0.003272,
     "net20": 0.000468
    },
    {
     "key": "illiquid",
     "label": "Under $1 million a day traded",
     "verdict": "points the other way",
     "dates": 234,
     "flagged": 96882,
     "h5": -0.002957,
     "t5": -4.406,
     "h20": -0.011142,
     "t20": -6.045,
     "net5": -0.007957,
     "net20": -0.016142
    },
    {
     "key": "sectorLead",
     "label": "Sector fund ahead of SPY by 1%+ over 5 sessions",
     "verdict": "no edge",
     "dates": 220,
     "flagged": 199023,
     "h5": -0.00078,
     "t5": -0.853,
     "h20": -0.002284,
     "t20": -1.359,
     "net5": -0.00578,
     "net20": -0.007284
    },
    {
     "key": "sectorLag",
     "label": "Sector fund behind SPY by 1%+ over 5 sessions",
     "verdict": "no edge",
     "dates": 230,
     "flagged": 233336,
     "h5": 0.000484,
     "t5": 0.664,
     "h20": 0.000288,
     "t20": 0.197,
     "net5": -0.004516,
     "net20": -0.004712
    },
    {
     "key": "reverseSplit",
     "label": "Reverse split within a year",
     "verdict": "no edge",
     "dates": 234,
     "flagged": 9279,
     "h5": -0.006317,
     "t5": -2.035,
     "h20": -0.018343,
     "t20": -2.221,
     "net5": -0.011317,
     "net20": -0.023343
    }
   ]
  }
 }
} as const;

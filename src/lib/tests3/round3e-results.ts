// Written by research/tests/round3e-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs
// written apart do not agree; "planted" counts the limits each planted mistake broke. Months judged before: no new pass.
export const round3eResults = {
 "registerId": "2026-12-31-tests3e-sharp-rise-tests-on-traded-prices",
 "rows": {
  "before": 279377,
  "leave": 750,
  "leaveSecond": 749,
  "leaveBoth": 741,
  "join": 6,
  "joinSecond": 6,
  "joinBoth": 6
 },
 "picks": {
  "before": 13243,
  "leave": 199,
  "leaveSecond": 199,
  "leaveBoth": 199,
  "join": 173,
  "joinSecond": 173,
  "joinBoth": 173
 },
 "differ": {
  "plain": [
   "N3 UP25_10 check, mean: -0.00785 and -0.00926",
   "N3 UP25_10 check, t: -1.915 and -2.33516",
   "N3 EXPLODE60 check, mean: -0.0085 and -0.00651",
   "N3 EXPLODE60 check, t: -1.709 and -1.27169",
   "N5 UP50_20 check, t: -1.859 and -1.58757",
   "R3 UP25_10, reads: NOT REPEATED and CONFIRMED",
   "R5 EXPLODE60 check, mean: 0.00687 and 0.00797",
   "v2 UP25_10, slope in its bars: true and false",
   "v3 UP25_10 over v1, gain: 0.00012 and 0.00014",
   "v3 UP25_10, signs used: R1 R2 R5 and R1 R2 R3 R5",
   "v3 UP50_20, slope in its bars: false and true",
   "D2 check, gap: 0.02075 and 0.02293",
   "D3 check, gap: 0.01708 and 0.01826",
   "D4 check, gap: -0.00316 and -0.01463",
   "D4 check, t: -0.143 and -0.64769",
   "matched rise, second: 0.01389 and 0.01276"
  ],
  "traded": [
   "N3 UP25_10 check, mean: -0.00783 and -0.00928",
   "N3 UP25_10 check, t: -1.889 and -2.32424",
   "N3 EXPLODE60 check, mean: -0.00865 and -0.00667",
   "N3 EXPLODE60 check, t: -1.737 and -1.29855",
   "R3 UP25_10, reads: NOT REPEATED and CONFIRMED",
   "R5 EXPLODE60 check, mean: 0.00691 and 0.00814",
   "v3 UP25_10 over v1, gain: 0.00012 and 0.00014",
   "v3 UP25_10, signs used: R1 R2 R5 and R1 R2 R3 R5",
   "D1 check, gap: 0.03413 and 0.03517",
   "D2 check, gap: 0.01978 and 0.02296",
   "D3 check, gap: 0.01269 and 0.01378",
   "D4 check, gap: 0.00266 and -0.00785",
   "D4 check, t: 0.126 and -0.34071",
   "D6 check, gap: 0.00325 and 0.00476"
  ]
 },
 "calendar": {
  "plain": [
   "matched rise, second: 0.01389 and 0.01276"
  ],
  "traded": []
 },
 "planted": {
  "moved": 98,
  "late": 104,
  "level": 36
 },
 "changed": [
  {
   "study": "v2",
   "sign": "N7",
   "name": "Squeeze setup",
   "target": "EXPLODE60",
   "was": "NOT CARRIED",
   "now": "NOT REPEATED"
  },
  {
   "study": "v3",
   "sign": "R10",
   "name": "Higher lows under a ceiling",
   "target": "EXPLODE60",
   "was": "NOT CARRIED",
   "now": "NOT REPEATED"
  },
  {
   "study": "v3",
   "sign": "R11",
   "name": "Year's big winner",
   "target": "EXPLODE60",
   "was": "NOT CARRIED",
   "now": "CONFIRMED"
  }
 ],
 "untouched": {
  "coins": true,
  "assets": true,
  "earnings": true
 },
 "plain": {
  "v1": {
   "shorted": {
    "verdict": "fails",
    "n": 32214,
    "effect": -0.001212,
    "t": -0.746
   },
   "gaps": {
    "verdict": "fails",
    "n": 10589,
    "effect": 0.000563,
    "t": 0.17
   },
   "bigday": {
    "verdict": "fails",
    "n": 16646,
    "effect": 0.003667,
    "t": 0.498
   }
  },
  "v2": {
   "rows": 279377,
   "stocks": 3651,
   "verdict": "did not pass",
   "targets": [
    {
     "target": "UP25_10",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "N1"
     ],
     "rows": 112945,
     "over1": {
      "mean": 0.000001,
      "t": 0.08
     },
     "overBase": {
      "mean": 0.001034,
      "t": 2.6
     },
     "bhP": 0.93599,
     "slope": 0.802,
     "top": 0.1657,
     "top1": 0.1671,
     "all": 0.0298,
     "down": 0.1186,
     "down1": 0.1129,
     "allDown": 0.0201
    },
    {
     "target": "UP50_20",
     "verdict": "NO NEW INGREDIENT",
     "uses": [],
     "rows": 109578,
     "over1": {
      "mean": 0,
      "t": null
     },
     "overBase": {
      "mean": 0.000457,
      "t": 2.02
     },
     "bhP": null,
     "slope": 0.796,
     "top": 0.1118,
     "top1": 0.1118,
     "all": 0.0166,
     "down": 0.0956,
     "down1": 0.0956,
     "allDown": 0.0177
    },
    {
     "target": "EXPLODE60",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "N1"
     ],
     "rows": 96132,
     "over1": {
      "mean": -0.000005,
      "t": -0.2
     },
     "overBase": {
      "mean": 0.006255,
      "t": 5.8
     },
     "bhP": 0.93599,
     "slope": 0.761,
     "top": 0.3033,
     "top1": 0.3017,
     "all": 0.0833,
     "down": 0.0867,
     "down1": 0.0867,
     "allDown": 0.0158
    }
   ]
  },
  "v3": {
   "verdict": "passed in part",
   "targets": [
    {
     "target": "UP25_10",
     "verdict": "PASSED",
     "uses": [
      "R1",
      "R2",
      "R5"
     ],
     "rows": 112945,
     "over1": {
      "mean": 0.000118,
      "t": 3.68
     },
     "overBase": {
      "mean": 0.001151,
      "t": 2.87
     },
     "bhP": 0.00047,
     "slope": 0.808,
     "top": 0.2014,
     "top1": 0.1671,
     "all": 0.0298,
     "down": 0.1243,
     "down1": 0.1129,
     "allDown": 0.0201
    },
    {
     "target": "UP50_20",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "R1",
      "R2",
      "R5"
     ],
     "rows": 109578,
     "over1": {
      "mean": 0.000049,
      "t": 1.56
     },
     "overBase": {
      "mean": 0.000506,
      "t": 2.09
     },
     "bhP": 0.11903,
     "slope": 0.799,
     "top": 0.1309,
     "top1": 0.1118,
     "all": 0.0166,
     "down": 0.1074,
     "down1": 0.0956,
     "allDown": 0.0177
    },
    {
     "target": "EXPLODE60",
     "verdict": "NO NEW INGREDIENT",
     "uses": [],
     "rows": 96132,
     "over1": {
      "mean": 0,
      "t": null
     },
     "overBase": {
      "mean": 0.00626,
      "t": 5.84
     },
     "bhP": null,
     "slope": 0.761,
     "top": 0.3017,
     "top1": 0.3017,
     "all": 0.0833,
     "down": 0.0867,
     "down1": 0.0867,
     "allDown": 0.0158
    }
   ],
   "trees": {
    "UP25_10": {
     "verdict": "BEAT THE BASELINE",
     "t": 3.24
    },
    "UP50_20": {
     "verdict": "BEAT THE BASELINE",
     "t": 2.71
    },
    "EXPLODE60": {
     "verdict": "BEAT THE BASELINE",
     "t": 3.65
    }
   }
  },
  "downside": {
   "verdict": "NO FILTER",
   "carried": [
    "D5"
   ]
  },
  "exits": {
   "n": 13243,
   "hold": 0.111157,
   "holdAll": 0.0364622,
   "median": -0.00499375,
   "rules": {
    "TRAIL": {
     "mean": 0.0500304,
     "diff": -0.061126,
     "z": -2.61,
     "passes": false
    },
    "STOP": {
     "mean": 0.054268,
     "diff": -0.056889,
     "z": -3.06,
     "passes": false
    },
    "TARGET": {
     "mean": 0.0514395,
     "diff": -0.059717,
     "z": -2.78,
     "passes": false
    },
    "HALF": {
     "mean": 0.0415318,
     "diff": -0.069625,
     "z": -2.7,
     "passes": false
    }
   }
  },
  "score": {
   "picks": {
    "n": 13243,
    "up": 0.27682549271313145,
    "down": 0.18326663142792418
   },
   "all": {
    "n": 132439,
    "up": 0.080444582033993,
    "down": 0.051336841866821706
   },
   "fifths": [
    {
     "n": 26487,
     "up": 0.1822025899497867,
     "down": 0.10420206138860573
    },
    {
     "n": 26490,
     "up": 0.08693846734616836,
     "down": 0.06353340883352208
    },
    {
     "n": 26485,
     "up": 0.05467245610723051,
     "down": 0.038889937700585235
    },
    {
     "n": 26490,
     "up": 0.043450358625896565,
     "down": 0.027180067950169876
    },
    {
     "n": 26487,
     "up": 0.03496054668327859,
     "down": 0.02287914826141126
    }
   ]
  },
  "header": {
   "verdict": "did not pass",
   "stockDays": 580526,
   "stocks": 3655,
   "passed": 0,
   "best": {
    "bucket": "ytd-bottom",
    "h": 20,
    "mean": 0.006632,
    "t": 3.472
   }
  },
  "matched": {
   "jump": "NO EDGE",
   "ret": "NO EDGE",
   "kept": 4734,
   "rise": 0.012469,
   "first": 2.28,
   "second": 1.83,
   "gain": -0.002487,
   "check": true
  }
 },
 "traded": {
  "v1": {
   "shorted": {
    "verdict": "fails",
    "n": 32126,
    "effect": -0.001276,
    "t": -0.785
   },
   "gaps": {
    "verdict": "fails",
    "n": 10458,
    "effect": 0.001695,
    "t": 0.524
   },
   "bigday": {
    "verdict": "fails",
    "n": 16603,
    "effect": 0.004098,
    "t": 0.553
   }
  },
  "v2": {
   "rows": 278633,
   "stocks": 3651,
   "verdict": "did not pass",
   "targets": [
    {
     "target": "UP25_10",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "N1"
     ],
     "rows": 112782,
     "over1": {
      "mean": 0.000001,
      "t": 0.12
     },
     "overBase": {
      "mean": 0.001051,
      "t": 2.74
     },
     "bhP": 0.90745,
     "slope": 0.807,
     "top": 0.1686,
     "top1": 0.1686,
     "all": 0.0297,
     "down": 0.1286,
     "down1": 0.1257,
     "allDown": 0.0199
    },
    {
     "target": "UP50_20",
     "verdict": "NO NEW INGREDIENT",
     "uses": [],
     "rows": 109416,
     "over1": {
      "mean": 0,
      "t": null
     },
     "overBase": {
      "mean": 0.000468,
      "t": 2.18
     },
     "bhP": null,
     "slope": 0.804,
     "top": 0.1147,
     "top1": 0.1147,
     "all": 0.0164,
     "down": 0.1088,
     "down1": 0.1088,
     "allDown": 0.0175
    },
    {
     "target": "EXPLODE60",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "N1"
     ],
     "rows": 95972,
     "over1": {
      "mean": -0.000003,
      "t": -0.13
     },
     "overBase": {
      "mean": 0.00619,
      "t": 5.98
     },
     "bhP": 0.90745,
     "slope": 0.771,
     "top": 0.3067,
     "top1": 0.3033,
     "all": 0.0831,
     "down": 0.1,
     "down1": 0.1017,
     "allDown": 0.0155
    }
   ]
  },
  "v3": {
   "verdict": "passed in part",
   "targets": [
    {
     "target": "UP25_10",
     "verdict": "PASSED",
     "uses": [
      "R1",
      "R2",
      "R5"
     ],
     "rows": 112782,
     "over1": {
      "mean": 0.000116,
      "t": 3.64
     },
     "overBase": {
      "mean": 0.001166,
      "t": 3
     },
     "bhP": 0.00082,
     "slope": 0.813,
     "top": 0.1971,
     "top1": 0.1686,
     "all": 0.0297,
     "down": 0.1329,
     "down1": 0.1257,
     "allDown": 0.0199
    },
    {
     "target": "UP50_20",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "R1",
      "R2",
      "R5"
     ],
     "rows": 109416,
     "over1": {
      "mean": 0.000047,
      "t": 1.49
     },
     "overBase": {
      "mean": 0.000515,
      "t": 2.22
     },
     "bhP": 0.1491,
     "slope": 0.806,
     "top": 0.1353,
     "top1": 0.1147,
     "all": 0.0164,
     "down": 0.1162,
     "down1": 0.1088,
     "allDown": 0.0175
    },
    {
     "target": "EXPLODE60",
     "verdict": "NOT BETTER THAN V1",
     "uses": [
      "R11"
     ],
     "rows": 95972,
     "over1": {
      "mean": -0.00007,
      "t": -1.44
     },
     "overBase": {
      "mean": 0.006123,
      "t": 5.81
     },
     "bhP": 0.1491,
     "slope": 0.764,
     "top": 0.3117,
     "top1": 0.3033,
     "all": 0.0831,
     "down": 0.0917,
     "down1": 0.1017,
     "allDown": 0.0155
    }
   ],
   "trees": {
    "UP25_10": {
     "verdict": "BEAT THE BASELINE",
     "t": 2.98
    },
    "UP50_20": {
     "verdict": "BEAT THE BASELINE",
     "t": 2.6
    },
    "EXPLODE60": {
     "verdict": "BEAT THE BASELINE",
     "t": 3.52
    }
   }
  },
  "downside": {
   "verdict": "NO FILTER",
   "carried": [
    "D5"
   ]
  },
  "exits": {
   "n": 13217,
   "hold": 0.104737,
   "holdAll": 0.0365533,
   "median": -0.00499375,
   "rules": {
    "TRAIL": {
     "mean": 0.0489847,
     "diff": -0.055752,
     "z": -2.41,
     "passes": false
    },
    "STOP": {
     "mean": 0.0553258,
     "diff": -0.049411,
     "z": -2.94,
     "passes": false
    },
    "TARGET": {
     "mean": 0.0504169,
     "diff": -0.05432,
     "z": -2.64,
     "passes": false
    },
    "HALF": {
     "mean": 0.040424,
     "diff": -0.064313,
     "z": -2.59,
     "passes": false
    }
   }
  },
  "score": {
   "picks": {
    "n": 13217,
    "up": 0.2750245895437694,
    "down": 0.1843837482030718
   },
   "all": {
    "n": 132176,
    "up": 0.08009018278658758,
    "down": 0.05070512044546665
   },
   "fifths": [
    {
     "n": 26438,
     "up": 0.18076253876995235,
     "down": 0.10783720402451018
    },
    {
     "n": 26435,
     "up": 0.08681672025723473,
     "down": 0.06128239076981275
    },
    {
     "n": 26430,
     "up": 0.054975406734771096,
     "down": 0.037495270525917515
    },
    {
     "n": 26437,
     "up": 0.04228921587169497,
     "down": 0.025456746226878997
    },
    {
     "n": 26436,
     "up": 0.03559540021183235,
     "down": 0.02144802541988198
    }
   ]
  },
  "header": {
   "verdict": "did not pass",
   "stockDays": 578949,
   "stocks": 3654,
   "passed": 0,
   "best": {
    "bucket": "ytd-bottom",
    "h": 20,
    "mean": 0.006647,
    "t": 3.616
   }
  },
  "matched": {
   "jump": "NO EDGE",
   "ret": "NO EDGE",
   "kept": 4876,
   "rise": 0.012103,
   "first": 2.47,
   "second": 1.74,
   "gain": -0.002997,
   "check": true
  }
 }
} as const;

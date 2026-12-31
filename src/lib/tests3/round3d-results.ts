// Written by research/tests/round3d-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs
// written apart do not agree; "planted" counts the limits each planted mistake broke. Months and dates judged before: no new pass.
export const round3dResults = {
 "squeeze": {
  "registerId": "2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices",
  "rows": {
   "before": 322641,
   "leave": 914,
   "leaveSecond": 913,
   "leaveBoth": 904,
   "join": 8,
   "joinSecond": 8,
   "joinBoth": 8
  },
  "differ": {
   "mended": [
    "rebuilt score, late t: 5.064 and 4.58226"
   ],
   "traded": []
  },
  "planted": {
   "full": 5,
   "moved": 9,
   "late": 29
  },
  "mended": {
   "steps": {
    "v2": {
     "fits": 344,
     "shorter": 37
    },
    "v3": {
     "fits": 270,
     "shorter": 7
    },
    "rebuilt": {
     "fits": 90,
     "shorter": 0
    },
    "combined": {
     "fits": 132,
     "shorter": 33
    },
    "moves": {
     "fits": 352,
     "shorter": 332
    }
   },
   "v1": [
    {
     "arm": "A",
     "target": "UP10_5",
     "verdict": "did not pass",
     "slope": 0.476
    },
    {
     "arm": "B",
     "target": "UP10_5",
     "verdict": "did not pass",
     "slope": 0.682
    },
    {
     "arm": "A",
     "target": "UP25_10",
     "verdict": "passed",
     "slope": 0.953
    },
    {
     "arm": "B",
     "target": "UP25_10",
     "verdict": "passed",
     "slope": 1.008
    },
    {
     "arm": "A",
     "target": "UP50_20",
     "verdict": "passed",
     "slope": 0.881
    },
    {
     "arm": "B",
     "target": "UP50_20",
     "verdict": "passed",
     "slope": 0.973
    },
    {
     "arm": "A",
     "target": "DOWN10_5",
     "verdict": "passed",
     "slope": 0.833
    },
    {
     "arm": "B",
     "target": "DOWN10_5",
     "verdict": "passed",
     "slope": 1.06
    }
   ],
   "v2": [
    {
     "target": "UP10_5",
     "verdict": "did not pass",
     "n": 255278,
     "over1": {
      "mean": 0.000561,
      "t": 3.94
     },
     "overBase": {
      "mean": 0.000656,
      "t": 4.26
     },
     "slope": 0.745
    },
    {
     "target": "UP25_10",
     "verdict": "passed",
     "n": 255278,
     "over1": {
      "mean": 0.000304,
      "t": 7.26
     },
     "overBase": {
      "mean": 0.000381,
      "t": 7.07
     },
     "slope": 0.919
    },
    {
     "target": "UP50_20",
     "verdict": "passed",
     "n": 255278,
     "over1": {
      "mean": 0.000103,
      "t": 5.35
     },
     "overBase": {
      "mean": 0.000117,
      "t": 5.37
     },
     "slope": 0.936
    },
    {
     "target": "DOWN10_5",
     "verdict": "passed",
     "n": 255278,
     "over1": {
      "mean": 0.000809,
      "t": 6.68
     },
     "overBase": {
      "mean": 0.000905,
      "t": 6.7
     },
     "slope": 1.021
    }
   ],
   "v3": {
    "up": {
     "pass": true,
     "over2": {
      "mean": 0.00048,
      "t": 4.06
     },
     "overBase": {
      "mean": 0.000838,
      "t": 5.56
     }
    },
    "direction": {
     "pass": false,
     "auc": 0.531,
     "lo": 0.502
    }
   },
   "rebuilt": {
    "verdict": "passed",
    "up": 0.074839,
    "allUp": 0.02595,
    "down": 0.045053,
    "allDown": 0.016608,
    "early": 5.71,
    "late": 5.064
   },
   "combined": {
    "verdict": "passed",
    "over2": {
     "mean": 0.000082,
     "t": 2.16
    },
    "overBase": {
     "mean": 0.000459,
     "t": 5.6
    },
    "slope": 0.899
   },
   "regime": "too few to tell",
   "moves": {
    "verdict": "did not pass",
    "overSwing": {
     "mean": 0.000337,
     "t": 1.64
    },
    "overBase": {
     "mean": 0.003974,
     "t": 13.58
    },
    "slope": 0.909
   }
  },
  "traded": {
   "steps": {
    "v2": {
     "fits": 344,
     "shorter": 40
    },
    "v3": {
     "fits": 270,
     "shorter": 14
    },
    "rebuilt": {
     "fits": 90,
     "shorter": 0
    },
    "combined": {
     "fits": 132,
     "shorter": 42
    },
    "moves": {
     "fits": 352,
     "shorter": 335
    }
   },
   "v1": [
    {
     "arm": "A",
     "target": "UP10_5",
     "verdict": "did not pass",
     "slope": 0.473
    },
    {
     "arm": "B",
     "target": "UP10_5",
     "verdict": "did not pass",
     "slope": 0.677
    },
    {
     "arm": "A",
     "target": "UP25_10",
     "verdict": "passed",
     "slope": 0.94
    },
    {
     "arm": "B",
     "target": "UP25_10",
     "verdict": "passed",
     "slope": 0.996
    },
    {
     "arm": "A",
     "target": "UP50_20",
     "verdict": "passed",
     "slope": 0.866
    },
    {
     "arm": "B",
     "target": "UP50_20",
     "verdict": "passed",
     "slope": 0.957
    },
    {
     "arm": "A",
     "target": "DOWN10_5",
     "verdict": "passed",
     "slope": 0.837
    },
    {
     "arm": "B",
     "target": "DOWN10_5",
     "verdict": "passed",
     "slope": 1.062
    }
   ],
   "v2": [
    {
     "target": "UP10_5",
     "verdict": "did not pass",
     "n": 254591,
     "over1": {
      "mean": 0.000548,
      "t": 3.9
     },
     "overBase": {
      "mean": 0.000643,
      "t": 4.21
     },
     "slope": 0.742
    },
    {
     "target": "UP25_10",
     "verdict": "passed",
     "n": 254591,
     "over1": {
      "mean": 0.000296,
      "t": 7.07
     },
     "overBase": {
      "mean": 0.000373,
      "t": 6.91
     },
     "slope": 0.917
    },
    {
     "target": "UP50_20",
     "verdict": "passed",
     "n": 254591,
     "over1": {
      "mean": 0.000097,
      "t": 5.26
     },
     "overBase": {
      "mean": 0.000111,
      "t": 5.29
     },
     "slope": 0.932
    },
    {
     "target": "DOWN10_5",
     "verdict": "passed",
     "n": 254591,
     "over1": {
      "mean": 0.000779,
      "t": 6.51
     },
     "overBase": {
      "mean": 0.000876,
      "t": 6.55
     },
     "slope": 1.023
    }
   ],
   "v3": {
    "up": {
     "pass": true,
     "over2": {
      "mean": 0.000499,
      "t": 4.23
     },
     "overBase": {
      "mean": 0.00085,
      "t": 5.7
     }
    },
    "direction": {
     "pass": false,
     "auc": 0.51,
     "lo": 0.477
    }
   },
   "rebuilt": {
    "verdict": "passed",
    "up": 0.07452,
    "allUp": 0.025663,
    "down": 0.041326,
    "allDown": 0.016308,
    "early": 5.585,
    "late": 4.684
   },
   "combined": {
    "verdict": "passed",
    "over2": {
     "mean": 0.000081,
     "t": 2.18
    },
    "overBase": {
     "mean": 0.000451,
     "t": 5.55
    },
    "slope": 0.898
   },
   "regime": "too few to tell",
   "moves": {
    "verdict": "did not pass",
    "overSwing": {
     "mean": 0.000358,
     "t": 1.87
    },
    "overBase": {
     "mean": 0.003908,
     "t": 13.84
    },
    "slope": 0.913
   }
  }
 },
 "bands": {
  "registerId": "2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices",
  "rows": {
   "before": 1468457,
   "leave": 2831,
   "leaveSecond": 2831,
   "leaveBoth": 2831,
   "join": 395,
   "joinSecond": 395,
   "joinBoth": 395
  },
  "differ": {
   "plain": [],
   "traded": []
  },
  "planted": {
   "moved": 7,
   "nocost": 8,
   "late": 8
  },
  "plain": {
   "expansion": [
    {
     "h": 5,
     "dev": {
      "D": 0.1387,
      "t": 9.09,
      "ratio": 1.2436
     },
     "held": {
      "D": 0.1455,
      "t": 12.87,
      "ratio": 1.2578,
      "days": 28665
     }
    },
    {
     "h": 10,
     "dev": {
      "D": 0.1267,
      "t": 8.53,
      "ratio": 1.2558
     },
     "held": {
      "D": 0.1431,
      "t": 11.31,
      "ratio": 1.2842,
      "days": 14613
     }
    },
    {
     "h": 20,
     "dev": {
      "D": 0.1257,
      "t": 6.38,
      "ratio": 1.267
     },
     "held": {
      "D": 0.1539,
      "t": 7.91,
      "ratio": 1.3103,
      "days": 7050
     }
    }
   ],
   "trend": {
    "dev": {
     "trades": 5435,
     "week": -0.008966,
     "t": -3.47
    },
    "held": {
     "trades": 5080,
     "week": -0.008313,
     "t": -2.52
    }
   },
   "volume": {
    "dev": {
     "trades": 2100,
     "week": -0.009611,
     "t": -2.45
    },
    "held": {
     "trades": 1919,
     "week": -0.004653,
     "t": -1.05
    }
   },
   "breakVerdict": "NO EDGE"
  },
  "traded": {
   "expansion": [
    {
     "h": 5,
     "dev": {
      "D": 0.1386,
      "t": 9.13,
      "ratio": 1.2435
     },
     "held": {
      "D": 0.1453,
      "t": 12.78,
      "ratio": 1.2566,
      "days": 28650
     }
    },
    {
     "h": 10,
     "dev": {
      "D": 0.1264,
      "t": 8.5,
      "ratio": 1.2554
     },
     "held": {
      "D": 0.1447,
      "t": 11.21,
      "ratio": 1.2831,
      "days": 14603
     }
    },
    {
     "h": 20,
     "dev": {
      "D": 0.1243,
      "t": 6.25,
      "ratio": 1.2655
     },
     "held": {
      "D": 0.1555,
      "t": 7.87,
      "ratio": 1.3108,
      "days": 7046
     }
    }
   ],
   "trend": {
    "dev": {
     "trades": 5430,
     "week": -0.00889,
     "t": -3.47
    },
    "held": {
     "trades": 5081,
     "week": -0.008254,
     "t": -2.51
    }
   },
   "volume": {
    "dev": {
     "trades": 2096,
     "week": -0.010103,
     "t": -2.72
    },
    "held": {
     "trades": 1919,
     "week": -0.004484,
     "t": -1.02
    }
   },
   "breakVerdict": "NO EDGE"
  }
 }
} as const;

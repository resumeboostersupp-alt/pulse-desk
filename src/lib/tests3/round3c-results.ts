// Written by research/tests/round3c-results.mjs. Do not edit by hand. Each figure was reached by two programs written apart,
// except the bars on the current score, the random draws and the swings-alone lines, which the first program alone reads.
export const round3cResults = {
 "first": {
  "registerId": "2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices",
  "rows": {
   "leave": 1211,
   "join": 9,
   "before": 583436
  },
  "wl": {
   "5": {
    "plain": {
     "rows": 583436,
     "n": 229124,
     "auc": 0.5154,
     "brier": 0.245345,
     "brierBase": 0.245362,
     "base": 0.4296,
     "spread": -0.008074,
     "t": -1.42,
     "wouldChoose": {
      "family": "ensemble",
      "cuts": {
       "strongBuy": null,
       "buy": null,
       "sell": null,
       "strongSell": null
      }
     },
     "bands": {}
    },
    "traded": {
     "rows": 582234,
     "n": 228875,
     "auc": 0.515,
     "brier": 0.24529,
     "brierBase": 0.245364,
     "base": 0.4296,
     "spread": -0.009265,
     "t": -1.73,
     "wouldChoose": {
      "family": "ensemble",
      "cuts": {
       "strongBuy": null,
       "buy": null,
       "sell": null,
       "strongSell": null
      }
     },
     "bands": {}
    }
   },
   "20": {
    "plain": {
     "rows": 583436,
     "n": 207197,
     "auc": 0.4974,
     "brier": 0.250234,
     "brierBase": 0.248258,
     "base": 0.4474,
     "spread": -0.005213,
     "t": -0.37,
     "wouldChoose": {
      "family": "ensemble",
      "cuts": {
       "strongBuy": null,
       "buy": null,
       "sell": 0.3923,
       "strongSell": 0.3611
      }
     },
     "bands": {
      "SELL": {
       "n": 8169,
       "hit": 0.495532,
       "base": 0.491091,
       "gapT": 0,
       "mean": 0.004839,
       "t": 0.58
      },
      "STRONG SELL": {
       "n": 13277,
       "hit": 0.460119,
       "base": 0.479775,
       "gapT": 1.66,
       "mean": 0.009906,
       "t": 1.34
      }
     }
    },
    "traded": {
     "rows": 582234,
     "n": 206978,
     "auc": 0.4958,
     "brier": 0.250406,
     "brierBase": 0.248267,
     "base": 0.4475,
     "spread": -0.009044,
     "t": -0.59,
     "wouldChoose": {
      "family": "ensemble",
      "cuts": {
       "strongBuy": null,
       "buy": null,
       "sell": 0.379,
       "strongSell": 0.3561
      }
     },
     "bands": {
      "SELL": {
       "n": 9897,
       "hit": 0.501768,
       "base": 0.497393,
       "gapT": 0.47,
       "mean": 0.003398,
       "t": 0.41
      },
      "STRONG SELL": {
       "n": 12942,
       "hit": 0.452712,
       "base": 0.47778,
       "gapT": 0.47,
       "mean": 0.005447,
       "t": 0.79
      }
     }
    }
   }
  },
  "bases": {
   "published": [
    {
     "rating": "Signal card BUY",
     "h": 5,
     "n": 51159,
     "hit": 0.399109,
     "base": 0.387085,
     "gapT": 0.48
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 5,
     "n": 12942,
     "hit": 0.437259,
     "base": 0.394357,
     "gapT": 2.9
    },
    {
     "rating": "Signal card SELL",
     "h": 5,
     "n": 39566,
     "hit": 0.471213,
     "base": 0.455513,
     "gapT": 1.76
    },
    {
     "rating": "Signal card BUY",
     "h": 20,
     "n": 51006,
     "hit": 0.39511,
     "base": 0.384594,
     "gapT": 0.12
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 20,
     "n": 12904,
     "hit": 0.412895,
     "base": 0.388632,
     "gapT": 1.09
    },
    {
     "rating": "Signal card SELL",
     "h": 20,
     "n": 39258,
     "hit": 0.518544,
     "base": 0.510016,
     "gapT": 1.35
    },
    {
     "rating": "Signal card BUY",
     "h": 60,
     "n": 50177,
     "hit": 0.384937,
     "base": 0.374203,
     "gapT": -0.02
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 60,
     "n": 12705,
     "hit": 0.404329,
     "base": 0.378394,
     "gapT": 0.81
    },
    {
     "rating": "Signal card SELL",
     "h": 60,
     "n": 38685,
     "hit": 0.577511,
     "base": 0.576537,
     "gapT": 0.94
    },
    {
     "rating": "likely laggard",
     "h": 20,
     "n": 45708,
     "hit": 0.606983,
     "base": 0.527795,
     "gapT": 1.76
    },
    {
     "rating": "likely laggard",
     "h": 60,
     "n": 45733,
     "hit": 0.76951,
     "base": 0.583616,
     "gapT": 2.98
    },
    {
     "rating": "likely laggard",
     "h": 120,
     "n": 45734,
     "hit": 0.852079,
     "base": 0.621899,
     "gapT": 4.47
    }
   ],
   "traded": [
    {
     "rating": "Signal card BUY",
     "h": 5,
     "n": 51130,
     "hit": 0.399003,
     "base": 0.387011,
     "gapT": 0.47
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 5,
     "n": 12925,
     "hit": 0.437137,
     "base": 0.394363,
     "gapT": 2.88
    },
    {
     "rating": "Signal card SELL",
     "h": 5,
     "n": 39203,
     "hit": 0.469709,
     "base": 0.45484,
     "gapT": 1.68
    },
    {
     "rating": "Signal card BUY",
     "h": 20,
     "n": 50977,
     "hit": 0.395198,
     "base": 0.384818,
     "gapT": 0.12
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 20,
     "n": 12887,
     "hit": 0.413207,
     "base": 0.388882,
     "gapT": 1.1
    },
    {
     "rating": "Signal card SELL",
     "h": 20,
     "n": 38899,
     "hit": 0.516697,
     "base": 0.509406,
     "gapT": 1.22
    },
    {
     "rating": "Signal card BUY",
     "h": 60,
     "n": 50147,
     "hit": 0.385128,
     "base": 0.374595,
     "gapT": -0.02
    },
    {
     "rating": "Signal card STRONG BUY",
     "h": 60,
     "n": 12687,
     "hit": 0.404745,
     "base": 0.378814,
     "gapT": 0.81
    },
    {
     "rating": "Signal card SELL",
     "h": 60,
     "n": 38334,
     "hit": 0.576251,
     "base": 0.575934,
     "gapT": 0.87
    },
    {
     "rating": "likely laggard",
     "h": 20,
     "n": 45424,
     "hit": 0.607498,
     "base": 0.52751,
     "gapT": 1.77
    },
    {
     "rating": "likely laggard",
     "h": 60,
     "n": 45447,
     "hit": 0.77048,
     "base": 0.5833,
     "gapT": 3
    },
    {
     "rating": "likely laggard",
     "h": 120,
     "n": 45448,
     "hit": 0.852073,
     "base": 0.621525,
     "gapT": 4.49
    }
   ]
  },
  "formula": {
   "published": [
    {
     "h": 20,
     "dates": 45,
     "mean": 0.031261,
     "t": 2.42,
     "listMean": 0.041943,
     "listT": 2.57,
     "holm": true,
     "olderBar": "holds"
    },
    {
     "h": 60,
     "dates": 45,
     "mean": 0.03615,
     "t": 1.28,
     "listMean": 0.038903,
     "listT": 1.19,
     "holm": false,
     "olderBar": "does not hold"
    }
   ],
   "traded": [
    {
     "h": 20,
     "dates": 45,
     "mean": 0.03759,
     "t": 3.5,
     "listMean": 0.041846,
     "listT": 3.48,
     "holm": true,
     "olderBar": "holds"
    },
    {
     "h": 60,
     "dates": 45,
     "mean": 0.054791,
     "t": 1.36,
     "listMean": 0.057873,
     "listT": 1.37,
     "holm": false,
     "olderBar": "does not hold"
    }
   ]
  }
 },
 "second": {
  "registerId": "2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices",
  "rows": {
   "leave": 850,
   "join": 8,
   "before": 305274
  },
  "plain": {
   "verdict": "passed",
   "rows": 305274,
   "big25": {
    "n": 113145,
    "auc": 0.8613,
    "brier": 0.041891,
    "top10Rate": 0.23,
    "brierBase": 0.047985,
    "volAuc": 0.8161,
    "big": 5706,
    "rate": 0.050431,
    "gainT": 5.554,
    "currentT": 5.779,
    "volT": 4.776,
    "slope": 1.04,
    "bars": {
     "A": true,
     "B": true,
     "C": true
    },
    "placeboA": false
   },
   "big15": {
    "n": 113145,
    "auc": 0.8579,
    "brier": 0.052123,
    "top10Rate": 0.2963,
    "brierBase": 0.061725,
    "volAuc": 0.8183,
    "big": 7456,
    "rate": 0.065898,
    "gainT": 6.447,
    "currentT": 6.735,
    "volT": 5.949,
    "slope": 0.991,
    "bars": {
     "A": true,
     "B": true,
     "C": true
    },
    "placeboA": null
   },
   "inputs": {
    "contraction": {
     "verdict": "no measurable help",
     "auc": 0.8593,
     "mean": 0.000013,
     "t": 0.26
    },
    "earn": {
     "verdict": "helps",
     "auc": 0.8342,
     "mean": 0.001052,
     "t": 4.06
    },
    "short": {
     "verdict": "no measurable help",
     "auc": 0.8609,
     "mean": -0.000033,
     "t": -0.85
    }
   },
   "closes": {
    "n": 113145,
    "auc": 0.8576,
    "brier": 0.041988,
    "top10Rate": 0.2361,
    "status": "fitted"
   },
   "squeeze": {
    "verdict": "passed in part",
    "rows": 322641,
    "targets": [
     {
      "target": "UP10_5",
      "verdict": "did not pass",
      "second": {
       "t": 3.983,
       "slope": 0.748
      },
      "differ": false,
      "predictions": 255278,
      "gainV1": 0.000561,
      "t": 3.937,
      "gainBaseT": 4.265,
      "slope": 0.745,
      "top20": 0.2221,
      "all20": 0.0729
     },
     {
      "target": "UP25_10",
      "verdict": "passed",
      "second": {
       "t": 7.215,
       "slope": 0.919
      },
      "differ": false,
      "predictions": 255278,
      "gainV1": 0.000306,
      "t": 7.168,
      "gainBaseT": 6.998,
      "slope": 0.917,
      "top20": 0.1326,
      "all20": 0.0277
     },
     {
      "target": "UP50_20",
      "verdict": "passed",
      "second": {
       "t": 5.358,
       "slope": 0.936
      },
      "differ": false,
      "predictions": 255278,
      "gainV1": 0.000103,
      "t": 5.353,
      "gainBaseT": 5.366,
      "slope": 0.936,
      "top20": 0.0779,
      "all20": 0.0144
     },
     {
      "target": "DOWN10_5",
      "verdict": "passed",
      "second": {
       "t": 6.637,
       "slope": 1.021
      },
      "differ": false,
      "predictions": 255278,
      "gainV1": 0.000809,
      "t": 6.68,
      "gainBaseT": 6.704,
      "slope": 1.021,
      "top20": 0.2308,
      "all20": 0.065
     }
    ]
   }
  },
  "traded": {
   "verdict": "passed",
   "rows": 304432,
   "big25": {
    "n": 112982,
    "auc": 0.8609,
    "brier": 0.041704,
    "top10Rate": 0.2293,
    "brierBase": 0.047705,
    "volAuc": 0.8155,
    "big": 5662,
    "rate": 0.050114,
    "gainT": 5.494,
    "currentT": 5.705,
    "volT": 4.766,
    "slope": 1.041,
    "bars": {
     "A": true,
     "B": true,
     "C": true
    },
    "placeboA": false
   },
   "big15": {
    "n": 112982,
    "auc": 0.8576,
    "brier": 0.051948,
    "top10Rate": 0.2952,
    "brierBase": 0.061471,
    "volAuc": 0.8178,
    "big": 7411,
    "rate": 0.065595,
    "gainT": 6.283,
    "currentT": 6.563,
    "volT": 5.795,
    "slope": 0.99,
    "bars": {
     "A": true,
     "B": true,
     "C": true
    },
    "placeboA": null
   },
   "inputs": {
    "contraction": {
     "verdict": "no measurable help",
     "auc": 0.8592,
     "mean": 0.000016,
     "t": 0.3
    },
    "earn": {
     "verdict": "helps",
     "auc": 0.834,
     "mean": 0.001027,
     "t": 4.06
    },
    "short": {
     "verdict": "no measurable help",
     "auc": 0.861,
     "mean": -0.000061,
     "t": -1.57
    }
   },
   "closes": {
    "n": 112982,
    "auc": 0.8568,
    "brier": 0.041786,
    "top10Rate": 0.2346,
    "status": "fitted"
   },
   "squeeze": {
    "verdict": "passed in part",
    "rows": 321735,
    "targets": [
     {
      "target": "UP10_5",
      "verdict": "did not pass",
      "second": {
       "t": 3.942,
       "slope": 0.745
      },
      "differ": false,
      "predictions": 254591,
      "gainV1": 0.000548,
      "t": 3.897,
      "gainBaseT": 4.214,
      "slope": 0.742,
      "top20": 0.218,
      "all20": 0.0725
     },
     {
      "target": "UP25_10",
      "verdict": "passed",
      "second": {
       "t": 7.027,
       "slope": 0.918
      },
      "differ": false,
      "predictions": 254591,
      "gainV1": 0.000295,
      "t": 6.749,
      "gainBaseT": 6.64,
      "slope": 0.894,
      "top20": 0.136,
      "all20": 0.0274
     },
     {
      "target": "UP50_20",
      "verdict": "did not pass",
      "second": {
       "t": 5.265,
       "slope": 0.932
      },
      "differ": true,
      "predictions": 254591,
      "gainV1": 0.000078,
      "t": 3.465,
      "gainBaseT": 3.712,
      "slope": 0.086,
      "top20": 0.0727,
      "all20": 0.0141
     },
     {
      "target": "DOWN10_5",
      "verdict": "passed",
      "second": {
       "t": 6.467,
       "slope": 1.023
      },
      "differ": false,
      "predictions": 254591,
      "gainV1": 0.000779,
      "t": 6.506,
      "gainBaseT": 6.546,
      "slope": 1.023,
      "top20": 0.2279,
      "all20": 0.0644
     }
    ]
   }
  }
 }
};

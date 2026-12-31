// Written by research/tests/round3-results.mjs. Do not edit by hand. Each figure was reached by two programs written apart.
export const tradedResults = {
 "strict": {
  "registerId": "2026-12-31-tests3-strict-buy-history-on-traded-prices",
  "first": {
   "published": {
    "dates": 247,
    "names": 6915,
    "spy": {
     "mean": -0.002652,
     "t": -0.685792
    },
    "any": {
     "mean": 0.005919,
     "t": 2.024023
    }
   },
   "traded": {
    "dates": 247,
    "names": 6918,
    "spy": {
     "mean": -0.001927,
     "t": -0.488968
    },
    "any": {
     "mean": 0.006402,
     "t": 2.087631
    }
   }
  },
  "moved": {
   "leave": {
    "under5": 1,
    "laggardListMoved": 0
   },
   "join": {
    "fiveOrMore": 3,
    "laggardListMoved": 1
   },
   "before": 6915,
   "after": 6918,
   "leaveAverage": -0.044771620692068075,
   "joinAverage": 0.33581805453574637
  },
  "storeSplits": {
   "published": {
    "dates": 247,
    "names": 6915,
    "spy": {
     "mean": -0.002652,
     "t": -0.685792
    },
    "any": {
     "mean": 0.005919,
     "t": 2.024023
    }
   },
   "traded": {
    "dates": 247,
    "names": 6914,
    "spy": {
     "mean": -0.00202,
     "t": -0.511578
    },
    "any": {
     "mean": 0.006234,
     "t": 2.032445
    }
   }
  },
  "storeMoved": {
   "leave": {
    "under5": 7,
    "laggardListMoved": 0
   },
   "join": {
    "fiveOrMore": 5,
    "laggardListMoved": 1
   },
   "before": 6915,
   "after": 6914,
   "leaveAverage": 0.0743884398232006,
   "joinAverage": 0.25014753832432074
  },
  "verdict": "did not pass"
 },
 "older": {
  "registerId": "2026-12-31-tests3-older-buy-and-swing-on-traded-prices",
  "published": {
   "all": {
    "dates": 332,
    "names": 118453,
    "net": -0.008446,
    "gap": -0.000447,
    "t": -0.205591
   },
   "strong": {
    "dates": 332,
    "names": 30800,
    "net": -0.006447,
    "gap": 0.001552,
    "t": 0.497195
   },
   "weak": {
    "dates": 332,
    "names": 87653,
    "net": -0.008938,
    "gap": -0.000939,
    "t": -0.439235
   }
  },
  "traded": {
   "all": {
    "dates": 332,
    "names": 118355,
    "net": -0.00844,
    "gap": -0.000451,
    "t": -0.206307
   },
   "strong": {
    "dates": 332,
    "names": 30747,
    "net": -0.006408,
    "gap": 0.001581,
    "t": 0.502664
   },
   "weak": {
    "dates": 332,
    "names": 87608,
    "net": -0.00897,
    "gap": -0.000981,
    "t": -0.457681
   }
  },
  "moved": {
   "leave": 155,
   "join": 48,
   "before": 211255,
   "after": 211148
  }
 },
 "swing": {
  "registerId": "2026-12-31-tests3-older-buy-and-swing-on-traded-prices",
  "notInStore": 187,
  "charts": 3899,
  "families": [
   {
    "id": "P",
    "name": "Pullback in an uptrend",
    "was": {
     "trades": 81592,
     "winRate": 0.4669,
     "meanNet": -0.0022,
     "meanExcess": -0.005,
     "weekly": -0.0053,
     "t": -6.09,
     "halves": [
      -5.45,
      -3.41
     ],
     "pRandom": 0.4776,
     "verdict": "did not pass"
    },
    "now": {
     "trades": 81516,
     "winRate": 0.467,
     "meanNet": -0.0022,
     "meanExcess": -0.005,
     "weekly": -0.0052,
     "t": -6.07,
     "halves": [
      -5.45,
      -3.39
     ],
     "pRandom": 0.4925,
     "verdict": "did not pass"
    },
    "leave": 118,
    "join": 42
   },
   {
    "id": "V",
    "name": "Breakout from a tight range",
    "was": {
     "trades": 8325,
     "winRate": 0.4619,
     "meanNet": -0.0015,
     "meanExcess": -0.0057,
     "weekly": -0.0043,
     "t": -1.53,
     "halves": [
      -2.09,
      -0.63
     ],
     "pRandom": 0.01,
     "verdict": "did not pass"
    },
    "now": {
     "trades": 8298,
     "winRate": 0.462,
     "meanNet": -0.0016,
     "meanExcess": -0.0058,
     "weekly": -0.0044,
     "t": -1.56,
     "halves": [
      -2.19,
      -0.63
     ],
     "pRandom": 0.0249,
     "verdict": "did not pass"
    },
    "leave": 32,
    "join": 5
   },
   {
    "id": "G",
    "name": "Gap and hold",
    "was": {
     "trades": 3753,
     "winRate": 0.4716,
     "meanNet": -0.0033,
     "meanExcess": -0.0076,
     "weekly": -0.0052,
     "t": -1.47,
     "halves": [
      -0.32,
      -1.64
     ],
     "pRandom": 0.1741,
     "verdict": "did not pass"
    },
    "now": {
     "trades": 3730,
     "winRate": 0.4721,
     "meanNet": -0.0037,
     "meanExcess": -0.008,
     "weekly": -0.0068,
     "t": -2.08,
     "halves": [
      -1.1,
      -1.79
     ],
     "pRandom": 0.6269,
     "verdict": "did not pass"
    },
    "leave": 29,
    "join": 6
   },
   {
    "id": "M",
    "name": "Rebound after an extreme fall",
    "was": {
     "trades": 8011,
     "winRate": 0.4771,
     "meanNet": 0.0013,
     "meanExcess": -0.0027,
     "weekly": -0.0043,
     "t": -1.44,
     "halves": [
      -1.18,
      -0.86
     ],
     "pRandom": 0.1244,
     "verdict": "did not pass"
    },
    "now": {
     "trades": 7822,
     "winRate": 0.4801,
     "meanNet": 0.0024,
     "meanExcess": -0.0016,
     "weekly": -0.0023,
     "t": -0.76,
     "halves": [
      -0.42,
      -0.66
     ],
     "pRandom": 0.005,
     "verdict": "did not pass"
    },
    "leave": 207,
    "join": 18
   },
   {
    "id": "RS",
    "name": "Relative-strength leader",
    "was": {
     "trades": 8829,
     "winRate": 0.44,
     "meanNet": -0.0023,
     "meanExcess": -0.0087,
     "weekly": -0.0115,
     "t": -2.94,
     "halves": [
      -2.5,
      -1.73
     ],
     "pRandom": 1,
     "verdict": "did not pass"
    },
    "now": {
     "trades": 8792,
     "winRate": 0.4412,
     "meanNet": -0.002,
     "meanExcess": -0.0084,
     "weekly": -0.0111,
     "t": -2.86,
     "halves": [
      -2.33,
      -1.77
     ],
     "pRandom": 0.995,
     "verdict": "did not pass"
    },
    "leave": 49,
    "join": 12
   }
  ]
 },
 "key": {
  "registerId": "2026-12-31-tests3-answer-key-check",
  "checked": 340,
  "agree": 337,
  "kinds": {
   "nfl": [
    60,
    60
   ],
   "nhl": [
    60,
    60
   ],
   "swing": [
    60,
    60
   ],
   "splits": [
    40,
    37
   ],
   "dividends": [
    40,
    40
   ],
   "calendar": [
    40,
    40
   ],
   "stations": [
    40,
    40
   ]
  }
 }
};

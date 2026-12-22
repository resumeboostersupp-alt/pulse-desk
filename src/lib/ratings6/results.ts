// ratings6: the results of the one scoring run of 2026-12-22-ratings6-lag-short-attack and 2026-12-22-ratings6-dividend-family,
// copied from the Actions artifact unchanged (run 51137345830 on builder/ratings6-run at e7a68757, ratings6-results/ratings6-results.json;
// the same file is research/ratings6/results.json). Nothing here is typed by hand.
/* eslint-disable */
export const ratings6Run: Record<string, any> | null = {
 "entrySha256": {
  "2026-12-22-ratings6-lag-short-attack": "7aec5c9a0f8e915fb69eae19539f73a22a93e333563882713371bd69081d8a21",
  "2026-12-22-ratings6-dividend-family": "f506f2c17d4f447bc645cb375cb57dc576790653f4d0cf2ee92c23ceb876c77b"
 },
 "generatedAt": "2026-12-22T18:46:52.828Z",
 "smoke": false,
 "data": {
  "exportVersions": [
   4
  ],
  "stocks": 6179,
  "from": "1993-01-29",
  "to": "2026-12-01"
 },
 "family": {
  "m": 623,
  "loneSurvivorBar": 0.00008
 },
 "attack": {
  "registerId": "2026-12-22-ratings6-lag-short-attack",
  "verdict": "broken",
  "broke": [
   "A4",
   "A7"
  ],
  "checks": [
   {
    "check": "A1",
    "rule": "BASE's later t under 2.0 or its mean 0 or less",
    "value": 3.53245,
    "broke": false,
    "note": "later mean 0.04236 over 220 dates; earlier 0.029102 (t 2.971966); ratings5 reported +0.042687 (t 3.5325)"
   },
   {
    "check": "A2",
    "rule": "point-in-time inputs: later t under 2.0 or mean 0 or less",
    "value": 3.553452,
    "broke": false,
    "note": "later mean 0.042127 over 220 dates; indRel63 held at 0"
   },
   {
    "check": "A3",
    "rule": "block bootstrap (24 dates) share at or below 0 above 0.0228",
    "value": 0.0002,
    "broke": false,
    "note": "blocks of 48: 0; separate 120-session windows in the later period: 9.2; chain means 3.64 3.06 2.49 4.07 3.54 3.79 4.08 4.01 3.87 3.49 3.82 4.02 4.36 4.02 4.16 3.78 4.36 5.17 5.50 6.01 6.00 5.09 4.96 4.79"
   },
   {
    "check": "A4",
    "rule": "harsher spread and borrow: later mean 0 or less or t under 2.0",
    "value": 1.028966,
    "broke": true,
    "note": "later mean 0.0125"
   },
   {
    "check": "A5a",
    "rule": "without its most helpful stock: later t under 2.0",
    "value": 3.485668,
    "broke": false,
    "note": "removed one stock; later mean 0.041883"
   },
   {
    "check": "A5b",
    "rule": "without its most helpful month: later t under 2.0",
    "value": 3.463617,
    "broke": false,
    "note": "removed 2025-04; later mean 0.03993"
   },
   {
    "check": "A5c",
    "rule": "names clipped at each date's 1st and 99th percentiles: later t under 2.0",
    "value": 3.528509,
    "broke": false,
    "note": "later mean 0.04235"
   },
   {
    "check": "A6",
    "rule": "top dollar-volume tercile: later mean 0 or less",
    "value": 0.043417,
    "broke": false,
    "note": "top 0.043417 (t 3.008327, 218 dates), middle 0.043484 (t 3.418692), bottom 0.040992 (t 3.786392), closes of $20 or more 0.039473 (t 3.245511); exchanges are not in the export: not tested"
   },
   {
    "check": "A7",
    "rule": "the dates before the walk-forward (one fit on later dates only): mean 0 or less",
    "value": -0.00138,
    "broke": true,
    "note": "100 dates 2014-10-14 to 2016-09-30; t -0.127594; fit on 352 dates, calibration 64"
   },
   {
    "check": "A2-alignment",
    "rule": "sampled rows' inputs equal those from a series cut at the row's date (else the run stops)",
    "value": 2000,
    "broke": false,
    "note": "2000 rows checked, 0 differ; fit labels end 2 x 120 sessions before each prediction by construction (trainable), 40 refits"
   }
  ],
  "base": {
   "earlier": {
    "n": 243,
    "mean": 0.029102,
    "t": 2.972,
    "p": 0.00148,
    "firstHalf": 0.009747,
    "secondHalf": 0.048298,
    "newest": 0.055699
   },
   "later": {
    "n": 220,
    "mean": 0.04236,
    "t": 3.5325,
    "p": 0.000206,
    "firstHalf": 0.041923,
    "secondHalf": 0.042797,
    "newest": 0.049459
   },
   "left": {
    "ineligible": 52550,
    "noLaterClose": 375,
    "jump": 21,
    "thinDates": 0,
    "notListed": 0
   },
   "laggardsPerLaterDate": 164.936364,
   "dates": {
    "earlier": 243,
    "later": 220,
    "from": "2016-10-07",
    "to": "2026-06-10"
   }
  },
  "harsh": {
   "n": 220,
   "mean": 0.0125,
   "t": 1.029,
   "p": 0.151748,
   "firstHalf": 0.012712,
   "secondHalf": 0.012287,
   "newest": 0.017295
  },
  "pointInTime": {
   "n": 220,
   "mean": 0.042127,
   "t": 3.5535,
   "p": 0.00019,
   "firstHalf": 0.042113,
   "secondHalf": 0.042141,
   "newest": 0.049922
  },
  "prePeriod": {
   "n": 100,
   "mean": -0.00138,
   "t": -0.1276,
   "p": 0.550765,
   "firstHalf": 0.001977,
   "secondHalf": -0.004737,
   "newest": 0.024348
  },
  "terciles": {
   "top": {
    "n": 218,
    "mean": 0.043417,
    "t": 3.0083,
    "p": 0.001314,
    "firstHalf": 0.042832,
    "secondHalf": 0.044002,
    "newest": 0.061835
   },
   "mid": {
    "n": 218,
    "mean": 0.043484,
    "t": 3.4187,
    "p": 0.000315,
    "firstHalf": 0.046807,
    "secondHalf": 0.040161,
    "newest": 0.050677
   },
   "low": {
    "n": 220,
    "mean": 0.040992,
    "t": 3.7864,
    "p": 0.000076,
    "firstHalf": 0.03763,
    "secondHalf": 0.044353,
    "newest": 0.045903
   },
   "over20": {
    "n": 220,
    "mean": 0.039473,
    "t": 3.2455,
    "p": 0.000586,
    "firstHalf": 0.042968,
    "secondHalf": 0.035977,
    "newest": 0.042883
   }
  },
  "bootstrap": {
   "block24": 0.0002,
   "block48": 0,
   "reps": 10000
  },
  "note": "Neither outcome passes anything; LAG-SHORT-120 stays 'did not survive' (ratings5). The forward reading 2026-12-22-ratings6-lag-short-forward is the only route to an edge."
 },
 "dividends": {
  "registerId": "2026-12-22-ratings6-dividend-family",
  "universe": {
   "file": 2488,
   "matched": 2409
  },
  "eventsFound": {
   "INIT": 355,
   "RAISE": 11304
  },
  "cells": [
   {
    "id": "DIV-INIT-120",
    "idea": "INIT",
    "h": 120,
    "unit": "quarter",
    "earlier": {
     "n": 0,
     "mean": null,
     "t": null,
     "p": null,
     "firstHalf": null,
     "secondHalf": null,
     "newest": null
    },
    "later": {
     "n": 47,
     "mean": -0.03254,
     "t": -1.3794,
     "p": 0.91612,
     "firstHalf": -0.031564,
     "secondHalf": -0.033475,
     "newest": -0.14135
    },
    "gap": {
     "n": 47,
     "mean": -0.023399,
     "t": -0.9833,
     "p": 0.837281,
     "firstHalf": -0.018959,
     "secondHalf": -0.027655,
     "newest": -0.171895
    },
    "newest12": -0.14135,
    "bhAdjusted": 1,
    "placeboShare": 0.965,
    "events": {
     "earlier": 0,
     "later": 320
    },
    "periods": {
     "earlier": 0,
     "later": 47,
     "thinEarlier": 0,
     "thinLater": 2,
     "from": "2014Q1",
     "to": "2026Q2"
    },
    "left": {
     "ineligible": 22,
     "noLaterClose": 13,
     "jump": 0,
     "outOfSpan": 0,
     "skippedWhileHeld": 0
    },
    "laterGrossPerEvent": -0.014914,
    "laterCostPerEvent": 0.006383,
    "byYear": [
     {
      "year": "2014",
      "n": 26,
      "mean": -0.000378
     },
     {
      "year": "2015",
      "n": 18,
      "mean": -0.083505
     },
     {
      "year": "2016",
      "n": 12,
      "mean": -0.032486
     },
     {
      "year": "2017",
      "n": 20,
      "mean": 0.118173
     },
     {
      "year": "2018",
      "n": 27,
      "mean": 0.024574
     },
     {
      "year": "2019",
      "n": 21,
      "mean": -0.08273
     },
     {
      "year": "2020",
      "n": 16,
      "mean": 0.025601
     },
     {
      "year": "2021",
      "n": 29,
      "mean": 0.014107
     },
     {
      "year": "2022",
      "n": 41,
      "mean": -0.015782
     },
     {
      "year": "2023",
      "n": 33,
      "mean": -0.169738
     },
     {
      "year": "2024",
      "n": 38,
      "mean": -0.022483
     },
     {
      "year": "2025",
      "n": 29,
      "mean": 0.037604
     },
     {
      "year": "2026",
      "n": 10,
      "mean": -0.100819
     }
    ],
    "capacity": {
     "medianDollarVolume": 29406505.44,
     "p10DollarVolume": 4333287.734212,
     "shareUnder5M": 0.11875,
     "shareUnder5Dollars": 0.040625
    },
    "verdict": "void",
    "why": "97% of shuffled-date paths reached the later t"
   },
   {
    "id": "DIV-INIT-250",
    "idea": "INIT",
    "h": 250,
    "unit": "quarter",
    "earlier": {
     "n": 0,
     "mean": null,
     "t": null,
     "p": null,
     "firstHalf": null,
     "secondHalf": null,
     "newest": null
    },
    "later": {
     "n": 44,
     "mean": -0.013847,
     "t": -0.2805,
     "p": 0.610443,
     "firstHalf": -0.058744,
     "secondHalf": 0.031051,
     "newest": 0.394206
    },
    "gap": {
     "n": 44,
     "mean": -0.014834,
     "t": -0.3003,
     "p": 0.618028,
     "firstHalf": -0.032203,
     "secondHalf": 0.002534,
     "newest": 0.307771
    },
    "newest12": 0.394206,
    "bhAdjusted": 1,
    "placeboShare": 0.81,
    "events": {
     "earlier": 0,
     "later": 308
    },
    "periods": {
     "earlier": 0,
     "later": 44,
     "thinEarlier": 0,
     "thinLater": 3,
     "from": "2014Q1",
     "to": "2025Q3"
    },
    "left": {
     "ineligible": 22,
     "noLaterClose": 25,
     "jump": 0,
     "outOfSpan": 0,
     "skippedWhileHeld": 0
    },
    "laterGrossPerEvent": 0.003149,
    "laterCostPerEvent": 0.006404,
    "byYear": [
     {
      "year": "2014",
      "n": 26,
      "mean": 0.068833
     },
     {
      "year": "2015",
      "n": 18,
      "mean": -0.077217
     },
     {
      "year": "2016",
      "n": 12,
      "mean": -0.018787
     },
     {
      "year": "2017",
      "n": 20,
      "mean": 0.057825
     },
     {
      "year": "2018",
      "n": 27,
      "mean": -0.047079
     },
     {
      "year": "2019",
      "n": 21,
      "mean": -0.237038
     },
     {
      "year": "2020",
      "n": 16,
      "mean": -0.066999
     },
     {
      "year": "2021",
      "n": 29,
      "mean": 0.130901
     },
     {
      "year": "2022",
      "n": 41,
      "mean": -0.046987
     },
     {
      "year": "2023",
      "n": 33,
      "mean": -0.260395
     },
     {
      "year": "2024",
      "n": 38,
      "mean": 0.027708
     },
     {
      "year": "2025",
      "n": 27,
      "mean": 0.394744
     }
    ],
    "capacity": {
     "medianDollarVolume": 29086797.36,
     "p10DollarVolume": 4269982.841,
     "shareUnder5M": 0.12013,
     "shareUnder5Dollars": 0.042208
    },
    "verdict": "void",
    "why": "81% of shuffled-date paths reached the later t"
   },
   {
    "id": "DIV-RAISE-60",
    "idea": "RAISE",
    "h": 60,
    "unit": "month",
    "earlier": {
     "n": 0,
     "mean": null,
     "t": null,
     "p": null,
     "firstHalf": null,
     "secondHalf": null,
     "newest": null
    },
    "later": {
     "n": 175,
     "mean": -0.003563,
     "t": -1.0327,
     "p": 0.849117,
     "firstHalf": -0.004496,
     "secondHalf": -0.002641,
     "newest": 0.019418
    },
    "gap": {
     "n": 175,
     "mean": 0.001305,
     "t": 0.4032,
     "p": 0.343383,
     "firstHalf": 0.002206,
     "secondHalf": 0.000414,
     "newest": 0.009343
    },
    "newest12": 0.019418,
    "bhAdjusted": 1,
    "placeboShare": 0.32,
    "events": {
     "earlier": 0,
     "later": 5812
    },
    "periods": {
     "earlier": 0,
     "later": 175,
     "thinEarlier": 0,
     "thinLater": 3,
     "from": "2011-12",
     "to": "2026-09"
    },
    "left": {
     "ineligible": 486,
     "noLaterClose": 103,
     "jump": 0,
     "outOfSpan": 0,
     "skippedWhileHeld": 4903
    },
    "laterGrossPerEvent": 0.002356,
    "laterCostPerEvent": 0.006065,
    "byYear": [
     {
      "year": "2011",
      "n": 675,
      "mean": -0.002557
     },
     {
      "year": "2012",
      "n": 285,
      "mean": 0.003621
     },
     {
      "year": "2013",
      "n": 346,
      "mean": -0.000536
     },
     {
      "year": "2014",
      "n": 376,
      "mean": -0.014408
     },
     {
      "year": "2015",
      "n": 341,
      "mean": -0.012456
     },
     {
      "year": "2016",
      "n": 295,
      "mean": 0.000863
     },
     {
      "year": "2017",
      "n": 322,
      "mean": -0.003295
     },
     {
      "year": "2018",
      "n": 436,
      "mean": -0.00214
     },
     {
      "year": "2019",
      "n": 319,
      "mean": -0.025214
     },
     {
      "year": "2020",
      "n": 239,
      "mean": 0.009049
     },
     {
      "year": "2021",
      "n": 437,
      "mean": 0.01885
     },
     {
      "year": "2022",
      "n": 453,
      "mean": 0.009367
     },
     {
      "year": "2023",
      "n": 354,
      "mean": -0.037295
     },
     {
      "year": "2024",
      "n": 348,
      "mean": -0.021511
     },
     {
      "year": "2025",
      "n": 352,
      "mean": 0.020956
     },
     {
      "year": "2026",
      "n": 234,
      "mean": -0.010933
     }
    ],
    "capacity": {
     "medianDollarVolume": 51740134.525,
     "p10DollarVolume": 4668939.3015,
     "shareUnder5M": 0.107192,
     "shareUnder5Dollars": 0.011012
    },
    "raiseBands": {
     "10-25%": 3868,
     "25-50%": 1222,
     "50-100%": 722
    },
    "verdict": "void",
    "why": "32% of shuffled-date paths reached the later t"
   },
   {
    "id": "DIV-RAISE-120",
    "idea": "RAISE",
    "h": 120,
    "unit": "month",
    "earlier": {
     "n": 0,
     "mean": null,
     "t": null,
     "p": null,
     "firstHalf": null,
     "secondHalf": null,
     "newest": null
    },
    "later": {
     "n": 171,
     "mean": -0.003332,
     "t": -0.4875,
     "p": 0.687035,
     "firstHalf": -0.003239,
     "secondHalf": -0.003424,
     "newest": 0.04943
    },
    "gap": {
     "n": 171,
     "mean": 0.000583,
     "t": 0.108,
     "p": 0.457005,
     "firstHalf": 0.002962,
     "secondHalf": -0.001768,
     "newest": 0.009553
    },
    "newest12": 0.04943,
    "bhAdjusted": 1,
    "placeboShare": 0.085,
    "events": {
     "earlier": 0,
     "later": 5453
    },
    "periods": {
     "earlier": 0,
     "later": 171,
     "thinEarlier": 0,
     "thinLater": 4,
     "from": "2011-12",
     "to": "2026-06"
    },
    "left": {
     "ineligible": 484,
     "noLaterClose": 158,
     "jump": 0,
     "outOfSpan": 0,
     "skippedWhileHeld": 5209
    },
    "laterGrossPerEvent": -0.003743,
    "laterCostPerEvent": 0.006054,
    "byYear": [
     {
      "year": "2011",
      "n": 675,
      "mean": -0.032181
     },
     {
      "year": "2012",
      "n": 192,
      "mean": 0.027477
     },
     {
      "year": "2013",
      "n": 329,
      "mean": 0.002044
     },
     {
      "year": "2014",
      "n": 362,
      "mean": -0.022493
     },
     {
      "year": "2015",
      "n": 334,
      "mean": -0.020402
     },
     {
      "year": "2016",
      "n": 288,
      "mean": 0.016077
     },
     {
      "year": "2017",
      "n": 315,
      "mean": 0.00192
     },
     {
      "year": "2018",
      "n": 421,
      "mean": -0.022075
     },
     {
      "year": "2019",
      "n": 311,
      "mean": -0.043643
     },
     {
      "year": "2020",
      "n": 231,
      "mean": 0.037847
     },
     {
      "year": "2021",
      "n": 407,
      "mean": 0.02453
     },
     {
      "year": "2022",
      "n": 413,
      "mean": -0.007097
     },
     {
      "year": "2023",
      "n": 334,
      "mean": -0.038214
     },
     {
      "year": "2024",
      "n": 334,
      "mean": -0.038547
     },
     {
      "year": "2025",
      "n": 329,
      "mean": 0.033896
     },
     {
      "year": "2026",
      "n": 178,
      "mean": -0.03576
     }
    ],
    "capacity": {
     "medianDollarVolume": 52270666.78,
     "p10DollarVolume": 4725601.904,
     "shareUnder5M": 0.105263,
     "shareUnder5Dollars": 0.01082
    },
    "raiseBands": {
     "10-25%": 3658,
     "25-50%": 1129,
     "50-100%": 666
    },
    "verdict": "did not survive",
    "why": "the earlier period was not above zero; the later period was not 2 standard errors above zero after costs; it did not beat buying any stock of the same universe that session by 2 standard errors; not clear of chance once every idea in the register is counted; not above zero in both later halves"
   }
  ],
  "survived": [],
  "verdict": "did not pass"
 }
}
;
// The two registered parts of the one run, each carrying its own registerId (the test ledger reads them apart).
export const ratings6Attack: Record<string, any> | null = ratings6Run ? ratings6Run.attack : null;
export const ratings6Dividends: Record<string, any> | null = ratings6Run ? { ...ratings6Run.dividends, family: ratings6Run.family } : null;

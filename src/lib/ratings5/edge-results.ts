// ratings5: the results of the edge family's one scoring run (register 2026-12-22-ratings5-edge-family), copied from the
// Actions artifact unchanged (run 51113481724 on builder/ratings5-run at cf318a2d, ratings5-results/ratings5-edges.json;
// the same file is research/ratings5/edge-results.json). Nothing here is typed by hand.
/* eslint-disable */
export const ratings5EdgeRun: Record<string, any> | null = {
 "registerId": "2026-12-22-ratings5-edge-family",
 "entrySha256": "209d7820f4c1049c6c510d88de7cefa804a006dfac6d6ba07036f56a42b5c461",
 "generatedAt": "2026-12-22T17:11:29.720Z",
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
  "m": 608,
  "loneSurvivorBar": 0.000082,
  "cells": 6
 },
 "spinRatios": {
  "spin": 289,
  "removedFraction": 501,
  "removedPercent": 188,
  "other": 1859,
  "bands": {
   "1.005-1.05": 92,
   "1.05-1.25": 92,
   "1.25-3": 105
  }
 },
 "cells": [
  {
   "id": "LAG-SHORT-20",
   "idea": "LAG-SHORT",
   "side": "sell",
   "h": 20,
   "unit": "date",
   "earlier": {
    "n": 243,
    "mean": -0.000797,
    "t": -0.3846,
    "p": 0.649743,
    "firstHalf": -0.003662,
    "secondHalf": 0.002045,
    "newest": 0.003154
   },
   "later": {
    "n": 220,
    "mean": 0.000068,
    "t": 0.0208,
    "p": 0.491693,
    "firstHalf": -0.001507,
    "secondHalf": 0.001642,
    "newest": 0.003762
   },
   "gap": {
    "n": 220,
    "mean": 0.004179,
    "t": 1.1545,
    "p": 0.124148,
    "firstHalf": 0.001833,
    "secondHalf": 0.006525,
    "newest": 0.012354
   },
   "bhAdjusted": 1,
   "placeboShare": 0.06,
   "dates": {
    "earlier": 243,
    "later": 220,
    "from": "2016-10-07",
    "to": "2026-06-10"
   },
   "anyStockShort": {
    "n": 220,
    "mean": -0.004111,
    "t": -1.6501,
    "p": 0.950542,
    "firstHalf": -0.00334,
    "secondHalf": -0.004883,
    "newest": -0.008591
   },
   "gapOverAny": {
    "n": 220,
    "mean": 0.004179,
    "t": 1.1545,
    "p": 0.124148,
    "firstHalf": 0.001833,
    "secondHalf": 0.006525,
    "newest": 0.012354
   },
   "laterAtTwiceBorrow": {
    "n": 220,
    "mean": -0.002313,
    "t": -0.713,
    "p": 0.762082,
    "firstHalf": -0.003888,
    "secondHalf": -0.000739,
    "newest": 0.001381
   },
   "hitRate": 0.4979,
   "left": {
    "ineligible": 51023,
    "noLaterClose": 174,
    "jump": 23,
    "thinDates": 0
   },
   "meanLaggardsPerDate": 249.0734,
   "byYear": [
    {
     "year": "2016",
     "n": 12,
     "mean": 0.003555
    },
    {
     "year": "2017",
     "n": 50,
     "mean": 0.000071
    },
    {
     "year": "2018",
     "n": 51,
     "mean": -0.010261
    },
    {
     "year": "2019",
     "n": 50,
     "mean": 0.000874
    },
    {
     "year": "2020",
     "n": 51,
     "mean": 0.002701
    },
    {
     "year": "2021",
     "n": 29,
     "mean": 0.00352
    },
    {
     "year": "2022",
     "n": 47,
     "mean": -0.012884
    },
    {
     "year": "2023",
     "n": 50,
     "mean": 0.00838
    },
    {
     "year": "2024",
     "n": 51,
     "mean": 0.003691
    },
    {
     "year": "2025",
     "n": 50,
     "mean": -0.000145
    },
    {
     "year": "2026",
     "n": 22,
     "mean": 0.000928
    }
   ],
   "capacity": {
    "events": 64101,
    "medianDollarVolume": 34391580,
    "p10DollarVolume": 6931743.5,
    "shareUnder5M": 0,
    "shareUnder5Dollars": 0
   },
   "verdict": "did not survive",
   "why": "lost in the earlier period; not clear of chance in the later period; no better than shorting any stock"
  },
  {
   "id": "LAG-SHORT-60",
   "idea": "LAG-SHORT",
   "side": "sell",
   "h": 60,
   "unit": "date",
   "earlier": {
    "n": 243,
    "mean": 0.009712,
    "t": 1.8412,
    "p": 0.032797,
    "firstHalf": 0.001356,
    "secondHalf": 0.018,
    "newest": 0.022462
   },
   "later": {
    "n": 220,
    "mean": 0.01447,
    "t": 1.6838,
    "p": 0.046106,
    "firstHalf": 0.012666,
    "secondHalf": 0.016274,
    "newest": 0.022014
   },
   "gap": {
    "n": 220,
    "mean": 0.013729,
    "t": 1.614,
    "p": 0.053267,
    "firstHalf": 0.006815,
    "secondHalf": 0.020642,
    "newest": 0.035711
   },
   "bhAdjusted": 0.930069,
   "placeboShare": 0,
   "dates": {
    "earlier": 243,
    "later": 220,
    "from": "2016-10-07",
    "to": "2026-06-10"
   },
   "anyStockShort": {
    "n": 220,
    "mean": 0.000741,
    "t": 0.144,
    "p": 0.442764,
    "firstHalf": 0.005851,
    "secondHalf": -0.004368,
    "newest": -0.013698
   },
   "gapOverAny": {
    "n": 220,
    "mean": 0.013729,
    "t": 1.614,
    "p": 0.053267,
    "firstHalf": 0.006815,
    "secondHalf": 0.020642,
    "newest": 0.035711
   },
   "laterAtTwiceBorrow": {
    "n": 220,
    "mean": 0.007327,
    "t": 0.8526,
    "p": 0.196929,
    "firstHalf": 0.005523,
    "secondHalf": 0.009131,
    "newest": 0.014871
   },
   "hitRate": 0.5744,
   "left": {
    "ineligible": 51023,
    "noLaterClose": 148,
    "jump": 33,
    "thinDates": 0
   },
   "meanLaggardsPerDate": 249.0734,
   "byYear": [
    {
     "year": "2016",
     "n": 12,
     "mean": 0.016182
    },
    {
     "year": "2017",
     "n": 50,
     "mean": 0.016424
    },
    {
     "year": "2018",
     "n": 51,
     "mean": -0.019818
    },
    {
     "year": "2019",
     "n": 50,
     "mean": 0.008575
    },
    {
     "year": "2020",
     "n": 51,
     "mean": 0.026347
    },
    {
     "year": "2021",
     "n": 29,
     "mean": 0.020101
    },
    {
     "year": "2022",
     "n": 47,
     "mean": -0.018402
    },
    {
     "year": "2023",
     "n": 50,
     "mean": 0.041806
    },
    {
     "year": "2024",
     "n": 51,
     "mean": 0.011965
    },
    {
     "year": "2025",
     "n": 50,
     "mean": 0.012741
    },
    {
     "year": "2026",
     "n": 22,
     "mean": 0.032308
    }
   ],
   "capacity": {
    "events": 64117,
    "medianDollarVolume": 34428487.6,
    "p10DollarVolume": 6934115.025,
    "shareUnder5M": 0,
    "shareUnder5Dollars": 0
   },
   "verdict": "did not survive",
   "why": "not clear of chance in the later period; no better than shorting any stock"
  },
  {
   "id": "LAG-SHORT-120",
   "idea": "LAG-SHORT",
   "side": "sell",
   "h": 120,
   "unit": "date",
   "earlier": {
    "n": 243,
    "mean": 0.028606,
    "t": 2.9532,
    "p": 0.001573,
    "firstHalf": 0.010221,
    "secondHalf": 0.04684,
    "newest": 0.052859
   },
   "later": {
    "n": 220,
    "mean": 0.042687,
    "t": 3.5325,
    "p": 0.000206,
    "firstHalf": 0.041763,
    "secondHalf": 0.043611,
    "newest": 0.05083
   },
   "gap": {
    "n": 220,
    "mean": 0.030665,
    "t": 2.7902,
    "p": 0.002634,
    "firstHalf": 0.018689,
    "secondHalf": 0.042641,
    "newest": 0.061575
   },
   "bhAdjusted": 0.062588,
   "placeboShare": 0,
   "dates": {
    "earlier": 243,
    "later": 220,
    "from": "2016-10-07",
    "to": "2026-06-10"
   },
   "anyStockShort": {
    "n": 220,
    "mean": 0.012022,
    "t": 1.2904,
    "p": 0.098449,
    "firstHalf": 0.023074,
    "secondHalf": 0.00097,
    "newest": -0.010745
   },
   "gapOverAny": {
    "n": 220,
    "mean": 0.030665,
    "t": 2.7902,
    "p": 0.002634,
    "firstHalf": 0.018689,
    "secondHalf": 0.042641,
    "newest": 0.061575
   },
   "laterAtTwiceBorrow": {
    "n": 220,
    "mean": 0.028401,
    "t": 2.3503,
    "p": 0.009379,
    "firstHalf": 0.027477,
    "secondHalf": 0.029325,
    "newest": 0.036544
   },
   "hitRate": 0.6463,
   "left": {
    "ineligible": 51023,
    "noLaterClose": 179,
    "jump": 43,
    "thinDates": 0
   },
   "meanLaggardsPerDate": 249.0734,
   "byYear": [
    {
     "year": "2016",
     "n": 12,
     "mean": 0.016457
    },
    {
     "year": "2017",
     "n": 50,
     "mean": 0.0351
    },
    {
     "year": "2018",
     "n": 51,
     "mean": -0.018165
    },
    {
     "year": "2019",
     "n": 50,
     "mean": 0.028693
    },
    {
     "year": "2020",
     "n": 51,
     "mean": 0.056744
    },
    {
     "year": "2021",
     "n": 29,
     "mean": 0.055057
    },
    {
     "year": "2022",
     "n": 47,
     "mean": -0.003555
    },
    {
     "year": "2023",
     "n": 50,
     "mean": 0.085509
    },
    {
     "year": "2024",
     "n": 51,
     "mean": 0.022168
    },
    {
     "year": "2025",
     "n": 50,
     "mean": 0.054775
    },
    {
     "year": "2026",
     "n": 22,
     "mean": 0.064248
    }
   ],
   "capacity": {
    "events": 64076,
    "medianDollarVolume": 34443283.3925,
    "p10DollarVolume": 6934325.915,
    "shareUnder5M": 0,
    "shareUnder5Dollars": 0
   },
   "verdict": "did not survive",
   "why": "not clear of chance once every idea in the register is counted"
  },
  {
   "id": "SPIN-120",
   "idea": "SPIN",
   "side": "buy",
   "h": 120,
   "unit": "quarter",
   "earlier": {
    "n": 18,
    "mean": -0.049691,
    "t": -2.2088,
    "p": 0.986406,
    "firstHalf": -0.081066,
    "secondHalf": -0.018317,
    "newest": -0.049535
   },
   "later": {
    "n": 21,
    "mean": -0.019365,
    "t": -0.5518,
    "p": 0.709442,
    "firstHalf": -0.024418,
    "secondHalf": -0.014772,
    "newest": 0.025783
   },
   "gap": null,
   "bhAdjusted": 1,
   "placeboShare": 0.755,
   "events": {
    "earlier": 113,
    "later": 95
   },
   "periods": {
    "earlier": 18,
    "later": 21,
    "thinEarlier": 10,
    "thinLater": 8,
    "from": "2012Q1",
    "to": "2026Q1"
   },
   "left": {
    "ineligible": 61,
    "noLaterClose": 8,
    "jump": 0,
    "outOfSpan": 0
   },
   "laterGrossPerEvent": -0.010846,
   "laterCostPerEvent": 0.006368,
   "laterAtTwiceBorrow": null,
   "byYear": [
    {
     "year": "2012",
     "n": 3,
     "mean": -0.099318
    },
    {
     "year": "2013",
     "n": 3,
     "mean": -0.104074
    },
    {
     "year": "2014",
     "n": 4,
     "mean": -0.025629
    },
    {
     "year": "2015",
     "n": 2,
     "mean": -0.045652
    },
    {
     "year": "2016",
     "n": 2,
     "mean": 0.053846
    },
    {
     "year": "2017",
     "n": 3,
     "mean": -0.065676
    },
    {
     "year": "2018",
     "n": 1,
     "mean": -0.001114
    },
    {
     "year": "2019",
     "n": 2,
     "mean": -0.201389
    },
    {
     "year": "2020",
     "n": 3,
     "mean": 0.117075
    },
    {
     "year": "2021",
     "n": 2,
     "mean": -0.052722
    },
    {
     "year": "2022",
     "n": 3,
     "mean": -0.029059
    },
    {
     "year": "2023",
     "n": 3,
     "mean": -0.059555
    },
    {
     "year": "2024",
     "n": 4,
     "mean": -0.021739
    },
    {
     "year": "2025",
     "n": 3,
     "mean": 0.091561
    },
    {
     "year": "2026",
     "n": 1,
     "mean": -0.17155
    }
   ],
   "capacity": {
    "events": 95,
    "medianDollarVolume": 59389438.1039,
    "p10DollarVolume": 3078864.5268,
    "shareUnder5M": 0.1895,
    "shareUnder5Dollars": 0.0632
   },
   "verdict": "did not survive",
   "why": "lost in the earlier period; lost in the later period"
  },
  {
   "id": "SPIN-250",
   "idea": "SPIN",
   "side": "buy",
   "h": 250,
   "unit": "quarter",
   "earlier": {
    "n": 18,
    "mean": -0.103699,
    "t": -1.8412,
    "p": 0.967207,
    "firstHalf": -0.155893,
    "secondHalf": -0.051505,
    "newest": -0.200216
   },
   "later": {
    "n": 20,
    "mean": -0.018021,
    "t": -0.2883,
    "p": 0.613456,
    "firstHalf": -0.060735,
    "secondHalf": 0.024693,
    "newest": 0.243575
   },
   "gap": null,
   "bhAdjusted": 1,
   "placeboShare": 0.74,
   "events": {
    "earlier": 110,
    "later": 86
   },
   "periods": {
    "earlier": 18,
    "later": 20,
    "thinEarlier": 10,
    "thinLater": 7,
    "from": "2012Q1",
    "to": "2025Q4"
   },
   "left": {
    "ineligible": 57,
    "noLaterClose": 14,
    "jump": 0,
    "outOfSpan": 0
   },
   "laterGrossPerEvent": -0.011877,
   "laterCostPerEvent": 0.006279,
   "laterAtTwiceBorrow": null,
   "byYear": [
    {
     "year": "2012",
     "n": 3,
     "mean": -0.129775
    },
    {
     "year": "2013",
     "n": 3,
     "mean": -0.280055
    },
    {
     "year": "2014",
     "n": 4,
     "mean": -0.038375
    },
    {
     "year": "2015",
     "n": 2,
     "mean": -0.013683
    },
    {
     "year": "2016",
     "n": 2,
     "mean": 0.172322
    },
    {
     "year": "2017",
     "n": 3,
     "mean": -0.21543
    },
    {
     "year": "2018",
     "n": 1,
     "mean": -0.154572
    },
    {
     "year": "2019",
     "n": 2,
     "mean": -0.249663
    },
    {
     "year": "2020",
     "n": 3,
     "mean": -0.076063
    },
    {
     "year": "2021",
     "n": 2,
     "mean": -0.027882
    },
    {
     "year": "2022",
     "n": 3,
     "mean": 0.058642
    },
    {
     "year": "2023",
     "n": 3,
     "mean": -0.118705
    },
    {
     "year": "2024",
     "n": 4,
     "mean": -0.127752
    },
    {
     "year": "2025",
     "n": 3,
     "mean": 0.371351
    }
   ],
   "capacity": {
    "events": 86,
    "medianDollarVolume": 58278362.9226,
    "p10DollarVolume": 3328386.554,
    "shareUnder5M": 0.1628,
    "shareUnder5Dollars": 0.0581
   },
   "verdict": "did not survive",
   "why": "lost in the earlier period; lost in the later period"
  },
  {
   "id": "NOTICE-60",
   "idea": "NOTICE",
   "side": "sell",
   "h": 60,
   "unit": "month",
   "earlier": {
    "n": 17,
    "mean": -0.102108,
    "t": -1.2041,
    "p": 0.885719,
    "firstHalf": -0.252942,
    "secondHalf": 0.031966,
    "newest": 0.017061
   },
   "later": {
    "n": 25,
    "mean": 0.034655,
    "t": 1.1926,
    "p": 0.116505,
    "firstHalf": 0.033121,
    "secondHalf": 0.03607,
    "newest": 0.025281
   },
   "gap": null,
   "bhAdjusted": 1,
   "placeboShare": 0.925,
   "events": {
    "earlier": 177,
    "later": 214
   },
   "periods": {
    "earlier": 17,
    "later": 25,
    "thinEarlier": 27,
    "thinLater": 18,
    "from": "2019-07",
    "to": "2026-08"
   },
   "left": {
    "ineligible": 1728,
    "noLaterClose": 25,
    "jump": 7,
    "outOfSpan": 0
   },
   "laterGrossPerEvent": 0.053354,
   "laterCostPerEvent": 0.008119,
   "laterAtTwiceBorrow": {
    "n": 25,
    "mean": 0.010845,
    "t": 0.3732,
    "p": 0.354487,
    "firstHalf": 0.009312,
    "secondHalf": 0.01226,
    "newest": 0.001472
   },
   "byYear": [
    {
     "year": "2019",
     "n": 2,
     "mean": -0.255122
    },
    {
     "year": "2020",
     "n": 3,
     "mean": -0.476777
    },
    {
     "year": "2021",
     "n": 5,
     "mean": 0.033048
    },
    {
     "year": "2022",
     "n": 7,
     "mean": 0.005642
    },
    {
     "year": "2023",
     "n": 6,
     "mean": 0.027759
    },
    {
     "year": "2024",
     "n": 7,
     "mean": 0.056633
    },
    {
     "year": "2025",
     "n": 8,
     "mean": -0.010223
    },
    {
     "year": "2026",
     "n": 4,
     "mean": 0.09629
    }
   ],
   "capacity": {
    "events": 214,
    "medianDollarVolume": 6082879.5979,
    "p10DollarVolume": 1247988.2633,
    "shareUnder5M": 0.4486,
    "shareUnder5Dollars": 0.1822
   },
   "verdict": "too few to tell",
   "why": "25 later months, 36 needed"
  }
 ],
 "survived": [],
 "verdict": "did not pass"
};

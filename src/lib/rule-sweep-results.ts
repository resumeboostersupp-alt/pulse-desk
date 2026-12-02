// Written by scripts/backtest-rule-sweep.mjs (register 2026-12-02-rule-sweep). Do not edit by hand.
export const ruleSweepResults = {
 "registerId": "2026-12-02-rule-sweep",
 "ranAt": "2026-12-02T23:26:15.715Z",
 "from": "2004-02",
 "to": "2026-11",
 "months": 274,
 "splitAt": "2015-07",
 "stocks": {
  "first": 1075,
  "last": 2269
 },
 "averageStock": {
  "monthly": 0.0145,
  "worstFall": -0.4887
 },
 "shuffles": 200,
 "bar": 1.6,
 "shuffleAnyPlain": 0.01,
 "voided": false,
 "plainPasses": 4,
 "passed": {
  "buy": [
   "B12",
   "B14",
   "B17",
   "B20"
  ],
  "sell": []
 },
 "rules": [
  {
   "id": "B1",
   "side": "buy",
   "label": "Among the strongest tenth over the 12 months to a month ago",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0009,
    "second": 0.0047,
    "whole": 0.0028,
    "last5": 0.0051
   },
   "t": {
    "first": 0.36,
    "second": 1.37,
    "min": 0.36
   },
   "months": 274,
   "hitRate": 0.4772,
   "monthsAhead": 0.5657,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5594,
   "gap3": 0.0075,
   "turnover": 0.2596
  },
  {
   "id": "B2",
   "side": "buy",
   "label": "Among the strongest tenth over the 6 months to a month ago",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0006,
    "second": 0.0066,
    "whole": 0.0036,
    "last5": 0.0051
   },
   "t": {
    "first": 0.22,
    "second": 2.1,
    "min": 0.22
   },
   "months": 274,
   "hitRate": 0.4775,
   "monthsAhead": 0.562,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5652,
   "gap3": 0.015,
   "turnover": 0.3656
  },
  {
   "id": "B3",
   "side": "buy",
   "label": "Among the strongest tenth over the 3 months to a month ago",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0037,
    "second": 0.0044,
    "whole": 0.0041,
    "last5": 0.0041
   },
   "t": {
    "first": 1.59,
    "second": 1.46,
    "min": 1.46
   },
   "months": 274,
   "hitRate": 0.4789,
   "monthsAhead": 0.5474,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5169,
   "gap3": 0.014,
   "turnover": 0.5065
  },
  {
   "id": "B4",
   "side": "buy",
   "label": "Strongest tenth over 12 months and above its 10-month average",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0001,
    "second": 0.0044,
    "whole": 0.0021,
    "last5": 0.0052
   },
   "t": {
    "first": -0.05,
    "second": 1.25,
    "min": -0.05
   },
   "months": 274,
   "hitRate": 0.4794,
   "monthsAhead": 0.5693,
   "avgFlagged": 138,
   "shareFlagged": 0.0877,
   "worstFall": -0.5463,
   "gap3": 0.006,
   "turnover": 0.2892
  },
  {
   "id": "B5",
   "side": "buy",
   "label": "Among the weakest tenth last month (a bounce)",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0046,
    "second": 0.018,
    "whole": 0.0113,
    "last5": 0.003
   },
   "t": {
    "first": 1.75,
    "second": 1.49,
    "min": 1.49
   },
   "months": 274,
   "hitRate": 0.4738,
   "monthsAhead": 0.5912,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5548,
   "gap3": 0.027,
   "turnover": 0.8455
  },
  {
   "id": "B6",
   "side": "buy",
   "label": "Among the weakest tenth over 3 months (a bounce)",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0048,
    "second": 0.0198,
    "whole": 0.0123,
    "last5": 0.0077
   },
   "t": {
    "first": 1.44,
    "second": 1.59,
    "min": 1.44
   },
   "months": 274,
   "hitRate": 0.4802,
   "monthsAhead": 0.5401,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5768,
   "gap3": 0.0302,
   "turnover": 0.5029
  },
  {
   "id": "B7",
   "side": "buy",
   "label": "Within 5% of its 12-month high",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0042,
    "second": -0.0032,
    "whole": -0.0037,
    "last5": -0.0023
   },
   "t": {
    "first": -1.88,
    "second": -1.36,
    "min": -1.88
   },
   "months": 274,
   "hitRate": 0.4735,
   "monthsAhead": 0.4854,
   "avgFlagged": 640,
   "shareFlagged": 0.4059,
   "worstFall": -0.478,
   "gap3": -0.0094,
   "turnover": 0.2585
  },
  {
   "id": "B8",
   "side": "buy",
   "label": "At a new 12-month high",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0045,
    "second": -0.0028,
    "whole": -0.0037,
    "last5": -0.0011
   },
   "t": {
    "first": -1.78,
    "second": -1.13,
    "min": -1.78
   },
   "months": 272,
   "hitRate": 0.4719,
   "monthsAhead": 0.4816,
   "avgFlagged": 384,
   "shareFlagged": 0.2435,
   "worstFall": -0.4913,
   "gap3": -0.0054,
   "turnover": 0.4651
  },
  {
   "id": "B9",
   "side": "buy",
   "label": "Above its 10-month average",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0035,
    "second": -0.002,
    "whole": -0.0028,
    "last5": -0.0009
   },
   "t": {
    "first": -2.03,
    "second": -1.1,
    "min": -2.03
   },
   "months": 274,
   "hitRate": 0.4702,
   "monthsAhead": 0.4964,
   "avgFlagged": 976,
   "shareFlagged": 0.6192,
   "worstFall": -0.4991,
   "gap3": -0.0061,
   "turnover": 0.1552
  },
  {
   "id": "B10",
   "side": "buy",
   "label": "3-month average above the 10-month, and price above both",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0036,
    "second": -0.0017,
    "whole": -0.0027,
    "last5": -0.0011
   },
   "t": {
    "first": -1.92,
    "second": -0.9,
    "min": -1.92
   },
   "months": 274,
   "hitRate": 0.4716,
   "monthsAhead": 0.5036,
   "avgFlagged": 880,
   "shareFlagged": 0.5577,
   "worstFall": -0.5159,
   "gap3": -0.0061,
   "turnover": 0.1459
  },
  {
   "id": "B11",
   "side": "buy",
   "label": "Among the calmest tenth of stocks",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0049,
    "second": -0.0081,
    "whole": -0.0065,
    "last5": -0.0079
   },
   "t": {
    "first": -1.86,
    "second": -2.65,
    "min": -2.65
   },
   "months": 274,
   "hitRate": 0.4473,
   "monthsAhead": 0.4307,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.3375,
   "gap3": -0.0196,
   "turnover": 0.1624
  },
  {
   "id": "B12",
   "side": "buy",
   "label": "Among the wildest tenth of stocks",
   "verdict": "PASS",
   "plainPass": true,
   "gap": {
    "first": 0.012,
    "second": 0.0311,
    "whole": 0.0215,
    "last5": 0.02
   },
   "t": {
    "first": 3.1,
    "second": 2.35,
    "min": 2.35
   },
   "months": 274,
   "hitRate": 0.4765,
   "monthsAhead": 0.5949,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.514,
   "gap3": 0.0635,
   "turnover": 0.1113
  },
  {
   "id": "B13",
   "side": "buy",
   "label": "Down 30% or more from its high and up last month",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0034,
    "second": 0.0028,
    "whole": -0.0001,
    "last5": 0.0084
   },
   "t": {
    "first": -0.69,
    "second": 0.7,
    "min": -0.69
   },
   "months": 258,
   "hitRate": 0.4668,
   "monthsAhead": 0.469,
   "avgFlagged": 81,
   "shareFlagged": 0.0511,
   "worstFall": -0.6389,
   "gap3": 0.0229,
   "turnover": 0.678
  },
  {
   "id": "B14",
   "side": "buy",
   "label": "Down 50% or more from its 12-month high",
   "verdict": "PASS",
   "plainPass": true,
   "gap": {
    "first": 0.0152,
    "second": 0.0362,
    "whole": 0.0263,
    "last5": 0.0188
   },
   "t": {
    "first": 2.55,
    "second": 2.17,
    "min": 2.17
   },
   "months": 255,
   "hitRate": 0.4948,
   "monthsAhead": 0.5647,
   "avgFlagged": 70,
   "shareFlagged": 0.0441,
   "worstFall": -0.5004,
   "gap3": 0.0765,
   "turnover": 0.2585
  },
  {
   "id": "B15",
   "side": "buy",
   "label": "Up in 9 or more of the last 12 months",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0023,
    "second": -0.0032,
    "whole": -0.0028,
    "last5": -0.0011
   },
   "t": {
    "first": -1.24,
    "second": -1.31,
    "min": -1.31
   },
   "months": 266,
   "hitRate": 0.4782,
   "monthsAhead": 0.485,
   "avgFlagged": 226,
   "shareFlagged": 0.1436,
   "worstFall": -0.5065,
   "gap3": -0.0063,
   "turnover": 0.2405
  },
  {
   "id": "B16",
   "side": "buy",
   "label": "Among the strongest tenth against its own sector over 12 months",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.0013,
    "second": 0.0052,
    "whole": 0.0033,
    "last5": 0.0075
   },
   "t": {
    "first": 0.57,
    "second": 1.6,
    "min": 0.57
   },
   "months": 274,
   "hitRate": 0.4794,
   "monthsAhead": 0.5584,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5236,
   "gap3": 0.0092,
   "turnover": 0.2588
  },
  {
   "id": "B17",
   "side": "buy",
   "label": "Among the weakest tenth over the two years before last (long-run rebound)",
   "verdict": "PASS",
   "plainPass": true,
   "gap": {
    "first": 0.008,
    "second": 0.0288,
    "whole": 0.0184,
    "last5": 0.0225
   },
   "t": {
    "first": 2.09,
    "second": 2.27,
    "min": 2.09
   },
   "months": 274,
   "hitRate": 0.4723,
   "monthsAhead": 0.6058,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": -0.5133,
   "gap3": 0.0539,
   "turnover": 0.1771
  },
  {
   "id": "B18",
   "side": "buy",
   "label": "Strongest third over 12 months and calmest third",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0042,
    "second": -0.0062,
    "whole": -0.0052,
    "last5": -0.0053
   },
   "t": {
    "first": -1.91,
    "second": -2.12,
    "min": -2.12
   },
   "months": 274,
   "hitRate": 0.4609,
   "monthsAhead": 0.4708,
   "avgFlagged": 154,
   "shareFlagged": 0.0978,
   "worstFall": -0.4176,
   "gap3": -0.0149,
   "turnover": 0.2941
  },
  {
   "id": "B19",
   "side": "buy",
   "label": "Within 5% of its high and in the calmest third",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0059,
    "second": -0.0067,
    "whole": -0.0063,
    "last5": -0.0076
   },
   "t": {
    "first": -2.27,
    "second": -2.28,
    "min": -2.28
   },
   "months": 274,
   "hitRate": 0.4666,
   "monthsAhead": 0.427,
   "avgFlagged": 291,
   "shareFlagged": 0.1848,
   "worstFall": -0.4524,
   "gap3": -0.0178,
   "turnover": 0.2479
  },
  {
   "id": "B20",
   "side": "buy",
   "label": "Strongest tenth over 12 months after a down month",
   "verdict": "PASS",
   "plainPass": true,
   "gap": {
    "first": 0.0064,
    "second": 0.0084,
    "whole": 0.0074,
    "last5": 0.0098
   },
   "t": {
    "first": 2.02,
    "second": 2.11,
    "min": 2.02
   },
   "months": 266,
   "hitRate": 0.4846,
   "monthsAhead": 0.5489,
   "avgFlagged": 49,
   "shareFlagged": 0.0313,
   "worstFall": -0.5226,
   "gap3": 0.0124,
   "turnover": 0.7409
  },
  {
   "id": "S1",
   "side": "sell",
   "label": "Below its 10-month average",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0013,
    "second": -0.0014,
    "whole": -0.0013,
    "last5": 0.0003
   },
   "t": {
    "first": -0.95,
    "second": -0.56,
    "min": -0.95
   },
   "months": 274,
   "hitRate": 0.528,
   "monthsAhead": 0.5073,
   "avgFlagged": 601,
   "shareFlagged": 0.3808,
   "worstFall": null,
   "gap3": -0.0015,
   "turnover": 0.2467
  },
  {
   "id": "S2",
   "side": "sell",
   "label": "3-month average below the 10-month, and price below both",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0004,
    "second": -0.0023,
    "whole": -0.0014,
    "last5": -0.0006
   },
   "t": {
    "first": -0.29,
    "second": -0.68,
    "min": -0.68
   },
   "months": 274,
   "hitRate": 0.5278,
   "monthsAhead": 0.5073,
   "avgFlagged": 495,
   "shareFlagged": 0.3138,
   "worstFall": null,
   "gap3": -0.002,
   "turnover": 0.2269
  },
  {
   "id": "S3",
   "side": "sell",
   "label": "Among the weakest tenth over the 12 months to a month ago",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0063,
    "second": -0.0192,
    "whole": -0.0128,
    "last5": -0.0105
   },
   "t": {
    "first": -1.45,
    "second": -1.45,
    "min": -1.45
   },
   "months": 274,
   "hitRate": 0.5316,
   "monthsAhead": 0.4891,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": null,
   "gap3": -0.0396,
   "turnover": 0.2469
  },
  {
   "id": "S4",
   "side": "sell",
   "label": "Among the weakest tenth over the 6 months to a month ago",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0078,
    "second": -0.0165,
    "whole": -0.0121,
    "last5": -0.0087
   },
   "t": {
    "first": -1.92,
    "second": -1.37,
    "min": -1.92
   },
   "months": 274,
   "hitRate": 0.5284,
   "monthsAhead": 0.4599,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": null,
   "gap3": -0.0336,
   "turnover": 0.3565
  },
  {
   "id": "S5",
   "side": "sell",
   "label": "At a new 12-month low",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0042,
    "second": -0.0186,
    "whole": -0.0115,
    "last5": -0.0016
   },
   "t": {
    "first": -1.26,
    "second": -1.4,
    "min": -1.4
   },
   "months": 267,
   "hitRate": 0.5179,
   "monthsAhead": 0.4981,
   "avgFlagged": 151,
   "shareFlagged": 0.096,
   "worstFall": null,
   "gap3": -0.015,
   "turnover": 0.5783
  },
  {
   "id": "S6",
   "side": "sell",
   "label": "Down 20% or more from its 12-month high",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0023,
    "second": -0.0039,
    "whole": -0.0031,
    "last5": -0.0026
   },
   "t": {
    "first": -1.06,
    "second": -1.36,
    "min": -1.36
   },
   "months": 274,
   "hitRate": 0.5267,
   "monthsAhead": 0.4599,
   "avgFlagged": 411,
   "shareFlagged": 0.2606,
   "worstFall": null,
   "gap3": -0.0086,
   "turnover": 0.2134
  },
  {
   "id": "S7",
   "side": "sell",
   "label": "Down 40% or more from its 12-month high",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0077,
    "second": -0.0178,
    "whole": -0.0129,
    "last5": -0.0112
   },
   "t": {
    "first": -1.59,
    "second": -1.93,
    "min": -1.93
   },
   "months": 270,
   "hitRate": 0.5156,
   "monthsAhead": 0.4407,
   "avgFlagged": 130,
   "shareFlagged": 0.0826,
   "worstFall": null,
   "gap3": -0.0391,
   "turnover": 0.2414
  },
  {
   "id": "S8",
   "side": "sell",
   "label": "Among the strongest tenth last month (overextended)",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0011,
    "second": -0.0031,
    "whole": -0.0021,
    "last5": -0.0104
   },
   "t": {
    "first": -0.44,
    "second": -1.02,
    "min": -1.02
   },
   "months": 274,
   "hitRate": 0.5328,
   "monthsAhead": 0.4891,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": null,
   "gap3": -0.0155,
   "turnover": 0.8549
  },
  {
   "id": "S9",
   "side": "sell",
   "label": "Among the wildest tenth of stocks",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0121,
    "second": -0.0312,
    "whole": -0.0217,
    "last5": -0.0201
   },
   "t": {
    "first": -3.13,
    "second": -2.36,
    "min": -3.13
   },
   "months": 274,
   "hitRate": 0.5235,
   "monthsAhead": 0.4051,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": null,
   "gap3": -0.0635,
   "turnover": 0.1113
  },
  {
   "id": "S10",
   "side": "sell",
   "label": "Up in 3 or fewer of the last 12 months",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0053,
    "second": -0.0362,
    "whole": -0.0212,
    "last5": -0.0023
   },
   "t": {
    "first": -1.2,
    "second": -1.24,
    "min": -1.24
   },
   "months": 256,
   "hitRate": 0.5256,
   "monthsAhead": 0.4766,
   "avgFlagged": 56,
   "shareFlagged": 0.0355,
   "worstFall": null,
   "gap3": -0.0421,
   "turnover": 0.3153
  },
  {
   "id": "S11",
   "side": "sell",
   "label": "Fell 15% or more last month",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0105,
    "second": -0.0615,
    "whole": -0.0367,
    "last5": -0.014
   },
   "t": {
    "first": -2.03,
    "second": -1.55,
    "min": -2.03
   },
   "months": 255,
   "hitRate": 0.514,
   "monthsAhead": 0.4118,
   "avgFlagged": 84,
   "shareFlagged": 0.0532,
   "worstFall": null,
   "gap3": -0.075,
   "turnover": 0.8784
  },
  {
   "id": "S12",
   "side": "sell",
   "label": "Among the strongest tenth over the two years before last",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0018,
    "second": 0.0033,
    "whole": 0.0008,
    "last5": 0.0077
   },
   "t": {
    "first": -0.89,
    "second": 1.19,
    "min": -0.89
   },
   "months": 274,
   "hitRate": 0.5224,
   "monthsAhead": 0.4891,
   "avgFlagged": 158,
   "shareFlagged": 0.1003,
   "worstFall": null,
   "gap3": 0.0003,
   "turnover": 0.1923
  },
  {
   "id": "S13",
   "side": "sell",
   "label": "Below its 10-month average and in the weaker half over 12 months",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": -0.0022,
    "second": -0.0028,
    "whole": -0.0025,
    "last5": 0.0001
   },
   "t": {
    "first": -1.19,
    "second": -0.81,
    "min": -1.19
   },
   "months": 274,
   "hitRate": 0.5268,
   "monthsAhead": 0.5036,
   "avgFlagged": 434,
   "shareFlagged": 0.275,
   "worstFall": null,
   "gap3": -0.006,
   "turnover": 0.2608
  },
  {
   "id": "S14",
   "side": "sell",
   "label": "Strongest tenth over 12 months but now below its 10-month average",
   "verdict": "NO EDGE",
   "plainPass": false,
   "gap": {
    "first": 0.001,
    "second": -0.009,
    "whole": -0.0055,
    "last5": -0.0143
   },
   "t": {
    "first": 0.11,
    "second": -1.01,
    "min": -1.01
   },
   "months": 96,
   "hitRate": 0.5216,
   "monthsAhead": 0.5208,
   "avgFlagged": 10,
   "shareFlagged": 0.0065,
   "worstFall": null,
   "gap3": -0.0266,
   "turnover": 0.6361
  }
 ],
 "live": {
  "month": "2026-11",
  "stocks": 2271,
  "cuts": {
   "r1": {
    "p10": -0.15146,
    "p33": -0.04872,
    "p50": -0.00842,
    "p67": 0.0285,
    "p90": 0.12238
   },
   "r3": {
    "p10": -0.26501,
    "p33": -0.09764,
    "p50": -0.03604,
    "p67": 0.02754,
    "p90": 0.1687
   },
   "r12": {
    "p10": -0.29165,
    "p33": -0.01676,
    "p50": 0.10324,
    "p67": 0.23386,
    "p90": 0.59061
   },
   "m12_1": {
    "p10": -0.28378,
    "p33": 0.00212,
    "p50": 0.13964,
    "p67": 0.28559,
    "p90": 0.73263
   },
   "m6_1": {
    "p10": -0.27765,
    "p33": -0.06434,
    "p50": 0.02623,
    "p67": 0.11823,
    "p90": 0.41074
   },
   "m3_1": {
    "p10": -0.21416,
    "p33": -0.07779,
    "p50": -0.0182,
    "p67": 0.04223,
    "p90": 0.19649
   },
   "lt": {
    "p10": -0.26172,
    "p33": 0.12419,
    "p50": 0.34739,
    "p67": 0.59674,
    "p90": 1.59641
   },
   "vol": {
    "p10": 0.05739,
    "p33": 0.08443,
    "p50": 0.1067,
    "p67": 0.13301,
    "p90": 0.20347
   },
   "rel": {
    "p10": -0.46501,
    "p33": -0.16051,
    "p50": -0.03312,
    "p67": 0.09276,
    "p90": 0.41841
   }
  },
  "sectorR12": {
   "Industrials": 0.10699,
   "Consumer Discretionary": 0.16887,
   "Finance": 0.10001,
   "Technology": 0.14156,
   "Real Estate": 0.10111,
   "Health Care": 0.38595,
   "Consumer Staples": 0.02141,
   "Telecommunications": 0.21466,
   "Utilities": 0.05701,
   "Basic Materials": -0.03893,
   "Energy": 0.27851,
   "Other": 0.14837,
   "Miscellaneous": 0.00562
  }
 }
};
export type RuleSweepResults = typeof ruleSweepResults;

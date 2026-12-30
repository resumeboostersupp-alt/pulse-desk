// kpm158: written once by research/kpm158/history.mjs (register 2026-12-30-kpm158-coins-own-chance-history). Do not edit.
export const coinsOwnHistory = {
 "registerId": "2026-12-30-kpm158-coins-own-chance-history",
 "chosen": 5,
 "choosing": {
  "cases": 201664,
  "leftOut": 0,
  "five": [
   {
    "candidate": 1,
    "logLoss": 0.36496,
    "brier": 0.1195,
    "byGroup": [
     0.23204,
     0.3492,
     0.45159,
     0.52612
    ]
   },
   {
    "candidate": 2,
    "logLoss": 0.36382,
    "brier": 0.11917,
    "gain": {
     "rows": 201664,
     "days": 137,
     "weeks": 21,
     "plain": 0.365,
     "ours": 0.3638,
     "gain": 0.00114,
     "error": 0.00176,
     "t": 0.64
    },
    "byGroup": [
     0.22974,
     0.34785,
     0.45136,
     0.52637
    ]
   },
   {
    "candidate": 3,
    "logLoss": 0.36095,
    "brier": 0.11852,
    "gain": {
     "rows": 201664,
     "days": 137,
     "weeks": 21,
     "plain": 0.365,
     "ours": 0.3609,
     "gain": 0.00401,
     "error": 0.00187,
     "t": 2.15
    },
    "byGroup": [
     0.22407,
     0.34369,
     0.45075,
     0.52803
    ]
   },
   {
    "candidate": 4,
    "logLoss": 0.36096,
    "brier": 0.11837,
    "gain": {
     "rows": 201664,
     "days": 137,
     "weeks": 21,
     "plain": 0.365,
     "ours": 0.361,
     "gain": 0.004,
     "error": 0.00132,
     "t": 3.02
    },
    "byGroup": [
     0.22808,
     0.34541,
     0.44798,
     0.52133
    ]
   },
   {
    "candidate": 5,
    "logLoss": 0.35607,
    "brier": 0.11722,
    "gain": {
     "rows": 201664,
     "days": 137,
     "weeks": 21,
     "plain": 0.365,
     "ours": 0.3561,
     "gain": 0.00888,
     "error": 0.00232,
     "t": 3.83
    },
    "byGroup": [
     0.21951,
     0.33944,
     0.44489,
     0.52258
    ]
   }
  ],
  "smallestGain": 0.00464
 },
 "keptAside": {
  "from": "2025-07-16",
  "to": "2025-12-02",
  "cases": 206080,
  "leftOut": 0,
  "days": 140,
  "whole": {
   "rows": 206080,
   "days": 140,
   "weeks": 21,
   "plain": 0.3609,
   "ours": 0.3528,
   "gain": 0.00806,
   "error": 0.00287,
   "t": 2.81
  },
  "brier": {
   "rows": 206080,
   "days": 140,
   "weeks": 21,
   "plain": 0.1183,
   "ours": 0.1172,
   "gain": 0.00109,
   "error": 0.00052,
   "t": 2.08
  },
  "halves": [
   {
    "rows": 103040,
    "days": 70,
    "weeks": 11,
    "plain": 0.325,
    "ours": 0.3201,
    "gain": 0.00485,
    "error": 0.00241,
    "t": 2.01
   },
   {
    "rows": 103040,
    "days": 70,
    "weeks": 11,
    "plain": 0.3967,
    "ours": 0.3855,
    "gain": 0.01126,
    "error": 0.00502,
    "t": 2.25
   }
  ],
  "coins": [
   {
    "coin": "BTC-USD",
    "rows": 103040,
    "days": 140,
    "weeks": 21,
    "plain": 0.309,
    "ours": 0.3016,
    "gain": 0.00741,
    "error": 0.00283,
    "t": 2.62
   },
   {
    "coin": "ETH-USD",
    "rows": 103040,
    "days": 140,
    "weeks": 21,
    "plain": 0.4127,
    "ours": 0.404,
    "gain": 0.0087,
    "error": 0.00328,
    "t": 2.66
   }
  ],
  "better": true,
  "notWorse": true,
  "groups": [
   {
    "group": "1 to 6",
    "rows": 64400,
    "days": 140,
    "weeks": 21,
    "plain": 0.2327,
    "ours": 0.2174,
    "gain": 0.01528,
    "error": 0.0041,
    "t": 3.73,
    "calibrated": true,
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 36050,
      "days": 140,
      "said": 0.0029,
      "came": 0.004,
      "off": 0.11,
      "bar": 1,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 9523,
      "days": 140,
      "said": 0.0507,
      "came": 0.0617,
      "off": 1.1,
      "bar": 2,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 5311,
      "days": 140,
      "said": 0.1456,
      "came": 0.1642,
      "off": 1.86,
      "bar": 3,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 6441,
      "days": 140,
      "said": 0.2758,
      "came": 0.2886,
      "off": 1.28,
      "bar": 4,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.35,
      "to": 0.5,
      "cases": 7075,
      "days": 140,
      "said": 0.437,
      "came": 0.442,
      "off": 0.5,
      "bar": 5,
      "enough": true,
      "ok": true
     }
    ],
    "plainBands": [
     {
      "said": 0.0013,
      "came": 0.0096,
      "off": 0.83,
      "cases": 39249
     },
     {
      "said": 0.0543,
      "came": 0.0813,
      "off": 2.7,
      "cases": 6420
     },
     {
      "said": 0.1471,
      "came": 0.1628,
      "off": 1.57,
      "cases": 4393
     },
     {
      "said": 0.2742,
      "came": 0.2582,
      "off": -1.6,
      "cases": 6410
     },
     {
      "said": 0.4315,
      "came": 0.4188,
      "off": -1.28,
      "cases": 7928
     }
    ]
   },
   {
    "group": "8 to 24",
    "rows": 64400,
    "days": 140,
    "weeks": 21,
    "plain": 0.342,
    "ours": 0.3322,
    "gain": 0.00981,
    "error": 0.00319,
    "t": 3.08,
    "calibrated": true,
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 23113,
      "days": 140,
      "said": 0.0041,
      "came": 0.0042,
      "off": 0.01,
      "bar": 1,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 11151,
      "days": 140,
      "said": 0.0528,
      "came": 0.0656,
      "off": 1.28,
      "bar": 2,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 7413,
      "days": 140,
      "said": 0.1474,
      "came": 0.1709,
      "off": 2.35,
      "bar": 3,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 9417,
      "days": 140,
      "said": 0.2746,
      "came": 0.3005,
      "off": 2.59,
      "bar": 4,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.35,
      "to": 0.5,
      "cases": 13306,
      "days": 140,
      "said": 0.4341,
      "came": 0.4388,
      "off": 0.47,
      "bar": 5,
      "enough": true,
      "ok": true
     }
    ],
    "plainBands": [
     {
      "said": 0.0024,
      "came": 0.0082,
      "off": 0.58,
      "cases": 24539
     },
     {
      "said": 0.0552,
      "came": 0.0747,
      "off": 1.95,
      "cases": 8526
     },
     {
      "said": 0.1483,
      "came": 0.1587,
      "off": 1.04,
      "cases": 6912
     },
     {
      "said": 0.2769,
      "came": 0.2692,
      "off": -0.77,
      "cases": 9713
     },
     {
      "said": 0.4346,
      "came": 0.4223,
      "off": -1.23,
      "cases": 14710
     }
    ]
   },
   {
    "group": "36 to 72",
    "rows": 38640,
    "days": 140,
    "weeks": 21,
    "plain": 0.4416,
    "ours": 0.4398,
    "gain": 0.00181,
    "error": 0.00267,
    "t": 0.68,
    "calibrated": true,
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 6701,
      "days": 140,
      "said": 0.0065,
      "came": 0.0045,
      "off": -0.2,
      "bar": 1,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 6613,
      "days": 140,
      "said": 0.0547,
      "came": 0.0579,
      "off": 0.32,
      "bar": 2,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 5167,
      "days": 140,
      "said": 0.1478,
      "came": 0.1635,
      "off": 1.57,
      "bar": 3,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 7875,
      "days": 140,
      "said": 0.2774,
      "came": 0.2946,
      "off": 1.72,
      "bar": 4,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.35,
      "to": 0.5,
      "cases": 12284,
      "days": 140,
      "said": 0.4378,
      "came": 0.4367,
      "off": -0.11,
      "bar": 5,
      "enough": true,
      "ok": true
     }
    ],
    "plainBands": [
     {
      "said": 0.0038,
      "came": 0.0086,
      "off": 0.48,
      "cases": 8253
     },
     {
      "said": 0.0554,
      "came": 0.0645,
      "off": 0.9,
      "cases": 5027
     },
     {
      "said": 0.1507,
      "came": 0.1647,
      "off": 1.4,
      "cases": 4652
     },
     {
      "said": 0.2775,
      "came": 0.2782,
      "off": 0.07,
      "cases": 7606
     },
     {
      "said": 0.4371,
      "came": 0.4322,
      "off": -0.49,
      "cases": 13102
     }
    ]
   },
   {
    "group": "96 to 168",
    "rows": 38640,
    "days": 140,
    "weeks": 21,
    "plain": 0.5251,
    "ours": 0.5257,
    "gain": -0.00065,
    "error": 0.00385,
    "t": -0.17,
    "calibrated": true,
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 2439,
      "days": 140,
      "said": 0.0099,
      "came": 0.0053,
      "off": -0.46,
      "bar": 1,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 5381,
      "days": 140,
      "said": 0.0551,
      "came": 0.0626,
      "off": 0.75,
      "bar": 2,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 5196,
      "days": 140,
      "said": 0.1501,
      "came": 0.158,
      "off": 0.79,
      "bar": 3,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 8811,
      "days": 140,
      "said": 0.2779,
      "came": 0.2907,
      "off": 1.28,
      "bar": 4,
      "enough": true,
      "ok": true
     },
     {
      "from": 0.35,
      "to": 0.5,
      "cases": 16813,
      "days": 140,
      "said": 0.4392,
      "came": 0.4333,
      "off": -0.59,
      "bar": 5,
      "enough": true,
      "ok": true
     }
    ],
    "plainBands": [
     {
      "said": 0.0055,
      "came": 0.0144,
      "off": 0.89,
      "cases": 4035
     },
     {
      "said": 0.0567,
      "came": 0.0819,
      "off": 2.51,
      "cases": 4385
     },
     {
      "said": 0.1506,
      "came": 0.153,
      "off": 0.24,
      "cases": 4609
     },
     {
      "said": 0.282,
      "came": 0.2935,
      "off": 1.15,
      "cases": 8534
     },
     {
      "said": 0.4398,
      "came": 0.4318,
      "off": -0.8,
      "cases": 17077
     }
    ]
   }
  ],
  "byHoursLeft": [
   {
    "hours": 1,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.1542,
    "ours": 0.1453,
    "gain": 0.00892,
    "error": 0.00388,
    "t": 2.3
   },
   {
    "hours": 2,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.2279,
    "ours": 0.2083,
    "gain": 0.01963,
    "error": 0.00514,
    "t": 3.82
   },
   {
    "hours": 3,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.2454,
    "ours": 0.2262,
    "gain": 0.0192,
    "error": 0.00523,
    "t": 3.67
   },
   {
    "hours": 4,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.2549,
    "ours": 0.239,
    "gain": 0.01588,
    "error": 0.00441,
    "t": 3.6
   },
   {
    "hours": 6,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.2812,
    "ours": 0.2684,
    "gain": 0.01277,
    "error": 0.00327,
    "t": 3.9
   },
   {
    "hours": 8,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.3144,
    "ours": 0.3009,
    "gain": 0.01354,
    "error": 0.0041,
    "t": 3.3
   },
   {
    "hours": 12,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.3268,
    "ours": 0.3167,
    "gain": 0.01006,
    "error": 0.0032,
    "t": 3.14
   },
   {
    "hours": 16,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.3388,
    "ours": 0.33,
    "gain": 0.0088,
    "error": 0.00357,
    "t": 2.47
   },
   {
    "hours": 20,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.3585,
    "ours": 0.3496,
    "gain": 0.00892,
    "error": 0.00342,
    "t": 2.61
   },
   {
    "hours": 24,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.3716,
    "ours": 0.3639,
    "gain": 0.00771,
    "error": 0.0032,
    "t": 2.41
   },
   {
    "hours": 36,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.4139,
    "ours": 0.4091,
    "gain": 0.00486,
    "error": 0.00268,
    "t": 1.81
   },
   {
    "hours": 48,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.435,
    "ours": 0.4329,
    "gain": 0.00203,
    "error": 0.00283,
    "t": 0.72
   },
   {
    "hours": 72,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.476,
    "ours": 0.4775,
    "gain": -0.00146,
    "error": 0.00302,
    "t": -0.48
   },
   {
    "hours": 96,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.5036,
    "ours": 0.5046,
    "gain": -0.00092,
    "error": 0.00363,
    "t": -0.25
   },
   {
    "hours": 120,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.5205,
    "ours": 0.5212,
    "gain": -0.00078,
    "error": 0.00385,
    "t": -0.2
   },
   {
    "hours": 168,
    "rows": 12880,
    "days": 140,
    "weeks": 21,
    "plain": 0.5511,
    "ours": 0.5513,
    "gain": -0.00025,
    "error": 0.00446,
    "t": -0.06
   }
  ],
  "tenths": [
   {
    "from": 0,
    "cases": 49999,
    "said": 0.02,
    "came": 0.021
   },
   {
    "from": 0.1,
    "cases": 11743,
    "said": 0.148,
    "came": 0.148
   },
   {
    "from": 0.2,
    "cases": 10665,
    "said": 0.25,
    "came": 0.249
   },
   {
    "from": 0.3,
    "cases": 12220,
    "said": 0.352,
    "came": 0.337
   },
   {
    "from": 0.4,
    "cases": 13933,
    "said": 0.445,
    "came": 0.414
   },
   {
    "from": 0.5,
    "cases": 22785,
    "said": 0.533,
    "came": 0.504
   },
   {
    "from": 0.6,
    "cases": 11987,
    "said": 0.648,
    "came": 0.614
   },
   {
    "from": 0.7,
    "cases": 10432,
    "said": 0.75,
    "came": 0.706
   },
   {
    "from": 0.8,
    "cases": 11344,
    "said": 0.852,
    "came": 0.818
   },
   {
    "from": 0.9,
    "cases": 50972,
    "said": 0.981,
    "came": 0.975
   }
  ],
  "ranges": [
   {
    "group": "1 to 6",
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 11431,
      "said": 0.0046,
      "came": 0.0063
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 5581,
      "said": 0.0513,
      "came": 0.0564
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 2780,
      "said": 0.1571,
      "came": 0.1514
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 3315,
      "said": 0.2271,
      "came": 0.2121
     },
     {
      "from": 0.35,
      "to": 1,
      "cases": 2093,
      "said": 0.5858,
      "came": 0.5858
     }
    ]
   },
   {
    "group": "8 to 24",
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 5202,
      "said": 0.008,
      "came": 0.0081
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 8791,
      "said": 0.0566,
      "came": 0.0668
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 7401,
      "said": 0.1384,
      "came": 0.1193
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 3312,
      "said": 0.2338,
      "came": 0.2228
     },
     {
      "from": 0.35,
      "to": 1,
      "cases": 494,
      "said": 0.4504,
      "came": 0.4798
     }
    ]
   },
   {
    "group": "36 to 72",
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 561,
      "said": 0.0137,
      "came": 0.0089
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 9883,
      "said": 0.0639,
      "came": 0.0626
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 4480,
      "said": 0.128,
      "came": 0.121
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 195,
      "said": 0.2274,
      "came": 0.2462
     },
     {
      "from": 0.35,
      "to": 1,
      "cases": 1,
      "said": 0.3679,
      "came": 1
     }
    ]
   },
   {
    "group": "96 to 168",
    "bands": [
     {
      "from": 0,
      "to": 0.02,
      "cases": 0,
      "said": null,
      "came": null
     },
     {
      "from": 0.02,
      "to": 0.1,
      "cases": 14308,
      "said": 0.0604,
      "came": 0.057
     },
     {
      "from": 0.1,
      "to": 0.2,
      "cases": 812,
      "said": 0.1115,
      "came": 0.1059
     },
     {
      "from": 0.2,
      "to": 0.35,
      "cases": 0,
      "said": null,
      "came": null
     },
     {
      "from": 0.35,
      "to": 1,
      "cases": 0,
      "said": null,
      "came": null
     }
    ]
   }
  ]
 }
} as const;

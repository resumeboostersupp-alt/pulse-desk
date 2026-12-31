// Written from the one stored run of scripts/earn7-turns.mjs score (2026-12-31) and its second program. Do not edit by hand; never scored again.
// Gains are shares (0.01 is one point) over like stocks on the same days. Main: a good turn counts up, a bad one down.
export const turnsPay = {
 "registerId": "2026-12-31-earn7-do-turns-pay",
 "status": "scored",
 "scoredOn": "2026-12-31",
 "runs": 1,
 "verdict": "did not pass",
 "word": "nothing clear",
 "first": {
  "program": "scripts/earn7-turns.mjs",
  "sha256": "b89e1eb8ed5d4cd27f2d088330629854805b3d12db70ddc8d5eb01457a21d61b"
 },
 "second": {
  "program": "scripts/earn7-second.py",
  "sha256": "9ceb7c79dbf99ef169370d7c505d5804625f64458c921e05916e42db8f7f490f",
  "agrees": "the main question in full, and for each of the 24 groups the count, months, mean gains, cost, both t and the word; its file holds no p values and no halves for single groups, and it does not see the whole-register correction"
 },
 "main": {
  "sessions": 63,
  "n": 3450,
  "months": 129,
  "mean": 0.0042,
  "t": 1.18,
  "before2021": {
   "n": 1289,
   "months": 86,
   "mean": -0.00448
  },
  "from2021": {
   "n": 2161,
   "months": 43,
   "mean": 0.00937
  }
 },
 "family": {
  "own": 48,
  "others": 1640
 },
 "events": 5564,
 "cells": [
  {
   "group": "good",
   "h": 21,
   "n": 1863,
   "months": 123,
   "overLike": 0.00022,
   "overSpy": -0.00503,
   "cost": 0.00657,
   "tBuy": -2.04,
   "pBuy": 0.97949,
   "tAvoid": 0.07,
   "pAvoid": 0.52863,
   "halves": [
    {
     "n": 582,
     "months": 79,
     "overLike": -0.00295,
     "overSpy": -0.00099
    },
    {
     "n": 1281,
     "months": 44,
     "overLike": 0.00166,
     "overSpy": -0.00687
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "bad",
   "h": 21,
   "n": 1815,
   "months": 120,
   "overLike": -0.00038,
   "overSpy": -0.00164,
   "cost": 0.00654,
   "tBuy": -2.4,
   "pBuy": 0.99184,
   "tAvoid": -0.13,
   "pAvoid": 0.44707,
   "halves": [
    {
     "n": 707,
     "months": 73,
     "overLike": 0.00163,
     "overSpy": 0.0029
    },
    {
     "n": 1108,
     "months": 47,
     "overLike": -0.00166,
     "overSpy": -0.00453
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "sales-up",
   "h": 21,
   "n": 608,
   "months": 94,
   "overLike": -0.00214,
   "overSpy": -0.00961,
   "cost": 0.0066,
   "tBuy": -1.63,
   "pBuy": 0.94845,
   "tAvoid": -0.4,
   "pAvoid": 0.34473,
   "halves": [
    {
     "n": 223,
     "months": 57,
     "overLike": -0.00113,
     "overSpy": 0.00071
    },
    {
     "n": 385,
     "months": 37,
     "overLike": -0.00273,
     "overSpy": -0.01558
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "sales-down",
   "h": 21,
   "n": 655,
   "months": 87,
   "overLike": 0.00085,
   "overSpy": 0.00101,
   "cost": 0.00662,
   "tBuy": -1.64,
   "pBuy": 0.94976,
   "tAvoid": 0.24,
   "pAvoid": 0.59549,
   "halves": [
    {
     "n": 249,
     "months": 51,
     "overLike": 0.00196,
     "overSpy": 0.00349
    },
    {
     "n": 406,
     "months": 36,
     "overLike": 0.00017,
     "overSpy": -0.00051
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "margin-up",
   "h": 21,
   "n": 785,
   "months": 103,
   "overLike": -0.00195,
   "overSpy": -0.00473,
   "cost": 0.00675,
   "tBuy": -2.16,
   "pBuy": 0.98468,
   "tAvoid": -0.49,
   "pAvoid": 0.31339,
   "halves": [
    {
     "n": 323,
     "months": 66,
     "overLike": -0.00498,
     "overSpy": 7e-05
    },
    {
     "n": 462,
     "months": 37,
     "overLike": 0.00017,
     "overSpy": -0.00808
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "margin-down",
   "h": 21,
   "n": 702,
   "months": 105,
   "overLike": -0.00093,
   "overSpy": -0.00511,
   "cost": 0.00673,
   "tBuy": -1.77,
   "pBuy": 0.96175,
   "tAvoid": -0.22,
   "pAvoid": 0.41483,
   "halves": [
    {
     "n": 304,
     "months": 65,
     "overLike": 0.00313,
     "overSpy": 0.0057
    },
    {
     "n": 398,
     "months": 40,
     "overLike": -0.00402,
     "overSpy": -0.01337
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "shares-up",
   "h": 21,
   "n": 703,
   "months": 63,
   "overLike": -0.00429,
   "overSpy": -0.00252,
   "cost": 0.00645,
   "tBuy": -2.79,
   "pBuy": 0.99735,
   "tAvoid": -1.12,
   "pAvoid": 0.13103,
   "halves": [
    {
     "n": 227,
     "months": 17,
     "overLike": -0.00307,
     "overSpy": -0.00338
    },
    {
     "n": 476,
     "months": 46,
     "overLike": -0.00487,
     "overSpy": -0.00211
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "shares-down",
   "h": 21,
   "n": 748,
   "months": 61,
   "overLike": 0.00468,
   "overSpy": -0.00037,
   "cost": 0.00644,
   "tBuy": -0.46,
   "pBuy": 0.67676,
   "tAvoid": 1.22,
   "pAvoid": 0.88885,
   "halves": [
    {
     "n": 115,
     "months": 18,
     "overLike": 0.00542,
     "overSpy": 3e-05
    },
    {
     "n": 633,
     "months": 43,
     "overLike": 0.00455,
     "overSpy": -0.00045
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "good",
   "h": 63,
   "n": 1792,
   "months": 119,
   "overLike": -0.00085,
   "overSpy": -0.00904,
   "cost": 0.00658,
   "tBuy": -1.1,
   "pBuy": 0.86389,
   "tAvoid": -0.13,
   "pAvoid": 0.45,
   "halves": [
    {
     "n": 582,
     "months": 79,
     "overLike": -0.01609,
     "overSpy": -0.00762
    },
    {
     "n": 1210,
     "months": 40,
     "overLike": 0.00648,
     "overSpy": -0.00972
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "bad",
   "h": 63,
   "n": 1658,
   "months": 115,
   "overLike": -0.00965,
   "overSpy": -0.01257,
   "cost": 0.00655,
   "tBuy": -3.0,
   "pBuy": 0.99867,
   "tAvoid": -1.79,
   "pAvoid": 0.03689,
   "halves": [
    {
     "n": 707,
     "months": 73,
     "overLike": -0.00508,
     "overSpy": 0.00596
    },
    {
     "n": 951,
     "months": 42,
     "overLike": -0.01305,
     "overSpy": -0.02634
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "sales-up",
   "h": 63,
   "n": 584,
   "months": 90,
   "overLike": 0.00296,
   "overSpy": -0.00562,
   "cost": 0.00658,
   "tBuy": -0.39,
   "pBuy": 0.65329,
   "tAvoid": 0.32,
   "pAvoid": 0.62665,
   "halves": [
    {
     "n": 223,
     "months": 57,
     "overLike": -0.01232,
     "overSpy": -0.00985
    },
    {
     "n": 361,
     "months": 33,
     "overLike": 0.01239,
     "overSpy": -0.00301
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "sales-down",
   "h": 63,
   "n": 564,
   "months": 85,
   "overLike": -0.00815,
   "overSpy": -0.01326,
   "cost": 0.00668,
   "tBuy": -2.02,
   "pBuy": 0.97833,
   "tAvoid": -1.11,
   "pAvoid": 0.13364,
   "halves": [
    {
     "n": 249,
     "months": 51,
     "overLike": 0.0017,
     "overSpy": -0.00034
    },
    {
     "n": 315,
     "months": 34,
     "overLike": -0.01593,
     "overSpy": -0.02348
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "margin-up",
   "h": 63,
   "n": 768,
   "months": 100,
   "overLike": -0.01406,
   "overSpy": -0.02067,
   "cost": 0.00678,
   "tBuy": -3.18,
   "pBuy": 0.99926,
   "tAvoid": -2.15,
   "pAvoid": 0.0158,
   "halves": [
    {
     "n": 323,
     "months": 66,
     "overLike": -0.01794,
     "overSpy": -0.00159
    },
    {
     "n": 445,
     "months": 34,
     "overLike": -0.01124,
     "overSpy": -0.03453
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "margin-down",
   "h": 63,
   "n": 670,
   "months": 101,
   "overLike": -0.01772,
   "overSpy": -0.02777,
   "cost": 0.00673,
   "tBuy": -3.65,
   "pBuy": 0.99987,
   "tAvoid": -2.65,
   "pAvoid": 0.00407,
   "halves": [
    {
     "n": 304,
     "months": 65,
     "overLike": -0.00658,
     "overSpy": 0.00487
    },
    {
     "n": 366,
     "months": 36,
     "overLike": -0.02698,
     "overSpy": -0.05488
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 0.8413,
   "word": "did not hold up"
  },
  {
   "group": "shares-up",
   "h": 63,
   "n": 653,
   "months": 57,
   "overLike": -0.00561,
   "overSpy": 0.0013,
   "cost": 0.00646,
   "tBuy": -1.31,
   "pBuy": 0.90436,
   "tAvoid": -0.61,
   "pAvoid": 0.27153,
   "halves": [
    {
     "n": 227,
     "months": 17,
     "overLike": -0.01315,
     "overSpy": 0.01293
    },
    {
     "n": 426,
     "months": 40,
     "overLike": -0.00159,
     "overSpy": -0.00489
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "shares-down",
   "h": 63,
   "n": 708,
   "months": 57,
   "overLike": 0.00991,
   "overSpy": 0.00195,
   "cost": 0.00642,
   "tBuy": 0.55,
   "pBuy": 0.29156,
   "tAvoid": 1.56,
   "pAvoid": 0.94069,
   "halves": [
    {
     "n": 115,
     "months": 18,
     "overLike": -0.00565,
     "overSpy": -0.00836
    },
    {
     "n": 593,
     "months": 39,
     "overLike": 0.01293,
     "overSpy": 0.00395
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "good",
   "h": 126,
   "n": 1645,
   "months": 114,
   "overLike": 0.00206,
   "overSpy": -0.00134,
   "cost": 0.00661,
   "tBuy": -0.48,
   "pBuy": 0.68553,
   "tAvoid": 0.22,
   "pAvoid": 0.58721,
   "halves": [
    {
     "n": 579,
     "months": 79,
     "overLike": -0.01883,
     "overSpy": -0.00374
    },
    {
     "n": 1066,
     "months": 35,
     "overLike": 0.01341,
     "overSpy": -4e-05
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "bad",
   "h": 126,
   "n": 1474,
   "months": 109,
   "overLike": -0.02168,
   "overSpy": -0.01069,
   "cost": 0.00656,
   "tBuy": -3.03,
   "pBuy": 0.99879,
   "tAvoid": -2.32,
   "pAvoid": 0.01009,
   "halves": [
    {
     "n": 706,
     "months": 73,
     "overLike": -0.01206,
     "overSpy": 0.01689
    },
    {
     "n": 768,
     "months": 36,
     "overLike": -0.03053,
     "overSpy": -0.03605
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "sales-up",
   "h": 126,
   "n": 534,
   "months": 85,
   "overLike": 0.00299,
   "overSpy": -0.00338,
   "cost": 0.00661,
   "tBuy": -0.33,
   "pBuy": 0.62957,
   "tAvoid": 0.27,
   "pAvoid": 0.60818,
   "halves": [
    {
     "n": 222,
     "months": 57,
     "overLike": -0.018,
     "overSpy": -0.02534
    },
    {
     "n": 312,
     "months": 28,
     "overLike": 0.01792,
     "overSpy": 0.01224
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "sales-down",
   "h": 126,
   "n": 492,
   "months": 78,
   "overLike": -0.01938,
   "overSpy": -0.01613,
   "cost": 0.00668,
   "tBuy": -1.76,
   "pBuy": 0.96079,
   "tAvoid": -1.31,
   "pAvoid": 0.09557,
   "halves": [
    {
     "n": 249,
     "months": 51,
     "overLike": 0.00027,
     "overSpy": -0.00323
    },
    {
     "n": 243,
     "months": 27,
     "overLike": -0.03951,
     "overSpy": -0.02935
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "margin-up",
   "h": 126,
   "n": 721,
   "months": 96,
   "overLike": 0.00195,
   "overSpy": 0.00064,
   "cost": 0.00683,
   "tBuy": -0.51,
   "pBuy": 0.69331,
   "tAvoid": 0.2,
   "pAvoid": 0.58054,
   "halves": [
    {
     "n": 323,
     "months": 66,
     "overLike": 0.00058,
     "overSpy": 0.01718
    },
    {
     "n": 398,
     "months": 30,
     "overLike": 0.00306,
     "overSpy": -0.01279
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "margin-down",
   "h": 126,
   "n": 600,
   "months": 96,
   "overLike": -0.0229,
   "overSpy": -0.02807,
   "cost": 0.0067,
   "tBuy": -2.57,
   "pBuy": 0.99494,
   "tAvoid": -1.99,
   "pAvoid": 0.02324,
   "halves": [
    {
     "n": 304,
     "months": 65,
     "overLike": -0.02253,
     "overSpy": 0.00044
    },
    {
     "n": 296,
     "months": 31,
     "overLike": -0.02329,
     "overSpy": -0.05735
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "did not hold up"
  },
  {
   "group": "shares-up",
   "h": 126,
   "n": 574,
   "months": 52,
   "overLike": -0.01903,
   "overSpy": 0.0139,
   "cost": 0.00646,
   "tBuy": -1.55,
   "pBuy": 0.93887,
   "tAvoid": -1.15,
   "pAvoid": 0.12424,
   "halves": [
    {
     "n": 226,
     "months": 17,
     "overLike": -0.01544,
     "overSpy": 0.05348
    },
    {
     "n": 348,
     "months": 35,
     "overLike": -0.02137,
     "overSpy": -0.01181
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  },
  {
   "group": "shares-down",
   "h": 126,
   "n": 629,
   "months": 53,
   "overLike": 0.00202,
   "overSpy": 0.00457,
   "cost": 0.00641,
   "tBuy": -0.35,
   "pBuy": 0.6359,
   "tAvoid": 0.16,
   "pAvoid": 0.56338,
   "halves": [
    {
     "n": 113,
     "months": 18,
     "overLike": -0.0587,
     "overSpy": -0.02317
    },
    {
     "n": 516,
     "months": 35,
     "overLike": 0.01531,
     "overSpy": 0.01065
    }
   ],
   "adjustedBuy": 1,
   "adjustedAvoid": 1,
   "word": "too few to tell"
  }
 ],
 "leftOut": {
  "21": {
   "no close before": 405,
   "not on the main list that day": 947,
   "fewer than three like stocks": 17,
   "held-back years": 11,
   "no price that day": 65,
   "fewer than three like stocks with a price": 6,
   "a doubtful price in the window": 1,
   "not over by the last day": 186
  },
  "63": {
   "no close before": 390,
   "not on the main list that day": 887,
   "fewer than three like stocks": 15,
   "a doubtful price in the window": 7,
   "held-back years": 299,
   "no price that day": 32,
   "fewer than three like stocks with a price": 9,
   "not over by the last day": 238
  },
  "126": {
   "no close before": 374,
   "not on the main list that day": 803,
   "fewer than three like stocks": 14,
   "a doubtful price in the window": 17,
   "fewer than three like stocks with a price": 6,
   "held-back years": 517,
   "no price that day": 21,
   "not over by the last day": 491
  }
 }
};

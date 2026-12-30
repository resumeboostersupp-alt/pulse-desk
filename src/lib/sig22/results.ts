// Generated from the one reading of the three sig22 pages-buy entries (scripts/sig22-pages.mjs score). Do not edit by hand.
// The rest of that reading (each name, coverage, file hashes) is research/sig22/results.json.
import type { Cell, CellVerdict, Market } from "./pages-rule.ts";

export type Sig22Cell = Cell & { adjusted: number; verdict: CellVerdict; why: string };
export type Sig22Pages = { registerId: string; entryHash: string; scoredAt: string; family: { m: number; own: number; register: number }; cells: Sig22Cell[] };
export const sig22Coins = {
 "registerId": "2026-12-30-sig22-pages-buy-coins-history",
 "entryHash": "766cd5058e1cdcd629423dfd6f2147bb77596ccdd625c4719273454bcc72e0a2",
 "scoredAt": "2026-12-30T02:59:40.199Z",
 "family": {
  "m": 912,
  "own": 12,
  "register": 900
 },
 "cells": [
  {
   "market": "coins",
   "rule": "shown",
   "names": 28,
   "from": "2018-06-08",
   "to": "2026-12-01",
   "cut": "2022-09-04",
   "share": 0.0745,
   "changesAYear": 13.9096,
   "entries": [
    613,
    724
   ],
   "cash": {
    "whole": {
     "days": 3099,
     "aYear": 0.0336,
     "t": 0.6956,
     "low": -0.061,
     "high": 0.1282
    },
    "early": {
     "days": 1549,
     "aYear": 0.1299,
     "t": 1.5143,
     "low": -0.0382,
     "high": 0.2981
    },
    "late": {
     "days": 1550,
     "aYear": -0.0627,
     "t": -1.469,
     "low": -0.1465,
     "high": 0.021
    }
   },
   "hold": {
    "whole": {
     "days": 3099,
     "aYear": -0.5475,
     "t": -2.2062,
     "low": -1.034,
     "high": -0.0611
    },
    "early": {
     "days": 1549,
     "aYear": -0.7776,
     "t": -1.9606,
     "low": -1.555,
     "high": -0.0002
    },
    "late": {
     "days": 1550,
     "aYear": -0.3176,
     "t": -1.0688,
     "low": -0.9,
     "high": 0.2648
    }
   },
   "daysPicked": {
    "whole": {
     "days": 2849,
     "aYear": -0.0083,
     "t": -0.1856,
     "low": -0.0955,
     "high": 0.079
    },
    "early": {
     "days": 1299,
     "aYear": 0.0791,
     "t": 0.9178,
     "low": -0.0899,
     "high": 0.2481
    },
    "late": {
     "days": 1550,
     "aYear": -0.0815,
     "t": -2.1875,
     "low": -0.1545,
     "high": -0.0085
    }
   },
   "costAYear": 0.0721,
   "beforeCosts": {
    "days": 3099,
    "aYear": 0.1056,
    "t": 2.1164,
    "low": 0.0078,
    "high": 0.2034
   },
   "holding": {
    "whole": {
     "days": 3099,
     "aYear": 0.5811,
     "t": 2.152,
     "low": 0.0518,
     "high": 1.1104
    },
    "early": {
     "days": 1549,
     "aYear": 0.9076,
     "t": 2.0806,
     "low": 0.0526,
     "high": 1.7626
    },
    "late": {
     "days": 1550,
     "aYear": 0.2549,
     "t": 0.8065,
     "low": -0.3645,
     "high": 0.8742
    }
   },
   "grows": {
    "follow": 0.0505,
    "hold": 0.3421,
    "cash": 0.0259
   },
   "beat": 0.932,
   "p": 0.573607,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above cash; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "market": "coins",
   "rule": "two",
   "names": 28,
   "from": "2018-06-08",
   "to": "2026-12-01",
   "cut": "2022-09-04",
   "share": 0.1734,
   "changesAYear": 5.878,
   "entries": [
    233,
    332
   ],
   "cash": {
    "whole": {
     "days": 3099,
     "aYear": 0.2819,
     "t": 2.5122,
     "low": 0.062,
     "high": 0.5019
    },
    "early": {
     "days": 1549,
     "aYear": 0.5594,
     "t": 2.7906,
     "low": 0.1665,
     "high": 0.9523
    },
    "late": {
     "days": 1550,
     "aYear": 0.0046,
     "t": 0.0486,
     "low": -0.1825,
     "high": 0.1918
    }
   },
   "hold": {
    "whole": {
     "days": 3099,
     "aYear": -0.2992,
     "t": -1.3657,
     "low": -0.7286,
     "high": 0.1302
    },
    "early": {
     "days": 1549,
     "aYear": -0.3482,
     "t": -1.0067,
     "low": -1.0262,
     "high": 0.3298
    },
    "late": {
     "days": 1550,
     "aYear": -0.2502,
     "t": -0.9305,
     "low": -0.7772,
     "high": 0.2768
    }
   },
   "daysPicked": {
    "whole": {
     "days": 2849,
     "aYear": 0.1962,
     "t": 2.0538,
     "low": 0.009,
     "high": 0.3834
    },
    "early": {
     "days": 1299,
     "aYear": 0.4756,
     "t": 2.5593,
     "low": 0.1114,
     "high": 0.8398
    },
    "late": {
     "days": 1550,
     "aYear": -0.0379,
     "t": -0.5016,
     "low": -0.1862,
     "high": 0.1103
    }
   },
   "costAYear": 0.0297,
   "beforeCosts": {
    "days": 3099,
    "aYear": 0.3116,
    "t": 2.775,
    "low": 0.0915,
    "high": 0.5317
   },
   "holding": {
    "whole": {
     "days": 3099,
     "aYear": 0.5811,
     "t": 2.152,
     "low": 0.0518,
     "high": 1.1104
    },
    "early": {
     "days": 1549,
     "aYear": 0.9076,
     "t": 2.0806,
     "low": 0.0526,
     "high": 1.7626
    },
    "late": {
     "days": 1550,
     "aYear": 0.2549,
     "t": 0.8065,
     "low": -0.3645,
     "high": 0.8742
    }
   },
   "grows": {
    "follow": 0.3029,
    "hold": 0.3421,
    "cash": 0.0259
   },
   "beat": 0.974,
   "p": 0.019998,
   "enough": true,
   "adjusted": 0.9166,
   "verdict": "did not pass",
   "why": "not ahead in both halves; does not survive the correction over the whole register"
  },
  {
   "market": "coins",
   "rule": "weekly",
   "names": 28,
   "from": "2018-06-08",
   "to": "2026-12-01",
   "cut": "2022-09-04",
   "share": 0.0749,
   "changesAYear": 5.233,
   "entries": [
    219,
    284
   ],
   "cash": {
    "whole": {
     "days": 3099,
     "aYear": 0.1084,
     "t": 2.0375,
     "low": 0.0041,
     "high": 0.2127
    },
    "early": {
     "days": 1549,
     "aYear": 0.2034,
     "t": 2.1828,
     "low": 0.0208,
     "high": 0.3861
    },
    "late": {
     "days": 1550,
     "aYear": 0.0135,
     "t": 0.2687,
     "low": -0.0848,
     "high": 0.1118
    }
   },
   "hold": {
    "whole": {
     "days": 3099,
     "aYear": -0.4727,
     "t": -1.9292,
     "low": -0.9529,
     "high": 0.0075
    },
    "early": {
     "days": 1549,
     "aYear": -0.7041,
     "t": -1.8028,
     "low": -1.4697,
     "high": 0.0614
    },
    "late": {
     "days": 1550,
     "aYear": -0.2414,
     "t": -0.8193,
     "low": -0.8188,
     "high": 0.336
    }
   },
   "daysPicked": {
    "whole": {
     "days": 2849,
     "aYear": 0.0733,
     "t": 1.5188,
     "low": -0.0213,
     "high": 0.168
    },
    "early": {
     "days": 1299,
     "aYear": 0.1672,
     "t": 1.8277,
     "low": -0.0121,
     "high": 0.3465
    },
    "late": {
     "days": 1550,
     "aYear": -0.0053,
     "t": -0.1225,
     "low": -0.0908,
     "high": 0.0801
    }
   },
   "costAYear": 0.0269,
   "beforeCosts": {
    "days": 3099,
    "aYear": 0.1353,
    "t": 2.5163,
    "low": 0.0299,
    "high": 0.2407
   },
   "holding": {
    "whole": {
     "days": 3099,
     "aYear": 0.5811,
     "t": 2.152,
     "low": 0.0518,
     "high": 1.1104
    },
    "early": {
     "days": 1549,
     "aYear": 0.9076,
     "t": 2.0806,
     "low": 0.0526,
     "high": 1.7626
    },
    "late": {
     "days": 1550,
     "aYear": 0.2549,
     "t": 0.8065,
     "low": -0.3645,
     "high": 0.8742
    }
   },
   "grows": {
    "follow": 0.1311,
    "hold": 0.3421,
    "cash": 0.0259
   },
   "beat": 0.965,
   "p": 0.064403,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "its days in were not clearly better than its days out; not ahead in both halves; does not survive the correction over the whole register"
  },
  {
   "market": "coins",
   "rule": "band",
   "names": 28,
   "from": "2018-06-08",
   "to": "2026-12-01",
   "cut": "2022-09-04",
   "share": 0.2405,
   "changesAYear": 3.6829,
   "entries": [
    118,
    236
   ],
   "cash": {
    "whole": {
     "days": 3099,
     "aYear": 0.3208,
     "t": 2.4677,
     "low": 0.066,
     "high": 0.5757
    },
    "early": {
     "days": 1549,
     "aYear": 0.6862,
     "t": 3.0053,
     "low": 0.2387,
     "high": 1.1338
    },
    "late": {
     "days": 1550,
     "aYear": -0.0443,
     "t": -0.3803,
     "low": -0.2729,
     "high": 0.1842
    }
   },
   "hold": {
    "whole": {
     "days": 3099,
     "aYear": -0.2603,
     "t": -1.2679,
     "low": -0.6626,
     "high": 0.1421
    },
    "early": {
     "days": 1549,
     "aYear": -0.2213,
     "t": -0.6864,
     "low": -0.8534,
     "high": 0.4107
    },
    "late": {
     "days": 1550,
     "aYear": -0.2992,
     "t": -1.1773,
     "low": -0.7973,
     "high": 0.1989
    }
   },
   "daysPicked": {
    "whole": {
     "days": 2849,
     "aYear": 0.1888,
     "t": 1.8527,
     "low": -0.0109,
     "high": 0.3885
    },
    "early": {
     "days": 1299,
     "aYear": 0.5377,
     "t": 2.7856,
     "low": 0.1594,
     "high": 0.9161
    },
    "late": {
     "days": 1550,
     "aYear": -0.1037,
     "t": -1.1922,
     "low": -0.2741,
     "high": 0.0668
    }
   },
   "costAYear": 0.0178,
   "beforeCosts": {
    "days": 3099,
    "aYear": 0.3386,
    "t": 2.6083,
    "low": 0.0842,
    "high": 0.5931
   },
   "holding": {
    "whole": {
     "days": 3099,
     "aYear": 0.5811,
     "t": 2.152,
     "low": 0.0518,
     "high": 1.1104
    },
    "early": {
     "days": 1549,
     "aYear": 0.9076,
     "t": 2.0806,
     "low": 0.0526,
     "high": 1.7626
    },
    "late": {
     "days": 1550,
     "aYear": 0.2549,
     "t": 0.8065,
     "low": -0.3645,
     "high": 0.8742
    }
   },
   "grows": {
    "follow": 0.3266,
    "hold": 0.3421,
    "cash": 0.0259
   },
   "beat": 0.955,
   "p": 0.031964,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "its days in were not clearly better than its days out; not ahead in both halves; does not survive the correction over the whole register"
  }
 ]
} as unknown as Sig22Pages;
export const sig22Commodities = {
 "registerId": "2026-12-30-sig22-pages-buy-commodities-history",
 "entryHash": "16aa1e46638cd88eeb7eb4ca2af3448bb4c5469b4dbd234ffe71513114c17da5",
 "scoredAt": "2026-12-30T02:59:40.199Z",
 "family": {
  "m": 912,
  "own": 12,
  "register": 900
 },
 "cells": [
  {
   "market": "commodities",
   "rule": "shown",
   "names": 8,
   "from": "2007-04-19",
   "to": "2026-12-01",
   "cut": "2017-02-06",
   "share": 0.0893,
   "changesAYear": 11.9997,
   "entries": [
    317,
    534
   ],
   "cash": {
    "whole": {
     "days": 4937,
     "aYear": -0.0007,
     "t": -0.0727,
     "low": -0.0209,
     "high": 0.0194
    },
    "early": {
     "days": 2468,
     "aYear": -0.0068,
     "t": -0.4348,
     "low": -0.0377,
     "high": 0.024
    },
    "late": {
     "days": 2469,
     "aYear": 0.0053,
     "t": 0.4048,
     "low": -0.0205,
     "high": 0.0312
    }
   },
   "hold": {
    "whole": {
     "days": 4937,
     "aYear": 0.0111,
     "t": 0.2915,
     "low": -0.0635,
     "high": 0.0857
    },
    "early": {
     "days": 2468,
     "aYear": 0.0483,
     "t": 0.8255,
     "low": -0.0663,
     "high": 0.1629
    },
    "late": {
     "days": 2469,
     "aYear": -0.0261,
     "t": -0.5354,
     "low": -0.1214,
     "high": 0.0693
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4687,
     "aYear": -0.0042,
     "t": -0.438,
     "low": -0.023,
     "high": 0.0146
    },
    "early": {
     "days": 2218,
     "aYear": -0.012,
     "t": -0.7753,
     "low": -0.0424,
     "high": 0.0184
    },
    "late": {
     "days": 2469,
     "aYear": 0.0028,
     "t": 0.2408,
     "low": -0.0201,
     "high": 0.0258
    }
   },
   "costAYear": 0.0063,
   "beforeCosts": {
    "days": 4937,
    "aYear": 0.0055,
    "t": 0.5364,
    "low": -0.0147,
    "high": 0.0257
   },
   "holding": {
    "whole": {
     "days": 4937,
     "aYear": -0.0118,
     "t": -0.2884,
     "low": -0.0924,
     "high": 0.0687
    },
    "early": {
     "days": 2468,
     "aYear": -0.0551,
     "t": -0.8876,
     "low": -0.1768,
     "high": 0.0666
    },
    "late": {
     "days": 2469,
     "aYear": 0.0314,
     "t": 0.5853,
     "low": -0.0738,
     "high": 0.1366
    }
   },
   "grows": {
    "follow": 0.0121,
    "hold": -0.015,
    "cash": 0.0139
   },
   "beat": 0.78,
   "p": 0.669295,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind cash after costs; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "market": "commodities",
   "rule": "two",
   "names": 8,
   "from": "2007-04-19",
   "to": "2026-12-01",
   "cut": "2017-02-06",
   "share": 0.1923,
   "changesAYear": 5.605,
   "entries": [
    150,
    247
   ],
   "cash": {
    "whole": {
     "days": 4937,
     "aYear": 0.0221,
     "t": 1.2878,
     "low": -0.0115,
     "high": 0.0556
    },
    "early": {
     "days": 2468,
     "aYear": 0.0238,
     "t": 0.9624,
     "low": -0.0247,
     "high": 0.0723
    },
    "late": {
     "days": 2469,
     "aYear": 0.0203,
     "t": 0.8569,
     "low": -0.0261,
     "high": 0.0667
    }
   },
   "hold": {
    "whole": {
     "days": 4937,
     "aYear": 0.0339,
     "t": 0.9919,
     "low": -0.0331,
     "high": 0.1009
    },
    "early": {
     "days": 2468,
     "aYear": 0.0789,
     "t": 1.4862,
     "low": -0.0252,
     "high": 0.183
    },
    "late": {
     "days": 2469,
     "aYear": -0.0111,
     "t": -0.2589,
     "low": -0.0951,
     "high": 0.0729
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4687,
     "aYear": 0.0198,
     "t": 1.3364,
     "low": -0.0093,
     "high": 0.0489
    },
    "early": {
     "days": 2218,
     "aYear": 0.0254,
     "t": 1.101,
     "low": -0.0198,
     "high": 0.0706
    },
    "late": {
     "days": 2469,
     "aYear": 0.0148,
     "t": 0.7774,
     "low": -0.0226,
     "high": 0.0522
    }
   },
   "costAYear": 0.0029,
   "beforeCosts": {
    "days": 4937,
    "aYear": 0.0249,
    "t": 1.4577,
    "low": -0.0086,
    "high": 0.0585
   },
   "holding": {
    "whole": {
     "days": 4937,
     "aYear": -0.0118,
     "t": -0.2884,
     "low": -0.0924,
     "high": 0.0687
    },
    "early": {
     "days": 2468,
     "aYear": -0.0551,
     "t": -0.8876,
     "low": -0.1768,
     "high": 0.0666
    },
    "late": {
     "days": 2469,
     "aYear": 0.0314,
     "t": 0.5853,
     "low": -0.0738,
     "high": 0.1366
    }
   },
   "grows": {
    "follow": 0.0333,
    "hold": -0.015,
    "cash": 0.0139
   },
   "beat": 0.968,
   "p": 0.098908,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above cash; its days in were not clearly better than its days out; does not survive the correction over the whole register"
  },
  {
   "market": "commodities",
   "rule": "weekly",
   "names": 8,
   "from": "2007-04-19",
   "to": "2026-12-01",
   "cut": "2017-02-06",
   "share": 0.0901,
   "changesAYear": 5.6403,
   "entries": [
    159,
    241
   ],
   "cash": {
    "whole": {
     "days": 4937,
     "aYear": 0.014,
     "t": 1.3795,
     "low": -0.0059,
     "high": 0.034
    },
    "early": {
     "days": 2468,
     "aYear": 0.0156,
     "t": 1.0398,
     "low": -0.0138,
     "high": 0.0451
    },
    "late": {
     "days": 2469,
     "aYear": 0.0125,
     "t": 0.9071,
     "low": -0.0145,
     "high": 0.0394
    }
   },
   "hold": {
    "whole": {
     "days": 4937,
     "aYear": 0.0259,
     "t": 0.6857,
     "low": -0.0481,
     "high": 0.0999
    },
    "early": {
     "days": 2468,
     "aYear": 0.0707,
     "t": 1.2285,
     "low": -0.0421,
     "high": 0.1836
    },
    "late": {
     "days": 2469,
     "aYear": -0.0189,
     "t": -0.3892,
     "low": -0.1143,
     "high": 0.0764
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4687,
     "aYear": 0.013,
     "t": 1.4011,
     "low": -0.0052,
     "high": 0.0313
    },
    "early": {
     "days": 2218,
     "aYear": 0.0166,
     "t": 1.1657,
     "low": -0.0113,
     "high": 0.0444
    },
    "late": {
     "days": 2469,
     "aYear": 0.0099,
     "t": 0.8091,
     "low": -0.0141,
     "high": 0.0339
    }
   },
   "costAYear": 0.003,
   "beforeCosts": {
    "days": 4937,
    "aYear": 0.017,
    "t": 1.6718,
    "low": -0.0029,
    "high": 0.037
   },
   "holding": {
    "whole": {
     "days": 4937,
     "aYear": -0.0118,
     "t": -0.2884,
     "low": -0.0924,
     "high": 0.0687
    },
    "early": {
     "days": 2468,
     "aYear": -0.0551,
     "t": -0.8876,
     "low": -0.1768,
     "high": 0.0666
    },
    "late": {
     "days": 2469,
     "aYear": 0.0314,
     "t": 0.5853,
     "low": -0.0738,
     "high": 0.1366
    }
   },
   "grows": {
    "follow": 0.0271,
    "hold": -0.015,
    "cash": 0.0139
   },
   "beat": 0.961,
   "p": 0.08387,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above cash; its days in were not clearly better than its days out; does not survive the correction over the whole register"
  },
  {
   "market": "commodities",
   "rule": "band",
   "names": 8,
   "from": "2007-04-19",
   "to": "2026-12-01",
   "cut": "2017-02-06",
   "share": 0.2863,
   "changesAYear": 3.1938,
   "entries": [
    90,
    136
   ],
   "cash": {
    "whole": {
     "days": 4937,
     "aYear": 0.0128,
     "t": 0.6143,
     "low": -0.0281,
     "high": 0.0537
    },
    "early": {
     "days": 2468,
     "aYear": 0.0077,
     "t": 0.2536,
     "low": -0.0515,
     "high": 0.0668
    },
    "late": {
     "days": 2469,
     "aYear": 0.018,
     "t": 0.624,
     "low": -0.0385,
     "high": 0.0744
    }
   },
   "hold": {
    "whole": {
     "days": 4937,
     "aYear": 0.0247,
     "t": 0.7854,
     "low": -0.0369,
     "high": 0.0862
    },
    "early": {
     "days": 2468,
     "aYear": 0.0628,
     "t": 1.2769,
     "low": -0.0336,
     "high": 0.1591
    },
    "late": {
     "days": 2469,
     "aYear": -0.0134,
     "t": -0.345,
     "low": -0.0897,
     "high": 0.0629
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4687,
     "aYear": 0.0143,
     "t": 0.865,
     "low": -0.0182,
     "high": 0.0469
    },
    "early": {
     "days": 2218,
     "aYear": 0.0196,
     "t": 0.7514,
     "low": -0.0315,
     "high": 0.0707
    },
    "late": {
     "days": 2469,
     "aYear": 0.0096,
     "t": 0.4582,
     "low": -0.0316,
     "high": 0.0509
    }
   },
   "costAYear": 0.0016,
   "beforeCosts": {
    "days": 4937,
    "aYear": 0.0144,
    "t": 0.6934,
    "low": -0.0264,
    "high": 0.0553
   },
   "holding": {
    "whole": {
     "days": 4937,
     "aYear": -0.0118,
     "t": -0.2884,
     "low": -0.0924,
     "high": 0.0687
    },
    "early": {
     "days": 2468,
     "aYear": -0.0551,
     "t": -0.8876,
     "low": -0.1768,
     "high": 0.0666
    },
    "late": {
     "days": 2469,
     "aYear": 0.0314,
     "t": 0.5853,
     "low": -0.0738,
     "high": 0.1366
    }
   },
   "grows": {
    "follow": 0.0224,
    "hold": -0.015,
    "cash": 0.0139
   },
   "beat": 0.853,
   "p": 0.269503,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above cash; its days in were not clearly better than its days out; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  }
 ]
} as unknown as Sig22Pages;
export const sig22Currencies = {
 "registerId": "2026-12-30-sig22-pages-buy-currencies-history",
 "entryHash": "b71ddcafe2b9c3f46758cc927e458e189e2d9c30494d81d855f596571ed777d7",
 "scoredAt": "2026-12-30T02:59:40.199Z",
 "family": {
  "m": 912,
  "own": 12,
  "register": 900
 },
 "cells": [
  {
   "market": "currencies",
   "rule": "shown",
   "names": 23,
   "from": "2007-09-26",
   "to": "2026-12-01",
   "cut": "2017-04-28",
   "share": 0.057,
   "changesAYear": 8.1033,
   "entries": [
    961,
    824
   ],
   "cash": {
    "whole": {
     "days": 4989,
     "aYear": -0.0018,
     "t": -1.037,
     "low": -0.0052,
     "high": 0.0016
    },
    "early": {
     "days": 2494,
     "aYear": -0.002,
     "t": -0.7107,
     "low": -0.0077,
     "high": 0.0036
    },
    "late": {
     "days": 2495,
     "aYear": -0.0016,
     "t": -0.7974,
     "low": -0.0054,
     "high": 0.0023
    }
   },
   "hold": {
    "whole": {
     "days": 4989,
     "aYear": -0.0035,
     "t": -0.38,
     "low": -0.0214,
     "high": 0.0144
    },
    "early": {
     "days": 2494,
     "aYear": 0.0077,
     "t": 0.4904,
     "low": -0.023,
     "high": 0.0384
    },
    "late": {
     "days": 2495,
     "aYear": -0.0146,
     "t": -1.5824,
     "low": -0.0327,
     "high": 0.0035
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4739,
     "aYear": -0.0016,
     "t": -0.8946,
     "low": -0.0051,
     "high": 0.0019
    },
    "early": {
     "days": 2244,
     "aYear": -0.0008,
     "t": -0.2545,
     "low": -0.0069,
     "high": 0.0053
    },
    "late": {
     "days": 2495,
     "aYear": -0.0023,
     "t": -1.2275,
     "low": -0.006,
     "high": 0.0014
    }
   },
   "costAYear": 0.002,
   "beforeCosts": {
    "days": 4989,
    "aYear": 0.0002,
    "t": 0.1231,
    "low": -0.0032,
    "high": 0.0036
   },
   "holding": {
    "whole": {
     "days": 4989,
     "aYear": 0.0017,
     "t": 0.1784,
     "low": -0.0165,
     "high": 0.0199
    },
    "early": {
     "days": 2494,
     "aYear": -0.0097,
     "t": -0.6162,
     "low": -0.0407,
     "high": 0.0212
    },
    "late": {
     "days": 2495,
     "aYear": 0.013,
     "t": 1.3524,
     "low": -0.0059,
     "high": 0.032
    }
   },
   "grows": {
    "follow": -0.0018,
    "hold": 0.0007,
    "cash": 0
   },
   "beat": 0.503,
   "p": 0.850139,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind cash after costs; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "market": "currencies",
   "rule": "two",
   "names": 23,
   "from": "2007-09-26",
   "to": "2026-12-01",
   "cut": "2017-04-28",
   "share": 0.1149,
   "changesAYear": 4.4163,
   "entries": [
    501,
    473
   ],
   "cash": {
    "whole": {
     "days": 4989,
     "aYear": -0.0014,
     "t": -0.5219,
     "low": -0.0069,
     "high": 0.004
    },
    "early": {
     "days": 2494,
     "aYear": -0.0001,
     "t": -0.0186,
     "low": -0.0091,
     "high": 0.0089
    },
    "late": {
     "days": 2495,
     "aYear": -0.0028,
     "t": -0.9066,
     "low": -0.0089,
     "high": 0.0033
    }
   },
   "hold": {
    "whole": {
     "days": 4989,
     "aYear": -0.0031,
     "t": -0.3358,
     "low": -0.0212,
     "high": 0.015
    },
    "early": {
     "days": 2494,
     "aYear": 0.0097,
     "t": 0.6025,
     "low": -0.0217,
     "high": 0.0411
    },
    "late": {
     "days": 2495,
     "aYear": -0.0158,
     "t": -1.7481,
     "low": -0.0336,
     "high": 0.0019
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4739,
     "aYear": -0.0012,
     "t": -0.3991,
     "low": -0.0072,
     "high": 0.0048
    },
    "early": {
     "days": 2244,
     "aYear": 0.0022,
     "t": 0.3944,
     "low": -0.0088,
     "high": 0.0132
    },
    "late": {
     "days": 2495,
     "aYear": -0.0043,
     "t": -1.479,
     "low": -0.01,
     "high": 0.0014
    }
   },
   "costAYear": 0.0011,
   "beforeCosts": {
    "days": 4989,
    "aYear": -0.0003,
    "t": -0.1229,
    "low": -0.0058,
    "high": 0.0051
   },
   "holding": {
    "whole": {
     "days": 4989,
     "aYear": 0.0017,
     "t": 0.1784,
     "low": -0.0165,
     "high": 0.0199
    },
    "early": {
     "days": 2494,
     "aYear": -0.0097,
     "t": -0.6162,
     "low": -0.0407,
     "high": 0.0212
    },
    "late": {
     "days": 2495,
     "aYear": 0.013,
     "t": 1.3524,
     "low": -0.0059,
     "high": 0.032
    }
   },
   "grows": {
    "follow": -0.0015,
    "hold": 0.0007,
    "cash": 0
   },
   "beat": 0.405,
   "p": 0.699138,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind cash after costs; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "market": "currencies",
   "rule": "weekly",
   "names": 23,
   "from": "2007-09-26",
   "to": "2026-12-01",
   "cut": "2017-04-28",
   "share": 0.0565,
   "changesAYear": 3.5348,
   "entries": [
    418,
    361
   ],
   "cash": {
    "whole": {
     "days": 4989,
     "aYear": -0.0005,
     "t": -0.3068,
     "low": -0.0036,
     "high": 0.0026
    },
    "early": {
     "days": 2494,
     "aYear": 0,
     "t": -0.0008,
     "low": -0.0051,
     "high": 0.0051
    },
    "late": {
     "days": 2495,
     "aYear": -0.001,
     "t": -0.5329,
     "low": -0.0046,
     "high": 0.0026
    }
   },
   "hold": {
    "whole": {
     "days": 4989,
     "aYear": -0.0021,
     "t": -0.2366,
     "low": -0.0199,
     "high": 0.0156
    },
    "early": {
     "days": 2494,
     "aYear": 0.0097,
     "t": 0.6242,
     "low": -0.0208,
     "high": 0.0403
    },
    "late": {
     "days": 2495,
     "aYear": -0.014,
     "t": -1.5292,
     "low": -0.032,
     "high": 0.004
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4739,
     "aYear": -0.0007,
     "t": -0.4133,
     "low": -0.0039,
     "high": 0.0025
    },
    "early": {
     "days": 2244,
     "aYear": 0.0005,
     "t": 0.1739,
     "low": -0.0051,
     "high": 0.0061
    },
    "late": {
     "days": 2495,
     "aYear": -0.0017,
     "t": -0.9936,
     "low": -0.0051,
     "high": 0.0017
    }
   },
   "costAYear": 0.0009,
   "beforeCosts": {
    "days": 4989,
    "aYear": 0.0004,
    "t": 0.245,
    "low": -0.0028,
    "high": 0.0035
   },
   "holding": {
    "whole": {
     "days": 4989,
     "aYear": 0.0017,
     "t": 0.1784,
     "low": -0.0165,
     "high": 0.0199
    },
    "early": {
     "days": 2494,
     "aYear": -0.0097,
     "t": -0.6162,
     "low": -0.0407,
     "high": 0.0212
    },
    "late": {
     "days": 2495,
     "aYear": 0.013,
     "t": 1.3524,
     "low": -0.0059,
     "high": 0.032
    }
   },
   "grows": {
    "follow": -0.0005,
    "hold": 0.0007,
    "cash": 0
   },
   "beat": 0.576,
   "p": 0.6603,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind cash after costs; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "market": "currencies",
   "rule": "band",
   "names": 23,
   "from": "2007-09-26",
   "to": "2026-12-01",
   "cut": "2017-04-28",
   "share": 0.227,
   "changesAYear": 2.5126,
   "entries": [
    288,
    267
   ],
   "cash": {
    "whole": {
     "days": 4989,
     "aYear": -0.002,
     "t": -0.5119,
     "low": -0.0097,
     "high": 0.0057
    },
    "early": {
     "days": 2494,
     "aYear": -0.0012,
     "t": -0.1787,
     "low": -0.0138,
     "high": 0.0115
    },
    "late": {
     "days": 2495,
     "aYear": -0.0028,
     "t": -0.6451,
     "low": -0.0115,
     "high": 0.0058
    }
   },
   "hold": {
    "whole": {
     "days": 4989,
     "aYear": -0.0037,
     "t": -0.4154,
     "low": -0.0209,
     "high": 0.0136
    },
    "early": {
     "days": 2494,
     "aYear": 0.0086,
     "t": 0.5548,
     "low": -0.0217,
     "high": 0.0389
    },
    "late": {
     "days": 2495,
     "aYear": -0.0159,
     "t": -1.922,
     "low": -0.0321,
     "high": 0.0003
    }
   },
   "daysPicked": {
    "whole": {
     "days": 4739,
     "aYear": -0.0026,
     "t": -0.6374,
     "low": -0.0106,
     "high": 0.0054
    },
    "early": {
     "days": 2244,
     "aYear": 0.0008,
     "t": 0.109,
     "low": -0.0139,
     "high": 0.0156
    },
    "late": {
     "days": 2495,
     "aYear": -0.0057,
     "t": -1.5024,
     "low": -0.0131,
     "high": 0.0017
    }
   },
   "costAYear": 0.0006,
   "beforeCosts": {
    "days": 4989,
    "aYear": -0.0014,
    "t": -0.3512,
    "low": -0.009,
    "high": 0.0063
   },
   "holding": {
    "whole": {
     "days": 4989,
     "aYear": 0.0017,
     "t": 0.1784,
     "low": -0.0165,
     "high": 0.0199
    },
    "early": {
     "days": 2494,
     "aYear": -0.0097,
     "t": -0.6162,
     "low": -0.0407,
     "high": 0.0212
    },
    "late": {
     "days": 2495,
     "aYear": 0.013,
     "t": 1.3524,
     "low": -0.0059,
     "high": 0.032
    }
   },
   "grows": {
    "follow": -0.0022,
    "hold": 0.0007,
    "cash": 0
   },
   "beat": 0.315,
   "p": 0.738078,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind cash after costs; its days in were not clearly better than its days out; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  }
 ]
} as unknown as Sig22Pages;
export const sig22Pages: Record<Market, Sig22Pages> = { coins: sig22Coins, commodities: sig22Commodities, currencies: sig22Currencies };

// Generated from the one scoring run of register 2026-12-29-sig21-empty-cells-batch (scripts/sig21.mjs). Do not edit by hand.
import type { CellResult, CellVerdict } from "./study.ts";

export type Sig21Cell = CellResult & { adjusted: number; adjustedInBatch: number; verdict: CellVerdict; why: string };
export type Sig21Run = { registerId: string; entryHash: string; scoredAt: string; family: { m: number; batch: number; register: number }; panels: Record<string, { funds: string[]; from: string; to: string; badPrints: number }>; cells: Sig21Cell[] };
export const sig21Run: Sig21Run | null = {
 "registerId": "2026-12-29-sig21-empty-cells-batch",
 "entryHash": "659d6936538c9bddb960f43034c117c60ad5e188b271c336dcd68d2a531c53ed",
 "scoredAt": "2026-12-29T17:32:47.148Z",
 "family": {
  "m": 919,
  "batch": 20,
  "register": 899
 },
 "panels": {
  "F": {
   "funds": [
    "ECH",
    "EIDO",
    "EPHE",
    "EPOL",
    "EPU",
    "EWA",
    "EWC",
    "EWD",
    "EWG",
    "EWH",
    "EWI",
    "EWJ",
    "EWK",
    "EWL",
    "EWM",
    "EWN",
    "EWO",
    "EWP",
    "EWQ",
    "EWS",
    "EWT",
    "EWU",
    "EWW",
    "EWY",
    "EWZ",
    "EZA",
    "FXI",
    "INDA"
   ],
   "from": "2011-12-27",
   "to": "2026-12-01",
   "badPrints": 0
  },
  "C": {
   "funds": [
    "CANE",
    "CORN",
    "CPER",
    "DBB",
    "GLD",
    "SLV",
    "SOYB",
    "USO"
   ],
   "from": "2011-12-27",
   "to": "2026-12-01",
   "badPrints": 0
  },
  "X": {
   "funds": [
    "FXA",
    "FXB",
    "FXC",
    "FXE",
    "FXF",
    "FXY"
   ],
   "from": "2011-12-27",
   "to": "2026-12-01",
   "badPrints": 0
  },
  "B": {
   "funds": [
    "HYG",
    "IEF",
    "LQD",
    "TLT"
   ],
   "from": "2007-05-30",
   "to": "2026-12-01",
   "badPrints": 0
  }
 },
 "cells": [
  {
   "cell": "BUY F",
   "funds": 28,
   "from": "2013-10-28",
   "to": "2026-12-01",
   "entries": 649,
   "entriesByHalf": [
    284,
    365
   ],
   "inMarket": 0.320249,
   "whole": {
    "months": 159,
    "monthly": -0.000416,
    "t": -0.476
   },
   "early": {
    "months": 79,
    "monthly": 0.000359,
    "t": 0.315
   },
   "late": {
    "months": 80,
    "monthly": -0.001181,
    "t": -0.911
   },
   "beforeCosts": -0.000266,
   "cost": 0.00015,
   "beat": 0.477,
   "p": 0.6829627995243938,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "BUY C",
   "funds": 8,
   "from": "2013-10-28",
   "to": "2026-12-01",
   "entries": 170,
   "entriesByHalf": [
    64,
    106
   ],
   "inMarket": 0.285128,
   "whole": {
    "months": 159,
    "monthly": 0,
    "t": 0
   },
   "early": {
    "months": 79,
    "monthly": -0.000721,
    "t": -0.652
   },
   "late": {
    "months": 80,
    "monthly": 0.000713,
    "t": 0.357
   },
   "beforeCosts": 0.000267,
   "cost": 0.000267,
   "beat": 0.623,
   "p": 0.49999999949999996,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "BUY X",
   "funds": 6,
   "from": "2013-10-28",
   "to": "2026-12-01",
   "entries": 71,
   "entriesByHalf": [
    37,
    34
   ],
   "inMarket": 0.129663,
   "whole": {
    "months": 159,
    "monthly": -0.000368,
    "t": -1.111
   },
   "early": {
    "months": 79,
    "monthly": -0.000391,
    "t": -0.93
   },
   "late": {
    "months": 80,
    "monthly": -0.000345,
    "t": -0.677
   },
   "beforeCosts": -0.000292,
   "cost": 7.6e-05,
   "beat": 0.202,
   "p": 0.8667157780310872,
   "enough": false,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "too few to tell",
   "why": "159 months, 37 and 34 entries in the halves"
  },
  {
   "cell": "BUY B",
   "funds": 4,
   "from": "2009-03-27",
   "to": "2026-12-01",
   "entries": 121,
   "entriesByHalf": [
    75,
    46
   ],
   "inMarket": 0.254667,
   "whole": {
    "months": 214,
    "monthly": 0.000547,
    "t": 1.053
   },
   "early": {
    "months": 107,
    "monthly": 0.001347,
    "t": 1.776
   },
   "late": {
    "months": 107,
    "monthly": -0.000254,
    "t": -0.372
   },
   "beforeCosts": 0.000618,
   "cost": 7.1e-05,
   "beat": 0.868,
   "p": 0.1461705254419431,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "SQ F",
   "funds": 28,
   "from": "2013-07-26",
   "to": "2026-12-01",
   "entries": 296,
   "entriesByHalf": [
    155,
    141
   ],
   "inMarket": 0.041769,
   "whole": {
    "months": 162,
    "monthly": -0.000343,
    "t": -1.737
   },
   "early": {
    "months": 81,
    "monthly": -0.000131,
    "t": -0.459
   },
   "late": {
    "months": 81,
    "monthly": -0.000555,
    "t": -1.96
   },
   "beforeCosts": -0.000276,
   "cost": 6.7e-05,
   "beat": 0.155,
   "p": 0.9588064533889948,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "SQ C",
   "funds": 8,
   "from": "2013-07-26",
   "to": "2026-12-01",
   "entries": 81,
   "entriesByHalf": [
    37,
    44
   ],
   "inMarket": 0.039927,
   "whole": {
    "months": 162,
    "monthly": -0.000286,
    "t": -0.994
   },
   "early": {
    "months": 81,
    "monthly": -0.000375,
    "t": -1.015
   },
   "late": {
    "months": 81,
    "monthly": -0.000197,
    "t": -0.45
   },
   "beforeCosts": -0.000161,
   "cost": 0.000125,
   "beat": 0.348,
   "p": 0.8398885587025573,
   "enough": false,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "too few to tell",
   "why": "162 months, 37 and 44 entries in the halves"
  },
  {
   "cell": "SQ X",
   "funds": 6,
   "from": "2013-07-26",
   "to": "2026-12-01",
   "entries": 67,
   "entriesByHalf": [
    31,
    36
   ],
   "inMarket": 0.034894,
   "whole": {
    "months": 162,
    "monthly": -0.000264,
    "t": -1.897
   },
   "early": {
    "months": 81,
    "monthly": -0.000426,
    "t": -2.035
   },
   "late": {
    "months": 81,
    "monthly": -0.000101,
    "t": -0.571
   },
   "beforeCosts": -0.000195,
   "cost": 6.9e-05,
   "beat": 0.091,
   "p": 0.9710860965973023,
   "enough": false,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "too few to tell",
   "why": "162 months, 31 and 36 entries in the halves"
  },
  {
   "cell": "SQ B",
   "funds": 4,
   "from": "2008-12-22",
   "to": "2026-12-01",
   "entries": 70,
   "entriesByHalf": [
    42,
    28
   ],
   "inMarket": 0.058801,
   "whole": {
    "months": 217,
    "monthly": -0.000145,
    "t": -0.591
   },
   "early": {
    "months": 108,
    "monthly": -0.000209,
    "t": -0.698
   },
   "late": {
    "months": 109,
    "monthly": -8.2e-05,
    "t": -0.211
   },
   "beforeCosts": -0.000105,
   "cost": 4e-05,
   "beat": 0.347,
   "p": 0.7227398341903353,
   "enough": false,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "too few to tell",
   "why": "217 months, 42 and 28 entries in the halves"
  },
  {
   "cell": "REV F",
   "funds": 28,
   "from": "2012-01-31",
   "to": "2026-12-01",
   "entries": 1056,
   "entriesByHalf": [
    532,
    524
   ],
   "inMarket": 1,
   "whole": {
    "months": 179,
    "monthly": 0.000461,
    "t": 0.434
   },
   "early": {
    "months": 89,
    "monthly": 0.002028,
    "t": 1.595
   },
   "late": {
    "months": 90,
    "monthly": -0.001088,
    "t": -0.656
   },
   "beforeCosts": 0.001114,
   "cost": 0.000653,
   "beat": 0.919,
   "p": 0.3321442541238213,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "REV C",
   "funds": 8,
   "from": "2012-01-31",
   "to": "2026-12-01",
   "entries": 319,
   "entriesByHalf": [
    162,
    157
   ],
   "inMarket": 1,
   "whole": {
    "months": 179,
    "monthly": -0.003235,
    "t": -1.545
   },
   "early": {
    "months": 89,
    "monthly": -0.000783,
    "t": -0.366
   },
   "late": {
    "months": 90,
    "monthly": -0.005659,
    "t": -1.598
   },
   "beforeCosts": -0.002052,
   "cost": 0.001183,
   "beat": 0.138,
   "p": 0.9388268519009078,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "REV X",
   "funds": 6,
   "from": "2012-01-31",
   "to": "2026-12-01",
   "entries": 227,
   "entriesByHalf": [
    111,
    116
   ],
   "inMarket": 1,
   "whole": {
    "months": 179,
    "monthly": -0.001375,
    "t": -1.708
   },
   "early": {
    "months": 89,
    "monthly": -0.001904,
    "t": -1.532
   },
   "late": {
    "months": 90,
    "monthly": -0.000852,
    "t": -0.838
   },
   "beforeCosts": -0.000744,
   "cost": 0.000631,
   "beat": 0.172,
   "p": 0.9561818602996899,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "VM C",
   "funds": 8,
   "from": "2014-12-31",
   "to": "2026-12-01",
   "entries": 807,
   "entriesByHalf": [
    367,
    440
   ],
   "inMarket": 1.164962,
   "whole": {
    "months": 144,
    "monthly": -0.001544,
    "t": -1.386
   },
   "early": {
    "months": 72,
    "monthly": -0.001862,
    "t": -1.227
   },
   "late": {
    "months": 72,
    "monthly": -0.001226,
    "t": -0.747
   },
   "beforeCosts": -0.001277,
   "cost": 0.000267,
   "beat": 0.144,
   "p": 0.9171264910005159,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "VM X",
   "funds": 6,
   "from": "2014-12-31",
   "to": "2026-12-01",
   "entries": 574,
   "entriesByHalf": [
    284,
    290
   ],
   "inMarket": 1.187073,
   "whole": {
    "months": 144,
    "monthly": -0.00059,
    "t": -1.14
   },
   "early": {
    "months": 72,
    "monthly": -0.000807,
    "t": -1.158
   },
   "late": {
    "months": 72,
    "monthly": -0.000373,
    "t": -0.487
   },
   "beforeCosts": -0.000467,
   "cost": 0.000123,
   "beat": 0.133,
   "p": 0.8728567949643946,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "VM B",
   "funds": 4,
   "from": "2010-05-28",
   "to": "2026-12-01",
   "entries": 319,
   "entriesByHalf": [
    121,
    198
   ],
   "inMarket": 1.317875,
   "whole": {
    "months": 199,
    "monthly": 4.6e-05,
    "t": 0.065
   },
   "early": {
    "months": 99,
    "monthly": 3.5e-05,
    "t": 0.102
   },
   "late": {
    "months": 100,
    "monthly": 5.7e-05,
    "t": 0.042
   },
   "beforeCosts": 8.3e-05,
   "cost": 3.7e-05,
   "beat": 0.5,
   "p": 0.4740869304563311,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "XM C",
   "funds": 8,
   "from": "2012-12-31",
   "to": "2026-12-01",
   "entries": 98,
   "entriesByHalf": [
    66,
    32
   ],
   "inMarket": 1,
   "whole": {
    "months": 168,
    "monthly": 0.000572,
    "t": 0.239
   },
   "early": {
    "months": 84,
    "monthly": -0.002681,
    "t": -1.214
   },
   "late": {
    "months": 84,
    "monthly": 0.003824,
    "t": 0.923
   },
   "beforeCosts": 0.000955,
   "cost": 0.000383,
   "beat": 0.658,
   "p": 0.4055528411106476,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "XM X",
   "funds": 6,
   "from": "2012-12-31",
   "to": "2026-12-01",
   "entries": 76,
   "entriesByHalf": [
    38,
    38
   ],
   "inMarket": 1,
   "whole": {
    "months": 168,
    "monthly": -0.000318,
    "t": -0.481
   },
   "early": {
    "months": 84,
    "monthly": -0.000198,
    "t": -0.189
   },
   "late": {
    "months": 84,
    "monthly": -0.000439,
    "t": -0.543
   },
   "beforeCosts": -9.5e-05,
   "cost": 0.000223,
   "beat": 0.441,
   "p": 0.6847417418221924,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "LV F",
   "funds": 28,
   "from": "2014-12-31",
   "to": "2026-12-01",
   "entries": 45,
   "entriesByHalf": [
    32,
    13
   ],
   "inMarket": 1,
   "whole": {
    "months": 144,
    "monthly": -0.001253,
    "t": -1.358
   },
   "early": {
    "months": 72,
    "monthly": -0.000322,
    "t": -0.271
   },
   "late": {
    "months": 72,
    "monthly": -0.002184,
    "t": -1.584
   },
   "beforeCosts": -0.001222,
   "cost": 3.1e-05,
   "beat": 0.023,
   "p": 0.9127680960426732,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "LEAD B",
   "funds": 4,
   "from": "2009-06-01",
   "to": "2026-12-01",
   "entries": 62,
   "entriesByHalf": [
    25,
    37
   ],
   "inMarket": 0.308326,
   "whole": {
    "months": 211,
    "monthly": -0.000431,
    "t": -0.589
   },
   "early": {
    "months": 105,
    "monthly": -0.001353,
    "t": -1.622
   },
   "late": {
    "months": 106,
    "monthly": 0.000483,
    "t": 0.41
   },
   "beforeCosts": -0.000281,
   "cost": 0.00015,
   "beat": 0.365,
   "p": 0.7220694070952496,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "DIP X",
   "funds": 6,
   "from": "2013-10-14",
   "to": "2026-12-01",
   "entries": 368,
   "entriesByHalf": [
    170,
    198
   ],
   "inMarket": 0.081514,
   "whole": {
    "months": 159,
    "monthly": -0.000223,
    "t": -1.093
   },
   "early": {
    "months": 79,
    "monthly": -4.5e-05,
    "t": -0.168
   },
   "late": {
    "months": 80,
    "monthly": -0.000399,
    "t": -1.315
   },
   "beforeCosts": 0.000163,
   "cost": 0.000386,
   "beat": 0.74,
   "p": 0.8628030578911215,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "FLOW F",
   "funds": 28,
   "from": "2013-03-12",
   "to": "2026-12-01",
   "entries": 1324,
   "entriesByHalf": [
    682,
    642
   ],
   "inMarket": 0.777873,
   "whole": {
    "months": 166,
    "monthly": 6.7e-05,
    "t": 0.065
   },
   "early": {
    "months": 83,
    "monthly": 0.000512,
    "t": 0.788
   },
   "late": {
    "months": 83,
    "monthly": -0.000377,
    "t": -0.193
   },
   "beforeCosts": 0.000365,
   "cost": 0.000298,
   "beat": 0.667,
   "p": 0.4740869304563311,
   "enough": true,
   "adjusted": 1,
   "adjustedInBatch": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  }
 ]
};

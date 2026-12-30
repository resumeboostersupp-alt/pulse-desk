// Generated from the one scoring of register 2026-12-30-sig22-coin-cells-batch (scripts/sig22-coins.mjs score). Do not edit by hand.
import type { CellResult, CellVerdict } from "../sig21/study.ts";

export type CoinCell = CellResult & { adjusted: number; verdict: CellVerdict; why: string };
export type CoinRun = { registerId: string; entryHash: string; scoredAt: string; family: { m: number; batch: number; register: number }; coins: string[]; from: string; to: string; badPrints: number; cells: CoinCell[] };
export const sig22CoinRun = {
 "registerId": "2026-12-30-sig22-coin-cells-batch",
 "entryHash": "0fd091c9e0076ce015ca0fa5820c51868e507a43c42afad0d25f6777e9b9da12",
 "scoredAt": "2026-12-30T03:53:07.460Z",
 "family": {
  "m": 917,
  "batch": 5,
  "register": 912
 },
 "coins": [
  "AAVE-USD",
  "ADA-USD",
  "ALGO-USD",
  "APT-USD",
  "ATOM-USD",
  "AVAX-USD",
  "BCH-USD",
  "BNB-USD",
  "BTC-USD",
  "CRV-USD",
  "DOGE-USD",
  "DOT-USD",
  "ETH-USD",
  "FIL-USD",
  "HBAR-USD",
  "ICP-USD",
  "INJ-USD",
  "LINK-USD",
  "LTC-USD",
  "NEAR-USD",
  "QNT-USD",
  "SHIB-USD",
  "SOL-USD",
  "SUI-USD",
  "UNI-USD",
  "XLM-USD",
  "XRP-USD",
  "ZEC-USD"
 ],
 "from": "2007-05-30",
 "to": "2026-12-01",
 "badPrints": 2,
 "cells": [
  {
   "cell": "SQ K",
   "funds": 28,
   "from": "2019-06-10",
   "to": "2026-12-01",
   "entries": 156,
   "entriesByHalf": [
    72,
    84
   ],
   "inMarket": 0.043908,
   "whole": {
    "months": 91,
    "monthly": -0.001716,
    "t": -0.964
   },
   "early": {
    "months": 45,
    "monthly": -0.004164,
    "t": -1.418
   },
   "late": {
    "months": 46,
    "monthly": 0.000678,
    "t": 0.365
   },
   "beforeCosts": -0.001003,
   "cost": 0.000713,
   "beat": 0.32,
   "p": 0.8324770413213896,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "DIP K",
   "funds": 28,
   "from": "2019-08-28",
   "to": "2026-12-01",
   "entries": 822,
   "entriesByHalf": [
    326,
    496
   ],
   "inMarket": 0.081409,
   "whole": {
    "months": 89,
    "monthly": 0.002516,
    "t": 0.837
   },
   "early": {
    "months": 44,
    "monthly": 0.003492,
    "t": 0.804
   },
   "late": {
    "months": 45,
    "monthly": 0.001562,
    "t": 0.377
   },
   "beforeCosts": 0.006505,
   "cost": 0.003989,
   "beat": 0.962,
   "p": 0.20129623353727966,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; does not survive the correction over the whole register"
  },
  {
   "cell": "REV K",
   "funds": 28,
   "from": "2017-12-29",
   "to": "2026-12-01",
   "entries": 556,
   "entriesByHalf": [
    220,
    336
   ],
   "inMarket": 1,
   "whole": {
    "months": 108,
    "monthly": -0.01398,
    "t": -1.687
   },
   "early": {
    "months": 54,
    "monthly": -0.025775,
    "t": -2.016
   },
   "late": {
    "months": 54,
    "monthly": -0.002186,
    "t": -0.223
   },
   "beforeCosts": -0.007227,
   "cost": 0.006753,
   "beat": 0.171,
   "p": 0.9541983499295277,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "VM K",
   "funds": 28,
   "from": "2020-11-30",
   "to": "2026-12-01",
   "entries": 929,
   "entriesByHalf": [
    403,
    526
   ],
   "inMarket": 1.334191,
   "whole": {
    "months": 73,
    "monthly": -0.009514,
    "t": -0.882
   },
   "early": {
    "months": 36,
    "monthly": -0.016722,
    "t": -0.87
   },
   "late": {
    "months": 37,
    "monthly": -0.002502,
    "t": -0.259
   },
   "beforeCosts": -0.008342,
   "cost": 0.001172,
   "beat": 0.104,
   "p": 0.8111116321520884,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "behind its control after costs; not ahead in both halves; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  },
  {
   "cell": "LV K",
   "funds": 28,
   "from": "2020-11-30",
   "to": "2026-12-01",
   "entries": 32,
   "entriesByHalf": [
    15,
    17
   ],
   "inMarket": 1,
   "whole": {
    "months": 73,
    "monthly": 0.013252,
    "t": 1.21
   },
   "early": {
    "months": 36,
    "monthly": 0.021834,
    "t": 1.073
   },
   "late": {
    "months": 37,
    "monthly": 0.004902,
    "t": 0.629
   },
   "beforeCosts": 0.013902,
   "cost": 0.00065,
   "beat": 0.808,
   "p": 0.11313951236167086,
   "enough": true,
   "adjusted": 1,
   "verdict": "did not pass",
   "why": "not 2 standard errors above its control; does not beat 95 in 100 random controls; does not survive the correction over the whole register"
  }
 ]
} as unknown as CoinRun;

// Generated from the stored runs of register 2026-12-30-strat2-bond-batch (scripts/strat2-pages.mjs write). Do not edit by hand.
export type BondCell = { id: "Q1" | "Q2" | "Q3" | "Q4"; verdict: "passed" | "cannot tell" | "did not pass"; calls: number; from: string; to: string; leads: Record<string, { before: number; after: number; t: number; halves: number[] }> };
export const strat2: { registerId: string; lineId: string; tests: number; days: number; lineHolds: boolean; funds: Record<string, number>; cells: BondCell[]; monthEndOnFund: number; rise: { day: string; points: number; lengths: { years: number; yield: number; change: number }[] } } = {
 "registerId": "2026-12-30-strat2-bond-batch",
 "lineId": "2026-12-30-strat2-bond-line-check",
 "tests": 1612,
 "days": 16213,
 "lineHolds": true,
 "funds": {
  "SHY": 0.987462,
  "VFITX": 0.978221,
  "IEF": 0.993564,
  "TLT": 0.994502
 },
 "cells": [
  {
   "id": "Q1",
   "verdict": "cannot tell",
   "calls": 383,
   "from": "1972",
   "to": "2022",
   "leads": {
    "own": {
     "before": 0.00166204,
     "after": 0.00162259,
     "t": 1.2125,
     "halves": [
      0.00348821,
      -0.000233305
     ]
    },
    "cash": {
     "before": 0.00405968,
     "after": 0.00402024,
     "t": 3.07462,
     "halves": [
      0.00371205,
      0.00432682
     ]
    }
   }
  },
  {
   "id": "Q2",
   "verdict": "cannot tell",
   "calls": 605,
   "from": "1976",
   "to": "2026",
   "leads": {
    "group": {
     "before": 0.000929199,
     "after": 0.000789508,
     "t": 0.97896,
     "halves": [
      0.000481836,
      0.00109616
     ]
    },
    "own": {
     "before": 0.000093632,
     "after": -0.0000460591,
     "t": -0.0364529,
     "halves": [
      0.00242889,
      -0.00251284
     ]
    }
   }
  },
  {
   "id": "Q3",
   "verdict": "cannot tell",
   "calls": 593,
   "from": "1977",
   "to": "2026",
   "leads": {
    "cash": {
     "before": -0.0000986216,
     "after": -0.000172394,
     "t": -0.281122,
     "halves": [
      0.00186945,
      -0.00221424
     ]
    }
   }
  },
  {
   "id": "Q4",
   "verdict": "did not pass",
   "calls": 485,
   "from": "1962",
   "to": "2002",
   "leads": {
    "own": {
     "before": 0.000778268,
     "after": -0.000223233,
     "t": -0.426589,
     "halves": [
      -0.00171933,
      0.00126671
     ]
    },
    "cash": {
     "before": 0.001069,
     "after": 0.0000675009,
     "t": 0.128805,
     "halves": [
      -0.00146404,
      0.00159274
     ]
    }
   }
  }
 ],
 "monthEndOnFund": 0.00121861,
 "rise": {
  "day": "2026-12-01",
  "points": 1,
  "lengths": [
   {
    "years": 2,
    "yield": 4.84,
    "change": -0.0186211
   },
   {
    "years": 5,
    "yield": 4.89,
    "change": -0.042771
   },
   {
    "years": 10,
    "yield": 5.06,
    "change": -0.0741815
   },
   {
    "years": 30,
    "yield": 5.41,
    "change": -0.132505
   }
  ]
 }
};

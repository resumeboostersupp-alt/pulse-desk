// Generated from the stored scoring of register 2026-12-30-sig25-faulty-ones-again (scripts/sig25.mjs judge). Do not edit by hand.
export type Sig25Cell = { id: string; verdict: "passed" | "did not pass" | "cannot tell"; calls: number; days: number; lead: number; low: number; high: number; t: number; more: Record<string, number> };
export const sig25: { registerId: string; from: string; to: string; tests: number; ageScoredBefore: { mean: number; t: number; days: number }[]; cells: Sig25Cell[] } = {
 "registerId": "2026-12-30-sig25-faulty-ones-again",
 "from": "2012-12-31",
 "to": "2021-11-30",
 "tests": 1182,
 "ageScoredBefore": [
  {
   "mean": -0.00437773,
   "t": -1.74064,
   "days": 104
  },
  {
   "mean": -0.00439395,
   "t": -1.72976,
   "days": 103
  }
 ],
 "cells": [
  {
   "id": "VM1",
   "verdict": "did not pass",
   "calls": 151085,
   "days": 82,
   "lead": -0.00546261,
   "low": -0.0103732,
   "high": -0.000551975,
   "t": -1.86433,
   "more": {
    "mean weight": 1.09532,
    "mean cost a month": 0.000874844
   }
  },
  {
   "id": "VML",
   "verdict": "did not pass",
   "calls": 1166,
   "days": 1166,
   "lead": 0.0000159318,
   "low": -0.00123715,
   "high": 0.00126901,
   "t": 0.0209965,
   "more": {
    "mean weight": 1.26692,
    "mean cost a month": 0.0000813615
   }
  },
  {
   "id": "VMM",
   "verdict": "did not pass",
   "calls": 1166,
   "days": 1166,
   "lead": -0.0016338,
   "low": -0.00340632,
   "high": 0.000138713,
   "t": -1.5222,
   "more": {
    "mean weight": 1.25954,
    "mean cost a month": 0.000186642
   }
  },
  {
   "id": "VMS",
   "verdict": "did not pass",
   "calls": 1166,
   "days": 1166,
   "lead": -0.00214884,
   "low": -0.00449334,
   "high": 0.00019566,
   "t": -1.51361,
   "more": {
    "mean weight": 1.26677,
    "mean cost a month": 0.000440066
   }
  },
  {
   "id": "MAX",
   "verdict": "cannot tell",
   "calls": 20541,
   "days": 107,
   "lead": 0.000934077,
   "low": -0.00168166,
   "high": 0.00354981,
   "t": 0.595846,
   "more": {
    "mean gain of the flagged": 0.0142027
   }
  },
  {
   "id": "STOP",
   "verdict": "did not pass",
   "calls": 20068,
   "days": 105,
   "lead": -0.0235613,
   "low": -0.0370557,
   "high": -0.0100669,
   "t": -3.0102,
   "more": {
    "mean with it": 0.0282349,
    "mean without": 0.0523323,
    "middle with it": -0.154239,
    "middle without": 0.010469,
    "share sold early": 0.523001,
    "mean sessions held": 39.5856,
    "random days as good, of 100": 100
   }
  },
  {
   "id": "BRACKET",
   "verdict": "did not pass",
   "calls": 20068,
   "days": 105,
   "lead": -0.0230421,
   "low": -0.0395981,
   "high": -0.00648609,
   "t": -2.39947,
   "more": {
    "mean with it": 0.0283946,
    "mean without": 0.0523323,
    "middle with it": -0.0356033,
    "middle without": 0.010469,
    "share sold early": 0.534689,
    "mean sessions held": 42.2693,
    "random days as good, of 100": 100
   }
  },
  {
   "id": "BOUNCE",
   "verdict": "did not pass",
   "calls": 22157,
   "days": 1891,
   "lead": -0.00612075,
   "low": -0.00853278,
   "high": -0.00370873,
   "t": -4.20866,
   "more": {
    "mean cost of a round trip": 0.005,
    "share ahead of SPY": 0.428262
   }
  },
  {
   "id": "STRONG",
   "verdict": "did not pass",
   "calls": 4539,
   "days": 107,
   "lead": -0.005307,
   "low": -0.0103448,
   "high": -0.000269189,
   "t": -1.75211,
   "more": {
    "mean cost of a round trip": 0.005,
    "share ahead of SPY": 0.424196
   }
  },
  {
   "id": "AGE",
   "verdict": "did not pass",
   "calls": 73718,
   "days": 103,
   "lead": -0.00441624,
   "low": -0.00865457,
   "high": -0.0001779,
   "t": -1.73935,
   "more": {}
  }
 ]
};

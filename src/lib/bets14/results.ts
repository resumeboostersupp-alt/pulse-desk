// bets14: the one scoring of 2026-12-23-bets14-stance-first-seen-history (and, once judged, of -forward), written by
// scripts/bets14-results.mjs from the job's kept answer (kv bets14-stance-history-v2, bets14-stance-forward-judged) with
// the whole-register correction applied. Nothing here is typed by hand; null until the script has run.
/* eslint-disable */
export const bets14History: Record<string, any> | null = {
 "registerId": "2026-12-23-bets14-stance-first-seen-history",
 "status": "scored",
 "verdict": "did not pass",
 "headline": "Scored once on 2026-12-23 on the stored history. Kalshi: -4.68¢ a contract after the spread and both fees (1151 trades, 397 events, clustered t -3.20, later half -4.47¢, placebo 119 of 200, corrected p 1): did not pass (mean net not above zero; clustered t under 2; a half's mean not above zero; later half's t under 1). Polymarket: +0.58¢ a contract after the spread and both fees (52 trades, 23 events, clustered t 0.54, later half 0.58¢, placebo 60 of 200, corrected p 1): too few to tell (fewer than 60 events in a half (0 earlier, 23 later)). Expected: no edge after costs.",
 "family": {
  "m": 629,
  "q": 0.05
 },
 "cells": [
  {
   "p": 0.9993,
   "t": -3.1984,
   "cell": "K24",
   "sides": {
    "no": 689,
    "yes": 462
   },
   "units": 1151,
   "before": "did not pass",
   "events": 397,
   "halves": {
    "later": {
     "t": -2.2134,
     "units": 594,
     "events": 224,
     "meanCents": -4.4698
    },
    "earlier": {
     "t": -2.3546,
     "units": 557,
     "events": 205,
     "meanCents": -4.8954
    },
    "splitDay": "2026-12-19"
   },
   "placebo": {
    "draws": 200,
    "reach": 119,
    "share": 0.595,
    "changeable": 453
   },
   "reasons": [
    "mean net not above zero",
    "clustered t under 2",
    "a half's mean not above zero",
    "later half's t under 1"
   ],
   "seCents": 1.4619,
   "capacity": {
    "q1": 200,
    "q3": 13027.7,
    "share": 0.0217,
    "withSize": 25,
    "medianContracts": 3431,
    "dollarsPerUnitAtMedian": -160.4253
   },
   "entryFrom": {
    "mark": 1045,
    "snap": 81,
    "tick": 25
   },
   "meanCents": -4.6758,
   "byCategory": [
    {
     "units": 964,
     "category": "(none)",
     "meanCents": -4.9012
    },
    {
     "units": 88,
     "category": "Crypto",
     "meanCents": -3.5244
    },
    {
     "units": 59,
     "category": "Sports",
     "meanCents": -2.9839
    },
    {
     "units": 20,
     "category": "Politics",
     "meanCents": -4.7575
    },
    {
     "units": 13,
     "category": "Elections",
     "meanCents": -4.6385
    },
    {
     "units": 3,
     "category": "Commodities",
     "meanCents": -1.6167
    },
    {
     "units": 2,
     "category": "Economics",
     "meanCents": -2.1
    },
    {
     "units": 2,
     "category": "Financials",
     "meanCents": -3.15
    }
   ],
   "exTopEvent": {
    "t": -3.16,
    "event": "kalshi|KXNCAAFFINALIST-27",
    "units": 17,
    "meanCents": -4.6888
   },
   "settledShare": 0.7446,
   "costMeanCents": 3.85,
   "grossMeanCents": -0.8258,
   "entryDelayHoursP50": 6.5183,
   "bhAdjusted": 1,
   "verdict": "did not pass"
  },
  {
   "p": 0.2944,
   "t": 0.5407,
   "cell": "P24",
   "sides": {
    "no": 37,
    "yes": 15
   },
   "units": 52,
   "before": "too few to tell",
   "events": 23,
   "halves": {
    "later": {
     "t": 0.5407,
     "units": 52,
     "events": 23,
     "meanCents": 0.5788
    },
    "earlier": {
     "t": null,
     "units": 0,
     "events": 0,
     "meanCents": null
    },
    "splitDay": "2026-12-14"
   },
   "placebo": {
    "draws": 200,
    "reach": 60,
    "share": 0.3,
    "changeable": 26
   },
   "reasons": [
    "fewer than 60 events in a half (0 earlier, 23 later)"
   ],
   "seCents": 1.0706,
   "capacity": {
    "q1": null,
    "q3": null,
    "share": 0,
    "withSize": 0,
    "medianContracts": null,
    "dollarsPerUnitAtMedian": null
   },
   "entryFrom": {
    "mark": 47,
    "snap": 0,
    "tick": 5
   },
   "meanCents": 0.5788,
   "byCategory": [
    {
     "units": 25,
     "category": "(none)",
     "meanCents": 2.2761
    },
    {
     "units": 16,
     "category": "Crypto",
     "meanCents": -0.2068
    },
    {
     "units": 3,
     "category": "World",
     "meanCents": -2.495
    },
    {
     "units": 3,
     "category": "Finance",
     "meanCents": -0.276
    },
    {
     "units": 1,
     "category": "Elections",
     "meanCents": -1.852
    },
    {
     "units": 1,
     "category": "Tech",
     "meanCents": 0.2157
    },
    {
     "units": 1,
     "category": "Geopolitics",
     "meanCents": -2.474
    },
    {
     "units": 1,
     "category": "Business",
     "meanCents": -0.1448
    },
    {
     "units": 1,
     "category": "Politics",
     "meanCents": -10.9275
    }
   ],
   "exTopEvent": {
    "t": 0.6363,
    "event": "polymarket|1488035",
    "units": 3,
    "meanCents": 0.7177
   },
   "settledShare": 0.0769,
   "costMeanCents": 2.1077,
   "grossMeanCents": 2.6865,
   "entryDelayHoursP50": 15.9732,
   "bhAdjusted": 1,
   "verdict": "too few to tell"
  }
 ],
 "dropped": {
  "no exit": 89,
  "exit not due": 753,
  "no entry quote": 1968
 },
 "source": "kv bets14-stance-history-v2",
 "at": "2026-12-23T02:33:25.383Z"
};
export const bets14Forward: Record<string, any> | null = null;

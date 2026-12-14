// Kept from GitHub Actions run 49259213019 (models8-backtest.yml, scripts/backtest-m8-squeeze-vol-matched.mjs at commit
// 7ed4c25e), register entry 2026-12-14-m8-squeeze-rebuilt-vol-matched. Do not edit by hand. Today's listings only.
export const m8SqueezeVolMatched = {
 "registerId": "2026-12-14-m8-squeeze-rebuilt-vol-matched",
 "registerHash": "2df8ba552f544f70a68de5d680fbc6b8d98e2cbd4bb31de1f5314ef96b276c64",
 "commit": "7ed4c25ebbb4712a1538015756806f7d3f280493",
 "actionsRun": 49259213019,
 "ranAt": "2026-12-14T09:55:55.669Z",
 "data": {
  "files": 3899,
  "dataHash": "14a4413709c1e34e1729d3ec618611e5d82cde85b589ca956f82b49e014be114",
  "svFiles": 1381,
  "reports": 131,
  "stockDates": 326133,
  "qualifyingDates": 89
 },
 "harness": {
  "unmatchedUp": 0.07483887959423006,
  "parentUp": 0.074839,
  "dates": 89,
  "ok": true
 },
 "cut": "2025-01-13",
 "costs": "under $5 2.0%, $5 to $10 1.0%, $10+ 0.3% round trip, by the next-open entry price; r2 = twice that",
 "jumpVerdict": "NO EDGE",
 "returnVerdict": "NO EDGE",
 "kept": 4734,
 "dropped": {
  "noVol": 0,
  "emptyCell": 0,
  "noOpenForReturn": 0
 },
 "unmatched": {
  "likely": {
   "n": 4734,
   "jump": 0.05872412336290663,
   "drop": 0.035487959442332066,
   "r1": -0.002207895719890034
  },
  "everyone": {
   "n": 263994,
   "jump": 0.02616347341227452,
   "drop": 0.017204936475828995,
   "r1": -0.0001230676903890762
  }
 },
 "size": {
  "first": {
   "n": 2165,
   "months": 22,
   "mean": {
    "jump": 0.010786061544663626,
    "drop": 0.011910310283785766,
    "r1": 0,
    "r2": 0
   },
   "se": {
    "jump": 0.004740558599963585,
    "drop": 0.005259858742951531,
    "r1": 0,
    "r2": 0
   },
   "z": {
    "jump": 2.2752722737667415,
    "drop": 2.264378354218384,
    "r1": null,
    "r2": null
   }
  },
  "second": {
   "n": 2569,
   "months": 23,
   "mean": {
    "jump": 0.013887979543185556,
    "drop": 0.004425467520769595,
    "r1": 0,
    "r2": 0
   },
   "se": {
    "jump": 0.007600880676336561,
    "drop": 0.0045996648194678025,
    "r1": 0,
    "r2": 0
   },
   "z": {
    "jump": 1.8271540015648848,
    "drop": 0.9621282624853602,
    "r1": null,
    "r2": null
   }
  },
  "whole": {
   "n": 4734,
   "months": 45,
   "mean": {
    "jump": 0.012469379529074873,
    "drop": 0.007848510313741714,
    "r1": 0,
    "r2": 0
   },
   "se": {
    "jump": 0.004224079322265763,
    "drop": 0.003489507000976026,
    "r1": 0,
    "r2": 0
   },
   "z": {
    "jump": 2.95197570352121,
    "drop": 2.2491745428642105,
    "r1": null,
    "r2": null
   }
  }
 },
 "ret": {
  "first": {
   "n": 2165,
   "months": 22,
   "mean": {
    "jump": 0,
    "drop": 0,
    "r1": -0.0014704659574572474,
    "r2": -0.0011791131869581797
   },
   "se": {
    "jump": 0,
    "drop": 0,
    "r1": 0.00511584355033033,
    "r2": 0.005164296531538888
   },
   "z": {
    "jump": null,
    "drop": null,
    "r1": -0.2874337229023158,
    "r2": -0.22832019419435245
   }
  },
  "second": {
   "n": 2569,
   "months": 23,
   "mean": {
    "jump": 0,
    "drop": 0,
    "r1": -0.0033439270938996923,
    "r2": -0.0030936215726925535
   },
   "se": {
    "jump": 0,
    "drop": 0,
    "r1": 0.0030285361489175685,
    "r2": 0.0030532287797321042
   },
   "z": {
    "jump": null,
    "drop": null,
    "r1": -1.1041397326873077,
    "r2": -1.0132295336754926
   }
  },
  "whole": {
   "n": 4734,
   "months": 45,
   "mean": {
    "jump": 0,
    "drop": 0,
    "r1": -0.0024871371994345695,
    "r2": -0.002218059541616314
   },
   "se": {
    "jump": 0,
    "drop": 0,
    "r1": 0.002879708085192436,
    "r2": 0.0029049594327935848
   },
   "z": {
    "jump": null,
    "drop": null,
    "r1": -0.863676847046935,
    "r2": -0.7635423464358997
   }
  }
 },
 "bestMonthOut": {
  "month": "2024-07",
  "mean": -0.003974422512482779,
  "share": -0.5156271571182459
 },
 "placebo": {
  "draws": 200,
  "jumpP95": 0.005051065456965132,
  "retP95": 0.0034402822364301075,
  "jumpBeaten": 0.995,
  "retBeaten": 0.135,
  "cleared": 0.005,
  "broken": false
 },
 "tenthShare": [
  0.049429657794676805,
  0.06252640473172792,
  0.060414026193493876,
  0.06421630756231517,
  0.07520067596113224,
  0.09252217997465145,
  0.08745247148288973,
  0.1189269117025771,
  0.13730460498521335,
  0.25200675961132235
 ],
 "laterHalfBh": [
  {
   "cell": "jump",
   "p": 0.03383825061148282,
   "adjusted": 0.06767650122296565
  },
  {
   "cell": "return",
   "p": 0.8652336944153236,
   "adjusted": 0.8652336944153236
  }
 ]
} as const;

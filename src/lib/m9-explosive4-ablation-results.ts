// Kept from GitHub Actions run 49266351961 (models9 backtests on eba0f2f3, artifact models9-results,
// m9-explosive4-ablation-results.json), digits unchanged. Register 2026-12-14-m9-explosive4-earnings-short-ablation.
// Do not edit by hand.
export type M9Explosive4Ablation = {
  registerId: string; generatedAt: string; entrySha256: string; reproduces: boolean;
  judged: { rows: number; dates: number; big: number };
  full: { auc: number | null; brier: number | null; top10Rate: number | null };
  earningsRows: { rows: number; bigRate: number | null; meanFull: number | null; meanNoEarn: number | null };
  sets: Record<"earn" | "short", { dropped: string[]; kept: string[]; verdict: string; ablated: { auc: number | null; brier: number | null; top10Rate: number | null }; brierGain: { mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; datesPositive: number; dates: number }; p: number | null; pAdj: number | null; lastFit: { month: string; a: number | null; w: Array<number | null> } | null }>;
  run: { actionsRun: number; commit: string; workflow: string };
};

export const m9Explosive4Ablation: M9Explosive4Ablation = {
  "registerId": "2026-12-14-m9-explosive4-earnings-short-ablation",
  "generatedAt": "2026-12-14T10:37:02.062Z",
  "entrySha256": "dc2e6e645a3d81bdd8a4f4ca4d4abf9e1a82068368b3a911ff528d9768da3f4c",
  "reproduces": true,
  "judged": {
    "rows": 113145,
    "dates": 35,
    "big": 5706
  },
  "full": {
    "auc": 0.8613,
    "brier": 0.041891,
    "top10Rate": 0.23
  },
  "earningsRows": {
    "rows": 22010,
    "bigRate": 0.097229,
    "meanFull": 0.085956,
    "meanNoEarn": 0.049274
  },
  "sets": {
    "earn": {
      "dropped": [
        "earnNext5",
        "earnNext6to10",
        "earnJust"
      ],
      "kept": [
        "lvol20",
        "atrRatio",
        "bbPct",
        "nr7",
        "rvol5v60",
        "rvol1v20",
        "absRet5",
        "ret20",
        "maxGap10",
        "lnPrice",
        "lnDollarVol",
        "jumps60",
        "shortVolRise",
        "shortVolMissing",
        "dtcRank",
        "siChange",
        "siMissing"
      ],
      "verdict": "helps",
      "ablated": {
        "auc": 0.8342,
        "brier": 0.04296,
        "top10Rate": 0.2168
      },
      "brierGain": {
        "mean": 0.001052,
        "t": 4.062957,
        "firstHalf": 0.000707,
        "secondHalf": 0.001377,
        "datesPositive": 28,
        "dates": 35
      },
      "p": 2.4e-05,
      "pAdj": 4.8e-05,
      "lastFit": {
        "month": "2026-11",
        "a": -3.933669,
        "w": [
          1.02991,
          -0.082895,
          -0.238103,
          -0.0136,
          0.019874,
          0.164279,
          0.048583,
          0.074935,
          -0.084494,
          -0.296755,
          -0.00017,
          0.186322,
          0.014181,
          -0.004356,
          0.16513,
          0.015938,
          0.011723
        ]
      }
    },
    "short": {
      "dropped": [
        "shortVolRise",
        "shortVolMissing",
        "dtcRank",
        "siChange",
        "siMissing"
      ],
      "kept": [
        "lvol20",
        "atrRatio",
        "bbPct",
        "nr7",
        "rvol5v60",
        "rvol1v20",
        "absRet5",
        "ret20",
        "maxGap10",
        "lnPrice",
        "lnDollarVol",
        "jumps60",
        "earnNext5",
        "earnNext6to10",
        "earnJust"
      ],
      "verdict": "no measurable help",
      "ablated": {
        "auc": 0.8609,
        "brier": 0.041858,
        "top10Rate": 0.2346
      },
      "brierGain": {
        "mean": -3.3e-05,
        "t": -0.854114,
        "firstHalf": -5.6e-05,
        "secondHalf": -1.1e-05,
        "datesPositive": 15,
        "dates": 35
      },
      "p": 0.803479,
      "pAdj": 0.803479,
      "lastFit": {
        "month": "2026-11",
        "a": -4.049372,
        "w": [
          1.075192,
          -0.072349,
          -0.253889,
          -0.004432,
          0.061474,
          0.16857,
          0.046787,
          0.06285,
          -0.087405,
          -0.294999,
          -0.053357,
          0.17926,
          0.361746,
          0.341148,
          0.013416
        ]
      }
    }
  },
  "run": {
    "actionsRun": 49266351961,
    "commit": "eba0f2f36bae5ad1fe7e6ce93815f8eecc256e3f",
    "workflow": ".github/workflows/models9-backtest.yml"
  }
};

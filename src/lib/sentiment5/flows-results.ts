// Written by scripts/sentiment5-flows.mjs (GitHub Actions, .github/workflows/sentiment5-flows.yml). Do not edit by hand.
// The registered history test 2026-12-22-sentiment5-btc-fund-flows-history: aggregates only.
import type { Cell, FlowsVerdict } from "./flows.ts";

export type FlowsResults = {
  registerId: "2026-12-22-sentiment5-btc-fund-flows-history";
  status: "not run" | "scored" | "refused" | "failed";
  generatedAt: string | null;
  run: string | null;
  data: { flowsFirst: string | null; flowsLast: string | null; flowDays: number; closesFirst: string | null; closesLast: string | null; rows: number; skipped: { noAssets: number; warmup: number; noEntry: number } } | null;
  cells: Cell[];
  verdict: FlowsVerdict | null;
  described: { chase: { n: number; ic: number | null }; byYear: Array<{ year: string; n: number; ic: number | null }> } | null;
  headline: string;
};

export const flowsResults: FlowsResults = {
  "registerId": "2026-12-22-sentiment5-btc-fund-flows-history",
  "generatedAt": "2026-12-22T19:08:12.719Z",
  "run": "51144804906-1",
  "data": {
    "flowsFirst": "2024-01-11",
    "flowsLast": "2026-12-21",
    "flowDays": 755,
    "closesFirst": "2024-01-01",
    "closesLast": "2026-12-21",
    "rows": 159,
    "skipped": {
      "noAssets": 341,
      "warmup": 250,
      "noEntry": 1
    }
  },
  "cells": [
    {
      "h": 5,
      "n": 156,
      "windows": 33,
      "ic": 0.11957768962083737,
      "t": 0.9945504034198193,
      "halves": [
        0.06619962316164849,
        0.1829689298043728
      ],
      "top": {
        "n": 28,
        "mean": -0.006044013981683195
      },
      "all": -0.0077972967745640115,
      "placeboShare": 0.125,
      "p": 0.15997749327842137,
      "checks": {
        "t": false,
        "halves": true,
        "top": true,
        "placebo": false,
        "enough": true
      },
      "verdict": "NO EDGE"
    },
    {
      "h": 20,
      "n": 145,
      "windows": 11,
      "ic": 0.37124074948826963,
      "t": 1.7967777340481665,
      "halves": [
        0.2483761013570003,
        0.6262186844378627
      ],
      "top": {
        "n": 27,
        "mean": 0.005350090893035789
      },
      "all": -0.04587804810640788,
      "placeboShare": 0.14,
      "p": 0.036185403231620075,
      "checks": {
        "t": false,
        "halves": true,
        "top": true,
        "placebo": false,
        "enough": false
      },
      "verdict": "TOO FEW TO TELL"
    }
  ],
  "verdict": "did not pass",
  "described": {
    "chase": {
      "n": 159,
      "ic": 0.641816933365178
    },
    "byYear": [
      {
        "year": "2026",
        "n": 156,
        "ic": 0.11957768962083737
      }
    ]
  },
  "status": "scored",
  "headline": "US spot bitcoin fund flows over 5 sessions (share of the funds' assets) against bitcoin's next 5 days: IC 0.120, Newey-West t 0.99 over 156 days (33 separate 5-day windows); top fifth of flow days -0.60% after 0.2% against -0.78% on all days. Flows against the PAST 5 days: IC 0.642. Verdict: did not pass."
};

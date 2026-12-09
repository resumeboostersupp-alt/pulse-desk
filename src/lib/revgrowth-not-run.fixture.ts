// The "not run" state of the revenue growth results, kept for the tests of what a card may say before a history
// test is scored. The real file (revgrowth-results.ts) was scored on 2026-12-09 and no longer reads "not run".
import type { RevgrowthResults } from "./revgrowth-score.ts";

export const revgrowthNotRun: RevgrowthResults = {
  family: "revgrowth-2026-12-08",
  status: "not run",
  scoredAt: null,
  headline: "Not yet run. The history test reads SEC filings on the deployed server, one quarterly file at a time; no chance is shown on any card until it has been scored.",
  coverage: null,
  scored: null,
};

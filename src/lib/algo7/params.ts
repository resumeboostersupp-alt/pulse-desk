// algo7 (the learning engine, round 7 of 175, 2026-12-28): fixed settings. The family rule's figures are copied from its
// register entry and frozen. The engine only proposes; nothing here changes a shown chance. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo7Params = {
  version: "algo7-v1",
  /** The register's entry count at this build (research/register.json, with algo7's entries). */
  registerCount: 647,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo7'). */
  summaryKey: "algo7",
} as const;

/** family-v1 (register 2026-12-28-algo7-weather-family-one-count). FROZEN. */
export const weatherFamily = {
  registerId: "2026-12-28-algo7-weather-family-one-count",
  version: "family-v1",
  primary: { registerId: "2026-12-28-algo6-weather-joint-forward", version: "wx-joint-v1", field: "oursJoint" },
  others: [
    { registerId: "2026-12-28-algo5-weather-width-forward", version: "wx-width-v1", field: "oursWidth" },
    { registerId: "2026-12-28-algo5-weather-which-model-forward", version: "wx-models-v1", field: "oursModels" },
  ],
  /** One-sided levels over all looks: the primary's, the others' together, and the others' once the primary is confirmed. */
  level: { primary: 0.02, others: 0.005, whole: 0.025 },
  plannedRows: 14_000,
  minRows: 3_000,
  looks: ["2027-03-31", "2027-06-30", "2027-09-30", "2027-12-31"],
  flips: 20_000,
  seed: 20270331,
} as const;

/** The two sequential entries whose first look comes in January 2027, read through looks.server.ts once each. */
export const januaryLooks = {
  lateNews: "2026-12-27-bp9-props-late-news-worth-forward",
  roleQ: "2026-12-27-bp8-props-role-questionable-forward",
  names: { "2026-12-27-bp9-props-late-news-worth-forward": "late news in Props", "2026-12-27-bp8-props-role-questionable-forward": "Questionable teammate in Props" } as Readonly<Record<string, string>>,
  /** The kept first reading of a look: kv `algo7-look:<register id>:<checkpoint>`. */
  keyPrefix: "algo7-look:",
  roleQDueBefore: "2027-02-16T00:00:00Z",
  roleQMinDays: 3,
} as const;

/** algo12: the entries whose own words say TOO FEW TO TELL under a number of due days at the final look; the shared design holds a floor for rows only. A test holds each to the register. */
export const dueDayFloors: Readonly<Record<string, number>> = {
  "2026-12-27-bp9-props-late-news-worth-forward": 5, "2026-12-28-bp13-props-after-fees-forward": 20, "2026-12-28-bp13-weather-after-fees-forward": 60,
  "2026-12-28-algo9-weather-morning-forward": 45, "2026-12-28-algo9-weather-morning-after-fees-forward": 60,
  "2026-12-30-kpm158-coins-own-chance-forward": 60, "2026-12-31-kpm166-game-lines-forward": 60,
};

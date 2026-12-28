// algo8 (the learning engine, round 8 of 175, 2026-12-28): fixed settings. The engine only proposes; nothing here changes
// a shown chance. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo8Params = {
  version: "algo8-v1",
  /** The register's entry count at this build (research/register.json, with algo8's entries). */
  registerCount: 649,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo8'). */
  summaryKey: "algo8",
} as const;

/** The entries' own designs, copied from the register (their hashes are checked at every call). The three Weather ones share one. */
export const designs = {
  weather: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 14000, "checkpoints": [{"date": "2027-03-31", "rows": 3000}, {"date": "2027-06-30", "rows": 6500}, {"date": "2027-09-30", "rows": 10000}, {"date": "2027-12-31"}], "minRows": 3000, "statistic": "mean d per unit (unit = the first crowd row per ticker of group Weather carrying a number in both chances, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "a4c0f50cec538f4d"},
  props: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 17000, "checkpoints": [{"date": "2027-02-17", "rows": 1500}, {"date": "2027-11-17", "rows": 8000}, {"date": "2028-02-16"}], "minRows": 1500, "statistic": "mean d per unit (unit = the first crowd row per ticker of group Props carrying a number in oursShape, oursLine and ours, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "c0f6207e22edf620"},
} as const;

/** How the shadows of 2027 are read (register 2026-12-28-algo8-shadow-looks-reading-rule). FROZEN after the first look. */
export const shadowLooks = {
  registerId: "2026-12-28-algo8-shadow-looks-reading-rule",
  minDays: 3,
  weather: [
    { registerId: "2026-12-28-algo6-weather-joint-forward", name: "Weather, everything together", field: "oursJoint", centre: "centreJoint", why: "oursJointWhy", v: "jointV" },
    { registerId: "2026-12-28-algo5-weather-width-forward", name: "Weather, spread by disagreement", field: "oursWidth", centre: null, why: "oursWidthWhy", v: "widthV" },
    { registerId: "2026-12-28-algo5-weather-which-model-forward", name: "Weather, which model stands apart", field: "oursModels", centre: "centreModels", why: "oursModelsWhy", v: "modelsV" },
  ],
  props: { registerId: "2026-12-28-algo6-props-shape-forward", name: "Props, room for a short night" },
  family: { registerId: "2026-12-28-algo7-weather-family-one-count", name: "Weather shadows as one family" },
} as const;

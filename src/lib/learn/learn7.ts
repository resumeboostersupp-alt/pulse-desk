// learn7's quality and value challenger: the trigger the register entry fixes
// (2026-12-21-learn7-quality-value-challenger). Pure. The run is scripts/learn7.mjs.
export const ID7 = "2026-12-21-learn7-quality-value-challenger";

/** At least `need` of these inputs on at least `share` of the champion's 20-session selection-span rows. */
export const TRIGGER = {
  inputs: ["fscore", "gross_prof", "accruals", "asset_growth", "debt_assets", "interest_cover", "share_chg_12m"],
  share: 0.3,
  need: 2,
} as const;

export const triggerMet = (coverage: Readonly<Record<string, number | null | undefined>>): boolean =>
  TRIGGER.inputs.filter((k) => (coverage[k] ?? 0) >= TRIGGER.share).length >= TRIGGER.need;

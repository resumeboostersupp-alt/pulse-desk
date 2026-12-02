// The frozen score from register entry 2026-12-02-exploder-anatomy.
//
// A plain logistic fit of EXPLODE (a close at least 50% higher within 60 sessions) on the
// group memberships of the 15 conditions that carried from the SEARCH half
// (2022-11-30 to 2024-10-01), fitted once by scripts/backtest-exploder.mjs and frozen here.
// The numbers below are copied from src/lib/exploder-results.ts (score.coefficients) and
// exploder-score.test.ts checks that they still match.
//
// Inputs are group numbers, 1-based: for conditions 1-15 the fifth (1 = lowest reading of
// that day's stocks, 5 = highest), for condition 30 the calendar month (1 = January). A
// condition with no reading is left out (it counts as the lowest group / January, the way
// the fit treated a missing reading).
//
// The score ranks stocks that swing hard. Its top tenth on later history exploded far more
// often than the base, AND collapsed (fell 40%) far more often too. It held on later history;
// it has not yet been tested forward. It is not an instruction to buy or sell.

/** The conditions the score reads, by register number. */
export const EXPLODER_SCORE_IDS = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 30] as const;
export type ExploderScoreId = (typeof EXPLODER_SCORE_IDS)[number];
export type ExploderGroups = Partial<Record<ExploderScoreId, number>>;

export const EXPLODER_INTERCEPT = -5.195268797190741;
export const EXPLODER_COEFFICIENTS: Readonly<Record<ExploderScoreId, readonly number[]>> = {
  1: [0, -0.03157434577387303, -0.07253184193583355, -0.16957590432095115, -0.2657348593208109],
  2: [0, -0.22781722205798635, -0.2462597004674281, -0.2853451162149303, -0.19231494929549506],
  3: [0, -0.24081361351748498, -0.08131029774950396, -0.019659756941075548, 0.11237774578449704],
  4: [0, 0.029365460207501966, 0.1548512546084417, 0.14750545910869545, 0.333889854745494],
  5: [0, -0.020179656881438048, -0.020300489633411828, 0.16446683653186825, 0.7350092633552019],
  6: [0, -0.04690871956164329, 0.07437210644616342, 0.20507995915464353, 0.6061579948377206],
  7: [0, 0.9488161871901759, 1.490327646617182, 1.8292011076498251, 2.1738217369111656],
  9: [0, -0.11046283455877329, -0.12207688428193188, -0.13900689737672267, -0.055882057211687854],
  10: [0, -0.037697012003026394, 0.02606207827471804, 0.17315723833545207, 0.22552045639801435],
  11: [0, -0.17220305025179158, -0.14275940597442055, -0.18647346916586705, -0.03442857750816959],
  12: [0, -0.36152030046177025, -0.6061163864014519, -0.7200724318344244, -1.0842550652346632],
  13: [0, 0.049957912261491814, 0.06830879761932836, 0.07770526167660935, 0.2252988957095063],
  14: [0, -0.13953300378441164, 0.02884298522025191, 0.1522166334627511, 0.45290864264888553],
  15: [0, -0.20026362467549114, 0.011713812253131183, 0.08130044903416354, 0.29438604828120185],
  30: [0, -0.10335661310561688, 0.1874517617310883, 0.5158266432221674, 0.33104596515102785, 0.04808100477856564, -0.23282242383398338, 0.056455270280875464, 0.408273311522884, 1.037165961389633, 0.5990662887657671, 0.3787460989450105],
};

/** Groups per condition: fifths for 1-15, months for 30. */
export const groupCount = (id: ExploderScoreId): number => (id === 30 ? 12 : 5);

/** The score on the log-odds scale. A group outside 1..n throws, so a mistyped input cannot pass silently. */
export function exploderScore(groups: ExploderGroups): number {
  let s = EXPLODER_INTERCEPT;
  for (const id of EXPLODER_SCORE_IDS) {
    const g = groups[id];
    if (g == null) continue;
    if (!Number.isInteger(g) || g < 1 || g > groupCount(id)) throw new RangeError(`condition ${id}: group ${g} is not 1..${groupCount(id)}`);
    s += EXPLODER_COEFFICIENTS[id][g - 1];
  }
  return s;
}

/**
 * The score as the fitted chance of EXPLODE on the SEARCH half's rate. Rates moved between
 * halves (5.4% then 8.0% of all stock-days), so read this as a ranking, not a forecast.
 */
export const exploderChance = (groups: ExploderGroups): number => 1 / (1 + Math.exp(-exploderScore(groups)));

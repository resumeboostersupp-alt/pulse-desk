// "1st", "2nd", "3rd", "11th", "91st": the English ordinal of a whole number. Used for percentile places ("91st pct").
export const ordinal = (x: number): string => {
  const n = Math.round(x);
  return `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
};
/** A 0–1 share as a percentile place: 0.912 -> "91st". */
export const pctPlace = (share: number): string => ordinal(share * 100);

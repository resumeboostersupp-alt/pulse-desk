// A signed number as text with no sign on a figure that is written as zero (dataaudit5 D9, the signed-zero sweep of
// local formatters: bugsweep3). the sign chosen from the raw value before toFixed wrote "-0.0%" for -0.0004 and "+0.0%"
// for 0.0004. The figure is rounded first and the sign follows the written figure. Keeps the plain hyphen the local
// formatters used (the shared ui/format helpers write a true minus). Pure.

/** `v` to `d` places with "+" or "-" only when the written figure is not zero: 1.234 → "+1.23", -0.004 → "0.00". */
export function signedFixed(v: number, d: number): string {
  // dataaudit6 G7: not a number is a dash, never "-NaN" or "+Infinity" on a page.
  if (!Number.isFinite(v)) return "–";
  const text = Math.abs(v).toFixed(d);
  if (Number(text) === 0) return (0).toFixed(d);
  return `${v > 0 ? "+" : "-"}${text}`;
}

/**
 * dataaudit8 A1: the same rule with the true minus the pages write ("−"), for the formatters the D9 sweep missed (Bets'
 * coverage board wrote "−0 pts today" for a move under half a point). `v` already in the unit written (points, %, bp).
 * `plus: false` writes no "+"; `group` adds thousands separators. Not a number is a dash. Pure.
 */
export function signedMinus(v: number, d: number, o: { plus?: boolean; group?: boolean } = {}): string {
  if (!Number.isFinite(v)) return "–";
  const r = Number(Math.abs(v).toFixed(d));
  const text = o.group ? r.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : Math.abs(v).toFixed(d);
  if (r === 0) return o.group ? (0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : (0).toFixed(d);
  return `${v < 0 ? "−" : o.plus === false ? "" : "+"}${text}`;
}

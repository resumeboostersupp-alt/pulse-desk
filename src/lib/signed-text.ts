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

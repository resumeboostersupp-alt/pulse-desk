// Treasury yield indexes (^IRX, ^FVX, ^TNX, ^TYX) quote the yield itself in percent (4.40 = 4.40%). Their change is
// in basis points of the level: 4.00 -> 4.40 is +40 bp, not "+10.0%" (dataaudit2 M9, dataaudit3 item 4). Pure.

export const TREASURY_YIELDS: ReadonlySet<string> = new Set(["^IRX", "^FVX", "^TNX", "^TYX"]);

export const isTreasuryYield = (id: string | null | undefined): boolean => id != null && TREASURY_YIELDS.has(id.toUpperCase());

/** The change in basis points from the level now and the fractional change; null when either is missing. */
export function yieldBp(level: number | null | undefined, change: number | null | undefined): number | null {
  if (level == null || change == null || !Number.isFinite(level) || !Number.isFinite(change) || change <= -1) return null;
  return (level - level / (1 + change)) * 100;
}

/** "+40.0 bp" for a yield; the caller's percent text for anything else; "–" when nothing can be said. */
export function changeText(id: string | null | undefined, level: number | null | undefined, change: number | null | undefined, pct: (x: number) => string): string {
  if (isTreasuryYield(id)) {
    const bp = yieldBp(level, change);
    if (bp == null) return "–";
    const r = Math.round(bp * 10) / 10;
    return `${r > 0 ? "+" : r < 0 ? "-" : ""}${Math.abs(r).toFixed(1)} bp`;
  }
  return change == null || !Number.isFinite(change) ? "–" : pct(change);
}

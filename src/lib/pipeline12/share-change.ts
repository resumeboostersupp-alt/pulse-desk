// pipeline12 (brief item 3): which listed "splits" change the share count. Pure.
// Yahoo (and Marketstack after it) list a spin-off or a distribution as a split with the price ratio of the day: CMCSA
// 1.067 (2026-01-05), FNF 1.037, MOD 1.086, SPGI 1.057. Dividing older closes by them matches Yahoo's adjusted closes,
// so price moves stay right. But no share was added: a filed share count from before such a day, multiplied by it,
// overstates the market value (CMCSA by 6.7%). A stock dividend (CBSH's 5% each December, TR's 3%) does add shares,
// and by its ratio alone it cannot be told from a spin-off.
// Rule: a listed ratio is a SPLIT when it, or its inverse, is a whole number (2-for-1, 38-for-1, 1-for-75) or a ratio
// of two whole numbers up to 10 (3-for-2, 5-for-4, 8-for-9), in full or rounded to three decimals. Any other
// ratio is a share change of unknown kind: a market value whose share count is dated before it is not worked out.
import { oneEach } from "../pipeline11/same-split.ts";

export type Listed = { day: string; ratio: number };

const round3 = (x: number) => Math.round(x * 1000) / 1000;
/** Equal to the ratio in full (float noise), or to it written to three decimals the way Marketstack writes (0.167). */
const same = (r: number, c: number): boolean => Math.abs(r - c) <= 1e-6 * c || Math.abs(r - round3(c)) < 1e-9;

/**
 * Read 2026-12-22 (audit1 symbols): Yahoo writes a real split in full (BKT 0.3333333, CMCSA 2) and a price-ratio entry
 * to three decimals (CMCSA 1.067, FNF 1.385 in 2017, UL 0.888). So UL's 0.888 is not 8-for-9 (that would read 0.8888889,
 * or 0.889 rounded): it is a change of unknown kind.
 */
export function isShareSplit(ratio: number): boolean {
  if (!(ratio > 0) || Math.abs(ratio - 1) < 1e-9) return false;
  for (let n = 2; n <= 1000; n++) if (same(ratio, n) || same(ratio, 1 / n)) return true;
  for (let q = 2; q <= 10; q++) for (let p = 2; p <= 10; p++) if (p !== q && same(ratio, p / q)) return true;
  return false;
}

/**
 * How many shares one share counted on `after` became through `through`, counting the splits only, and the listed
 * changes of unknown kind in the same span (each listed once; two lists dating one change within 3 days are one).
 */
export function shareSpan(listed: readonly Listed[], after: string, through: string): { multiple: number; unknown: Listed[] } {
  // The same split from both lists counts once, with the fuller ratio (pipeline11 rule 4), as splitMultiple does.
  const once = oneEach(listed.filter((x) => x && typeof x.day === "string" && x.ratio > 0), (x) => x.ratio, (x, ratio) => ({ ...x, ratio }), 3);
  let multiple = 1;
  const unknown: Listed[] = [];
  for (const s of once) {
    if (!(s.day > after && s.day <= through)) continue;
    if (isShareSplit(s.ratio)) multiple *= s.ratio;
    else unknown.push({ day: s.day, ratio: s.ratio });
  }
  return { multiple, unknown };
}

/** Why a figure is not worked out: `since` names the count or filing and its day ("the share count's date (2025-10-20)"). */
export const unknownText = (u: readonly Listed[], since: string): string =>
  `a share change listed as a split after ${since} has a ratio no split has (${u.map((x) => `${Math.round(x.ratio * 10000) / 10000} on ${x.day}`).join(", ")}): a spin-off adds no shares and a stock dividend does, and the list does not say which`;

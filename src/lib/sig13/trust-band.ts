// sig13 (owner yes 2026-12-25 20:47Z; register 2026-12-25-sig13-blank-check-trust-band): a blank-check company's shares
// trade near the cash it holds in trust (about $10 at the listing plus the interest since), so an uptrend rule reads the
// interest as strength. From the first session written with this rule, a listing whose name marks a blank-check company
// (sig12's name rule, written on the listed directory) AND whose close is in the trust band ($9.50 to $12.50) is not
// read: it is left out of the Opportunities, Best buys and wide forward records and their pools, whatever its verdict,
// and the pages name it. A flat near-$10 price without such a name is NOT left out (no corpus judged a price-only test).
// Pure and client-safe: no import beyond sig12/hand.ts, which imports nothing.
import { blankCheckName, inTrustBand } from "../sig12/hand.ts";

export const TRUST_BAND_NOT_READ = "Not read: trades near the cash held in trust";

export type TrustInput = { symbol: string; name?: string | null; close: number | null };

/** A trust-band blank-check listing: the name rule AND the close from $9.50 to $12.50 inclusive. */
export const trustBandListing = (r: TrustInput): boolean => blankCheckName(r.name) && inTrustBand(r.close);

/** The list without trust-band blank-check listings, in its own order; `left` the symbols of every row left out, sorted (kept + left = the list). */
export function leaveOutTrustBand<T extends TrustInput>(list: readonly T[]): { kept: T[]; left: string[] } {
  const kept: T[] = [];
  const left: string[] = [];
  for (const x of list) {
    if (trustBandListing(x)) left.push(String(x.symbol));
    else kept.push(x);
  }
  return { kept, left: left.sort() };
}

/** The page's sentence, or null when nothing was left out. */
export function trustBandLine(left: readonly string[] | null | undefined): string | null {
  if (!left?.length) return null;
  const shown = left.slice(0, 8).join(", ");
  const more = left.length > 8 ? ` and ${left.length - 8} more` : "";
  return `${TRUST_BAND_NOT_READ}: ${left.length} blank-check listing${left.length === 1 ? " is" : "s are"} left out (a price between $9.50 and $12.50 follows the cash in trust, not the business): ${shown}${more}.`;
}

/** Owner yes 2026-12-27: the mark beside a BUY on such a listing where the list still shows its reading (Every stock, the Signal card). */
export const TRUST_MARK = "near trust cash";
export const TRUST_MARK_WHY = "A blank-check company between $9.50 and $12.50 trades near the cash it holds in trust. The rule reads the interest on that cash as strength, so this BUY says little about the business. The Best buys and Opportunities lists leave these out.";

/** True when a BUY is on a trust-band blank-check listing, so the page marks it. The reading itself is not changed. */
export const trustMarked = (r: { buy: boolean; name?: string | null; close: number | null | undefined }): boolean =>
  r.buy && trustBandListing({ symbol: "", name: r.name, close: r.close ?? null });

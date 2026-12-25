// uiux9 (UI/UX round 2 of 30, focus gap G3, owner 2026-12-25 "Let's focus on what's not improved yet"): the pure rules
// behind four display changes. Display and wiring only: no figure, verdict, test record or source is changed here; each
// function only decides which of the readings a page already has is drawn first, and how loudly.
import type { BestPlaysState } from "../best-plays.ts";

// ------------------------------------------------------------------ 1. Today's lead card: Best plays only (owner yes 12-25)

export type TodayLead = {
  /** True once a signal has earned a Best plays place (best-plays.ts bestPlaysState().earned). */
  earned: boolean;
  title: string;
  /** The register ids that earned a place, in the state's order. Empty until one has. */
  ids: string[];
  /** The way on to the list below the card: the buying windows, whose tests passed but that are not best plays. */
  windowsLink: string;
};

export const NOTHING_EARNED = "Nothing has earned a Best plays place today";
export const WINDOWS_LINK = "Open buying windows below: their tests passed, but none is a best play yet";

/**
 * Today's lead card shows Best plays and nothing else. While nothing has earned a place it says so in one line and
 * points to the buying windows under it (e2e2's "Test passed, not yet a best play" card), never to a candidate.
 */
export function todayLead(state: Pick<BestPlaysState, "earned" | "head">): TodayLead {
  const earned = state.earned.length > 0;
  return {
    earned,
    title: earned ? state.head : NOTHING_EARNED,
    ids: [...state.earned],
    windowsLink: earned ? "Open buying windows below: signals whose test passed" : WINDOWS_LINK,
  };
}

// ------------------------------------------------------------------ 2. An untested call is never styled strongest

/**
 * Whether a BUY-side badge is drawn in the quiet style with the one "Untested" tag: a buy call whose words are not
 * proven (ratingWords().proven false: "LEANS UP") and whose row does not name a rule whose own test passed. A NOT A BUY
 * badge is already quiet (grey) and gets no tag. Tested and passed calls keep the full emphasis.
 */
export function quietUntested(buy: boolean, proven: boolean, testedRow = false): boolean {
  return buy && !proven && !testedRow;
}

export const UNTESTED_TAG = "Untested";
export const UNTESTED_TITLE = "Not tested yet: no registered test of this call has an outcome, so it is drawn quieter than a tested reading. A reading, not an order.";

// ------------------------------------------------------------------ 3. One verdict on the market page's first screen

export type Read = { id: "rule" | "model"; name: string; tested: boolean };

/**
 * The market page drew three verdicts on its first screen: the header's NOT A BUY, the Signal card's large NOT A BUY
 * again, and the model rating's HOLD. One leads: the read whose own test passed (the indicator rule's record, else the
 * model's live record); with neither tested, the indicator rule's verdict, which is the one the header already shows.
 * The other is folded under "Other reads" with its test status. Nothing is re-scored.
 */
export function leadRead(ruleTested: boolean, modelTested: boolean): { lead: Read["id"]; other: Read["id"] } {
  if (!ruleTested && modelTested) return { lead: "model", other: "rule" };
  return { lead: "rule", other: "model" };
}

export const testStatus = (tested: boolean) => (tested ? "tested and passed" : "not tested yet");

// ------------------------------------------------------------------ 4. The answer first: the page's header before the shell

/**
 * Pages whose own header now comes before the How-to-read row and the Signals strip (the desk draws those two under the
 * header instead of above it). A market page only once a market is open: before that there is no header to sit under.
 */
export const FRAME_UNDER_HEADER: ReadonlySet<string> = new Set(["markets", "screener", "bets", "kalshi", "polymarket"]);

export function frameUnderHeader(tab: string, marketOpen: boolean): boolean {
  if (!FRAME_UNDER_HEADER.has(tab)) return false;
  return tab !== "markets" || marketOpen;
}

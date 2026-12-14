// Plain words for a figure that has no value, where the reason is known (tabs3, owner 2026-12-14: "all the data looks
// incomplete in the new tabs"). A dash reads as missing data; these say why nothing is there, in the cell itself, so a
// reader does not take an open trade or a coin that is not listed for a gap in the site's data. Pure: tested in
// tabs3-a.test.ts. Each caller passes only what its row already knows; anything else still shows the dash.

export const DASH = "–";

/** A trade's result column while the trade has no result: open trades and trades with no stored close. */
export function tradeResultWord(status: string | null | undefined): string {
  if (status === "open") return "when it ends";
  if (status === "graded") return DASH; // graded with no figure: a real gap, keep the dash
  return "no close stored";
}

/** A venue's price columns for a coin the venue does not list (the row has the other venue's price). */
export function notOnVenue(venue: string): string {
  return `not on ${venue}`;
}

/** The screener's "Next event": nothing known within the window it looks at. */
export function noEventWithin(days: number): string {
  return `none in ${days} days`;
}

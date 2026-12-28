// e2e15 item 5: while the site leaves a source alone after a refusal, the pages that show its stored figures say so, in
// one sentence with both times. Reads the hold only: nothing here lifts, shortens or sets one. Pure.

export type SourceHold = { at: string; until: string };
const utc = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

/** Null when there is no hold, or it has run out while the page was open. */
export function secHoldLine(h: SourceHold | null | undefined, now: number): string | null {
  if (!h || !(Date.parse(h.until) > now)) return null;
  return `SEC reads are paused: the SEC turned a request down at ${utc(h.at)}, so nothing new is asked until ${utc(h.until)}. Its figures here are as last read before then, and filings made since are not in them.`;
}

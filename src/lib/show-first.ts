// tabs15: a long list shows its first rows and a "Show all N" button, so a phone's first screens carry the top of the
// list instead of 40,000 to 145,000 px of rows (live check of 6433d92f: Deals 145,574 px, Under $10 prices 61,669).
// The rest is one tap away; nothing is dropped. Pure.

/** Rows shown before "Show all", unless the list is only a little longer (then all of it). */
export const FIRST_ROWS = 25;
/** A list at most this many rows past the first shows whole: a button for three more rows is not worth a tap. */
export const SHOW_ALL_SLACK = 5;

/** How many rows to draw: all when asked or when the list is short, else the first `first`. */
export function firstRows(total: number, all: boolean, first: number = FIRST_ROWS): number {
  if (all || total <= first + SHOW_ALL_SLACK) return total;
  return Math.max(0, first);
}

// formulas2 (brief item 3): a percentage move between two closes under a cent is mostly the tick, not the price. Quotes
// under $1 move in steps of $0.0001 (FINRA Rule 6434's minimum increment), so under $0.01 one step is more than 1% of
// the price, and at $0.0001 a single step reads +100%. pipeline12's census held 657 one-tick spikes under a cent. The
// floor: a move whose either end is under SUB_CENT is not shown, with this reason. The close itself is still shown.
export const SUB_CENT = 0.01;
export const TICK = 0.0001;

/** Null when the move from `from` to `to` may be shown as a percentage; otherwise the reason it is not. */
export function subCentNote(from: number | null | undefined, to: number | null | undefined): string | null {
  if (!(typeof from === "number" && from > 0 && typeof to === "number" && to > 0)) return null;
  const low = Math.min(from, to);
  if (low >= SUB_CENT) return null;
  return `No percentage move: a close is under a cent (${round(from)} to ${round(to)}), where one price step of $${TICK} is ${Math.round((TICK / low) * 100)}% of the price.`;
}

const round = (x: number): number => Math.round(x * 1e6) / 1e6;

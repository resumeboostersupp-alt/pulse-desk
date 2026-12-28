// algo14: what the site may say of a cell that met its bar before the whole-register correction its entry asks for. The
// step itself is scripts/whole-register.mjs (it needs the register and every verdict as committed on the judging day),
// so no answer of the site calls such a cell a pass. Pure.

/** The word a scorer gives; scripts/whole-register.mjs BEFORE is the same word (checked by the test). */
export const BEFORE = "meets the bar before the correction";

/** The sentence an answer carries: empty when no cell met its bar. */
export function stepNote(cells: ReadonlyArray<{ cell: string; before: string }>, command: string): string {
  const met = cells.filter((c) => c.before === BEFORE).map((c) => c.cell);
  return met.length ? ` ${met.join(" and ")} met the bar before the whole-register correction. That is NOT a pass: ${command} says the word` : "";
}

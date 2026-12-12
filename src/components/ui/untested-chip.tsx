/**
 * A note a page repeats under several cards ("Untested — shown as context, not used in any score."), as a chip
 * (nav2c). The first time a page says it, it says it in full; later repeats are this chip: the word stays in view and
 * the whole sentence shows on hover, on focus (tap it on a phone) and is what a screen reader hears.
 */
export function UntestedChip({ note = "Untested — shown as context, not used in any score.", word = "Untested" }: { note?: string; word?: string }) {
  return (
    <span className="note-chip" data-note={note} tabIndex={0}>
      <span aria-hidden="true">{word}</span>
      <span className="sr-only">{note}</span>
    </span>
  );
}

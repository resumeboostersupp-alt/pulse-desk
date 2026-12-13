/**
 * A note a page repeats under several cards ("Untested — shown as context, not used in any score."), as a chip
 * (nav2c). The first time a page says it, it says it in full; later repeats are this chip: the word stays in view and
 * the whole sentence shows on hover, on focus (tap it on a phone) and is what a screen reader hears.
 */
// Plain reading (stage B, 2026-12-13): the chip's word is the site's one phrase for this state, "Not tested yet"
// (src/lib/plain/trust.ts), so a novice sees the same words on every tab. The note on hover is unchanged.
export function UntestedChip({ note = "Untested — shown as context, not used in any score.", word = "Not tested yet" }: { note?: string; word?: string }) {
  return (
    <span className="note-chip" data-note={note} tabIndex={0}>
      <span aria-hidden="true">{word}</span>
      <span className="sr-only">{note}</span>
    </span>
  );
}

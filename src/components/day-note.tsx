/**
 * Beside a day change (pipeline9): that its previous close came from the site's own stored closes, or, in place of the
 * change, that there is none. `note` is prev-close.ts prevNoteText's sentence, given in full on hover and to screen readers.
 */
export function DayNote({ change, note }: { change: number | null; note?: string | null }) {
  if (!note) return null;
  return <span className="ml-1 whitespace-nowrap font-sans text-[10px] text-muted" title={note} aria-label={note}>{change == null ? "no prior close" : "stored close"}</span>;
}

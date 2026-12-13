// The earnings calendar's failed days, said out loud (debugall C1, 2026-12-13). The upcoming-catalysts read turned a
// failed day into "no earnings that day"; now the list carries one undated note naming the days not read. Pure.

export type CalendarRow = { when: string; name: string; detail: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? iso.slice(5, 7)} ${Number(iso.slice(8, 10))}`;

/** Every day's rows in order; `rows: null` is a day whose calendar could not be read. */
export function withCalendarGaps(days: ReadonlyArray<{ day: string; rows: readonly CalendarRow[] | null }>): CalendarRow[] {
  const out: CalendarRow[] = days.flatMap((d) => d.rows ?? []);
  const missed = days.filter((d) => d.rows == null).map((d) => d.day);
  if (missed.length) {
    // First, so a list cut to its first few rows (Today's "Coming up" shows five) still says so.
    out.unshift({
      when: "",
      name: "Earnings calendar not read",
      detail: `Yahoo's earnings calendar could not be read for ${missed.length} of ${days.length} days (${missed.map(short).join(", ")}). Earnings on those days are missing from this list: an empty day here is not a sign that none are due.`,
    });
  }
  return out;
}

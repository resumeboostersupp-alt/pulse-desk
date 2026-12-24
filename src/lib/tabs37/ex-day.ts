// tabs37 (tab track round 6): a stored "next ex-day" estimate that has passed is not a next ex-day.
// Each payer's estimate is worked out when its payments are read (dividends.ts summarise, with that read's day), and a
// payer is read again only every few weeks. Between reads the estimate can fall behind today: on 2026-12-23 every one
// of the 30 rows the live check read in "Next ex-dividend days (estimated)" was dated 2026-12-14 or 12-15, so the
// table listed nine-day-old dates as the next ones and pushed the real upcoming ones out of its first rows.

/** The estimate when it is after today (New York day), else null: the same rule summarise() applies at read time. */
export function upcomingEx(nextEst: string | null | undefined, today: string): string | null {
  if (!nextEst || !/^\d{4}-\d{2}-\d{2}$/.test(nextEst)) return null;
  return nextEst > today ? nextEst : null;
}

/** Whether a row belongs in the 60-day calendar: an estimate after today and on or before the horizon. */
export function inExCalendar(nextEst: string | null | undefined, today: string, horizon: string): boolean {
  const day = upcomingEx(nextEst, today);
  return day != null && day <= horizon;
}

/** How a passed estimate reads in a row's drawer: the date it was, and that the payer is due a new read. */
export function passedExText(nextEst: string | null | undefined, today: string): string | null {
  if (!nextEst || !/^\d{4}-\d{2}-\d{2}$/.test(nextEst) || nextEst > today) return null;
  return `~${nextEst} has passed; a new estimate comes with the payer's next read`;
}

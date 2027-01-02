// proof41: the months in which a sport has no games. Only dates; rounded to the league's own calendars for 2026-27 and 2027-28.
import type { Season } from "./asks.ts";

/** Days of the year with games, as month-day, both ends in. */
export const OPEN: Readonly<Record<Season, readonly [from: string, to: string]>> = { nfl: ["09-09", "02-14"], nhl: ["10-06", "06-20"], nba: ["10-20", "06-20"], mlb: ["03-25", "11-01"] };
const DAY = 86_400_000;
/** Days from `from` (not counted) to `to` (counted) on which a game can be played; every day without a season. */
export function seasonDays(season: Season | null, from: string, to: string): number {
  let n = 0;
  for (let t = Date.parse(from) + DAY; t <= Date.parse(to); t += DAY) {
    if (!season) { n += 1; continue; }
    const d = new Date(t).toISOString().slice(5, 10), [a, b] = OPEN[season];
    if (a <= b ? d >= a && d <= b : d >= a || d <= b) n += 1;
  }
  return n;
}

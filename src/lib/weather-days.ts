// Weather bets: lead with the day still open (tabs1 stage A, 2026-12-13). Late in the day every station's first day is
// "all but decided" (the crowd can see the thermometer), and the tab led with six of them, each saying "nothing to act
// on". Now the one-line-per-station list shows each station's first day still open, and decided days fold into one
// line per station on the ladders. Nothing is removed: a decided day's ladder is inside its fold. Pure, tested in
// weather-days.test.ts.

type Day = { day: string; settled: boolean };

/** The day a station's line leads with: its first day not yet decided, else its first day. */
export function leadDay<T extends Day>(days: readonly T[]): T | undefined {
  return days.find((d) => !d.settled) ?? days[0];
}

/** A station's days split into those still open (in order) and those all but decided. */
export function splitDecided<T extends Day>(days: readonly T[]): { open: T[]; decided: T[] } {
  return { open: days.filter((d) => !d.settled), decided: days.filter((d) => d.settled) };
}

/** One line naming the stations whose first day is decided, or null when none is. */
export function decidedLine(cities: ReadonlyArray<{ place: string; days: readonly Day[] }>): string | null {
  const names = cities.filter((c) => c.days[0]?.settled).map((c) => c.place);
  if (!names.length) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Today is already all but decided at ${list}, so their lines below show the next day still open; today's ladders are folded on the Ladders sub-tab.`;
}

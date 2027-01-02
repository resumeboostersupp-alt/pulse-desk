// kpm197 (register 2027-01-02-kpm197-grading-room-for-game-bets): kpm188's prices of coming games stand in the places a grading call
// leaves empty, and while many closed bets wait for Kalshi a call leaves none. So once a half hour a few bets Kalshi has already said
// are not settled wait for the next call, where they stand in front. The number of requests stays the same. Pure.

/** The entry's figures. `minute`: only in the job's calls before this minute of the half hour; `full`: a call with fewer bets gives nothing up. */
export const ROOM = { most: 30, perRequest: 100, full: 101, minute: 6, days: 8 } as const;

/** One closed bet of the call, in the queue's order. `said`: what Kalshi answered the last time it was asked; null: never asked. */
export type DueBet = { id: string; place: number; late: boolean; said: string | null };

/** The names that wait: as many as `fresh` names lack beside the `free` places, from the end of the queue. */
export function waiters(due: readonly DueBet[], free: number, fresh: number): string[] {
  const last = ((due.length - 1) % ROOM.perRequest) + 1, lack = Math.min(ROOM.most, fresh - Math.max(0, free), last - 1);
  if (due.length < ROOM.full || lack <= 0) return [];
  return due.filter((d) => !d.late && (d.said === "pending" || d.said === "open")).sort((a, b) => b.place - a.place).slice(0, lack).map((d) => d.id);
}

/** What the grading calls did with their places: the last one, and sums a day. Counts only. */
export type CallCount = { /** Kalshi bets due in the call */ due: number; /** places empty behind them and the second looks */ free: number; /** names of coming games asked for */ asked: number; /** bets that waited */ waited: number };
export type Calls = { v: 1; at: string; last: CallCount; days: Record<string, { calls: number; withRoom: number; withNames: number; asked: number; waited: number }> };
export function addCall(had: Calls | null, c: CallCount, now: number): Calls {
  const at = new Date(now).toISOString(), day = at.slice(0, 10), d = had?.days[day] ?? { calls: 0, withRoom: 0, withNames: 0, asked: 0, waited: 0 };
  const days = { ...had?.days, [day]: { calls: d.calls + 1, withRoom: d.withRoom + (c.free > 0 ? 1 : 0), withNames: d.withNames + (c.asked > 0 ? 1 : 0), asked: d.asked + c.asked, waited: d.waited + c.waited } };
  return { v: 1, at, last: c, days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, ROOM.days)) };
}

/**
 * Ticks touch the database only in the first ten minutes of each half hour (2026-12-05). Outside them a tick returns
 * at once, so a pinger firing every few minutes no longer keeps the database awake around the clock; that use ran
 * the free compute quota out and took every stored list off the site. Shared by /api/tick and the fast lane
 * (fast-lane.ts), which writes the board's kv copy only inside the same window.
 */
export function tickWindowOpen(at: Date): boolean {
  return at.getUTCMinutes() % 30 < 10;
}

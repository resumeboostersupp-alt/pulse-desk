// sig1 (register 2026-12-23-sig1-insider-evidence-known-by-close): the Screener's "insiders bought in 90 days" count,
// as of a session's close. A purchase counts only once it was known by that close: its known session (the later of
// the session after the SEC accepted it, else the session after its filing day, and the session after the site first
// stored it; ratings6 knownSession) must be on or before the session. An empty owner is not an insider. Before, the
// count went by trade day alone, while the record is written at least 8 hours after the close, so a Form 4 accepted
// that evening could add a point of evidence to that session. Pure.

export type InsiderRow = { symbol: string; owner: string | null; tradeDay: string; knownSession: string };

/** Distinct insiders per symbol with a purchase traded in the 90 days to `last` and known by `last`'s close, and the newest such trade day. */
export function insidersKnownBy(rows: readonly InsiderRow[], last: string, from: string): Map<string, { n: number; day: string }> {
  const owners = new Map<string, Set<string>>();
  const newest = new Map<string, string>();
  for (const r of rows) {
    const owner = (r.owner ?? "").trim().toLowerCase();
    if (!owner || r.tradeDay <= from || r.tradeDay > last || r.knownSession > last) continue;
    const set = owners.get(r.symbol) ?? new Set<string>();
    set.add(owner);
    owners.set(r.symbol, set);
    if (!newest.has(r.symbol) || r.tradeDay > newest.get(r.symbol)!) newest.set(r.symbol, r.tradeDay);
  }
  return new Map([...owners].map(([s, set]) => [s, { n: set.size, day: newest.get(s)! }]));
}

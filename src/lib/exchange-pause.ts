// polish1 item 3 (datacheck1 bug 4, left): a board priced from one exchange is empty while that exchange is paused after
// a refusal (bets-guard: every ask throws "cooling off" at once, each board comes back empty, and the owner's rule is
// that live prices are never served stale). The board's empty line now names the pause and when it ends, from the
// stored refusals (kv exchange-refusals, written by every server that met one) and this server's own. Pure.

export type ExchangePause = { venue: "kalshi" | "polymarket"; at: number; until: number };

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** The pauses still running at `now`, one per exchange (the latest end), from pause keys ("api.elections.kalshi.com/..."). */
export function activePauses(all: Readonly<Record<string, { at: number; until: number }>>, now: number): ExchangePause[] {
  const by = new Map<ExchangePause["venue"], ExchangePause>();
  for (const [key, p] of Object.entries(all)) {
    const host = key.split("/")[0].toLowerCase();
    const venue = /(^|\.)kalshi\.com$/.test(host) ? "kalshi" : /(^|\.)polymarket\.com$/.test(host) ? "polymarket" : null;
    if (!venue || !p || !Number.isFinite(p.at) || !Number.isFinite(p.until) || p.until <= now) continue;
    const was = by.get(venue);
    if (!was || p.until > was.until) by.set(venue, { venue, at: p.at, until: p.until });
  }
  return [...by.values()].sort((a, b) => a.venue.localeCompare(b.venue));
}

/** "Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC; showing nothing rather than stale prices." null when not paused. */
export function pauseLine(pauses: readonly ExchangePause[], venue: ExchangePause["venue"]): string | null {
  const p = pauses.find((x) => x.venue === venue);
  if (!p) return null;
  return `${venue === "kalshi" ? "Kalshi" : "Polymarket"} paused after a refusal at ${hhmm(p.at)} UTC, until ${hhmm(p.until)} UTC; showing nothing rather than stale prices.`;
}

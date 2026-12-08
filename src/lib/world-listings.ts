// The world listings as board rows and as the daily price audit's extra sample (assets round 2, owner 2026-12-07:
// "add more stocks and assets"). The rows come from world-listings-data.ts (scripts/build-world-listings.mjs); the
// exchanges' currencies, hours and holidays from world-exchanges.ts. Pure. Display, search, single pages and the audit
// only: nothing scored, ranked or graded reads it.
import { WORLD_LISTINGS } from "./world-listings-data.ts";
import { WORLD_EXCHANGES, worldGroup } from "./world-exchanges.ts";

const DAY_MS = 86_400_000;

/** The world listings as board items (Toronto rows already on the board under `onBoard` are left out). */
export function worldListingItems(onBoard: ReadonlySet<string> = new Set()): Array<{ id: string; symbol: string; name: string; group: string; exchange: string }> {
  const out: Array<{ id: string; symbol: string; name: string; group: string; exchange: string }> = [];
  const seen = new Set<string>();
  for (const [yahoo, name, code] of WORLD_LISTINGS) {
    if (onBoard.has(yahoo) || seen.has(yahoo) || !WORLD_EXCHANGES[code]) continue;
    seen.add(yahoo);
    const x = WORLD_EXCHANGES[code];
    out.push({ id: yahoo, symbol: yahoo, name: `${name} (${x.city}, ${x.currency})`, group: worldGroup(code), exchange: code });
  }
  return out;
}

/**
 * The daily price audit's extra sample: one listing per world exchange, picked by the day so every listing is
 * audited in turn. Deterministic for a day.
 */
export function worldAuditSample(day: string, perExchange = 1): string[] {
  const seed = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
  const out: string[] = [];
  for (const code of Object.keys(WORLD_EXCHANGES)) {
    const rows = WORLD_LISTINGS.filter((r) => r[2] === code);
    for (let i = 0; i < Math.min(perExchange, rows.length); i++) out.push(rows[(seed * 7 + i * 13) % rows.length][0]);
  }
  return out;
}

// kpm170: made-up rows for the tests, the pictures and the fresh readers. No name, price or question here is real.
import type { Added, Quote } from "../kpm164/one-row.ts";
import { ago, leg, madeRow, partOf, quote, T0, tenRows } from "../kpm164/made-up.ts";
import type { BestBetsPart } from "../best-bets.ts";
import type { OwnChance } from "./newer.ts";

export const OLD_WORDS = "No fresh chance: The options market's figure and the price here were read 9 hours apart. What happened in between is in only one of them.";
export const own = (p: number, o: Partial<OwnChance> = {}): OwnChance => ({ p, low: p - 0.04, high: p + 0.04, at: ago(20), settles: new Date(T0 + 6 * 3600_000).toISOString(), ...o });
/** A coin question whose only outside figure is nine hours old, with our own chance beside it: Yes about 78 times in 100, so No about 22. */
export const coinRow = () => madeRow({ event: "Bitcoin above 50,000 on January 15?", leg: leg("polymarket", "btc50", "no", quote(0.82, 0.84, 6)), implied: 0.51, noFresh: OLD_WORDS, score: 0.03 });
export const COIN = "polymarket|btc50";

/** The ten rows of kpm164 with the lake question changed for the coin one. */
export function tenWithCoin(): { part: BestBetsPart; added: Added; quotes: Record<string, Quote> } {
  const t = tenRows(), part = partOf(t.part.rows.map((r) => (r.leg.id === "orr" ? coinRow() : r)));
  return { part, added: { ...t.added, of: part.at, newer: { [COIN]: own(0.78) } }, quotes: t.quotes };
}

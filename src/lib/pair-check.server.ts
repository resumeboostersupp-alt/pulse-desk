// The rule check of pair-check.ts for pairs named by their two listing ids, from stored rows only (bets, bet_rules, the
// series sources): the same check, on the same facts, that sets a pair aside on the Best bets list. No outside request.
import type { Sql } from "./db.ts";
import { notLockIn, type PairCheck } from "./pair-check.ts";

export type PairIds = { kalshi: string; polymarket: string };
export const pairId = (p: PairIds): string => `${p.kalshi}|${p.polymarket}`;

/** Each pair's check by pairId. A pair with a listing no longer stored, or a failed read, is not accepted, and says so. */
export async function checkPairs(sql: Sql, pairs: readonly PairIds[], now = Date.now()): Promise<Map<string, PairCheck>> {
  const out = new Map<string, PairCheck>();
  if (!pairs.length) return out;
  const [{ storedFacts }, { setAsideOf, comparable }] = await Promise.all([import("./best-bets.server.ts"), import("./best-bets.ts")]);
  const facts = await storedFacts(sql, pairs.flatMap((p): Array<[string, string]> => [["kalshi", p.kalshi], ["polymarket", p.polymarket]])).catch(() => null);
  for (const p of pairs) {
    const k = facts?.get(`kalshi|${p.kalshi}`);
    const q = facts?.get(`polymarket|${p.polymarket}`);
    if (!k || !q) {
      out.set(pairId(p), { same: false, words: facts ? "One of the two listings is no longer on the stored list, so their rules could not be compared." : "The two listings' stored rules could not be read just now." });
      continue;
    }
    const aside = setAsideOf({ key: pairId(p), kalshi: k, polymarket: q }, now);
    out.set(pairId(p), aside ? { same: false, words: aside.reason } : { same: true, words: comparable(k, q).words });
  }
  return out;
}

/** The gaps list as a page shows it: each cross-exchange pair the rule check does not accept says why (`unsure`). A copy; the kept list and the gap record are not touched. */
export async function withPairChecks<G extends { cross: ReadonlyArray<{ ids: PairIds }> }>(sql: Sql, gaps: G, now = Date.now()): Promise<G> {
  const checks = await checkPairs(sql, gaps.cross.map((g) => g.ids), now).catch(() => null);
  return { ...gaps, cross: gaps.cross.map((g) => ({ ...g, unsure: notLockIn({ kind: "cross", check: checks?.get(pairId(g.ids)) }) })) };
}
